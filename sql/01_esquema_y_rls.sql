-- Plataforma Selecciones Gallegas FS · esquema núcleo (PostgreSQL / Supabase) · v0.2
-- Estado: probado en local (PGlite) con db-tests/. NO ejecutado aún en Supabase.
-- Principios: un jugador = un id; historial append-only; permisos en la capa de datos (RLS) en TODAS las tablas.
-- (gen_random_uuid() es nativo desde PostgreSQL 13: no hace falta pgcrypto)

-- ============ Catálogos ============
create table temporada (id text primary key, nombre text not null, actual boolean default false);  -- '2026-27'
create table seleccion (
  id text primary key,                       -- 'u15'..'u21'
  nombre text not null, orden int not null,
  rama text not null default 'masculina' check (rama in ('masculina','femenina'))   -- el id es libre (p. ej. 'u18', 'u18f'); la rama separa los permisos
);
create table seleccion_temporada (
  seleccion_id text references seleccion, temporada_id text references temporada,
  estado_competicion text not null default 'pendiente'
     check (estado_competicion in ('sin_campeonato','pendiente','confirmado')),
  fuente_estado text,                         -- obligatoria si no es 'pendiente'
  primary key (seleccion_id, temporada_id),
  check (estado_competicion = 'pendiente' or fuente_estado is not null)
);

-- ============ Usuarios y roles ============
create table perfil (
  id uuid primary key references auth.users on delete cascade,
  nombre text not null, cargo text, activo boolean not null default true,
  es_admin boolean not null default false, ve_global boolean not null default false,  -- coordinación
  ramas text[] not null default '{masculina,femenina}' check (ramas <@ array['masculina','femenina'] and cardinality(ramas) >= 1),   -- ramas que ve la coordinación
  rol_comun text check (rol_comun in ('preparador_fisico'))   -- personal común a todas las selecciones
);
create table miembro (                         -- cuerpo técnico por selección
  usuario_id uuid references perfil, seleccion_id text references seleccion,
  rol_tecnico text not null,                   -- seleccionador|ayudante|preparador_fisico|analista|colaborador (comprobado en la migración 11)
  permisos text[] not null default '{}',       -- ej. {'jugadores:editar','evaluar','convocar','sesiones:editar','calendario:editar'}
  primary key (usuario_id, seleccion_id)
);

-- ============ Funciones de permiso (única fuente de verdad) ============
create function activo() returns boolean language sql stable security definer set search_path = public as
  $$ select coalesce((select activo from perfil where id = auth.uid()), false) $$;
create function es_admin() returns boolean language sql stable security definer set search_path = public as
  $$ select coalesce((select es_admin and activo from perfil where id = auth.uid()), false) $$;
create function ve_global() returns boolean language sql stable security definer set search_path = public as
  $$ select coalesce((select (ve_global or es_admin) and activo from perfil where id = auth.uid()), false) $$;
-- perm = null: basta ser miembro activo. El seleccionador principal tiene todos los permisos de su selección.
create function en_seleccion(sel text, perm text default null) returns boolean language sql stable security definer set search_path = public as
  $$ select exists (select 1 from miembro m join perfil p on p.id = m.usuario_id
       where m.usuario_id = auth.uid() and m.seleccion_id = sel and p.activo
         and (perm is null or perm = any(m.permisos) or m.rol_tecnico = 'seleccionador')) $$;

-- Ver una selección: su personal, o la coordinación global limitada a las ramas que tenga asignadas (administración, todas).
create function ve_seleccion(sel text) returns boolean language sql stable security definer set search_path = public as
  $$ select en_seleccion(sel) or (ve_global() and (es_admin() or exists (
       select 1 from seleccion s join perfil p on p.id = auth.uid() where s.id = sel and s.rama = any(p.ramas)))) $$;

-- ============ Visibilidad genérica ============
create type visibilidad as enum ('privado','usuarios','seleccion','selecciones','todas','plataforma');

-- ============ Jugadores (identidad única) ============
create table jugador (
  id uuid primary key default gen_random_uuid(),
  nombre text not null, apellidos text not null,
  nacimiento date not null,                    -- el mes se usa para detectar sesgo de edad relativa
  club_actual text, localidad text,
  porta boolean not null default false,
  demarcacion_principal text, demarcaciones_sec text[], perfil_juego text, pierna text,
  doble_practica_futbol boolean,               -- hipótesis metodológica, dato opcional
  creado_por uuid references perfil default auth.uid(), creado_en timestamptz default now()
);
create table pertenencia (                     -- historial federativo: NO se edita; solo se cierra (hasta) y se abre otra fila
  id uuid primary key default gen_random_uuid(),
  jugador_id uuid not null references jugador, seleccion_id text not null references seleccion,
  temporada_id text not null references temporada,
  estado text not null check (estado in ('observado','seguimiento','convocable','baja')),
  desde date not null default current_date, hasta date,
  registrado_por uuid references perfil default auth.uid()
);
-- Decisión (02-11-2026): la plataforma NO almacena datos de salud ni lesiones. El riesgo jurídico supera su valor deportivo.
-- Disponibilidad = solo el estado de la convocatoria (no_disponible), sin motivo médico.

