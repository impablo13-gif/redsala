-- RedSala · constructor del MODELO DE JUEGO: un MARCO NACIONAL común y el modelo de cada selección derivado de él (v0.2). Probado en local (PGlite); NO en Supabase real.
-- La plataforma da las herramientas; el CONTENIDO lo decide el cuerpo técnico / grupo de trabajo (no se trae ningún modelo impuesto).
-- Estructura: un modelo por selección y temporada, con VERSIONES (borrador → publicado → archivado), compuesto por elementos:
--   principio · subprincipio (cuelga de un principio) · sistema (3-1, 4-0, alternancias…) · rol (por puesto) · indicador (cómo se observa).
-- Cada elemento pertenece a un momento del juego y puede enlazar una opción del catálogo MDJ y las tareas que lo entrenan.
-- MARCO NACIONAL: modelo común a todas las selecciones (ámbito 'nacional', sin selección), que mantiene el grupo de trabajo de modelo de juego.
-- Cada elemento del marco indica desde qué ETAPA se introduce; cada selección DERIVA su modelo del marco (se copian los elementos que corresponden a su etapa,
-- con la complejidad rebajada por etapa) y lo adapta. La etapa de cada selección la asigna y valida administración (no viene en los apuntes).
-- Un modelo publicado NO se edita: se crea una versión nueva (copia) y se publica; la anterior queda archivada con su historial.
-- Sin datos de salud (texto_sensible) y sin nombres de jugadores en el modelo (se describen funciones, no personas).

create table modelo_juego (
  id uuid primary key default gen_random_uuid(),
  ambito text not null default 'seleccion' check (ambito in ('seleccion','nacional')),
  seleccion_id text references seleccion,                    -- null solo en el marco nacional
  temporada_id text not null references temporada,
  marco_id uuid references modelo_juego,                    -- marco nacional del que se derivó (trazabilidad)
  version int not null,
  titulo text not null check (length(trim(titulo)) between 3 and 120),
  identidad text check (length(identidad) <= 2000),          -- filosofía y señas de identidad
  estilo text check (length(estilo) <= 1500),                -- cómo queremos jugar, en una página
  nota_version text check (length(nota_version) <= 600),     -- qué cambia respecto a la versión anterior
  estado text not null default 'borrador' check (estado in ('borrador','publicado','archivado')),
  acta_ref text check (length(acta_ref) <= 120),             -- acta del grupo de trabajo, si procede
  autor_id uuid not null default auth.uid() references perfil,
  creado_en timestamptz not null default now(),
  publicado_por uuid references perfil, publicado_en timestamptz,
  check ((ambito = 'nacional') = (seleccion_id is null)),
  check (estado = 'borrador' or (publicado_por is not null and publicado_en is not null))
);
create unique index modelo_version on modelo_juego (coalesce(seleccion_id, '_nacional'), temporada_id, version);
create unique index modelo_un_borrador on modelo_juego (coalesce(seleccion_id, '_nacional'), temporada_id) where estado = 'borrador';
create unique index modelo_un_publicado on modelo_juego (coalesce(seleccion_id, '_nacional'), temporada_id) where estado = 'publicado';

create table modelo_elemento (
  id uuid primary key default gen_random_uuid(),
  modelo_id uuid not null references modelo_juego on delete cascade,
  tipo text not null check (tipo in ('principio','subprincipio','sistema','rol','indicador')),
  momento text not null default 'transversal' check (momento in ('of_posicional','of_transicion','df_posicional','df_transicion','abp_of','abp_df','portero_jugador','superioridad','inferioridad','transversal')),
  padre_id uuid references modelo_elemento on delete cascade,
  titulo text not null check (length(trim(titulo)) between 3 and 120),
  descripcion text check (length(descripcion) <= 800),
  puesto text check (puesto in ('portero','cierre','ala','pivot','universal')),                       -- solo para roles
  medida text check (length(medida) <= 400),                                                          -- solo para indicadores: cómo se observa o calcula
  fuente_dato text check (fuente_dato in ('estadistica_partido','observacion','video','otro')),     -- solo para indicadores
  opcion_id uuid references mdj_opcion,                                                               -- opción del catálogo en la que se apoya
  etapa_desde text check (etapa_desde in ('iniciacion','desarrollo','tecnificacion','perfeccionamiento')),                                                               -- marco: etapa desde la que se introduce (null = todas)
  origen_id uuid references modelo_elemento on delete set null,                                       -- elemento del marco del que se copió
  orden int not null default 0,
  creado_en timestamptz not null default now(),
  check ((tipo = 'rol') = (puesto is not null)),
  check ((tipo = 'indicador') = (medida is not null and fuente_dato is not null)),
  check ((tipo = 'subprincipio') = (padre_id is not null))
);
create index modelo_elemento_idx on modelo_elemento (modelo_id, momento, orden);

