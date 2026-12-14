-- RedSala · centro documental v2 (v0.37): ficha del documento, vigencia, confidencialidad, fuente externa trazable y búsqueda de texto completo
-- Probado en local (PGlite). NO ejecutado en Supabase real. Sin IA: la clasificación sigue siendo por reglas y la decide una persona.

alter table documento
  add column entidad_emisora text check (length(entidad_emisora) <= 150),
  add column fecha_documento date,
  add column fecha_publicacion date,
  add column entrada_en_vigor date,
  add column temporada text check (length(temporada) <= 20),
  add column ambito text check (ambito in ('nacional','autonomico','provincial','club','interno','otro')),
  add column origen text not null default 'propio' check (origen in ('propio','fuente_externa')),
  add column url_origen text check (url_origen ~ '^https?://' and length(url_origen) <= 500),
  add column fecha_consulta date,
  add column vigencia text not null default 'sin_comprobar' check (vigencia in ('sin_comprobar','vigente','sustituido','pendiente_revision','archivado')),
  add column confidencialidad text not null default 'interna' check (confidencialidad in ('publica','interna','confidencial')),
  add column ruta text check (length(ruta) <= 400),
  add column etiquetas text[] not null default '{}' check (cardinality(etiquetas) <= 20),
  -- Un documento de fuente externa debe decir de dónde sale y cuándo se consultó: no se acepta sin enlace ni fecha.
  add constraint documento_fuente_externa check (origen = 'propio' or (url_origen is not null and fecha_consulta is not null));
create index documento_vigencia on documento (vigencia, fecha_documento desc);
-- El stemmer español no unifica todas las formas («circulares» → circular, pero «circular» → circul): se indexa también la forma simple y se busca por prefijo.
create index documento_texto on documento using gin ((to_tsvector('spanish', coalesce(nombre, '') || ' ' || coalesce(contenido, '')) || to_tsvector('simple', coalesce(nombre, '') || ' ' || coalesce(contenido, ''))));

-- Confidencial: solo quien lo subió, coordinación y administración (no el personal de la selección aunque esté vinculado).
drop policy doc_ver on documento;
create policy doc_ver on documento for select using (activo() and (subido_por = auth.uid() or es_admin() or ve_global()
  or (estado = 'aprobado' and confidencialidad <> 'confidencial' and seleccion_id is not null and en_seleccion(seleccion_id))));
create or replace function puede_ver_documento(did uuid) returns boolean language sql stable security definer set search_path = public as
  $$ select activo() and exists (select 1 from documento d where d.id = did and (
       d.subido_por = auth.uid() or es_admin() or ve_global()
       or (d.estado = 'aprobado' and d.confidencialidad <> 'confidencial' and d.seleccion_id is not null and en_seleccion(d.seleccion_id)))) $$;

-- El cliente propone la ficha al subir (menos la vigencia: marcar «vigente» es un acto humano posterior).
grant select (entidad_emisora, fecha_documento, fecha_publicacion, entrada_en_vigor, temporada, ambito, origen, url_origen, fecha_consulta, vigencia, confidencialidad, ruta, etiquetas) on documento to authenticated;
grant insert (entidad_emisora, fecha_documento, fecha_publicacion, entrada_en_vigor, temporada, ambito, origen, url_origen, fecha_consulta, confidencialidad, ruta, etiquetas) on documento to authenticated;

