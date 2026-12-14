-- RedSala · base de datos de la capa de IA (v0.40). Diseño: docs/06_Diseno_capa_de_IA.md
-- Probado en local (PGlite). NO ejecutado en Supabase real.
-- Reglas: la IA solo recibe texto de DOCUMENTOS aprobados, visibles para quien pregunta y marcados «aptos» por una persona; nunca fichas ni datos de jugadores.
-- Solo proveedores LOCALES (en el equipo): no hay adaptador externo hasta que existan base jurídica y revisión del DPD.

-- ============ 1. Documentos aptos para IA ============
alter table documento add column apto_ia boolean not null default false;
grant select (apto_ia) on documento to authenticated;

-- Si un documento pasa a confidencial, deja de ser apto.
create function documento_apto_ia_coherente() returns trigger language plpgsql as $$
begin
  if new.apto_ia and (new.confidencialidad = 'confidencial' or new.estado <> 'aprobado') then new.apto_ia := false; end if;
  return new;
end $$;
create trigger documento_apto_ia_t before update of confidencialidad, estado on documento for each row execute function documento_apto_ia_coherente();

-- Marcar o desmarcar. Mismo permiso que para revisar. Para marcar: aprobado, no confidencial, sin salud, sin jugadores mencionados por nombre
-- y con confirmación expresa de que no contiene datos personales. La detección por nombre es limitada: la responsabilidad es de quien confirma.
create function marcar_apto_ia(p_id uuid, p_apto boolean, p_confirmo boolean default false) returns void language plpgsql security definer set search_path = public as $$
declare d documento;
begin
  select * into d from documento where id = p_id;
  if not found or not activo() or not (d.subido_por = auth.uid() or es_admin() or ve_global()) then raise exception 'sin permiso para cambiar este documento'; end if;
  if p_apto then
    if d.estado <> 'aprobado' then raise exception 'solo un documento aprobado puede ser apto para IA'; end if;
    if d.confidencialidad = 'confidencial' then raise exception 'un documento confidencial no puede ser apto para IA'; end if;
    if texto_sensible(d.contenido) then raise exception 'el texto parece contener datos de salud o similares: no puede ser apto para IA'; end if;
    if jsonb_array_length(coalesce(d.metadatos->'jugadores_mencionados', '[]'::jsonb)) > 0 then raise exception 'el documento menciona jugadores por su nombre: no puede ser apto para IA'; end if;
    if not coalesce(p_confirmo, false) then raise exception 'hay que confirmar expresamente que el documento no contiene datos personales'; end if;
    update documento set apto_ia = true, metadatos = metadatos || jsonb_build_object('apto_ia', jsonb_build_object('por', auth.uid(), 'en', now())) where id = p_id;
  else
    update documento set apto_ia = false where id = p_id;
  end if;
end $$;

-- ============ 2. Configuración (una fila; administración) ============
create table ia_config (
  id boolean primary key default true check (id),
  activa boolean not null default false,
  proveedor text not null default 'ninguno' check (proveedor in ('ninguno','ollama')),
  modelo text check (length(modelo) <= 80),
  url_local text check (url_local ~ '^http://(localhost|127\.0\.0\.1)(:[0-9]{2,5})?$'),   -- solo el propio equipo
  limite_diario int not null default 100 check (limite_diario between 1 and 5000),
  actualizado_por uuid references perfil,
  actualizado_en timestamptz not null default now()
);
alter table ia_config enable row level security;
revoke all on ia_config from authenticated, anon;
create trigger aud_ia_config after insert or update on ia_config for each row execute function auditar();