create table modelo_elemento_tarea (
  elemento_id uuid not null references modelo_elemento on delete cascade,
  tarea_id uuid not null references tarea on delete cascade,
  primary key (elemento_id, tarea_id)
);

-- ============ Reglas ============
create function modelo_reglas() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.version := coalesce((select max(version) from modelo_juego where seleccion_id is not distinct from new.seleccion_id and temporada_id = new.temporada_id), 0) + 1;
  else
    if old.estado = 'archivado' then raise exception 'un modelo archivado no se modifica'; end if;
    if old.estado = 'publicado' and (new.estado <> 'archivado' or (new.titulo, new.identidad, new.estilo, new.nota_version, new.version, new.seleccion_id, new.temporada_id, new.ambito, new.marco_id)
         is distinct from (old.titulo, old.identidad, old.estilo, old.nota_version, old.version, old.seleccion_id, old.temporada_id, old.ambito, old.marco_id)) then
      raise exception 'un modelo publicado no se edita: crea una versión nueva'; end if;
  end if;
  if texto_sensible(new.titulo) or texto_sensible(new.identidad) or texto_sensible(new.estilo) or texto_sensible(new.nota_version) then
    raise exception 'el texto parece contener datos de salud o similares: RedSala no los almacena. Reformúlalo sin ellos'; end if;
  return new;
end $$;
create trigger modelo_juego_reglas before insert or update on modelo_juego for each row execute function modelo_reglas();

create function modelo_no_borrar_publicado() returns trigger language plpgsql as $$
begin if old.estado <> 'borrador' then raise exception 'un modelo publicado o archivado no se borra (queda como historial)'; end if; return old; end $$;
create trigger modelo_juego_borrado before delete on modelo_juego for each row execute function modelo_no_borrar_publicado();

create function modelo_elemento_reglas() returns trigger language plpgsql security definer set search_path = public as $$
declare m record; p record; mid uuid;
begin
  mid := case when tg_op = 'DELETE' then old.modelo_id else new.modelo_id end;
  select estado into m from modelo_juego where id = mid;
  -- al borrar el modelo entero (borrador) el borrado en cascada llega aquí con el modelo ya inexistente: se permite
  if m is null and tg_op = 'DELETE' then return old; end if;
  if m.estado is distinct from 'borrador' then raise exception 'solo se edita el borrador; el modelo publicado se cambia creando una versión nueva'; end if;
  if tg_op = 'DELETE' then return old; end if;
  if tg_op = 'UPDATE' and new.modelo_id <> old.modelo_id then raise exception 'un elemento no cambia de modelo'; end if;
  if texto_sensible(new.titulo) or texto_sensible(new.descripcion) or texto_sensible(new.medida) then
    raise exception 'el texto parece contener datos de salud o similares: RedSala no los almacena. Reformúlalo sin ellos'; end if;
  if new.padre_id is not null then
    select * into p from modelo_elemento where id = new.padre_id;
    if p.id is null or p.modelo_id <> new.modelo_id or p.tipo <> 'principio' then raise exception 'un subprincipio debe colgar de un principio del mismo modelo'; end if;
    if new.padre_id = new.id then raise exception 'un elemento no puede colgar de sí mismo'; end if;
  end if;
  if new.opcion_id is not null and exists (select 1 from mdj_opcion o where o.id = new.opcion_id and o.estado = 'retirada') then
    raise exception 'esa opción del catálogo está retirada'; end if;
  return new;