-- Visibilidad de un jugador: security definer para evitar recursión de RLS entre jugador y pertenencia.
-- Ve al jugador quien lo creó (para poder darlo de alta y asignarlo), la coordinación global, o un miembro
-- de cualquier selección a la que el jugador haya pertenecido (antecedentes, también tras cambiar de categoría).
create function puede_ver_jugador(jid uuid) returns boolean language sql stable security definer set search_path = public as
  $$ select activo() and (
       ve_global()
       or exists (select 1 from jugador j where j.id = jid and j.creado_por = auth.uid())
       or exists (select 1 from pertenencia p where p.jugador_id = jid and en_seleccion(p.seleccion_id))) $$;
-- Editar datos básicos: solo con pertenencia vigente (hasta is null) en una selección con permiso.
create function puede_editar_jugador(jid uuid) returns boolean language sql stable security definer set search_path = public as
  $$ select activo() and (es_admin()
       or exists (select 1 from jugador j where j.id = jid and j.creado_por = auth.uid())
       or exists (select 1 from pertenencia p where p.jugador_id = jid and p.hasta is null and en_seleccion(p.seleccion_id,'jugadores:editar'))) $$;

-- ============ Evaluación (append-only) ============
create table evaluacion (
  id uuid primary key default gen_random_uuid(),
  jugador_id uuid not null references jugador, seleccion_id text not null references seleccion,
  temporada_id text not null references temporada,
  evaluador_id uuid not null references perfil default auth.uid(),
  fecha date not null default current_date,
  contexto text not null check (contexto in ('tarea','juego_reducido','partido','otro')),
  dimension text not null,                     -- ref. a contenido_metodologico.codigo
  nivel smallint check (nivel between 0 and 4),  -- escala de dominio de 04_Curriculo
  observacion text, evidencia_url text, aspectos_mejora text, proximo_objetivo text,
  corrige_a uuid references evaluacion,        -- correcciones = nueva fila, no UPDATE
  visibilidad visibilidad not null default 'seleccion',
  compartida_con text[] default '{}',          -- selecciones (visibilidad 'selecciones')
  compartida_usuarios uuid[] default '{}'      -- usuarios concretos (visibilidad 'usuarios')
);

-- ============ Metodología ============
create table contenido_metodologico (
  id uuid primary key default gen_random_uuid(), codigo text unique not null,
  padre_id uuid references contenido_metodologico,
  nivel text not null check (nivel in ('modelo','principio','subprincipio','comportamiento','concepto')),
  titulo text not null, descripcion text,
  estado text not null default 'propuesta' check (estado in ('comun','adaptacion','propuesta','pendiente_validacion')),
  autor_id uuid references perfil default auth.uid(), referencia text
);
create table progresion (                      -- qué se espera por categoría
  contenido_id uuid references contenido_metodologico, seleccion_id text references seleccion,
  situacion text check (situacion in ('introducir','trabajar','consolidar','evaluar')),
  nivel_esperado smallint check (nivel_esperado between 0 and 4),
  primary key (contenido_id, seleccion_id)
);

-- ============ Operativa ============
create table evento (
  id uuid primary key default gen_random_uuid(),
  seleccion_id text references seleccion,      -- null = evento federativo
  tipo text not null check (tipo in ('concentracion','entrenamiento','partido','campeonato','viaje','reunion','entrega','otro')),
  titulo text not null, inicio timestamptz not null, fin timestamptz, lugar text,
  confirmado boolean not null default false,   -- la cuenta atrás solo se muestra si true y tipo = campeonato
  recurrencia text, creado_por uuid references perfil default auth.uid()
);
create table convocatoria (
  id uuid primary key default gen_random_uuid(), evento_id uuid references evento,
  seleccion_id text not null references seleccion, version int not null default 1, notas text,
  creado_por uuid references perfil default auth.uid()
);
create table convocado (
  convocatoria_id uuid references convocatoria, jugador_id uuid references jugador,
  estado text not null default 'convocado' check (estado in ('convocado','confirmado','no_disponible','ausente','presente','reserva')),
  justificacion text, primary key (convocatoria_id, jugador_id)
);
create table sesion (
  id uuid primary key default gen_random_uuid(), evento_id uuid references evento,
  seleccion_id text not null references seleccion, objetivo_principal text, duracion_min int,
  plan jsonb default '[]', registro_posterior jsonb,        -- qué se hizo / logrado / a retomar
  visibilidad visibilidad not null default 'seleccion', autor_id uuid references perfil default auth.uid()
);
create table sesion_contenido (sesion_id uuid references sesion, contenido_id uuid references contenido_metodologico, primary key (sesion_id, contenido_id));