create function guardar_config_ia(p_activa boolean, p_proveedor text, p_modelo text, p_url text, p_limite int) returns void language plpgsql security definer set search_path = public as $$
begin
  if not es_admin() then raise exception 'solo administración'; end if;
  if p_activa and (p_proveedor = 'ninguno' or nullif(trim(p_modelo), '') is null) then raise exception 'para activar la IA hay que elegir un proveedor y un modelo'; end if;
  insert into ia_config (id, activa, proveedor, modelo, url_local, limite_diario, actualizado_por, actualizado_en)
  values (true, p_activa, p_proveedor, nullif(trim(p_modelo), ''), nullif(trim(p_url), ''), p_limite, auth.uid(), now())
  on conflict (id) do update set activa = excluded.activa, proveedor = excluded.proveedor, modelo = excluded.modelo, url_local = excluded.url_local,
    limite_diario = excluded.limite_diario, actualizado_por = excluded.actualizado_por, actualizado_en = excluded.actualizado_en;
end $$;
create function config_ia() returns table (activa boolean, proveedor text, modelo text, url_local text, limite_diario int)
language sql stable security definer set search_path = public as $$
  select coalesce(c.activa, false), coalesce(c.proveedor, 'ninguno'), c.modelo, c.url_local, coalesce(c.limite_diario, 100)
  from (select 1) x left join ia_config c on true where activo() $$;

-- ============ 3. Registro de operaciones (sin el texto de preguntas ni respuestas) ============
create table ia_operacion (
  id bigserial primary key,
  usuario_id uuid not null default auth.uid() references perfil,
  en timestamptz not null default now(),
  proveedor text not null, modelo text,
  tipo text not null check (tipo in ('consulta','resumen')),
  documentos uuid[] not null default '{}',
  fragmentos int not null default 0,
  aceptada boolean,
  error text check (length(error) <= 200)
);
create index ia_operacion_usuario on ia_operacion (usuario_id, en);
alter table ia_operacion enable row level security;
create policy io_ver on ia_operacion for select using (activo() and (usuario_id = auth.uid() or es_admin()));
revoke all on ia_operacion from authenticated, anon;
grant select on ia_operacion to authenticated;