end $$;
create trigger modelo_elemento_reglas before insert or update or delete on modelo_elemento for each row execute function modelo_elemento_reglas();

-- Los vínculos con tareas se pueden ajustar mientras el modelo no esté archivado (aplicar el modelo es trabajo continuo).
create function modelo_vinculo_reglas() returns trigger language plpgsql security definer set search_path = public as $$
declare e uuid; est text;
begin
  e := case when tg_op = 'DELETE' then old.elemento_id else new.elemento_id end;
  select m.estado into est from modelo_elemento x join modelo_juego m on m.id = x.modelo_id where x.id = e;
  if est is null and tg_op = 'DELETE' then return old; end if;
  if est = 'archivado' then raise exception 'un modelo archivado no se modifica'; end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
create trigger modelo_vinculo_reglas before insert or delete on modelo_elemento_tarea for each row execute function modelo_vinculo_reglas();

-- ============ Privilegios y RLS ============
alter table modelo_juego enable row level security; alter table modelo_elemento enable row level security; alter table modelo_elemento_tarea enable row level security;

-- Quién edita: el marco nacional, el grupo de trabajo del modelo de juego o administración; el modelo de una selección, quien tiene mdj:editar en ella.
create function puede_editar_modelo(p_sel text) returns boolean language sql stable security definer set search_path = public as
  $$ select case when p_sel is null then (es_grupo('mdj') or es_admin()) else en_seleccion(p_sel, 'mdj:editar') end $$;
-- Quién lo ve: el borrador, quien lo edita y la coordinación; publicado y archivado, el personal (de la selección o, si es el marco, de cualquier selección).
create function puede_ver_modelo(p_sel text, p_estado text) returns boolean language sql stable security definer set search_path = public as
  $$ select case when p_sel is null then (es_personal() and (p_estado <> 'borrador' or puede_editar_modelo(null) or ve_global()))
                 else (ve_seleccion(p_sel) and (p_estado <> 'borrador' or en_seleccion(p_sel, 'mdj:editar') or ve_global())) end $$;

create policy modelo_ver on modelo_juego for select using (puede_ver_modelo(seleccion_id, estado));
create policy modelo_alta on modelo_juego for insert with check (puede_editar_modelo(seleccion_id) and autor_id = auth.uid() and estado = 'borrador' and marco_id is null);
create policy modelo_edit on modelo_juego for update using (puede_editar_modelo(seleccion_id) and estado = 'borrador') with check (puede_editar_modelo(seleccion_id) and estado = 'borrador');
create policy modelo_baja on modelo_juego for delete using (puede_editar_modelo(seleccion_id) and estado = 'borrador');
revoke insert, update, delete on modelo_juego from authenticated, anon;
grant select on modelo_juego to authenticated;
grant insert (ambito, seleccion_id, temporada_id, titulo, identidad, estilo) on modelo_juego to authenticated;
grant update (titulo, identidad, estilo, nota_version) on modelo_juego to authenticated;
grant delete on modelo_juego to authenticated;

create policy elem_ver on modelo_elemento for select using (exists (select 1 from modelo_juego m where m.id = modelo_id));
create policy elem_alta on modelo_elemento for insert with check (exists (select 1 from modelo_juego m where m.id = modelo_id and puede_editar_modelo(m.seleccion_id)));
create policy elem_edit on modelo_elemento for update using (exists (select 1 from modelo_juego m where m.id = modelo_id and puede_editar_modelo(m.seleccion_id)))
  with check (exists (select 1 from modelo_juego m where m.id = modelo_id and puede_editar_modelo(m.seleccion_id)));