create table auditoria (
  id bigserial primary key, usuario_id uuid, accion text not null, tabla text, registro text,
  detalle jsonb, en timestamptz default now()
);

-- Registro de acciones administrativas (se escribe solo desde este trigger, que se ejecuta como propietario).
create function auditar() returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into auditoria (usuario_id, accion, tabla, registro, detalle)
  values (auth.uid(), tg_op, tg_table_name,
          coalesce((to_jsonb(new)->>'id'), (to_jsonb(new)->>'usuario_id'), (to_jsonb(old)->>'id'), (to_jsonb(old)->>'usuario_id')),
          jsonb_build_object('antes', to_jsonb(old), 'despues', to_jsonb(new)));
  return coalesce(new, old);
end $$;
create trigger aud_perfil  after insert or update or delete on perfil  for each row execute function auditar();
create trigger aud_miembro after insert or update or delete on miembro for each row execute function auditar();

-- ============ Privilegios de columna (además de RLS) ============
revoke all on auditoria from authenticated;                      -- solo lectura vía política admin; escritura solo por trigger
grant select on auditoria to authenticated;
revoke update on perfil from authenticated;
grant update (nombre, cargo) on perfil to authenticated;          -- es_admin/ve_global/activo solo cambian vía admin_actualizar_perfil()
revoke update on pertenencia from authenticated;
grant update (hasta) on pertenencia to authenticated;             -- el historial solo se cierra
revoke update, delete on evaluacion from authenticated;           -- append-only a nivel de privilegios y de políticas
revoke delete on perfil, jugador, pertenencia from authenticated;