-- ============ 4. Único camino de datos hacia el modelo ============
-- Registra la operación (y aplica el límite diario por usuario) y devuelve SOLO fragmentos de documentos aptos que el usuario puede ver.
-- Con 0 filas, la aplicación responde «no hay información suficiente» sin consultar al modelo.
create function contexto_ia(p_tipo text, p_q text default null, p_doc uuid default null, p_max int default 5)
returns table (op_id bigint, doc_id uuid, nombre text, version int, entidad_emisora text, fecha_documento date, vigencia text, origen text, url_origen text, fecha_consulta date, orden int, texto text)
language plpgsql security definer set search_path = public as $$
declare c ia_config; hoy int; op bigint; docs uuid[];
begin
  if not activo() then raise exception 'sin acceso'; end if;
  select * into c from ia_config;
  if not found or not c.activa or c.proveedor = 'ninguno' then raise exception 'la IA no está activada'; end if;
  if p_tipo not in ('consulta','resumen') then raise exception 'tipo no válido'; end if;
  select count(*) into hoy from ia_operacion where usuario_id = auth.uid() and en >= date_trunc('day', now());
  if hoy >= c.limite_diario then raise exception 'se alcanzó el límite diario de operaciones de IA'; end if;

  -- (las palabras de 4 o más letras evitan que artículos y preposiciones traigan todo)
  create temporary table if not exists _ia_ctx (doc_id uuid, nombre text, version int, entidad_emisora text, fecha_documento date, vigencia text, origen text, url_origen text, fecha_consulta date, orden int, texto text) on commit drop;
  delete from _ia_ctx;
  if p_tipo = 'resumen' then
    insert into _ia_ctx select d.id, d.nombre, d.version, d.entidad_emisora, d.fecha_documento, d.vigencia, d.origen, d.url_origen, d.fecha_consulta, 1, left(d.contenido, 12000)
      from documento d where d.id = p_doc and d.apto_ia and d.estado = 'aprobado' and d.confidencialidad <> 'confidencial' and puede_ver_documento(d.id) and d.contenido is not null;
  else
    insert into _ia_ctx
      with pal as (select w from regexp_split_to_table(regexp_replace(lower(coalesce(p_q, '')), '[^[:alnum:]áéíóúüñ ]', ' ', 'g'), '[ ]+') w where length(w) >= 4)
      select d.id, d.nombre, d.version, d.entidad_emisora, d.fecha_documento, d.vigencia, d.origen, d.url_origen, d.fecha_consulta, (row_number() over (order by r desc))::int,
             case when length(d.contenido) <= 1500 then d.contenido
                   else regexp_replace(ts_headline('spanish', d.contenido, q.t, 'StartSel=⟦,StopSel=⟧,MaxFragments=3,MaxWords=50,MinWords=15,FragmentDelimiter= … '), '[⟦⟧]', '', 'g') end   -- sin marcas: el fragmento debe ser texto literal del documento
      from documento d, (select coalesce((select to_tsquery('spanish', string_agg(w, ' | ')) from pal), ''::tsquery) || coalesce((select to_tsquery('simple', string_agg(w || ':*', ' | ')) from pal), ''::tsquery) as t) q,   -- O entre términos: recupera cualquier fragmento que toque la pregunta y se ordena por relevancia
           lateral (select ts_rank(to_tsvector('spanish', coalesce(d.nombre, '') || ' ' || coalesce(d.contenido, '')) || to_tsvector('simple', coalesce(d.nombre, '') || ' ' || coalesce(d.contenido, '')), q.t) as r) rk
     where d.apto_ia and d.estado = 'aprobado' and d.confidencialidad <> 'confidencial' and puede_ver_documento(d.id) and d.contenido is not null
       and (to_tsvector('spanish', coalesce(d.nombre, '') || ' ' || coalesce(d.contenido, '')) || to_tsvector('simple', coalesce(d.nombre, '') || ' ' || coalesce(d.contenido, ''))) @@ q.t
     order by rk.r desc limit least(greatest(coalesce(p_max, 5), 1), 8);
  end if;
  select coalesce(array_agg(x.doc_id), '{}') into docs from _ia_ctx x;
  insert into ia_operacion (proveedor, modelo, tipo, documentos, fragmentos) values (c.proveedor, c.modelo, p_tipo, docs, cardinality(docs)) returning id into op;
  return query select op, x.doc_id, x.nombre, x.version, x.entidad_emisora, x.fecha_documento, x.vigencia, x.origen, x.url_origen, x.fecha_consulta, x.orden, x.texto from _ia_ctx x order by x.orden;
end $$;

-- Cierra la operación con el resultado (solo la propia, una vez).
create function cerrar_operacion_ia(p_id bigint, p_aceptada boolean, p_error text default null) returns void language plpgsql security definer set search_path = public as $$
begin
  update ia_operacion set aceptada = p_aceptada, error = left(p_error, 200) where id = p_id and usuario_id = auth.uid() and aceptada is null and error is null;
end $$;

-- Resumen de uso para administración: solo recuentos.
create function resumen_ia(p_dias int default 30) returns table (dia date, operaciones int, usuarios int, con_error int)
language plpgsql security definer set search_path = public as $$
begin
  if not es_admin() then raise exception 'solo administración'; end if;
  return query select o.en::date, count(*)::int, count(distinct o.usuario_id)::int, count(*) filter (where o.error is not null)::int
    from ia_operacion o where o.en >= current_date - p_dias group by 1 order by 1 desc;
end $$;

revoke execute on function documento_apto_ia_coherente from public, anon;
revoke execute on function marcar_apto_ia, guardar_config_ia, config_ia, contexto_ia, cerrar_operacion_ia, resumen_ia from public, anon;
grant execute on function marcar_apto_ia, guardar_config_ia, config_ia, contexto_ia, cerrar_operacion_ia, resumen_ia to authenticated;
