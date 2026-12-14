-- RedSala · roles técnicos, personal común, catálogo del Modelo de Juego (MDJ) y plan de partido · v0.11
-- Probado en local (PGlite); NO en Supabase real. Las ramas (masculina/femenina) están en la migración 01 (`seleccion.rama`, `perfil.ramas`).

-- ============ Roles técnicos ============
-- Cuerpo técnico: seleccionador y ayudante. Preparador físico: no hay uno por selección; se asigna uno COMÚN a todas (abajo).
-- `analista` y `colaborador` se mantienen como roles sin permisos propios (se les dan permisos sueltos en `miembro.permisos`).
alter table miembro add constraint rol_tecnico_valido check (rol_tecnico in ('seleccionador','ayudante','preparador_fisico','analista','colaborador'));

-- Personal común: se da de alta en TODAS las selecciones (también en las que se creen después).
create function admin_asignar_comun(uid uuid, p_rol text default 'preparador_fisico') returns void language plpgsql security definer set search_path = public as $$
begin
  if not es_admin() then raise exception 'solo administración'; end if;
  if p_rol <> 'preparador_fisico' then raise exception 'rol común no válido'; end if;
  if not exists (select 1 from perfil where id = uid) then raise exception 'usuario inexistente'; end if;
  update perfil set rol_comun = p_rol where id = uid;
  insert into miembro (usuario_id, seleccion_id, rol_tecnico, permisos) select uid, s.id, p_rol, '{}' from seleccion s on conflict do nothing;
  insert into auditoria (usuario_id, accion, tabla, registro, detalle) values (auth.uid(), 'ASIGNAR_COMUN', 'perfil', uid::text, jsonb_build_object('rol', p_rol));
end $$;
create function admin_quitar_comun(uid uuid) returns void language plpgsql security definer set search_path = public as $$
declare r text;
begin
  if not es_admin() then raise exception 'solo administración'; end if;
  select rol_comun into r from perfil where id = uid;
  if r is null then return; end if;
  delete from miembro where usuario_id = uid and rol_tecnico = r;
  update perfil set rol_comun = null where id = uid;
  insert into auditoria (usuario_id, accion, tabla, registro, detalle) values (auth.uid(), 'QUITAR_COMUN', 'perfil', uid::text, jsonb_build_object('rol', r));
end $$;
create function seleccion_nueva_personal_comun() returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into miembro (usuario_id, seleccion_id, rol_tecnico, permisos) select p.id, new.id, p.rol_comun, '{}' from perfil p where p.rol_comun is not null on conflict do nothing;
  return new;
end $$;
create trigger seleccion_comun after insert on seleccion for each row execute function seleccion_nueva_personal_comun();

-- ============ Catálogo de opciones del Modelo de Juego y decisiones de cada selección ============
-- La plataforma ofrece un catálogo de POSIBILIDADES (semilla `12_semilla_catalogo_mdj.sql`, con fuente y «pendiente de validación»).
-- Los grupos de trabajo pueden crear opciones propias y cada selección registra qué adopta, estudia o descarta.
create table mdj_opcion (
  id uuid primary key default gen_random_uuid(),
  codigo text not null unique default ('GRP.' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8))),
  categoria text not null check (categoria in ('proceso','momento','individual','grupal2_of','grupal3_of','grupal2_df','grupal3_df','sistema','defensa','transicion','especial','referencia')),
  grupo text check (length(grupo) <= 80),
  titulo text not null check (length(trim(titulo)) between 3 and 120),
  descripcion text check (length(descripcion) <= 600),
  fuente text not null check (length(trim(fuente)) between 3 and 300),
  origen text not null default 'grupo' check (origen in ('catalogo','grupo')),
  estado text not null default 'pendiente_validacion' check (estado in ('pendiente_validacion','validada','retirada')),
  autor_id uuid references perfil default auth.uid(), creado_en timestamptz not null default now(),
  validada_por uuid references perfil, validada_en timestamptz, acta_ref text check (length(acta_ref) <= 120),
  check (estado = 'pendiente_validacion' or (validada_por is not null and validada_en is not null and coalesce(trim(acta_ref), '') <> ''))
);
create table mdj_seleccion (
  id uuid primary key default gen_random_uuid(),
  seleccion_id text not null references seleccion, temporada_id text not null references temporada,
  opcion_id uuid not null references mdj_opcion,
  decision text not null check (decision in ('adoptada','en_estudio','descartada')),
  nota text check (length(nota) <= 600),                               -- cómo se concreta en esta selección
  decidido_por uuid references perfil default auth.uid(), decidido_en timestamptz not null default now(),
  unique (seleccion_id, temporada_id, opcion_id)
);