-- Cambiar la ficha después (vigencia incluida). Mismo permiso que para revisar. Cada cambio queda en la auditoría (trigger aud_documento).
-- No se deduce la vigencia: que un documento sea el más reciente no significa que sea el vigente.
create function fichar_documento(p_id uuid, p_ficha jsonb) returns void language plpgsql security definer set search_path = public as $$
declare d documento;
begin
  select * into d from documento where id = p_id;
  if not found or not activo() or not (d.subido_por = auth.uid() or es_admin() or ve_global()) then raise exception 'sin permiso para cambiar la ficha de este documento'; end if;
  update documento set
    entidad_emisora = case when p_ficha ? 'entidad_emisora' then nullif(trim(p_ficha->>'entidad_emisora'), '') else entidad_emisora end,
    fecha_documento = case when p_ficha ? 'fecha_documento' then nullif(p_ficha->>'fecha_documento', '')::date else fecha_documento end,
    fecha_publicacion = case when p_ficha ? 'fecha_publicacion' then nullif(p_ficha->>'fecha_publicacion', '')::date else fecha_publicacion end,
    entrada_en_vigor = case when p_ficha ? 'entrada_en_vigor' then nullif(p_ficha->>'entrada_en_vigor', '')::date else entrada_en_vigor end,
    temporada = case when p_ficha ? 'temporada' then nullif(trim(p_ficha->>'temporada'), '') else temporada end,
    ambito = case when p_ficha ? 'ambito' then nullif(p_ficha->>'ambito', '') else ambito end,
    vigencia = coalesce(nullif(p_ficha->>'vigencia', ''), vigencia),
    confidencialidad = coalesce(nullif(p_ficha->>'confidencialidad', ''), confidencialidad),
    etiquetas = case when p_ficha ? 'etiquetas' then array(select trim(x) from jsonb_array_elements_text(p_ficha->'etiquetas') x where trim(x) <> '') else etiquetas end
  where id = p_id;
end $$;

-- Búsqueda de texto completo en español sobre lo que el usuario puede ver (la función NO es security definer: se aplican las políticas de fila).
-- Devuelve fragmentos del propio texto con el término marcado «así», para citar; no resume ni interpreta.
create function buscar_documentos(p_q text default null, p_vigencia text default null, p_entidad text default null, p_temporada text default null,
                                  p_origen text default null, p_desde date default null, p_hasta date default null, p_limite int default 30)
returns table (id uuid, nombre text, entidad_emisora text, fecha_documento date, temporada text, vigencia text, origen text, url_origen text,
               fecha_consulta date, version int, estado text, puntuacion real, fragmentos text)
language sql stable set search_path = public as $$
  with palabras as (select w from regexp_split_to_table(regexp_replace(lower(coalesce(p_q, '')), '[^[:alnum:]áéíóúüñ ]', ' ', 'g'), '[ ]+') w where length(w) >= 3),
       q as (select case when nullif(trim(p_q), '') is null then null
                         else websearch_to_tsquery('spanish', p_q) || coalesce((select to_tsquery('simple', string_agg(w || ':*', ' & ')) from palabras), ''::tsquery) end as t)
  select d.id, d.nombre, d.entidad_emisora, d.fecha_documento, d.temporada, d.vigencia, d.origen, d.url_origen, d.fecha_consulta, d.version, d.estado,
         case when q.t is null then 0 else ts_rank((to_tsvector('spanish', coalesce(d.nombre, '') || ' ' || coalesce(d.contenido, '')) || to_tsvector('simple', coalesce(d.nombre, '') || ' ' || coalesce(d.contenido, ''))), q.t) end as puntuacion,
         case when q.t is null then null else ts_headline('spanish', coalesce(d.contenido, ''), q.t, 'StartSel=«,StopSel=»,MaxFragments=2,MaxWords=32,MinWords=12,FragmentDelimiter= … ') end as fragmentos
    from documento d, q
   where d.estado <> 'rechazado'
     and (q.t is null or (to_tsvector('spanish', coalesce(d.nombre, '') || ' ' || coalesce(d.contenido, '')) || to_tsvector('simple', coalesce(d.nombre, '') || ' ' || coalesce(d.contenido, ''))) @@ q.t)
     and (p_vigencia is null or d.vigencia = p_vigencia)
     and (p_entidad is null or d.entidad_emisora ilike '%' || p_entidad || '%')
     and (p_temporada is null or d.temporada = p_temporada)
     and (p_origen is null or d.origen = p_origen)
     and (p_desde is null or d.fecha_documento >= p_desde)
     and (p_hasta is null or d.fecha_documento <= p_hasta)
   order by 12 desc, d.fecha_documento desc nulls last, d.subido_en desc
   limit least(greatest(coalesce(p_limite, 30), 1), 100) $$;

revoke execute on function fichar_documento, buscar_documentos from public, anon;
grant execute on function fichar_documento, buscar_documentos to authenticated;