create policy elem_baja on modelo_elemento for delete using (exists (select 1 from modelo_juego m where m.id = modelo_id and puede_editar_modelo(m.seleccion_id)));
revoke insert, update, delete on modelo_elemento from authenticated, anon;
grant select, delete on modelo_elemento to authenticated;
grant insert (modelo_id, tipo, momento, padre_id, titulo, descripcion, puesto, medida, fuente_dato, opcion_id, etapa_desde, orden) on modelo_elemento to authenticated;
grant update (momento, titulo, descripcion, puesto, medida, fuente_dato, opcion_id, etapa_desde, orden, padre_id) on modelo_elemento to authenticated;

create policy elemtarea_ver on modelo_elemento_tarea for select using (exists (select 1 from modelo_elemento e where e.id = elemento_id));
create policy elemtarea_alta on modelo_elemento_tarea for insert with check (
  exists (select 1 from tarea t where t.id = tarea_id)
  and exists (select 1 from modelo_elemento e join modelo_juego m on m.id = e.modelo_id where e.id = elemento_id and m.ambito = 'seleccion' and puede_editar_modelo(m.seleccion_id)));
create policy elemtarea_baja on modelo_elemento_tarea for delete using (exists (select 1 from modelo_elemento e join modelo_juego m on m.id = e.modelo_id where e.id = elemento_id and puede_editar_modelo(m.seleccion_id)));
revoke all on modelo_elemento_tarea from authenticated, anon;
grant select, insert, delete on modelo_elemento_tarea to authenticated;

-- ============ Etapas y su asignación a cada selección ============
-- Las cuatro etapas (nombres de los apuntes RFEF Nacional B) se ordenan con etapa_orden; la fila de la tabla `etapa` se crea al asignarla por primera vez.
-- La orientación pedagógica de cada etapa NO se inventa. La correspondencia con las categorías la fija y valida administración.
create function etapa_orden(p_etapa text) returns int language sql immutable as
  $$ select case p_etapa when 'iniciacion' then 1 when 'desarrollo' then 2 when 'tecnificacion' then 3 when 'perfeccionamiento' then 4 end $$;
create function admin_asignar_etapa(p_sel text, p_etapa text, p_nota text default null) returns void language plpgsql security definer set search_path = public as $$
begin
  if not es_admin() then raise exception 'solo administración asigna la etapa de una selección'; end if;
  if not exists (select 1 from seleccion where id = p_sel) or etapa_orden(p_etapa) is null then raise exception 'selección o etapa inexistente'; end if;
  insert into etapa (id, orden, nombre, fuente) values (p_etapa, etapa_orden(p_etapa), initcap(replace(p_etapa, 'tecnificacion', 'tecnificación')), 'Estructura de etapas de los apuntes RFEF Nacional B') on conflict (id) do nothing;
  delete from seleccion_etapa where seleccion_id = p_sel;                         -- una etapa por selección (la más exigente que trabaje)
  insert into seleccion_etapa (seleccion_id, etapa_id, validado, nota) values (p_sel, p_etapa, true, nullif(trim(p_nota), ''));
  insert into auditoria (usuario_id, accion, tabla, registro, detalle) values (auth.uid(), 'ASIGNAR_ETAPA', 'seleccion_etapa', p_sel, jsonb_build_object('etapa', p_etapa));
end $$;
create function admin_quitar_etapa(p_sel text) returns void language plpgsql security definer set search_path = public as $$
begin
  if not es_admin() then raise exception 'solo administración'; end if;
  delete from seleccion_etapa where seleccion_id = p_sel;
  insert into auditoria (usuario_id, accion, tabla, registro, detalle) values (auth.uid(), 'QUITAR_ETAPA', 'seleccion_etapa', p_sel, '{}');
end $$;