-- Administración de perfiles: única vía para cambiar privilegios.
create function admin_actualizar_perfil(uid uuid, p_es_admin boolean, p_ve_global boolean, p_activo boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not es_admin() then raise exception 'solo administración'; end if;
  update perfil set es_admin = p_es_admin, ve_global = p_ve_global, activo = p_activo where id = uid;
end $$;
revoke execute on function admin_actualizar_perfil from public, anon;
grant execute on function admin_actualizar_perfil to authenticated;

-- ============ RLS en TODAS las tablas ============
alter table temporada enable row level security;           alter table seleccion enable row level security;
alter table seleccion_temporada enable row level security; alter table perfil enable row level security;
alter table miembro enable row level security;             alter table jugador enable row level security;
alter table pertenencia enable row level security;
alter table evaluacion enable row level security;          alter table contenido_metodologico enable row level security;
alter table progresion enable row level security;          alter table evento enable row level security;
alter table convocatoria enable row level security;        alter table convocado enable row level security;
alter table sesion enable row level security;              alter table sesion_contenido enable row level security;
alter table auditoria enable row level security;

-- Catálogos: lectura para usuarios activos; escritura solo administración.
create policy temporada_ver on temporada for select using (activo());
create policy temporada_adm on temporada for all using (es_admin()) with check (es_admin());
create policy seleccion_ver on seleccion for select using (activo());
create policy seleccion_adm on seleccion for all using (es_admin()) with check (es_admin());
create policy selt_ver on seleccion_temporada for select using (activo());
create policy selt_adm on seleccion_temporada for all using (es_admin()) with check (es_admin());

-- Perfiles y miembros: cada cual ve lo suyo y a sus compañeros de selección; global y admin ven todo.
create policy perfil_ver on perfil for select using (
  id = auth.uid() or ve_global()
  or exists (select 1 from miembro m where m.usuario_id = perfil.id and en_seleccion(m.seleccion_id)));
create policy perfil_propio on perfil for update using (id = auth.uid()) with check (id = auth.uid());   -- solo nombre/cargo (privilegio de columna)
create policy perfil_alta on perfil for insert with check (es_admin());
create policy miembro_ver on miembro for select using (usuario_id = auth.uid() or ve_seleccion(seleccion_id));
create policy miembro_adm on miembro for all using (es_admin()) with check (es_admin());

-- Jugadores
-- creado_por se comprueba sobre la propia fila: una función STABLE no ve la fila que se inserta en la misma sentencia (INSERT ... RETURNING).
create policy jugador_ver on jugador for select using (creado_por = auth.uid() or puede_ver_jugador(id));
create policy jugador_alta on jugador for insert with check (activo() and (es_admin() or exists (select 1 from miembro where usuario_id = auth.uid())));
create policy jugador_edit on jugador for update using (puede_editar_jugador(id)) with check (puede_editar_jugador(id));
create policy pert_ver on pertenencia for select using (puede_ver_jugador(jugador_id));
create policy pert_alta on pertenencia for insert with check (es_admin() or en_seleccion(seleccion_id, 'jugadores:editar'));
create policy pert_cerrar on pertenencia for update using (es_admin() or en_seleccion(seleccion_id, 'jugadores:editar'));

-- Evaluaciones: el autor siempre; el resto según visibilidad. Sin UPDATE ni DELETE (append-only).
create policy eval_ver on evaluacion for select using (activo() and (
  evaluador_id = auth.uid() or es_admin()
  or (visibilidad = 'seleccion'   and en_seleccion(seleccion_id, 'evaluar:ver'))
  or (visibilidad = 'selecciones' and exists (select 1 from miembro m where m.usuario_id = auth.uid() and m.seleccion_id = any(compartida_con)))
  or (visibilidad = 'usuarios'    and auth.uid() = any(compartida_usuarios))
  or visibilidad in ('todas','plataforma')));
create policy eval_alta on evaluacion for insert with check (
  evaluador_id = auth.uid() and en_seleccion(seleccion_id, 'evaluar') and puede_ver_jugador(jugador_id));


-- Metodología: lectura general; propuestas por cualquier miembro; estado 'comun' solo administración.
create policy cont_ver on contenido_metodologico for select using (activo());
create policy cont_alta on contenido_metodologico for insert with check (
  activo() and (es_admin() or (autor_id = auth.uid() and estado <> 'comun' and exists (select 1 from miembro where usuario_id = auth.uid()))));
create policy cont_edit on contenido_metodologico for update using (es_admin() or autor_id = auth.uid())
  with check (es_admin() or (autor_id = auth.uid() and estado <> 'comun'));
create policy prog_ver on progresion for select using (activo());
create policy prog_adm on progresion for all using (es_admin()) with check (es_admin());

-- Calendario: federativo (seleccion_id null) lo ven todos los activos y solo lo edita administración.
create policy evento_ver on evento for select using (activo() and (seleccion_id is null or ve_seleccion(seleccion_id)));
create policy evento_edit on evento for all using (es_admin() or (seleccion_id is not null and en_seleccion(seleccion_id, 'calendario:editar')))
  with check (es_admin() or (seleccion_id is not null and en_seleccion(seleccion_id, 'calendario:editar')));

-- Convocatorias y asistencia
create policy conv_ver on convocatoria for select using (ve_seleccion(seleccion_id));
create policy conv_edit on convocatoria for all using (en_seleccion(seleccion_id, 'convocar'))
  with check (en_seleccion(seleccion_id, 'convocar'));
create policy convd_ver on convocado for select using (exists (select 1 from convocatoria c where c.id = convocatoria_id));
create policy convd_edit on convocado for all
  using (exists (select 1 from convocatoria c where c.id = convocatoria_id and en_seleccion(c.seleccion_id, 'convocar')))
  with check (exists (select 1 from convocatoria c where c.id = convocatoria_id and en_seleccion(c.seleccion_id, 'convocar')) and puede_ver_jugador(jugador_id));

-- Sesiones
create policy sesion_ver on sesion for select using (activo() and (
  autor_id = auth.uid() or es_admin()
  or (visibilidad = 'seleccion' and en_seleccion(seleccion_id)) or visibilidad in ('todas','plataforma')));
create policy sesion_edit on sesion for all using (en_seleccion(seleccion_id, 'sesiones:editar'))
  with check (en_seleccion(seleccion_id, 'sesiones:editar') and autor_id = auth.uid());
create policy sescont_ver on sesion_contenido for select using (exists (select 1 from sesion s where s.id = sesion_id));
create policy sescont_edit on sesion_contenido for all
  using (exists (select 1 from sesion s where s.id = sesion_id and en_seleccion(s.seleccion_id, 'sesiones:editar')))
  with check (exists (select 1 from sesion s where s.id = sesion_id and en_seleccion(s.seleccion_id, 'sesiones:editar')));

create policy aud_ver on auditoria for select using (es_admin());