-- ============ Plan de partido ============
-- Plantilla de secciones propuesta por el desarrollador; el cuerpo técnico la adapta. Sin nombres de jugadores: los quintetos
-- se describen por funciones (p. ej. «portero + cierre + 2 alas + pívot»). Las jugadas de ABP elegidas deben estar APROBADAS.
create table plan_partido (
  id uuid primary key default gen_random_uuid(),
  partido_id uuid not null unique references partido on delete cascade,
  seleccion_id text not null references seleccion,
  secciones jsonb not null default '{}' check (jsonb_typeof(secciones) = 'object' and length(secciones::text) <= 30000),
  opciones_mdj uuid[] not null default '{}', abp_ids uuid[] not null default '{}',
  estado text not null default 'borrador' check (estado in ('borrador','cerrado')),
  autor_id uuid not null references perfil default auth.uid(), creado_en timestamptz not null default now(), cerrado_en timestamptz
);
create function plan_claves() returns text[] language sql immutable as
  $$ select array['contexto','rival','objetivos','ataque','defensa','transiciones','abp','situaciones_especiales','quintetos','tiempos_y_faltas','ajustes','mensajes','post'] $$;

-- ============ Reglas de contenido ============
create function mdj_opcion_reglas() returns trigger language plpgsql as $$
begin
  if texto_sensible(new.titulo) or texto_sensible(new.descripcion) or texto_sensible(new.grupo) then
    raise exception 'el texto parece contener datos de salud o similares: RedSala no los almacena. Reformúlalo sin ellos'; end if;
  if tg_op = 'UPDATE' and old.origen = 'catalogo' and (new.categoria, new.grupo, new.titulo, new.descripcion, new.fuente, new.codigo)
       is distinct from (old.categoria, old.grupo, old.titulo, old.descripcion, old.fuente, old.codigo) then
    raise exception 'las opciones del catálogo no se editan: crea una opción propia del grupo'; end if;
  if tg_op = 'UPDATE' and old.estado <> 'pendiente_validacion' and (new.categoria, new.grupo, new.titulo, new.descripcion, new.fuente)
       is distinct from (old.categoria, old.grupo, old.titulo, old.descripcion, old.fuente) then
    raise exception 'una opción ya validada no se edita: crea una nueva'; end if;
  return new;
end $$;
create trigger mdj_opcion_texto before insert or update on mdj_opcion for each row execute function mdj_opcion_reglas();
create function mdj_seleccion_reglas() returns trigger language plpgsql as $$
begin
  if texto_sensible(new.nota) then raise exception 'el texto parece contener datos de salud o similares: RedSala no los almacena. Reformúlalo sin ellos'; end if;
  return new;
end $$;
create trigger mdj_seleccion_texto before insert or update on mdj_seleccion for each row execute function mdj_seleccion_reglas();