-- ============ Funciones ============
-- Publicar el borrador: exige identidad y al menos un principio; archiva el publicado anterior. Todo queda en la auditoría.
create function publicar_modelo(mid uuid, p_nota text default null, p_acta text default null) returns void language plpgsql security definer set search_path = public as $$
declare m record;
begin
  select * into m from modelo_juego where id = mid;
  if m.id is null or not puede_editar_modelo(m.seleccion_id) then raise exception 'no puedes publicar este modelo'; end if;
  if m.estado <> 'borrador' then raise exception 'solo se publica un borrador'; end if;
  if coalesce(trim(m.identidad), '') = '' then raise exception 'escribe la identidad del modelo antes de publicarlo'; end if;
  if not exists (select 1 from modelo_elemento where modelo_id = mid and tipo = 'principio') then raise exception 'añade al menos un principio antes de publicarlo'; end if;
  if texto_sensible(p_nota) then raise exception 'el texto parece contener datos de salud o similares: RedSala no los almacena. Reformúlalo sin ellos'; end if;
  update modelo_juego set estado = 'archivado' where seleccion_id is not distinct from m.seleccion_id and temporada_id = m.temporada_id and estado = 'publicado';
  update modelo_juego set estado = 'publicado', publicado_por = auth.uid(), publicado_en = now(), nota_version = coalesce(nullif(trim(p_nota), ''), nota_version), acta_ref = nullif(trim(p_acta), '') where id = mid;
  insert into auditoria (usuario_id, accion, tabla, registro, detalle) values (auth.uid(), 'PUBLICAR', 'modelo_juego', mid::text, jsonb_build_object('version', m.version, 'ambito', m.ambito, 'seleccion', m.seleccion_id));
end $$;

-- Nueva versión: copia el modelo indicado (publicado o archivado) como borrador, con sus elementos, jerarquía y vínculos.
create function nueva_version_modelo(mid uuid) returns uuid language plpgsql security definer set search_path = public as $$
declare m record; nuevo uuid; e record; mapa jsonb := '{}'; nid uuid;
begin
  select * into m from modelo_juego where id = mid;
  if m.id is null or not puede_editar_modelo(m.seleccion_id) then raise exception 'no puedes crear una versión de este modelo'; end if;
  if m.estado = 'borrador' then raise exception 'ese modelo ya es un borrador'; end if;
  if exists (select 1 from modelo_juego where seleccion_id is not distinct from m.seleccion_id and temporada_id = m.temporada_id and estado = 'borrador') then
    raise exception 'ya hay un borrador de esta selección: termínalo o bórralo antes'; end if;
  insert into modelo_juego (ambito, seleccion_id, temporada_id, marco_id, titulo, identidad, estilo, autor_id) values (m.ambito, m.seleccion_id, m.temporada_id, m.marco_id, m.titulo, m.identidad, m.estilo, auth.uid()) returning id into nuevo;
  for e in select * from modelo_elemento where modelo_id = mid order by (tipo = 'subprincipio'), orden, creado_en loop
    insert into modelo_elemento (modelo_id, tipo, momento, padre_id, titulo, descripcion, puesto, medida, fuente_dato, opcion_id, etapa_desde, origen_id, orden)
      values (nuevo, e.tipo, e.momento, case when e.padre_id is null then null else (mapa ->> e.padre_id::text)::uuid end, e.titulo, e.descripcion, e.puesto, e.medida, e.fuente_dato, e.opcion_id, e.etapa_desde, e.origen_id, e.orden) returning id into nid;
    mapa := mapa || jsonb_build_object(e.id::text, nid);
    insert into modelo_elemento_tarea (elemento_id, tarea_id) select nid, t.tarea_id from modelo_elemento_tarea t where t.elemento_id = e.id;
  end loop;
  insert into auditoria (usuario_id, accion, tabla, registro, detalle) values (auth.uid(), 'NUEVA_VERSION', 'modelo_juego', nuevo::text, jsonb_build_object('desde', mid));
  return nuevo;
end $$;