create function plan_reglas() returns trigger language plpgsql security definer set search_path = public as $$
declare k text; v jsonb; mal uuid;
begin
  if tg_op = 'UPDATE' and old.estado = 'cerrado' then raise exception 'un plan de partido cerrado no se modifica'; end if;
  if not exists (select 1 from partido p where p.id = new.partido_id and p.seleccion_id = new.seleccion_id) then raise exception 'el partido no pertenece a esa selección'; end if;
  for k, v in select * from jsonb_each(new.secciones) loop
    if k <> all (plan_claves()) then raise exception 'sección no válida: % (válidas: %)', k, array_to_string(plan_claves(), ', '); end if;
    if jsonb_typeof(v) <> 'string' or length(v #>> '{}') > 1500 then raise exception 'la sección % debe ser un texto de hasta 1500 caracteres', k; end if;
  end loop;
  if texto_sensible(new.secciones::text) then raise exception 'el texto parece contener datos de salud o similares: RedSala no los almacena. Reformúlalo sin ellos'; end if;
  select x into mal from unnest(new.opciones_mdj) x where not exists (select 1 from mdj_opcion o where o.id = x) limit 1;
  if mal is not null then raise exception 'opción de modelo de juego inexistente'; end if;
  select x into mal from unnest(new.abp_ids) x where not exists (select 1 from abp_jugada a where a.id = x and a.estado = 'aprobada') limit 1;
  if mal is not null then raise exception 'solo se pueden elegir jugadas de ABP aprobadas'; end if;
  return new;
end $$;
create trigger plan_partido_reglas before insert or update on plan_partido for each row execute function plan_reglas();
create function plan_no_borrar_cerrado() returns trigger language plpgsql as $$
begin if old.estado = 'cerrado' then raise exception 'un plan de partido cerrado no se borra'; end if; return old; end $$;
create trigger plan_partido_borrado before delete on plan_partido for each row execute function plan_no_borrar_cerrado();

-- ============ Privilegios y RLS ============
alter table mdj_opcion enable row level security; alter table mdj_seleccion enable row level security; alter table plan_partido enable row level security;
create policy mdj_op_ver on mdj_opcion for select using (es_personal());
create policy mdj_op_alta on mdj_opcion for insert with check (personal_con('mdj:editar') and autor_id = auth.uid() and origen = 'grupo' and estado = 'pendiente_validacion');
create policy mdj_op_edit on mdj_opcion for update using (autor_id = auth.uid() and origen = 'grupo' and estado = 'pendiente_validacion') with check (autor_id = auth.uid() and origen = 'grupo' and estado = 'pendiente_validacion');
revoke insert, update, delete on mdj_opcion from authenticated;
grant insert (categoria, grupo, titulo, descripcion, fuente) on mdj_opcion to authenticated;
grant update (grupo, titulo, descripcion, fuente) on mdj_opcion to authenticated;

create policy mdj_sel_ver on mdj_seleccion for select using (ve_seleccion(seleccion_id));
create policy mdj_sel_edit on mdj_seleccion for all using (en_seleccion(seleccion_id, 'mdj:editar'))
  with check (en_seleccion(seleccion_id, 'mdj:editar') and decidido_por = auth.uid());

create policy plan_ver on plan_partido for select using (ve_seleccion(seleccion_id));
create policy plan_alta on plan_partido for insert with check (en_seleccion(seleccion_id, 'partidos:editar') and autor_id = auth.uid() and estado = 'borrador');
create policy plan_edit on plan_partido for update using (autor_id = auth.uid() and estado = 'borrador') with check (autor_id = auth.uid() and estado = 'borrador');
create policy plan_borra on plan_partido for delete using (autor_id = auth.uid() and estado = 'borrador');
revoke insert, update on plan_partido from authenticated;
grant insert (partido_id, seleccion_id, secciones, opciones_mdj, abp_ids) on plan_partido to authenticated;
grant update (secciones, opciones_mdj, abp_ids) on plan_partido to authenticated;

-- ============ Funciones ============
-- Validación de una opción del catálogo o del grupo: coordinación o administración, con la referencia al acta.
create function validar_mdj(oid uuid, p_estado text, p_acta_ref text) returns void language plpgsql security definer set search_path = public as $$
begin
  if not es_grupo('mdj') then raise exception 'la validación la registra el grupo de trabajo del modelo de juego'; end if;
  if p_estado not in ('validada','retirada') then raise exception 'estado no válido: validada o retirada'; end if;
  if coalesce(trim(p_acta_ref), '') = '' then raise exception 'indica la referencia al acta del grupo de trabajo'; end if;
  update mdj_opcion set estado = p_estado, validada_por = auth.uid(), validada_en = now(), acta_ref = p_acta_ref where id = oid;
  if not found then raise exception 'opción inexistente'; end if;
  insert into auditoria (usuario_id, accion, tabla, registro, detalle) values (auth.uid(), 'VALIDAR', 'mdj_opcion', oid::text, jsonb_build_object('estado', p_estado, 'acta', p_acta_ref));
end $$;
create function cerrar_plan_partido(pid uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  if not acceso_datos_menores() or not exists (select 1 from plan_partido where id = pid and autor_id = auth.uid() and estado = 'borrador') then
    raise exception 'solo el autor puede cerrar un plan en borrador'; end if;
  update plan_partido set estado = 'cerrado', cerrado_en = now() where id = pid;
  insert into auditoria (usuario_id, accion, tabla, registro, detalle) values (auth.uid(), 'CERRAR', 'plan_partido', pid::text, '{}');
end $$;

revoke execute on function admin_asignar_comun, admin_quitar_comun, validar_mdj, cerrar_plan_partido, plan_claves from public, anon;
grant execute on function admin_asignar_comun, admin_quitar_comun, validar_mdj, cerrar_plan_partido, plan_claves to authenticated;