-- Derivar el modelo de una selección del MARCO NACIONAL publicado: copia lo que corresponde a su etapa (los elementos de etapas posteriores se omiten)
-- y lo deja como borrador para que el cuerpo técnico lo adapte. Devuelve cuántos elementos se copiaron y cuántos se omitieron.
create function derivar_modelo_desde_marco(p_sel text, p_temporada text) returns jsonb language plpgsql security definer set search_path = public as $$
declare marco record; ord int; nuevo uuid; e record; mapa jsonb := '{}'; nid uuid; copiados int := 0; omitidos int := 0;
begin
  if not en_seleccion(p_sel, 'mdj:editar') then raise exception 'no puedes crear el modelo de esta selección'; end if;
  select * into marco from modelo_juego where ambito = 'nacional' and temporada_id = p_temporada and estado = 'publicado';
  if marco.id is null then raise exception 'todavía no hay un marco nacional publicado para esta temporada'; end if;
  select max(etapa_orden(se.etapa_id)) into ord from seleccion_etapa se where se.seleccion_id = p_sel and se.validado;
  if ord is null then raise exception 'administración debe asignar la etapa de esta selección antes de derivar el modelo'; end if;
  if exists (select 1 from modelo_juego where seleccion_id = p_sel and temporada_id = p_temporada and estado = 'borrador') then raise exception 'ya hay un borrador de esta selección: termínalo o bórralo antes'; end if;
  insert into modelo_juego (ambito, seleccion_id, temporada_id, marco_id, titulo, identidad, estilo, autor_id) values ('seleccion', p_sel, p_temporada, marco.id, marco.titulo, marco.identidad, marco.estilo, auth.uid()) returning id into nuevo;
  for e in select x.* from modelo_elemento x where x.modelo_id = marco.id order by (x.tipo = 'subprincipio'), x.orden, x.creado_en loop
    if e.etapa_desde is not null and etapa_orden(e.etapa_desde) > ord then omitidos := omitidos + 1; continue; end if;
    if e.padre_id is not null and not (mapa ? e.padre_id::text) then omitidos := omitidos + 1; continue; end if;
    insert into modelo_elemento (modelo_id, tipo, momento, padre_id, titulo, descripcion, puesto, medida, fuente_dato, opcion_id, etapa_desde, origen_id, orden)
      values (nuevo, e.tipo, e.momento, case when e.padre_id is null then null else (mapa ->> e.padre_id::text)::uuid end, e.titulo, e.descripcion, e.puesto, e.medida, e.fuente_dato, e.opcion_id, e.etapa_desde, e.id, e.orden) returning id into nid;
    mapa := mapa || jsonb_build_object(e.id::text, nid); copiados := copiados + 1;
  end loop;
  insert into auditoria (usuario_id, accion, tabla, registro, detalle) values (auth.uid(), 'DERIVAR_DEL_MARCO', 'modelo_juego', nuevo::text, jsonb_build_object('marco', marco.id, 'copiados', copiados, 'omitidos', omitidos));
  return jsonb_build_object('id', nuevo, 'copiados', copiados, 'omitidos', omitidos);
end $$;

-- Cobertura: para cada elemento, cuántas tareas lo trabajan y en cuántas sesiones de la selección aparecen esas tareas.
-- SECURITY INVOKER: cuenta solo las tareas y sesiones que el usuario puede ver.
create function cobertura_modelo(mid uuid) returns table (elemento_id uuid, tareas int, sesiones int) language sql stable security invoker set search_path = public as $$
  select e.id, count(distinct et.tarea_id)::int, count(distinct s.id)::int
  from modelo_elemento e
  join modelo_juego m on m.id = e.modelo_id
  left join modelo_elemento_tarea et on et.elemento_id = e.id
  left join sesion_tarea st on st.tarea_id = et.tarea_id
  left join sesion s on s.id = st.sesion_id and s.seleccion_id = m.seleccion_id
  where e.modelo_id = mid group by e.id $$;

revoke execute on function etapa_orden from public, anon;
grant execute on function etapa_orden to authenticated;
revoke execute on function publicar_modelo, nueva_version_modelo, derivar_modelo_desde_marco, cobertura_modelo, puede_editar_modelo, puede_ver_modelo, admin_asignar_etapa, admin_quitar_etapa from public, anon;
grant execute on function publicar_modelo, nueva_version_modelo, derivar_modelo_desde_marco, cobertura_modelo, puede_editar_modelo, puede_ver_modelo, admin_asignar_etapa, admin_quitar_etapa to authenticated;
