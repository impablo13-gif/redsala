-- RedSala · migraciones 01, 02, 04, 05, 06, 07, 08, 09, 11, 13, 14, 15, 16, 17, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48, 99 en orden, para pegar en el editor SQL de Supabase (proyecto de PRUEBAS con datos sintéticos).
-- Generado automáticamente; no editar a mano (editar los archivos numerados y regenerar). Después: declarar_entorno_sintetico.sql y, opcional, 12_semilla_catalogo_mdj.sql (catálogo del modelo de juego).
-- IMPORTANTE: el proyecto nace CERRADO (sin fila `entorno`). Para trabajar con datos sintéticos, ejecutar `declarar_entorno_sintetico.sql`.



-- =====================================================================
-- 01_esquema_y_rls.sql
-- =====================================================================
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


-- =====================================================================
-- 02_normativa_listas_tareas.sql
-- =====================================================================
-- Plataforma Selecciones Gallegas FS · migración 02 · v0.3
-- Añade: normativa por temporada, listas de campeonato con validadores, etapas RFEF, titulación del técnico, biblioteca de tareas.
-- Origen de los requisitos: Metodologia_Selecciones/14_Contraste_Apuntes_NacionalAB_y_Bases_CESA.md (bases CESA FS 2025/26, apuntes Nacional B).
-- Estado: probado en local (PGlite). NO ejecutado aún en Supabase.

-- ============ Normativa por temporada (las bases cambian cada año: nada cableado) ============
create table normativa_temporada (
  id uuid primary key default gen_random_uuid(),
  temporada_id text not null references temporada,
  ambito text not null,                         -- 'cesa_fs', 'rfgf_fs_base', ...
  documento text not null,                      -- p. ej. 'Circular 46 RFEF, mod. 15-12-2025'
  fuente text,                                  -- url o ruta de la copia
  estado text not null default 'no_publicada' check (estado in ('vigente','no_publicada','sustituida')),
  parametros jsonb not null default '{}',       -- cupos, plazos, tiempos, titulación mínima...
  verificado_en date,
  unique (temporada_id, ambito, documento)
);

-- ============ Etapas RFEF (vocabulario de las fichas de tarea de Nacional B) ============
create table etapa (
  id text primary key,                          -- 'iniciacion','desarrollo','tecnificacion','perfeccionamiento'
  orden int not null, nombre text not null,
  orientacion_pedagogica text, fuente text
);
create table seleccion_etapa (                  -- la correspondencia con las categorías NO viene en los apuntes: la valida administración
  seleccion_id text references seleccion, etapa_id text references etapa,
  validado boolean not null default false, nota text,
  primary key (seleccion_id, etapa_id)
);

-- ============ Perfil técnico: titulación y datos reservados ============
alter table perfil add column titulacion text;   -- 'nivel_basico','nivel_1','nacional_b','grado_medio','nacional_a',...
create table perfil_privado (                    -- solo el propio usuario y administración
  usuario_id uuid primary key references perfil,
  cert_delitos_sexuales_hasta date                -- solo la fecha de validez; el certificado no se almacena
);

-- ============ Listas de campeonato ============
-- Se guarda una "foto" del club de cada jugador en la lista (la RFEF pide club, y el cupo depende del nivel del club).
-- No se almacena DNI/pasaporte (minimización de datos): solo si se verificó el original.
create table lista_campeonato (
  id uuid primary key default gen_random_uuid(),
  seleccion_id text not null references seleccion, temporada_id text not null references temporada,
  normativa_id uuid references normativa_temporada,
  tipo text not null check (tipo in ('preinscripcion','definitiva')),
  fecha_limite date, creado_por uuid references perfil default auth.uid()
);
create table lista_jugador (
  lista_id uuid references lista_campeonato on delete cascade, jugador_id uuid references jugador,
  club text not null, club_matriz text, club_nivel text,        -- club_nivel: 'primera' | 'otros' (cupo U-19)
  documento_original_verificado boolean not null default false,
  primary key (lista_id, jugador_id)
);

-- ============ Biblioteca de tareas (campos de la ficha RFEF + errores previstos) ============
create table tarea (
  id uuid primary key default gen_random_uuid(),
  nombre text not null,
  tipo text check (tipo in ('fisica','tecnica','tactica','integrada','cognitiva','juego_real','simplificado','modificado','condicionado')),
  objetivo text not null, contenidos_txt text,
  etapa_desde text references etapa,
  n_jugadores text, espacio text, material text, duracion_min int,
  desarrollo text, consignas text, normas_provocacion text, variantes text, progresiones text,
  errores_previstos text, correcciones text,                      -- se anticipan por escrito (Nacional B, diseño de tareas, fase 3)
  oposicion text check (oposicion in ('sin','pasiva','activa','condicionada')),
  compromiso_motor text, recuperacion text, video_url text,
  seleccion_id text references seleccion,                          -- selección propietaria (null = personal)
  visibilidad visibilidad not null default 'privado',
  compartida_con text[] default '{}',
  autor_id uuid not null references perfil default auth.uid(), creado_en timestamptz default now()
);
create table tarea_contenido (tarea_id uuid references tarea on delete cascade, contenido_id uuid references contenido_metodologico, primary key (tarea_id, contenido_id));
create table sesion_tarea (sesion_id uuid references sesion on delete cascade, tarea_id uuid references tarea, orden int not null, duracion_min int, primary key (sesion_id, tarea_id, orden));

-- ============ Validador de listas (SECURITY INVOKER: solo ve lo que el usuario puede ver) ============
-- Reglas leídas de normativa_temporada.parametros. Si falta un parámetro, la regla devuelve 'sin_parametro' (no inventa).
create function validar_lista(lid uuid) returns table (regla text, estado text, detalle text)
language plpgsql stable security invoker set search_path = public as $$
declare
  l lista_campeonato; p jsonb; n int; cupo int; cat text; permitido int[]; titulos jsonb; mal text;
begin
  select * into l from lista_campeonato where id = lid;
  if not found then regla := 'lista'; estado := 'error'; detalle := 'lista no encontrada o sin acceso'; return next; return; end if;
  select parametros into p from normativa_temporada where id = l.normativa_id;
  select count(*) into n from lista_jugador where lista_id = lid;
  cat := l.seleccion_id;

  -- 1) tamaño
  regla := 'tamano';
  if p is null then estado := 'sin_parametro'; detalle := 'lista sin normativa asociada';
  elsif l.tipo = 'preinscripcion' then
    if p ? 'preinscritos' then estado := case when n = (p->>'preinscritos')::int then 'ok' else 'error' end; detalle := n || ' de ' || (p->>'preinscritos') || ' preinscritos';
    else estado := 'sin_parametro'; detalle := 'falta preinscritos'; end if;
  else
    if p ? 'lista_definitiva' then
      select array_agg(x::int) into permitido from jsonb_array_elements_text(p->'lista_definitiva') x;
      estado := case when n = any(permitido) then 'ok' else 'error' end; detalle := n || ' jugadores; permitidos: ' || array_to_string(permitido, ' o ');
    else estado := 'sin_parametro'; detalle := 'falta lista_definitiva'; end if;
  end if; return next;

  -- 2) cupo por club (el primer portero de cada club no cuenta; filiales cuentan con su matriz)
  regla := 'cupo_club';
  if p is null or p->'cupo_club' is null or not (p->'cupo_club' ? cat) then estado := 'sin_parametro'; detalle := 'sin cupo definido para ' || cat;
  else
    cupo := case when jsonb_typeof(p->'cupo_club'->cat) = 'object'
                 then null else (p->'cupo_club'->>cat)::int end;
    select string_agg(club_ref || ' (' || cuenta || '>' || tope || ')', '; ') into mal from (
      select club_ref, count(*) as cuenta,
             coalesce(cupo, case when bool_or(club_nivel = 'primera') then (p->'cupo_club'->cat->>'primera')::int else (p->'cupo_club'->cat->>'otros')::int end) as tope
      from (
        select coalesce(lj.club_matriz, lj.club) as club_ref, lj.club_nivel,
               j.porta, row_number() over (partition by coalesce(lj.club_matriz, lj.club), j.porta order by lj.jugador_id) as rn
        from lista_jugador lj join jugador j on j.id = lj.jugador_id where lj.lista_id = lid
      ) q
      where not (porta and rn = 1)
      group by club_ref
    ) r where cuenta > tope;
    estado := case when mal is null then 'ok' else 'error' end; detalle := coalesce(mal, 'ningún club supera el cupo');
  end if; return next;

  -- 3) titulación mínima de seleccionador y ayudante
  regla := 'titulacion_tecnicos';
  if p is null or not (p ? 'titulacion_minima') then estado := 'sin_parametro'; detalle := 'falta titulacion_minima';
  else
    titulos := p->'titulacion_minima';
    select string_agg(pf.nombre || ' (' || coalesce(pf.titulacion, 'sin titulación') || ')', '; ') into mal
    from miembro m join perfil pf on pf.id = m.usuario_id
    where m.seleccion_id = l.seleccion_id and m.rol_tecnico in ('seleccionador','ayudante') and pf.activo
      and (pf.titulacion is null or not titulos ? pf.titulacion);
    estado := case when mal is null then 'ok' else 'error' end; detalle := coalesce('incumplen: ' || mal, 'cumplen la titulación mínima');
  end if; return next;

  -- 4) documentación original verificada
  regla := 'documento_original';
  select count(*) into n from lista_jugador where lista_id = lid and not documento_original_verificado;
  estado := case when n = 0 then 'ok' else 'pendiente' end; detalle := n || ' sin verificar'; return next;
end $$;

-- ============ Privilegios y RLS ============
alter table normativa_temporada enable row level security;  alter table etapa enable row level security;
alter table seleccion_etapa enable row level security;      alter table perfil_privado enable row level security;
alter table lista_campeonato enable row level security;     alter table lista_jugador enable row level security;
alter table tarea enable row level security;                alter table tarea_contenido enable row level security;
alter table sesion_tarea enable row level security;

create policy norm_ver on normativa_temporada for select using (activo());
create policy norm_adm on normativa_temporada for all using (es_admin()) with check (es_admin());
create policy etapa_ver on etapa for select using (activo());
create policy etapa_adm on etapa for all using (es_admin()) with check (es_admin());
create policy seletapa_ver on seleccion_etapa for select using (activo());
create policy seletapa_adm on seleccion_etapa for all using (es_admin()) with check (es_admin());
create policy privado_ver on perfil_privado for select using (usuario_id = auth.uid() or es_admin());
create policy privado_adm on perfil_privado for all using (es_admin() or usuario_id = auth.uid()) with check (es_admin() or usuario_id = auth.uid());

revoke update on perfil from authenticated;
grant update (nombre, cargo, titulacion) on perfil to authenticated;   -- sustituye al grant de la migración 01

create policy lista_ver on lista_campeonato for select using (ve_seleccion(seleccion_id));
create policy lista_edit on lista_campeonato for all using (en_seleccion(seleccion_id, 'convocar')) with check (en_seleccion(seleccion_id, 'convocar'));
create policy listaj_ver on lista_jugador for select using (exists (select 1 from lista_campeonato l where l.id = lista_id));
create policy listaj_edit on lista_jugador for all
  using (exists (select 1 from lista_campeonato l where l.id = lista_id and en_seleccion(l.seleccion_id, 'convocar')))
  with check (exists (select 1 from lista_campeonato l where l.id = lista_id and en_seleccion(l.seleccion_id, 'convocar')) and puede_ver_jugador(jugador_id));

-- Tareas: privadas por defecto; el autor decide; las demás visibilidades como el resto de contenidos.
create policy tarea_ver on tarea for select using (activo() and (
  autor_id = auth.uid() or es_admin()
  or (visibilidad = 'seleccion' and seleccion_id is not null and en_seleccion(seleccion_id))
  or (visibilidad = 'selecciones' and exists (select 1 from miembro m where m.usuario_id = auth.uid() and m.seleccion_id = any(compartida_con)))
  or visibilidad in ('todas','plataforma')));
create policy tarea_alta on tarea for insert with check (activo() and autor_id = auth.uid() and exists (select 1 from miembro where usuario_id = auth.uid()));
create policy tarea_edit on tarea for update using (autor_id = auth.uid()) with check (autor_id = auth.uid());
create policy tarea_borra on tarea for delete using (autor_id = auth.uid() or es_admin());
create policy tcont_ver on tarea_contenido for select using (exists (select 1 from tarea t where t.id = tarea_id));
create policy tcont_edit on tarea_contenido for all using (exists (select 1 from tarea t where t.id = tarea_id and t.autor_id = auth.uid()))
  with check (exists (select 1 from tarea t where t.id = tarea_id and t.autor_id = auth.uid()));
create policy sestarea_ver on sesion_tarea for select using (exists (select 1 from sesion s where s.id = sesion_id));
create policy sestarea_edit on sesion_tarea for all
  using (exists (select 1 from sesion s where s.id = sesion_id and en_seleccion(s.seleccion_id, 'sesiones:editar')))
  with check (exists (select 1 from sesion s where s.id = sesion_id and en_seleccion(s.seleccion_id, 'sesiones:editar'))
              and exists (select 1 from tarea t where t.id = tarea_id));


-- =====================================================================
-- 04_proteccion_datos.sql
-- =====================================================================
-- RedSala · protección de datos (v0.4). Probado en local (PGlite). NO ejecutado en Supabase real.
-- No es asesoramiento jurídico: implementa mecanismos técnicos; plazos, bases jurídicas y alcance los decide el responsable (ver 01_Proteccion_de_datos_checklist.md).

-- ============ 1. Catálogo de permisos (código versionado, no datos) ============
-- Los permisos que usan las políticas RLS. Un permiso con errata (p. ej. 'evaluar ') dejaría de funcionar sin avisar.
create function catalogo_permisos() returns text[] language sql immutable as
  $$ select array['jugadores:editar','evaluar','evaluar:ver','calendario:editar','convocar','sesiones:editar'] $$;
-- Permisos que da cada rol técnico por sí mismo (se suman a los de `miembro.permisos`). PROPUESTA a validar por la entidad:
-- el seleccionador tiene todos; el ayudante, todo salvo convocar y editar fichas de jugadores; el preparador físico, solo sesiones.
create function permisos_base_rol(rol text) returns text[] language sql immutable as $$
  select case rol
    when 'seleccionador' then catalogo_permisos()
    when 'ayudante' then array['evaluar','evaluar:ver','sesiones:editar','calendario:editar','partidos:editar','informes:editar','abp:editar','mdj:editar']
    when 'preparador_fisico' then array['sesiones:editar']
    else '{}'::text[] end $$;
create function miembro_validar_permisos() returns trigger language plpgsql as $$
begin
  if not (new.permisos <@ catalogo_permisos()) then
    raise exception 'permiso desconocido: %', (select string_agg(p, ', ') from unnest(new.permisos) p where p <> all(catalogo_permisos()));
  end if;
  return new;
end $$;
create trigger miembro_permisos before insert or update on miembro for each row execute function miembro_validar_permisos();

-- ============ 1b. Correcciones de la revisión de privacidad ============
-- (a) El creador de un jugador lo veía y editaba PARA SIEMPRE, aunque lo desactivaran o el jugador pasara a otra selección.
--     Ahora solo conserva acceso mientras el jugador no tiene ninguna pertenencia (el instante entre el alta y la asignación).
create function sin_pertenencia(jid uuid) returns boolean language sql stable security definer set search_path = public as
  $$ select not exists (select 1 from pertenencia where jugador_id = jid) $$;
create or replace function puede_ver_jugador(jid uuid) returns boolean language sql stable security definer set search_path = public as
  $$ select activo() and (
       ve_global()
       or exists (select 1 from jugador j where j.id = jid and j.creado_por = auth.uid() and sin_pertenencia(jid))
       or exists (select 1 from pertenencia p where p.jugador_id = jid and en_seleccion(p.seleccion_id))) $$;
create or replace function puede_editar_jugador(jid uuid) returns boolean language sql stable security definer set search_path = public as
  $$ select activo() and (es_admin()
       or exists (select 1 from jugador j where j.id = jid and j.creado_por = auth.uid() and sin_pertenencia(jid))
       or exists (select 1 from pertenencia p where p.jugador_id = jid and p.hasta is null and en_seleccion(p.seleccion_id,'jugadores:editar'))) $$;
drop policy jugador_ver on jugador;
create policy jugador_ver on jugador for select using (activo() and ((creado_por = auth.uid() and sin_pertenencia(id)) or puede_ver_jugador(id)));

-- (b) Una evaluación 'todas', 'plataforma', 'usuarios' o 'selecciones' la veía cualquiera aunque no pudiera ver al jugador.
--     Ahora hace falta poder ver al jugador (el autor y administración conservan su acceso).
drop policy eval_ver on evaluacion;
create policy eval_ver on evaluacion for select using (activo() and (
  evaluador_id = auth.uid() or es_admin()
  or (puede_ver_jugador(jugador_id) and (
        (visibilidad = 'seleccion'   and en_seleccion(seleccion_id, 'evaluar:ver'))
     or (visibilidad = 'selecciones' and exists (select 1 from miembro m where m.usuario_id = auth.uid() and m.seleccion_id = any(compartida_con)))
     or (visibilidad = 'usuarios'    and auth.uid() = any(compartida_usuarios))
     or visibilidad in ('todas','plataforma')))));

-- (c) `convocado.justificacion` era un campo libre visible para la coordinación global, que NO debe ver motivos médicos
--     (p. ej. "lesión de rodilla"). Pasa a una tabla visible solo para el cuerpo técnico de esa selección con permiso de convocar.
--     La plataforma no almacena datos de salud: no escribir motivos médicos en esta nota.
alter table convocado drop column justificacion;
create table convocado_nota (
  convocatoria_id uuid not null, jugador_id uuid not null, nota text not null,
  primary key (convocatoria_id, jugador_id),
  foreign key (convocatoria_id, jugador_id) references convocado on delete cascade
);
alter table convocado_nota enable row level security;
create policy convnota_all on convocado_nota for all
  using (exists (select 1 from convocatoria c where c.id = convocatoria_id and en_seleccion(c.seleccion_id, 'convocar')))
  with check (exists (select 1 from convocatoria c where c.id = convocatoria_id and en_seleccion(c.seleccion_id, 'convocar')) and puede_ver_jugador(jugador_id));

-- ============ 2. Supresión controlada (derecho de supresión / rectificación) ============
-- Las evaluaciones y la auditoría son de solo adición; la supresión es la ÚNICA excepción, solo por administración,
-- con traza. El registro `supresion` NO tiene claves foráneas ni datos personales (solo uuids): debe poder
-- sobrevivir a una restauración de una copia anterior, que de otro modo "resucitaría" lo suprimido.
-- No escribir datos personales en `motivo`.
alter table jugador add column anonimizado_en timestamptz;
create table supresion (
  id uuid primary key default gen_random_uuid(),
  tipo text not null check (tipo in ('jugador_anonimizar','jugador_borrar','texto_evaluacion')),
  jugador_id uuid, evaluacion_id uuid,
  motivo text not null,
  ejecutada_por uuid, en timestamptz not null default now(),
  check ((tipo like 'jugador_%' and jugador_id is not null) or (tipo = 'texto_evaluacion' and evaluacion_id is not null))
);

-- Idempotente. Interna: la llaman suprimir_*() y el procedimiento de restauración. No se concede a usuarios.
create function _aplicar_supresiones() returns int language plpgsql security definer set search_path = public as $$
declare n int := 0; s record;
begin
  for s in select * from supresion order by en loop
    if s.tipo = 'jugador_anonimizar' then
      -- Elimina identificadores directos. Conserva año de nacimiento, portero y datos técnicos para estadística agregada.
      -- Esto NO garantiza anonimato estricto (año + selección + temporada pueden reidentificar en grupos pequeños): decisión del DPD.
      update jugador set nombre = '[anonimizado]', apellidos = '[anonimizado]', nacimiento = date_trunc('year', nacimiento)::date,
             club_actual = null, localidad = null, perfil_juego = null, anonimizado_en = coalesce(anonimizado_en, now())
        where id = s.jugador_id;
      update evaluacion set observacion = null, evidencia_url = null, aspectos_mejora = null, proximo_objetivo = null where jugador_id = s.jugador_id;
      delete from convocado_nota where jugador_id = s.jugador_id;
    elsif s.tipo = 'jugador_borrar' then
      delete from lista_jugador where jugador_id = s.jugador_id;
      delete from convocado where jugador_id = s.jugador_id;
      delete from evaluacion where jugador_id = s.jugador_id;
      delete from pertenencia where jugador_id = s.jugador_id;
      delete from jugador where id = s.jugador_id;
    else
      update evaluacion set observacion = null, evidencia_url = null, aspectos_mejora = null, proximo_objetivo = null where id = s.evaluacion_id;
    end if;
    n := n + 1;
  end loop;
  return n;
end $$;
revoke execute on function _aplicar_supresiones from public, anon, authenticated;

create function suprimir_jugador(jid uuid, modo text, p_motivo text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not es_admin() then raise exception 'solo administración'; end if;
  if modo not in ('anonimizar','borrar') then raise exception 'modo no válido: usar anonimizar o borrar'; end if;
  if coalesce(trim(p_motivo), '') = '' then raise exception 'el motivo es obligatorio'; end if;
  if not exists (select 1 from jugador where id = jid) then raise exception 'jugador inexistente'; end if;
  insert into supresion (tipo, jugador_id, motivo, ejecutada_por) values ('jugador_' || modo, jid, p_motivo, auth.uid());
  perform _aplicar_supresiones();
  insert into auditoria (usuario_id, accion, tabla, registro, detalle)
    values (auth.uid(), 'SUPRIMIR', 'jugador', jid::text, jsonb_build_object('modo', modo, 'motivo', p_motivo));
end $$;

-- Rectificación de una evaluación: lo normal es una fila nueva (corrige_a). Si el texto contiene datos que deben desaparecer, se vacía.
create function suprimir_texto_evaluacion(eid uuid, p_motivo text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not es_admin() then raise exception 'solo administración'; end if;
  if coalesce(trim(p_motivo), '') = '' then raise exception 'el motivo es obligatorio'; end if;
  if not exists (select 1 from evaluacion where id = eid) then raise exception 'evaluación inexistente'; end if;
  insert into supresion (tipo, evaluacion_id, motivo, ejecutada_por) values ('texto_evaluacion', eid, p_motivo, auth.uid());
  perform _aplicar_supresiones();
  insert into auditoria (usuario_id, accion, tabla, registro, detalle)
    values (auth.uid(), 'SUPRIMIR', 'evaluacion', eid::text, jsonb_build_object('motivo', p_motivo));
end $$;
revoke execute on function suprimir_jugador, suprimir_texto_evaluacion from public, anon;
grant execute on function suprimir_jugador, suprimir_texto_evaluacion to authenticated;

-- ============ 3. Exportación por jugador (derecho de acceso / portabilidad) ============
-- Solo administración. Incluye evaluaciones privadas: si debe omitirse algo de la entrega, lo decide el DPD.
create function exportar_jugador(jid uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare r jsonb;
begin
  if not es_admin() then raise exception 'solo administración'; end if;
  if not exists (select 1 from jugador where id = jid) then raise exception 'jugador inexistente'; end if;
  r := jsonb_build_object(
    'jugador',       (select to_jsonb(j) from jugador j where j.id = jid),
    'pertenencias',  coalesce((select jsonb_agg(to_jsonb(p)) from pertenencia p where p.jugador_id = jid), '[]'),
    'evaluaciones',  coalesce((select jsonb_agg(to_jsonb(e)) from evaluacion e where e.jugador_id = jid), '[]'),
    'convocatorias', coalesce((select jsonb_agg(to_jsonb(c)) from convocado c where c.jugador_id = jid), '[]'),
    'notas_convocatoria', coalesce((select jsonb_agg(to_jsonb(n)) from convocado_nota n where n.jugador_id = jid), '[]'),
    'listas',        coalesce((select jsonb_agg(to_jsonb(l)) from lista_jugador l where l.jugador_id = jid), '[]'));
  insert into auditoria (usuario_id, accion, tabla, registro, detalle) values (auth.uid(), 'EXPORTAR', 'jugador', jid::text, '{}');
  return r;
end $$;
revoke execute on function exportar_jugador from public, anon;
grant execute on function exportar_jugador to authenticated;

-- ============ 4. Plazos de conservación ============
-- Sin valores por defecto: los plazos los fija el responsable (con su asesor). `validada` solo puede ser true con plazo y fuente.
create table politica_conservacion (
  tipo_dato text primary key,                -- p. ej. 'evaluacion', 'convocatoria', 'acceso', 'jugador_inactivo'
  meses int check (meses > 0), fuente text, validada boolean not null default false,
  check (not validada or (meses is not null and fuente is not null))
);

-- ============ 5. Incidentes de seguridad (brechas) ============
-- Para registrar y poder demostrar cuándo se detectó y a quién se avisó. Los plazos legales de notificación los marca el asesor.
create table incidente_seguridad (
  id uuid primary key default gen_random_uuid(),
  detectado_en timestamptz not null, descripcion text not null,
  datos_afectados text, personas_afectadas int, medidas text,
  notificada_autoridad_en timestamptz, notificados_afectados_en timestamptz,
  registrado_por uuid references perfil default auth.uid(), creado_en timestamptz not null default now()
);

-- ============ Privilegios y RLS ============
alter table supresion enable row level security;
alter table politica_conservacion enable row level security;
alter table incidente_seguridad enable row level security;
revoke all on supresion from authenticated;
grant select on supresion to authenticated;
revoke delete on incidente_seguridad, politica_conservacion from authenticated;
create policy supresion_ver on supresion for select using (es_admin());
create policy conserv_ver on politica_conservacion for select using (activo());
create policy conserv_adm on politica_conservacion for all using (es_admin()) with check (es_admin());
create policy incidente_adm on incidente_seguridad for all using (es_admin()) with check (es_admin());

-- ============ Defensa en profundidad: el rol anónimo no toca nada ============
-- La clave 'anon' de Supabase es pública (va en el frontend). Aunque RLS ya devuelve filas vacías, se retiran también los
-- privilegios: así una política mal escrita en el futuro no puede abrir datos de menores a quien no ha iniciado sesión.
revoke all on all tables in schema public from anon;
revoke all on all sequences in schema public from anon;
revoke execute on all functions in schema public from public, anon;
grant execute on all functions in schema public to authenticated;
revoke execute on function _aplicar_supresiones from authenticated;
alter default privileges in schema public revoke all on tables from anon;
alter default privileges in schema public revoke all on sequences from anon;
alter default privileges in schema public revoke execute on functions from public, anon;


-- =====================================================================
-- 05_registro_accesos_y_consentimientos.sql
-- =====================================================================
-- RedSala · registro de lecturas, documentos legales, consentimientos y compromiso del personal (v0.5)
-- Probado en local (PGlite). NO ejecutado en Supabase real. No es asesoramiento jurídico: la entidad decide qué documentos
-- publica y con qué base jurídica; esto solo da los mecanismos técnicos (constancia, bloqueos, trazabilidad).

-- ============ 1. Auditor y registro de lecturas ============
-- Quién ha leído datos de menores. Discreto: ningún usuario normal lo ve ni sabe cómo consultarlo; solo administración y
-- auditoría, y cada consulta del propio registro queda registrada. Inalterable: nadie tiene privilegio de UPDATE ni DELETE.
alter table perfil add column es_auditor boolean not null default false;
create function es_auditor() returns boolean language sql stable security definer set search_path = public as
  $$ select coalesce((select es_auditor and activo from perfil where id = auth.uid()), false) $$;
create function admin_asignar_auditor(uid uuid, valor boolean) returns void language plpgsql security definer set search_path = public as $$
begin
  if not es_admin() then raise exception 'solo administración'; end if;
  update perfil set es_auditor = valor where id = uid;       -- el trigger aud_perfil lo deja en la auditoría
end $$;

create table acceso (
  id bigserial primary key,
  usuario_id uuid not null,                  -- sin FK: debe sobrevivir a bajas de cuentas y a restauraciones
  jugador_id uuid,                           -- sin FK: sobrevive a un borrado del jugador (solo queda el uuid)
  ambito text not null check (ambito in ('ficha','evaluaciones','exportacion','consulta_registro')),
  en timestamptz not null default now()
);
create index acceso_jugador on acceso (jugador_id, en);
create index acceso_usuario on acceso (usuario_id, en);
alter table acceso enable row level security;
revoke all on acceso from authenticated, anon;      -- sin políticas: solo las funciones de abajo (propietario) escriben y leen

-- Interna. Para 'ficha' y 'evaluaciones' no repite el mismo (usuario, jugador, ámbito) durante 15 min (evita ruido al navegar).
create function _log_acceso(jid uuid, p_ambito text) returns void language plpgsql security definer set search_path = public as $$
begin
  if p_ambito in ('ficha','evaluaciones') and exists (
       select 1 from acceso where usuario_id = auth.uid() and jugador_id is not distinct from jid and ambito = p_ambito
          and en > now() - interval '15 minutes') then return; end if;
  insert into acceso (usuario_id, jugador_id, ambito) values (auth.uid(), jid, p_ambito);
end $$;

-- La aplicación la llama al abrir la ficha de un jugador. LIMITE CONOCIDO: la ficha (datos de identidad) se lee con SELECT
-- directo sobre `jugador`; este registro depende de que el cliente llame a la función, así que quien use el token a mano puede
-- saltárselo. Las evaluaciones, en cambio, solo se leen por `leer_evaluaciones` y el registro es obligatorio (ver abajo).
create function registrar_acceso(jid uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  if not puede_ver_jugador(jid) then raise exception 'sin acceso'; end if;
  perform _log_acceso(jid, 'ficha');
end $$;

-- Consulta del registro (admin o auditor). Cada consulta se registra a su vez.
create function consultar_accesos(p_jugador uuid default null, p_usuario uuid default null,
                                  p_desde timestamptz default now() - interval '30 days', p_hasta timestamptz default now())
returns table (id bigint, en timestamptz, usuario_id uuid, usuario text, jugador_id uuid, jugador text, ambito text)
language plpgsql security definer set search_path = public as $$
begin
  if not (es_admin() or es_auditor()) then raise exception 'solo administración o auditoría'; end if;
  perform _log_acceso(p_jugador, 'consulta_registro');
  return query
    select a.id, a.en, a.usuario_id, p.nombre, a.jugador_id, j.nombre || ' ' || j.apellidos, a.ambito
      from acceso a left join perfil p on p.id = a.usuario_id left join jugador j on j.id = a.jugador_id
     where (p_jugador is null or a.jugador_id = p_jugador) and (p_usuario is null or a.usuario_id = p_usuario)
       and a.en between p_desde and p_hasta
     order by a.en desc limit 1000;
end $$;

-- ============ 2. Documentos legales, aviso/consentimiento de familias y compromiso del personal ============
-- El texto vive fuera de la base (carpeta legal/, versionado); aquí solo su huella, versión y aprobación.
create table documento_legal (
  id uuid primary key default gen_random_uuid(),
  tipo text not null check (tipo in ('aviso_privacidad','informacion_menores','consentimiento_imagen','compromiso_personal')),
  version int not null, titulo text not null, sha256 text not null,
  aprobado_por text, aprobado_en date, vigente_desde date,         -- solo vigente si está aprobado (por el DPD/asesor/responsable)
  unique (tipo, version),
  check ((aprobado_por is null and aprobado_en is null and vigente_desde is null)
      or (aprobado_por is not null and aprobado_en is not null and vigente_desde is not null))
);
create function documento_inmutable() returns trigger language plpgsql as $$
begin
  if old.aprobado_por is not null then raise exception 'un documento aprobado no se modifica ni se borra: publicar una versión nueva'; end if;
  return coalesce(new, old);
end $$;
create trigger documento_inmutable before update or delete on documento_legal for each row execute function documento_inmutable();

create function documento_vigente(p_tipo text) returns uuid language sql stable security definer set search_path = public as
  $$ select id from documento_legal where tipo = p_tipo and aprobado_por is not null and vigente_desde <= current_date order by version desc limit 1 $$;

create function aprobar_documento(did uuid, p_aprobado_por text) returns void language plpgsql security definer set search_path = public as $$
begin
  if not es_admin() then raise exception 'solo administración'; end if;
  if coalesce(trim(p_aprobado_por), '') = '' then raise exception 'indicar quién aprueba'; end if;
  update documento_legal set aprobado_por = p_aprobado_por, aprobado_en = current_date, vigente_desde = current_date where id = did;
  if not found then raise exception 'documento inexistente'; end if;
  insert into auditoria (usuario_id, accion, tabla, registro, detalle) values (auth.uid(), 'APROBAR', 'documento_legal', did::text, jsonb_build_object('por', p_aprobado_por));
end $$;

-- Constancia por jugador: informado / consentimiento otorgado o denegado. NO se guarda el documento firmado ni el DNI del
-- tutor: solo una referencia (`evidencia_ref`) al original que custodia la entidad. El consentimiento se revoca con una función.
create table consentimiento (
  id uuid primary key default gen_random_uuid(),
  jugador_id uuid not null references jugador, documento_id uuid not null references documento_legal,
  resultado text not null check (resultado in ('informado','otorgado','denegado')),
  otorgante text not null check (otorgante in ('madre_padre_tutor','jugador_14_o_mas')),
  evidencia_ref text, fecha date not null default current_date, revocado_en date,
  creado_en timestamptz not null default now(), registrado_por uuid references perfil default auth.uid()
);
create index consentimiento_jugador on consentimiento (jugador_id);

create table aceptacion_documento (          -- el personal acepta el compromiso vigente (y las versiones nuevas)
  usuario_id uuid not null references perfil, documento_id uuid not null references documento_legal,
  en timestamptz not null default now(), primary key (usuario_id, documento_id)
);
create function aceptar_documento(did uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  if not activo() then raise exception 'cuenta no activa'; end if;
  if not exists (select 1 from documento_legal where id = did and aprobado_por is not null and vigente_desde <= current_date) then
    raise exception 'el documento no está vigente'; end if;
  insert into aceptacion_documento (usuario_id, documento_id) values (auth.uid(), did) on conflict do nothing;
end $$;

-- Consentimiento vigente = el último registro del jugador para ese tipo es 'otorgado', de un documento aprobado y sin revocar.
-- Se considera válido para cualquier versión aprobada: si una versión nueva cambia las finalidades, la entidad debe recoger uno nuevo.
create function consentimiento_vigente(jid uuid, p_tipo text) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select c.resultado = 'otorgado' and c.revocado_en is null
                     from consentimiento c join documento_legal d on d.id = c.documento_id
                    where c.jugador_id = jid and d.tipo = p_tipo and d.aprobado_por is not null
                    order by c.creado_en desc limit 1), false) $$;

create function revocar_consentimiento(cid uuid) returns void language plpgsql security definer set search_path = public as $$
declare jid uuid;
begin
  select jugador_id into jid from consentimiento where id = cid;
  if jid is null then raise exception 'consentimiento inexistente'; end if;
  if not puede_editar_jugador(jid) then raise exception 'sin permiso'; end if;
  update consentimiento set revocado_en = current_date where id = cid and revocado_en is null;
  insert into auditoria (usuario_id, accion, tabla, registro, detalle) values (auth.uid(), 'REVOCAR', 'consentimiento', cid::text, '{}');
end $$;

-- Avisos pendientes para la interfaz: documentos vigentes de información que aún no constan como entregados a ese jugador.
create function avisos_pendientes(jid uuid) returns setof text language plpgsql stable security definer set search_path = public as $$
begin
  if not puede_ver_jugador(jid) then raise exception 'sin acceso'; end if;
  return query select t from unnest(array['aviso_privacidad','informacion_menores']) t
    where documento_vigente(t) is not null
      and not exists (select 1 from consentimiento c join documento_legal d on d.id = c.documento_id
                       where c.jugador_id = jid and d.tipo = t and c.resultado in ('informado','otorgado') and c.revocado_en is null);
end $$;

-- El enlace a vídeo/imagen de un menor solo se admite con consentimiento de imagen vigente.
create function evaluacion_exige_consentimiento_imagen() returns trigger language plpgsql as $$
begin
  if new.evidencia_url is not null and not consentimiento_vigente(new.jugador_id, 'consentimiento_imagen') then
    raise exception 'no hay consentimiento de imagen vigente para este jugador: no se puede asociar vídeo ni imagen';
  end if;
  return new;
end $$;
create trigger eval_consentimiento_imagen before insert on evaluacion for each row execute function evaluacion_exige_consentimiento_imagen();

-- ============ 3. Modo datos reales: solo se activa si se cumple lo exigible ============
-- Mientras no se active, la plataforma funciona en modo sintético (sin exigir aceptación del compromiso). Se activa una vez y
-- no hay función para desactivarlo. Los valores se guardan como filas, sin valores por defecto en la migración.
create table configuracion (clave text primary key, valor text not null);
alter table configuracion enable row level security;
revoke all on configuracion from authenticated, anon;
grant select on configuracion to authenticated;
create policy config_ver on configuracion for select using (es_admin() or es_auditor());

create function admin_fijar_configuracion(p_clave text, p_valor text) returns void language plpgsql security definer set search_path = public as $$
begin
  if not es_admin() then raise exception 'solo administración'; end if;
  if p_clave not in ('responsable_tratamiento','contacto_proteccion_datos') then raise exception 'clave no permitida'; end if;
  if coalesce(trim(p_valor), '') = '' then raise exception 'valor vacío'; end if;
  insert into configuracion values (p_clave, p_valor) on conflict (clave) do update set valor = excluded.valor;
  insert into auditoria (usuario_id, accion, tabla, registro, detalle) values (auth.uid(), 'CONFIGURAR', 'configuracion', p_clave, '{}');
end $$;

create function datos_reales_activos() returns boolean language sql stable security definer set search_path = public as
  $$ select exists (select 1 from configuracion where clave = 'datos_reales' and valor = 'true') $$;

create function estado_cumplimiento() returns table (requisito text, cumple boolean) language plpgsql stable security definer set search_path = public as $$
begin
  if not (es_admin() or es_auditor()) then raise exception 'solo administración o auditoría'; end if;
  return query
    select 'documento vigente: ' || t, documento_vigente(t) is not null
      from unnest(array['aviso_privacidad','informacion_menores','consentimiento_imagen','compromiso_personal']) t
    union all select 'responsable del tratamiento definido', exists (select 1 from configuracion where clave = 'responsable_tratamiento')
    union all select 'contacto de protección de datos definido', exists (select 1 from configuracion where clave = 'contacto_proteccion_datos')
    union all select 'plazo de conservación validado: ' || t,
                     exists (select 1 from politica_conservacion where tipo_dato = t and validada)
      from unnest(array['evaluacion','convocatoria','acceso']) t
    union all select 'al menos un auditor activo designado', exists (select 1 from perfil where es_auditor and activo);
end $$;

create function activar_datos_reales() returns void language plpgsql security definer set search_path = public as $$
declare faltan text;
begin
  if not es_admin() then raise exception 'solo administración'; end if;
  select string_agg(requisito, '; ') into faltan from estado_cumplimiento() where not cumple;
  if faltan is not null then raise exception 'no se puede activar el modo de datos reales. Falta: %', faltan; end if;
  insert into configuracion values ('datos_reales','true') on conflict (clave) do update set valor = 'true';
  insert into auditoria (usuario_id, accion, tabla, registro, detalle) values (auth.uid(), 'ACTIVAR', 'configuracion', 'datos_reales', '{}');
end $$;

-- En modo real, nadie ve ni edita datos de menores sin haber aceptado el compromiso vigente del personal.
create function compromiso_ok() returns boolean language sql stable security definer set search_path = public as $$
  select not datos_reales_activos()
      or exists (select 1 from aceptacion_documento a where a.usuario_id = auth.uid() and a.documento_id = documento_vigente('compromiso_personal')) $$;

create or replace function puede_ver_jugador(jid uuid) returns boolean language sql stable security definer set search_path = public as
  $$ select activo() and compromiso_ok() and (
       ve_global()
       or exists (select 1 from jugador j where j.id = jid and j.creado_por = auth.uid() and sin_pertenencia(jid))
       or exists (select 1 from pertenencia p where p.jugador_id = jid and en_seleccion(p.seleccion_id))) $$;
create or replace function puede_editar_jugador(jid uuid) returns boolean language sql stable security definer set search_path = public as
  $$ select activo() and compromiso_ok() and (es_admin()
       or exists (select 1 from jugador j where j.id = jid and j.creado_por = auth.uid() and sin_pertenencia(jid))
       or exists (select 1 from pertenencia p where p.jugador_id = jid and p.hasta is null and en_seleccion(p.seleccion_id,'jugadores:editar'))) $$;
drop policy jugador_ver on jugador;
create policy jugador_ver on jugador for select using (activo() and compromiso_ok() and ((creado_por = auth.uid() and sin_pertenencia(id)) or puede_ver_jugador(id)));

-- ============ 4. Las evaluaciones solo se leen por una función que deja registro ============
create function evaluacion_visible(e evaluacion) returns boolean language sql stable security definer set search_path = public as $$
  select activo() and compromiso_ok() and (
    e.evaluador_id = auth.uid() or es_admin()
    or (puede_ver_jugador(e.jugador_id) and (
          (e.visibilidad = 'seleccion'   and en_seleccion(e.seleccion_id, 'evaluar:ver'))
       or (e.visibilidad = 'selecciones' and exists (select 1 from miembro m where m.usuario_id = auth.uid() and m.seleccion_id = any(e.compartida_con)))
       or (e.visibilidad = 'usuarios'    and auth.uid() = any(e.compartida_usuarios))
       or e.visibilidad in ('todas','plataforma')))) $$;
drop policy eval_ver on evaluacion;
create policy eval_ver on evaluacion for select using (evaluacion_visible(evaluacion));
revoke select on evaluacion from authenticated;      -- lectura directa cerrada: toda lectura pasa por leer_evaluaciones()

create function leer_evaluaciones(jid uuid) returns setof evaluacion language plpgsql security definer set search_path = public as $$
begin
  return query select e.* from evaluacion e where e.jugador_id = jid and evaluacion_visible(e) order by e.fecha desc, e.id;
  if found then perform _log_acceso(jid, 'evaluaciones'); end if;     -- solo se registra si realmente se devolvió algo
end $$;

-- ============ 5. Supresión y exportación ampliadas a las tablas nuevas ============
create or replace function _aplicar_supresiones() returns int language plpgsql security definer set search_path = public as $$
declare n int := 0; s record;
begin
  for s in select * from supresion order by en loop
    if s.tipo = 'jugador_anonimizar' then
      update jugador set nombre = '[anonimizado]', apellidos = '[anonimizado]', nacimiento = date_trunc('year', nacimiento)::date,
             club_actual = null, localidad = null, perfil_juego = null, anonimizado_en = coalesce(anonimizado_en, now())
        where id = s.jugador_id;
      update evaluacion set observacion = null, evidencia_url = null, aspectos_mejora = null, proximo_objetivo = null where jugador_id = s.jugador_id;
      delete from convocado_nota where jugador_id = s.jugador_id;
      update consentimiento set evidencia_ref = null where jugador_id = s.jugador_id;     -- se conserva la constancia, no la referencia al original
    elsif s.tipo = 'jugador_borrar' then
      delete from lista_jugador where jugador_id = s.jugador_id;
      delete from convocado where jugador_id = s.jugador_id;
      delete from evaluacion where jugador_id = s.jugador_id;
      delete from consentimiento where jugador_id = s.jugador_id;
      delete from pertenencia where jugador_id = s.jugador_id;
      delete from jugador where id = s.jugador_id;
    else
      update evaluacion set observacion = null, evidencia_url = null, aspectos_mejora = null, proximo_objetivo = null where id = s.evaluacion_id;
    end if;
    n := n + 1;
  end loop;
  return n;
end $$;
revoke execute on function _aplicar_supresiones from public, anon, authenticated;

create or replace function exportar_jugador(jid uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare r jsonb;
begin
  if not es_admin() then raise exception 'solo administración'; end if;
  if not exists (select 1 from jugador where id = jid) then raise exception 'jugador inexistente'; end if;
  r := jsonb_build_object(
    'jugador',       (select to_jsonb(j) from jugador j where j.id = jid),
    'pertenencias',  coalesce((select jsonb_agg(to_jsonb(p)) from pertenencia p where p.jugador_id = jid), '[]'),
    'evaluaciones',  coalesce((select jsonb_agg(to_jsonb(e)) from evaluacion e where e.jugador_id = jid), '[]'),
    'convocatorias', coalesce((select jsonb_agg(to_jsonb(c)) from convocado c where c.jugador_id = jid), '[]'),
    'notas_convocatoria', coalesce((select jsonb_agg(to_jsonb(n)) from convocado_nota n where n.jugador_id = jid), '[]'),
    'consentimientos', coalesce((select jsonb_agg(to_jsonb(c)) from consentimiento c where c.jugador_id = jid), '[]'),
    'listas',        coalesce((select jsonb_agg(to_jsonb(l)) from lista_jugador l where l.jugador_id = jid), '[]'));
  insert into auditoria (usuario_id, accion, tabla, registro, detalle) values (auth.uid(), 'EXPORTAR', 'jugador', jid::text, '{}');
  perform _log_acceso(jid, 'exportacion');
  return r;
end $$;

-- ============ Privilegios y RLS de las tablas nuevas ============
alter table documento_legal enable row level security;
alter table consentimiento enable row level security;
alter table aceptacion_documento enable row level security;
revoke all on consentimiento, aceptacion_documento from authenticated;
grant select, insert on consentimiento to authenticated;           -- sin UPDATE/DELETE: la revocación va por función
grant select on aceptacion_documento to authenticated;             -- el alta va por aceptar_documento()
revoke delete on documento_legal from authenticated;
create policy doclegal_ver on documento_legal for select using (activo());
create policy doclegal_adm on documento_legal for all using (es_admin()) with check (es_admin());
create policy consent_ver on consentimiento for select using (puede_ver_jugador(jugador_id));
create policy consent_alta on consentimiento for insert with check (puede_editar_jugador(jugador_id) and registrado_por = auth.uid());
create policy acept_ver on aceptacion_documento for select using (usuario_id = auth.uid() or es_admin() or es_auditor());

-- Funciones: ninguna para el rol anónimo; las internas, tampoco para usuarios.
revoke execute on function _log_acceso, admin_asignar_auditor, registrar_acceso, consultar_accesos, aprobar_documento, aceptar_documento,
  revocar_consentimiento, avisos_pendientes, admin_fijar_configuracion, activar_datos_reales, estado_cumplimiento, leer_evaluaciones,
  es_auditor, documento_vigente, consentimiento_vigente, datos_reales_activos, compromiso_ok, evaluacion_visible
  from public, anon;
revoke execute on function _log_acceso from authenticated;
grant execute on function admin_asignar_auditor, registrar_acceso, consultar_accesos, aprobar_documento, aceptar_documento,
  revocar_consentimiento, avisos_pendientes, admin_fijar_configuracion, activar_datos_reales, estado_cumplimiento, leer_evaluaciones,
  es_auditor, documento_vigente, consentimiento_vigente, datos_reales_activos, compromiso_ok, evaluacion_visible to authenticated;


-- =====================================================================
-- 06_correcciones_auditoria_bloque_a.sql
-- =====================================================================
-- RedSala · correcciones de la auditoría (bloque A) · v0.6
-- Ver auditoria/01_Informe_Auditoria_Privacidad_y_Menores_v1.md. Probado en local (PGlite); NO en Supabase real.

-- ============ H-03 · Cerrado por defecto: el entorno sintético hay que declararlo ============
-- Antes: sin la fila `datos_reales` el sistema funcionaba abierto. Ahora: sin fila `entorno`, o con 'real', se exige el compromiso.
-- 'sintetico' solo lo escribe el propietario de la base en entornos de desarrollo (los usuarios no tienen privilegios sobre `configuracion`).
create or replace function entorno_sintetico() returns boolean language sql stable security definer set search_path = public as
  $$ select exists (select 1 from configuracion where clave = 'entorno' and valor = 'sintetico') $$;
create or replace function datos_reales_activos() returns boolean language sql stable security definer set search_path = public as
  $$ select exists (select 1 from configuracion where clave = 'entorno' and valor = 'real') $$;
create or replace function compromiso_ok() returns boolean language sql stable security definer set search_path = public as $$
  select entorno_sintetico()
      or exists (select 1 from aceptacion_documento a where a.usuario_id = auth.uid() and a.documento_id = documento_vigente('compromiso_personal')) $$;
create or replace function activar_datos_reales() returns void language plpgsql security definer set search_path = public as $$
declare faltan text;
begin
  if not es_admin() then raise exception 'solo administración'; end if;
  select string_agg(requisito, '; ') into faltan from estado_cumplimiento() where not cumple;
  if faltan is not null then raise exception 'no se puede activar el modo de datos reales. Falta: %', faltan; end if;
  insert into configuracion values ('entorno','real') on conflict (clave) do update set valor = 'real';
  insert into auditoria (usuario_id, accion, tabla, registro, detalle) values (auth.uid(), 'ACTIVAR', 'configuracion', 'entorno', '{}');
end $$;

-- ============ H-02 · Puerta única para todo lo que toca datos de menores ============
create function acceso_datos_menores() returns boolean language sql stable security definer set search_path = public as
  $$ select activo() and compromiso_ok() $$;
-- Todas las políticas por selección (convocatorias, convocados, notas, listas, sesiones, tareas…) pasan por estas dos funciones:
create or replace function en_seleccion(sel text, perm text default null) returns boolean language sql stable security definer set search_path = public as
  $$ select compromiso_ok() and exists (select 1 from miembro m join perfil p on p.id = m.usuario_id
       where m.usuario_id = auth.uid() and m.seleccion_id = sel and p.activo
         and (perm is null or perm = any(m.permisos) or perm = any(permisos_base_rol(m.rol_tecnico)))) $$;
create or replace function ve_global() returns boolean language sql stable security definer set search_path = public as
  $$ select compromiso_ok() and coalesce((select (ve_global or es_admin) and activo from perfil where id = auth.uid()), false) $$;
-- Rutas que usaban es_admin()/autor sin pasar por las anteriores:
drop policy sesion_ver on sesion;
create policy sesion_ver on sesion for select using (acceso_datos_menores() and (
  autor_id = auth.uid() or es_admin()
  or (visibilidad = 'seleccion' and en_seleccion(seleccion_id)) or visibilidad in ('todas','plataforma')));

create or replace function exportar_jugador(jid uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare r jsonb;
begin
  if not es_admin() then raise exception 'solo administración'; end if;
  if not compromiso_ok() then raise exception 'compromiso del personal no aceptado'; end if;
  if not exists (select 1 from jugador where id = jid) then raise exception 'jugador inexistente'; end if;
  r := jsonb_build_object(
    'jugador',       (select to_jsonb(j) from jugador j where j.id = jid),
    'pertenencias',  coalesce((select jsonb_agg(to_jsonb(p)) from pertenencia p where p.jugador_id = jid), '[]'),
    'evaluaciones',  coalesce((select jsonb_agg(to_jsonb(e)) from evaluacion e where e.jugador_id = jid), '[]'),
    'convocatorias', coalesce((select jsonb_agg(to_jsonb(c)) from convocado c where c.jugador_id = jid), '[]'),
    'notas_convocatoria', coalesce((select jsonb_agg(to_jsonb(n)) from convocado_nota n where n.jugador_id = jid), '[]'),
    'consentimientos', coalesce((select jsonb_agg(to_jsonb(c)) from consentimiento c where c.jugador_id = jid), '[]'),
    'listas',        coalesce((select jsonb_agg(to_jsonb(l)) from lista_jugador l where l.jugador_id = jid), '[]'));
  insert into auditoria (usuario_id, accion, tabla, registro, detalle) values (auth.uid(), 'EXPORTAR', 'jugador', jid::text, '{}');
  perform _log_acceso(jid, 'exportacion');
  return r;
end $$;

-- ============ H-01 · Nadie añade a su selección a un jugador que no puede ver ============
drop policy pert_alta on pertenencia;
create policy pert_alta on pertenencia for insert with check (acceso_datos_menores() and (
  es_admin() or (en_seleccion(seleccion_id, 'jugadores:editar') and puede_ver_jugador(jugador_id))));

-- El traslado entre selecciones lo inicia la selección de ORIGEN (o administración): cierra su pertenencia y abre la de destino.
-- La selección de destino no puede "tirar" de un jugador que no ve.
create function traspasar_jugador(jid uuid, a_sel text, p_temporada text, p_estado text default 'seguimiento') returns void
language plpgsql security definer set search_path = public as $$
declare cerradas int;
begin
  if not acceso_datos_menores() then raise exception 'sin acceso'; end if;
  if p_estado not in ('observado','seguimiento','convocable','baja') then raise exception 'estado no válido'; end if;
  if not exists (select 1 from seleccion where id = a_sel) or not exists (select 1 from temporada where id = p_temporada) then
    raise exception 'selección o temporada inexistente'; end if;
  if not (es_admin() or exists (select 1 from pertenencia p where p.jugador_id = jid and p.hasta is null and en_seleccion(p.seleccion_id, 'jugadores:editar'))) then
    raise exception 'sin permiso para traspasar a este jugador'; end if;
  update pertenencia set hasta = current_date
   where jugador_id = jid and hasta is null and seleccion_id <> a_sel and (es_admin() or en_seleccion(seleccion_id, 'jugadores:editar'));
  get diagnostics cerradas = row_count;
  if not exists (select 1 from pertenencia where jugador_id = jid and hasta is null and seleccion_id = a_sel) then
    insert into pertenencia (jugador_id, seleccion_id, temporada_id, estado) values (jid, a_sel, p_temporada, p_estado);
  end if;
  insert into auditoria (usuario_id, accion, tabla, registro, detalle)
    values (auth.uid(), 'TRASPASO', 'pertenencia', jid::text, jsonb_build_object('a', a_sel, 'cerradas', cerradas));
end $$;

-- ============ H-09 / H-10 · Identidad del menor solo se lee por funciones que registran ============
-- SELECT sobre `jugador` solo para `id` y `porta` (lo necesitan las políticas y el validador de listas). Nombre, apellidos,
-- nacimiento, club y localidad solo salen por ver_jugador()/listar_jugadores(), que dejan registro. Las columnas de control
-- (creado_por, creado_en, anonimizado_en) dejan de ser escribibles por los usuarios.
revoke select, insert, update on jugador from authenticated;
grant select (id, porta) on jugador to authenticated;
grant insert (id, nombre, apellidos, nacimiento, club_actual, localidad, porta, demarcacion_principal, demarcaciones_sec, perfil_juego, pierna, doble_practica_futbol) on jugador to authenticated;
grant update (nombre, apellidos, nacimiento, club_actual, localidad, porta, demarcacion_principal, demarcaciones_sec, perfil_juego, pierna, doble_practica_futbol) on jugador to authenticated;

alter table acceso add column n int;
alter table acceso drop constraint acceso_ambito_check;
alter table acceso add constraint acceso_ambito_check check (ambito in ('ficha','evaluaciones','exportacion','consulta_registro','listado'));

create function _log_listado(p_n int) returns void language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from acceso where usuario_id = auth.uid() and ambito = 'listado' and n = p_n and en > now() - interval '15 minutes') then return; end if;
  insert into acceso (usuario_id, jugador_id, ambito, n) values (auth.uid(), null, 'listado', p_n);
end $$;

create function ver_jugador(jid uuid) returns setof jugador language plpgsql security definer set search_path = public as $$
begin
  if not puede_ver_jugador(jid) then return; end if;          -- sin error: no revela si el uuid existe
  return query select * from jugador where id = jid;
  perform _log_acceso(jid, 'ficha');
end $$;

create function listar_jugadores(p_seleccion text default null) returns setof jugador language plpgsql security definer set search_path = public as $$
declare n int;
begin
  select count(*) into n from jugador j where puede_ver_jugador(j.id)
     and (p_seleccion is null or exists (select 1 from pertenencia p where p.jugador_id = j.id and p.seleccion_id = p_seleccion and p.hasta is null));
  if n = 0 then return; end if;
  return query select j.* from jugador j where puede_ver_jugador(j.id)
     and (p_seleccion is null or exists (select 1 from pertenencia p where p.jugador_id = j.id and p.seleccion_id = p_seleccion and p.hasta is null))
     order by j.apellidos, j.nombre;
  perform _log_listado(n);
end $$;

-- Consulta del registro con recuento de listados (cambia el tipo devuelto: se recrea) y puerta del compromiso.
drop function consultar_accesos(uuid, uuid, timestamptz, timestamptz);
create function consultar_accesos(p_jugador uuid default null, p_usuario uuid default null,
                                  p_desde timestamptz default now() - interval '30 days', p_hasta timestamptz default now())
returns table (id bigint, en timestamptz, usuario_id uuid, usuario text, jugador_id uuid, jugador text, ambito text, n int)
language plpgsql security definer set search_path = public as $$
begin
  if not (es_admin() or es_auditor()) then raise exception 'solo administración o auditoría'; end if;
  if not compromiso_ok() then raise exception 'compromiso del personal no aceptado'; end if;
  perform _log_acceso(p_jugador, 'consulta_registro');
  return query
    select a.id, a.en, a.usuario_id, p.nombre, a.jugador_id, j.nombre || ' ' || j.apellidos, a.ambito, a.n
      from acceso a left join perfil p on p.id = a.usuario_id left join jugador j on j.id = a.jugador_id
     where (p_jugador is null or a.jugador_id = p_jugador) and (p_usuario is null or a.usuario_id = p_usuario)
       and a.en between p_desde and p_hasta
     order by a.en desc limit 1000;
end $$;

-- Alerta por volumen: quién ha leído muchos jugadores distintos (o listados grandes) en la ventana.
-- Los valores por defecto (24 h, 50) son técnicos y ajustables, NO un umbral legal.
create function anomalias_acceso(p_horas int default 24, p_umbral int default 50)
returns table (usuario_id uuid, usuario text, jugadores_distintos bigint, listado_maximo int)
language plpgsql security definer set search_path = public as $$
begin
  if not (es_admin() or es_auditor()) then raise exception 'solo administración o auditoría'; end if;
  if not compromiso_ok() then raise exception 'compromiso del personal no aceptado'; end if;
  perform _log_acceso(null, 'consulta_registro');
  return query
    select a.usuario_id, p.nombre, count(distinct a.jugador_id), max(a.n)
      from acceso a left join perfil p on p.id = a.usuario_id
     where a.en > now() - make_interval(hours => p_horas) and a.ambito in ('ficha','evaluaciones','exportacion','listado')
     group by a.usuario_id, p.nombre
    having count(distinct a.jugador_id) >= p_umbral or coalesce(max(a.n), 0) >= p_umbral
     order by 3 desc;
end $$;

-- ============ H-05 · Enlaces de vídeo: solo https y solo dominios autorizados ============
-- Lista de dominios vacía = ningún enlace admitido (cerrado por defecto). Los enlaces deben ser privados (con acceso restringido o caducidad):
-- eso no se puede comprobar desde la base y debe garantizarlo el servicio de alojamiento.
create table dominio_permitido (
  dominio text primary key check (dominio = lower(dominio) and dominio ~ '^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$'),
  añadido_por uuid default auth.uid(), en timestamptz not null default now()
);
alter table dominio_permitido enable row level security;
revoke delete on dominio_permitido from authenticated;
create policy dominio_ver on dominio_permitido for select using (activo());
create policy dominio_adm on dominio_permitido for all using (es_admin()) with check (es_admin());

alter table evaluacion add constraint evidencia_url_formato check (evidencia_url is null or (
  length(evidencia_url) <= 2048
  and evidencia_url ~* '^https://[a-z0-9]([a-z0-9.-]*[a-z0-9])?(:[0-9]{1,5})?(/[^[:space:]<>"''\\]*)?$'));

create function evaluacion_url_dominio() returns trigger language plpgsql as $$
declare host text;
begin
  if new.evidencia_url is not null then
    host := lower(substring(new.evidencia_url from '^https://([^/:?#]+)'));
    if not exists (select 1 from dominio_permitido d where host = d.dominio or host like '%.' || d.dominio) then
      raise exception 'dominio no autorizado para enlaces de vídeo o imagen';
    end if;
  end if;
  return new;
end $$;
create trigger eval_url_dominio before insert on evaluacion for each row execute function evaluacion_url_dominio();

-- ============ Privilegios de las funciones nuevas ============
revoke execute on function entorno_sintetico, acceso_datos_menores, traspasar_jugador, ver_jugador, listar_jugadores, anomalias_acceso,
  consultar_accesos, _log_listado, exportar_jugador, activar_datos_reales from public, anon;
revoke execute on function _log_listado from authenticated;
grant execute on function entorno_sintetico, acceso_datos_menores, traspasar_jugador, ver_jugador, listar_jugadores, anomalias_acceso,
  consultar_accesos, exportar_jugador, activar_datos_reales to authenticated;


-- =====================================================================
-- 07_correcciones_auditoria_bloque_b.sql
-- =====================================================================
-- RedSala · correcciones de la auditoría (bloque B) · v0.7
-- Ver auditoria/01_Informe_Auditoria_Privacidad_y_Menores_v1.md §3. Probado en local (PGlite); NO en Supabase real.

-- ============ H-04 · Los privilegios (admin, coordinación, auditor) no son visibles para los compañeros ============
-- Antes un compañero de selección podía leer es_admin / ve_global / es_auditor de otro miembro.
revoke select on perfil from authenticated;
grant select (id, nombre, cargo, titulacion, activo) on perfil to authenticated;

create function mi_perfil() returns table (id uuid, nombre text, cargo text, titulacion text, activo boolean, es_admin boolean, ve_global boolean, es_auditor boolean)
language sql stable security definer set search_path = public as
  $$ select p.id, p.nombre, p.cargo, p.titulacion, p.activo, p.es_admin, p.ve_global, p.es_auditor from perfil p where p.id = auth.uid() $$;
create function admin_listar_perfiles() returns table (id uuid, nombre text, cargo text, titulacion text, activo boolean, es_admin boolean, ve_global boolean, es_auditor boolean)
language plpgsql stable security definer set search_path = public as $$
begin
  if not es_admin() then raise exception 'solo administración'; end if;
  return query select p.id, p.nombre, p.cargo, p.titulacion, p.activo, p.es_admin, p.ve_global, p.es_auditor from perfil p order by p.nombre;
end $$;

-- ============ H-06 · Una corrección solo puede enlazar con una evaluación del mismo jugador que el autor puede ver ============
-- Mismo mensaje para "no existe", "es de otro jugador" y "no la ves": no sirve de oráculo de existencia.
create function evaluacion_valida_correccion() returns trigger language plpgsql security definer set search_path = public as $$
declare e evaluacion;
begin
  if new.corrige_a is not null then
    select * into e from evaluacion where id = new.corrige_a;
    if not found or e.jugador_id <> new.jugador_id or not evaluacion_visible(e) then raise exception 'corrección no válida'; end if;
  end if;
  return new;
end $$;
create trigger eval_correccion before insert on evaluacion for each row execute function evaluacion_valida_correccion();

-- ============ H-07 · "Anonimizar" pasa a llamarse seudonimización y elimina más cuasi-identificadores ============
-- Conserva: año de nacimiento, indicador de portero y niveles técnicos. Mientras existan pertenencias (selección, temporada) y el id,
-- NO es anonimato estricto. Para una solicitud de supresión, el modo por defecto recomendado es 'borrar'.
create function motivos_supresion() returns text[] language sql immutable as
  $$ select array['solicitud_titular','solicitud_representante','fin_de_finalidad','plazo_de_conservacion','orden_de_autoridad','error_de_alta'] $$;
alter table supresion drop constraint supresion_tipo_check;
update supresion set tipo = 'jugador_seudonimizar' where tipo = 'jugador_anonimizar';
alter table supresion add constraint supresion_tipo_check check (tipo in ('jugador_seudonimizar','jugador_borrar','texto_evaluacion'));
alter table supresion add constraint supresion_motivo_codigo check (motivo = any (motivos_supresion()));    -- sin texto libre: no puede contener datos personales

create or replace function _aplicar_supresiones() returns int language plpgsql security definer set search_path = public as $$
declare n int := 0; s record;
begin
  for s in select * from supresion order by en loop
    if s.tipo = 'jugador_seudonimizar' then
      update jugador set nombre = '[seudonimizado]', apellidos = '[seudonimizado]', nacimiento = date_trunc('year', nacimiento)::date,
             club_actual = null, localidad = null, perfil_juego = null, demarcacion_principal = null, demarcaciones_sec = null, pierna = null,
             anonimizado_en = coalesce(anonimizado_en, now())
        where id = s.jugador_id;
      update evaluacion set observacion = null, evidencia_url = null, aspectos_mejora = null, proximo_objetivo = null where jugador_id = s.jugador_id;
      delete from convocado_nota where jugador_id = s.jugador_id;
      update lista_jugador set club = '[suprimido]', club_matriz = null, club_nivel = null where jugador_id = s.jugador_id;
      update consentimiento set evidencia_ref = '[suprimida]' where jugador_id = s.jugador_id;          -- se conserva la constancia, no la referencia al original
    elsif s.tipo = 'jugador_borrar' then
      delete from lista_jugador where jugador_id = s.jugador_id;
      delete from convocado where jugador_id = s.jugador_id;
      delete from evaluacion where jugador_id = s.jugador_id;
      delete from consentimiento where jugador_id = s.jugador_id;
      delete from pertenencia where jugador_id = s.jugador_id;
      delete from jugador where id = s.jugador_id;
    else
      update evaluacion set observacion = null, evidencia_url = null, aspectos_mejora = null, proximo_objetivo = null where id = s.evaluacion_id;
    end if;
    n := n + 1;
  end loop;
  return n;
end $$;
revoke execute on function _aplicar_supresiones from public, anon, authenticated;

create or replace function suprimir_jugador(jid uuid, modo text, p_motivo text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not es_admin() then raise exception 'solo administración'; end if;
  if modo = 'anonimizar' then raise exception 'modo retirado: usar seudonimizar (no es anonimato estricto) o borrar'; end if;
  if modo not in ('seudonimizar','borrar') then raise exception 'modo no válido: usar seudonimizar o borrar'; end if;
  if p_motivo is null or p_motivo <> all (motivos_supresion()) then raise exception 'motivo no válido: usar uno de %', array_to_string(motivos_supresion(), ', '); end if;
  if not exists (select 1 from jugador where id = jid) then raise exception 'jugador inexistente'; end if;
  insert into supresion (tipo, jugador_id, motivo, ejecutada_por) values ('jugador_' || modo, jid, p_motivo, auth.uid());
  perform _aplicar_supresiones();
  insert into auditoria (usuario_id, accion, tabla, registro, detalle)
    values (auth.uid(), 'SUPRIMIR', 'jugador', jid::text, jsonb_build_object('modo', modo, 'motivo', p_motivo));
end $$;

create or replace function suprimir_texto_evaluacion(eid uuid, p_motivo text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not es_admin() then raise exception 'solo administración'; end if;
  if p_motivo is null or p_motivo <> all (motivos_supresion()) then raise exception 'motivo no válido: usar uno de %', array_to_string(motivos_supresion(), ', '); end if;
  if not exists (select 1 from evaluacion where id = eid) then raise exception 'evaluación inexistente'; end if;
  insert into supresion (tipo, evaluacion_id, motivo, ejecutada_por) values ('texto_evaluacion', eid, p_motivo, auth.uid());
  perform _aplicar_supresiones();
  insert into auditoria (usuario_id, accion, tabla, registro, detalle)
    values (auth.uid(), 'SUPRIMIR', 'evaluacion', eid::text, jsonb_build_object('motivo', p_motivo));
end $$;

-- ============ H-08 · Las funciones auxiliares ya no sirven de oráculo sobre menores ajenos ============
-- sin_pertenencia pasa a un esquema que la API de Supabase no expone (por defecto solo expone 'public'): las políticas la siguen usando,
-- pero un usuario ya no puede llamarla por RPC para comprobar si un uuid existe. consentimiento_vigente (más abajo) se queda en
-- public, pero solo responde sobre jugadores que el usuario puede ver.
create schema privado;
grant usage on schema privado to authenticated;
alter function sin_pertenencia(uuid) set schema privado;
grant execute on function privado.sin_pertenencia(uuid) to authenticated;
revoke execute on function privado.sin_pertenencia(uuid) from public, anon;
create or replace function puede_ver_jugador(jid uuid) returns boolean language sql stable security definer set search_path = public as
  $$ select activo() and compromiso_ok() and (
       (ve_global() and (es_admin() or exists (select 1 from pertenencia pe join seleccion s on s.id = pe.seleccion_id join perfil pf on pf.id = auth.uid()
                                                where pe.jugador_id = jid and s.rama = any(pf.ramas))))
       or exists (select 1 from jugador j where j.id = jid and j.creado_por = auth.uid() and privado.sin_pertenencia(jid))
       or exists (select 1 from pertenencia p where p.jugador_id = jid and en_seleccion(p.seleccion_id))) $$;
create or replace function puede_editar_jugador(jid uuid) returns boolean language sql stable security definer set search_path = public as
  $$ select activo() and compromiso_ok() and (es_admin()
       or exists (select 1 from jugador j where j.id = jid and j.creado_por = auth.uid() and privado.sin_pertenencia(jid))
       or exists (select 1 from pertenencia p where p.jugador_id = jid and p.hasta is null and en_seleccion(p.seleccion_id,'jugadores:editar'))) $$;

-- ============ H-16 · El consentimiento otorgado exige doble control (quien lo registra no lo verifica) ============
alter table consentimiento add column verificado_por uuid, add column verificado_en timestamptz;
revoke insert on consentimiento from authenticated;
grant insert (jugador_id, documento_id, resultado, otorgante, evidencia_ref, fecha, registrado_por) on consentimiento to authenticated;
drop policy consent_alta on consentimiento;
create policy consent_alta on consentimiento for insert with check (
  puede_editar_jugador(jugador_id) and registrado_por = auth.uid()
  and (resultado = 'informado' or coalesce(trim(evidencia_ref), '') <> ''));         -- consentimiento o denegación: obligatoria la referencia al original

create function verificar_consentimiento(cid uuid) returns void language plpgsql security definer set search_path = public as $$
declare c consentimiento;
begin
  select * into c from consentimiento where id = cid;
  if not found then raise exception 'consentimiento inexistente'; end if;
  if not puede_editar_jugador(c.jugador_id) then raise exception 'sin permiso'; end if;
  if c.registrado_por = auth.uid() then raise exception 'lo debe verificar una persona distinta de quien lo registró'; end if;
  if c.resultado = 'informado' then raise exception 'solo se verifican consentimientos otorgados o denegados'; end if;
  update consentimiento set verificado_por = auth.uid(), verificado_en = now() where id = cid and verificado_por is null;
  insert into auditoria (usuario_id, accion, tabla, registro, detalle) values (auth.uid(), 'VERIFICAR', 'consentimiento', cid::text, '{}');
end $$;

-- Vigente = último registro 'otorgado', verificado, de un documento aprobado, sin revocar. Y solo responde sobre jugadores que el usuario ve (H-08).
create or replace function consentimiento_vigente(jid uuid, p_tipo text) returns boolean language sql stable security definer set search_path = public as $$
  select puede_ver_jugador(jid) and coalesce((select c.resultado = 'otorgado' and c.revocado_en is null and c.verificado_por is not null
                     from consentimiento c join documento_legal d on d.id = c.documento_id
                    where c.jugador_id = jid and d.tipo = p_tipo and d.aprobado_por is not null
                    order by c.creado_en desc limit 1), false) $$;

-- ============ H-17 · El documento guarda su texto y la huella se calcula, no se declara ============
alter table documento_legal add column texto text;
create function documento_fija_huella() returns trigger language plpgsql as $$
begin
  if new.texto is null or length(trim(new.texto)) = 0 then raise exception 'el documento debe incluir su texto'; end if;
  new.sha256 := encode(sha256(convert_to(new.texto, 'UTF8')), 'hex');
  return new;
end $$;
create trigger documento_huella before insert or update on documento_legal for each row execute function documento_fija_huella();

-- ============ H-13 · Texto libre: límites y bloqueo de términos de salud ============
-- Heurística de apoyo, NO una garantía: detecta términos evidentes (con o sin tilde) para evitar el descuido; no detecta sinónimos ni errores.
create function texto_sensible(t text) returns boolean language sql immutable as $$
  select coalesce(translate(lower(t), 'áéíóúü', 'aeiouu') ~
    '\m(lesion[a-z]*|dolor(es)?|molestias?|fractur[a-z]*|esguince|desgarr[a-z]*|tendinitis|operacion|operad[oa]s?|cirugia|enferm[a-z]*|diagnostic[a-z]*|medicacion|medicament[a-z]*|alergi[a-z]*|asma|diabet[a-z]*|epilep[a-z]*|tdah|autis[a-z]*|depresi[a-z]*|ansiedad|psicolog[a-z]*|psiquiatr[a-z]*|discapacidad|covid|medic[oa]s?|baja medica)\M', false) $$;
-- Los límites son técnicos y ajustables.
alter table evaluacion add constraint eval_longitud check (length(observacion) <= 1000 and length(aspectos_mejora) <= 500 and length(proximo_objetivo) <= 500);
alter table convocado_nota add constraint nota_longitud check (length(nota) <= 300);
alter table sesion add constraint sesion_longitud check (length(plan::text) <= 20000 and length(registro_posterior::text) <= 20000);

create function eval_sin_salud() returns trigger language plpgsql as $$
begin
  if texto_sensible(new.observacion) or texto_sensible(new.aspectos_mejora) or texto_sensible(new.proximo_objetivo) then
    raise exception 'el texto parece contener datos de salud o similares: RedSala no los almacena. Reformúlalo sin ellos';
  end if;
  return new;
end $$;
create function nota_sin_salud() returns trigger language plpgsql as $$
begin
  if texto_sensible(new.nota) then
    raise exception 'el texto parece contener datos de salud o similares: RedSala no los almacena. Reformúlalo sin ellos';
  end if;
  return new;
end $$;
create function sesion_sin_salud() returns trigger language plpgsql as $$
begin
  if texto_sensible(new.plan::text) or texto_sensible(new.registro_posterior::text) then
    raise exception 'el texto parece contener datos de salud o similares: RedSala no los almacena. Reformúlalo sin ellos';
  end if;
  return new;
end $$;
create trigger eval_texto_sensible before insert on evaluacion for each row execute function eval_sin_salud();
create trigger nota_texto_sensible before insert or update on convocado_nota for each row execute function nota_sin_salud();
create trigger sesion_texto_sensible before insert or update on sesion for each row execute function sesion_sin_salud();

-- ============ H-14 · Una sesión compartida no incluye el registro de lo ocurrido y solo la ve el personal ============
create function sesion_compartida_sin_registro() returns trigger language plpgsql as $$
begin
  if new.visibilidad in ('todas','plataforma') and new.registro_posterior is not null then
    raise exception 'una sesión compartida con otras selecciones no puede incluir el registro posterior (lo ocurrido en la sesión)';
  end if;
  return new;
end $$;
create trigger sesion_regla_compartida before insert or update on sesion for each row execute function sesion_compartida_sin_registro();
drop policy sesion_ver on sesion;
create policy sesion_ver on sesion for select using (acceso_datos_menores() and (
  autor_id = auth.uid() or es_admin()
  or (visibilidad = 'seleccion' and en_seleccion(seleccion_id))
  or (visibilidad in ('todas','plataforma') and (ve_global() or exists (select 1 from miembro m where m.usuario_id = auth.uid())))));

-- ============ Privilegios de las funciones nuevas ============
revoke execute on function mi_perfil, admin_listar_perfiles, verificar_consentimiento, suprimir_jugador, suprimir_texto_evaluacion, motivos_supresion
  from public, anon;
grant execute on function mi_perfil, admin_listar_perfiles, verificar_consentimiento, suprimir_jugador, suprimir_texto_evaluacion, motivos_supresion
  to authenticated;


-- =====================================================================
-- 08_seguridad_operativa_bloque_c.sql
-- =====================================================================
-- RedSala · seguridad operativa (bloque C de la auditoría) · v0.8
-- Probado en local (PGlite); NO en Supabase real. Lo que depende de la configuración del proveedor (límite de intentos de acceso,
-- caducidad de sesión, MFA disponible) NO se puede imponer desde aquí: ver auditoria/05_lista_verificacion_supabase.md.

-- ============ MFA exigida a los roles con más alcance (y opcionalmente a todo el personal) ============
-- Usa la reclamación `aal` del JWT (nivel de aseguramiento de la autenticación; 'aal2' = segundo factor verificado), según la
-- documentación de Supabase Auth. NO verificado con tokens reales. En entorno sintético no se exige.
create function mfa_ok() returns boolean language sql stable security definer set search_path = public as
  $$ select entorno_sintetico() or coalesce(auth.jwt() ->> 'aal', '') = 'aal2' $$;
create function mfa_todos() returns boolean language sql stable security definer set search_path = public as
  $$ select exists (select 1 from configuracion where clave = 'mfa_todo_el_personal' and valor = 'true') $$;

create or replace function es_admin() returns boolean language sql stable security definer set search_path = public as
  $$ select mfa_ok() and coalesce((select es_admin and activo from perfil where id = auth.uid()), false) $$;
create or replace function es_auditor() returns boolean language sql stable security definer set search_path = public as
  $$ select mfa_ok() and coalesce((select es_auditor and activo from perfil where id = auth.uid()), false) $$;
create or replace function ve_global() returns boolean language sql stable security definer set search_path = public as
  $$ select mfa_ok() and compromiso_ok() and coalesce((select (ve_global or es_admin) and activo from perfil where id = auth.uid()), false) $$;
create or replace function compromiso_ok() returns boolean language sql stable security definer set search_path = public as $$
  select entorno_sintetico()
      or (exists (select 1 from aceptacion_documento a where a.usuario_id = auth.uid() and a.documento_id = documento_vigente('compromiso_personal'))
          and (not mfa_todos() or coalesce(auth.jwt() ->> 'aal', '') = 'aal2')) $$;

-- Claves de configuración que puede fijar administración (se amplían con las del bloque C)
create or replace function admin_fijar_configuracion(p_clave text, p_valor text) returns void language plpgsql security definer set search_path = public as $$
begin
  if not es_admin() then raise exception 'solo administración'; end if;
  if p_clave not in ('responsable_tratamiento','contacto_proteccion_datos','limite_lecturas_hora','mfa_todo_el_personal') then raise exception 'clave no permitida'; end if;
  if coalesce(trim(p_valor), '') = '' then raise exception 'valor vacío'; end if;
  if p_clave = 'limite_lecturas_hora' and (p_valor !~ '^[0-9]{2,5}$' or p_valor::int < 10) then raise exception 'limite_lecturas_hora: entero entre 10 y 99999'; end if;
  if p_clave = 'mfa_todo_el_personal' and p_valor not in ('true','false') then raise exception 'mfa_todo_el_personal: true o false'; end if;
  insert into configuracion values (p_clave, p_valor) on conflict (clave) do update set valor = excluded.valor;
  insert into auditoria (usuario_id, accion, tabla, registro, detalle) values (auth.uid(), 'CONFIGURAR', 'configuracion', p_clave, '{}');
end $$;

-- ============ Freno de lecturas por usuario y hora ============
-- Corta la extracción masiva por las funciones de lectura (ver_jugador, listar_jugadores, leer_evaluaciones). El valor por defecto
-- (300/hora) es técnico y ajustable con admin_fijar_configuracion('limite_lecturas_hora', ...); NO es un umbral legal.
-- Límite conocido: la excepción deshace la transacción, así que el intento bloqueado no queda en `acceso`; lo registra el proveedor.
create function limite_lecturas_hora() returns int language sql stable security definer set search_path = public as
  $$ select coalesce((select valor::int from configuracion where clave = 'limite_lecturas_hora'), 300) $$;
create function _control_volumen(p_n int, jid uuid default null, p_ambito text default null) returns void language plpgsql security definer set search_path = public as $$
declare usado int;
begin
  -- releer la misma ficha dentro de la ventana de 15 min no consume cupo (tampoco queda registrado de nuevo)
  if jid is not null and exists (select 1 from acceso where usuario_id = auth.uid() and jugador_id = jid and ambito = p_ambito and en > now() - interval '15 minutes') then return; end if;
  select coalesce(sum(case when ambito = 'listado' then n else 1 end), 0) into usado
    from acceso where usuario_id = auth.uid() and en > now() - interval '1 hour' and ambito in ('ficha','evaluaciones','listado');
  if usado + p_n > limite_lecturas_hora() then raise exception 'límite de lecturas por hora alcanzado'; end if;
end $$;

create or replace function ver_jugador(jid uuid) returns setof jugador language plpgsql security definer set search_path = public as $$
begin
  if not puede_ver_jugador(jid) then return; end if;
  perform _control_volumen(1, jid, 'ficha');
  return query select * from jugador where id = jid;
  perform _log_acceso(jid, 'ficha');
end $$;
create or replace function listar_jugadores(p_seleccion text default null) returns setof jugador language plpgsql security definer set search_path = public as $$
declare n int;
begin
  select count(*) into n from jugador j where puede_ver_jugador(j.id)
     and (p_seleccion is null or exists (select 1 from pertenencia p where p.jugador_id = j.id and p.seleccion_id = p_seleccion and p.hasta is null));
  if n = 0 then return; end if;
  perform _control_volumen(n);
  return query select j.* from jugador j where puede_ver_jugador(j.id)
     and (p_seleccion is null or exists (select 1 from pertenencia p where p.jugador_id = j.id and p.seleccion_id = p_seleccion and p.hasta is null))
     order by j.apellidos, j.nombre;
  perform _log_listado(n);
end $$;
create or replace function leer_evaluaciones(jid uuid) returns setof evaluacion language plpgsql security definer set search_path = public as $$
begin
  perform _control_volumen(1, jid, 'evaluaciones');
  return query select e.* from evaluacion e where e.jugador_id = jid and evaluacion_visible(e) order by e.fecha desc, e.id;
  if found then perform _log_acceso(jid, 'evaluaciones'); end if;
end $$;

-- ============ Revisión periódica de accesos, pruebas de restauración y formación ============
create table revision_accesos (
  id uuid primary key default gen_random_uuid(),
  revisado_por uuid not null, desde date not null, hasta date not null,
  resultado text not null check (resultado in ('sin_incidencias','con_incidencias')),
  incidencias int not null default 0 check (incidencias >= 0),
  creado_en timestamptz not null default now(),
  check (hasta >= desde), check ((resultado = 'sin_incidencias') = (incidencias = 0))
);
create table prueba_restauracion (
  id uuid primary key default gen_random_uuid(),
  realizada_por uuid not null, resultado text not null check (resultado in ('correcta','fallida')),
  referencia text,                                  -- identificador del informe de la prueba (sin datos personales)
  creado_en timestamptz not null default now()
);
create table formacion_personal (
  id uuid primary key default gen_random_uuid(),
  usuario_id uuid not null references perfil,
  tema text not null check (tema in ('proteccion_datos','proteccion_menores','seguridad_basica')),
  version int not null default 1, fecha date not null default current_date,
  registrado_por uuid not null, creado_en timestamptz not null default now()
);
alter table revision_accesos enable row level security;
alter table prueba_restauracion enable row level security;
alter table formacion_personal enable row level security;
revoke all on revision_accesos, prueba_restauracion, formacion_personal from authenticated;
grant select on revision_accesos, prueba_restauracion, formacion_personal to authenticated;       -- alta solo por funciones
create policy revacc_ver on revision_accesos for select using (es_admin() or es_auditor());
create policy pruebares_ver on prueba_restauracion for select using (es_admin() or es_auditor());
create policy formacion_ver on formacion_personal for select using (usuario_id = auth.uid() or es_admin() or es_auditor());

create function registrar_revision_accesos(p_desde date, p_hasta date, p_resultado text, p_incidencias int default 0) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not (es_admin() or es_auditor()) then raise exception 'solo administración o auditoría'; end if;
  insert into revision_accesos (revisado_por, desde, hasta, resultado, incidencias) values (auth.uid(), p_desde, p_hasta, p_resultado, p_incidencias);
  insert into auditoria (usuario_id, accion, tabla, registro, detalle) values (auth.uid(), 'REVISAR', 'acceso', p_desde::text || '/' || p_hasta::text, jsonb_build_object('resultado', p_resultado));
end $$;
create function registrar_prueba_restauracion(p_resultado text, p_referencia text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not (es_admin() or es_auditor()) then raise exception 'solo administración o auditoría'; end if;
  insert into prueba_restauracion (realizada_por, resultado, referencia) values (auth.uid(), p_resultado, p_referencia);
end $$;
create function registrar_formacion(uid uuid, p_tema text, p_version int default 1) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not es_admin() then raise exception 'solo administración'; end if;
  insert into formacion_personal (usuario_id, tema, version, registrado_por) values (uid, p_tema, p_version, auth.uid());
end $$;

-- Panel de alertas operativas (admin o auditor). Los plazos (35 / 100 / 365 días, 7 días) son técnicos y ajustables, no legales.
create function alertas_operativas() returns table (codigo text, gravedad text, valor int, mensaje text)
language plpgsql stable security definer set search_path = public as $$
declare vig uuid := documento_vigente('compromiso_personal'); v int;
begin
  if not (es_admin() or es_auditor()) then raise exception 'solo administración o auditoría'; end if;
  if not exists (select 1 from perfil where es_auditor and activo) then
    return query select 'sin_auditor', 'alta', 0, 'No hay ningún auditor activo designado'; end if;
  if not exists (select 1 from revision_accesos where creado_en > now() - interval '35 days') then
    return query select 'revision_accesos_vencida', 'alta', 0, 'Sin revisión del registro de accesos en los últimos 35 días'; end if;
  if not exists (select 1 from prueba_restauracion where resultado = 'correcta' and creado_en > now() - interval '100 days') then
    return query select 'prueba_restauracion_vencida', 'media', 0, 'Sin prueba de restauración correcta en los últimos 100 días'; end if;
  if vig is not null then
    select count(*) into v from perfil p where p.activo and exists (select 1 from miembro m where m.usuario_id = p.id)
       and not exists (select 1 from aceptacion_documento a where a.usuario_id = p.id and a.documento_id = vig);
    if v > 0 then return query select 'compromiso_sin_aceptar', 'media', v, 'Personal activo que no ha aceptado el compromiso vigente'; end if;
  end if;
  select count(*) into v from consentimiento where resultado = 'otorgado' and verificado_por is null and creado_en < now() - interval '7 days';
  if v > 0 then return query select 'consentimientos_sin_verificar', 'media', v, 'Consentimientos otorgados sin verificar desde hace más de 7 días'; end if;
  select count(*) into v from perfil p where p.activo and exists (select 1 from miembro m where m.usuario_id = p.id)
     and not exists (select 1 from formacion_personal f where f.usuario_id = p.id and f.tema = 'proteccion_datos' and f.fecha > current_date - 365);
  if v > 0 then return query select 'formacion_vencida', 'media', v, 'Personal activo sin formación en protección de datos en los últimos 365 días'; end if;
  if not entorno_sintetico() and not datos_reales_activos() then
    return query select 'entorno_sin_activar', 'info', 0, 'Entorno no declarado: la plataforma está cerrada para el personal'; end if;
end $$;

revoke execute on function mfa_ok, mfa_todos, limite_lecturas_hora, _control_volumen, registrar_revision_accesos, registrar_prueba_restauracion,
  registrar_formacion, alertas_operativas, admin_fijar_configuracion, ver_jugador, listar_jugadores, leer_evaluaciones from public, anon;
revoke execute on function _control_volumen from authenticated;
grant execute on function mfa_ok, mfa_todos, limite_lecturas_hora, registrar_revision_accesos, registrar_prueba_restauracion,
  registrar_formacion, alertas_operativas, admin_fijar_configuracion, ver_jugador, listar_jugadores, leer_evaluaciones to authenticated;


-- =====================================================================
-- 09_secciones_futbol_sala.sql
-- =====================================================================
-- RedSala · secciones de fútbol sala: partidos y estadísticas, rivales y scouting, informes, ABP (catálogo vacío para el grupo de trabajo),
-- porteros e importación de calendarios · v0.9. Probado en local (PGlite); NO en Supabase real.
-- Principios: los datos sobre menores se leen solo por funciones que dejan registro; todo pasa por la puerta del compromiso y la MFA;
-- el texto libre tiene límites y bloqueo de términos de salud; no se guardan datos personales de jugadores RIVALES (también son menores).

-- ============ Permisos nuevos y ámbitos de registro ============
create or replace function catalogo_permisos() returns text[] language sql immutable as
  $$ select array['jugadores:editar','evaluar','evaluar:ver','calendario:editar','convocar','sesiones:editar','partidos:editar','informes:editar','abp:editar','mdj:editar'] $$;
alter table acceso drop constraint acceso_ambito_check;
alter table acceso add constraint acceso_ambito_check check (ambito in ('ficha','evaluaciones','exportacion','consulta_registro','listado','estadisticas','informes'));

-- El freno de lecturas y las alertas pasan a contar también estadísticas e informes.
create or replace function _control_volumen(p_n int, jid uuid default null, p_ambito text default null) returns void language plpgsql security definer set search_path = public as $$
declare usado int;
begin
  if jid is not null and exists (select 1 from acceso where usuario_id = auth.uid() and jugador_id = jid and ambito = p_ambito and en > now() - interval '15 minutes') then return; end if;
  select coalesce(sum(case when ambito = 'listado' then n else 1 end), 0) into usado
    from acceso where usuario_id = auth.uid() and en > now() - interval '1 hour' and ambito in ('ficha','evaluaciones','listado','estadisticas','informes');
  if usado + p_n > limite_lecturas_hora() then raise exception 'límite de lecturas por hora alcanzado'; end if;
end $$;
revoke execute on function _control_volumen from public, anon, authenticated;
create or replace function anomalias_acceso(p_horas int default 24, p_umbral int default 50)
returns table (usuario_id uuid, usuario text, jugadores_distintos bigint, listado_maximo int)
language plpgsql security definer set search_path = public as $$
begin
  if not (es_admin() or es_auditor()) then raise exception 'solo administración o auditoría'; end if;
  if not compromiso_ok() then raise exception 'compromiso del personal no aceptado'; end if;
  perform _log_acceso(null, 'consulta_registro');
  return query
    select a.usuario_id, p.nombre, count(distinct a.jugador_id), max(a.n)
      from acceso a left join perfil p on p.id = a.usuario_id
     where a.en > now() - make_interval(hours => p_horas) and a.ambito in ('ficha','evaluaciones','exportacion','listado','estadisticas','informes')
     group by a.usuario_id, p.nombre
    having count(distinct a.jugador_id) >= p_umbral or coalesce(max(a.n), 0) >= p_umbral
     order by 3 desc;
end $$;
grant execute on function anomalias_acceso to authenticated;
revoke execute on function anomalias_acceso from public, anon;

-- ============ Ayudas ============
-- Personal (con un permiso concreto o seleccionador de alguna selección) que ha pasado la puerta del compromiso/MFA.
create function personal_con(perm text) returns boolean language sql stable security definer set search_path = public as $$
  select acceso_datos_menores() and exists (select 1 from miembro m join perfil p on p.id = m.usuario_id
    where m.usuario_id = auth.uid() and p.activo and (perm is null or perm = any(m.permisos) or perm = any(permisos_base_rol(m.rol_tecnico)))) $$;
create function es_personal() returns boolean language sql stable security definer set search_path = public as
  $$ select ve_global() or personal_con(null) $$;
-- Dorsales y números de jugadores rivales (menores): se rechazan en el texto de scouting. Heurística, no garantía.
create function texto_con_dorsal(t text) returns boolean language sql immutable as $$
  select coalesce(translate(lower(t), 'áéíóú', 'aeiou') ~ '(#\s*[0-9]{1,2}|\m(dorsal|dorsales|numero|nro)\s*[0-9]{1,2}\M)', false) $$;

-- ============ 1. Rivales y scouting (solo información COLECTIVA) ============
create table rival (
  id uuid primary key default gen_random_uuid(),
  nombre text not null check (length(trim(nombre)) between 2 and 80) unique,
  creado_por uuid references perfil default auth.uid(), creado_en timestamptz not null default now()
);

-- ============ 2. Partidos y estadísticas ============
create table partido (
  id uuid primary key default gen_random_uuid(),
  evento_id uuid references evento, seleccion_id text not null references seleccion, temporada_id text not null references temporada,
  rival_id uuid references rival, competicion text check (length(competicion) <= 80), fecha date not null, local boolean,
  estado text not null default 'programado' check (estado in ('programado','jugado','suspendido')),
  goles_favor int check (goles_favor >= 0), goles_contra int check (goles_contra >= 0),
  resumen text check (length(resumen) <= 600),
  creado_por uuid references perfil default auth.uid(), creado_en timestamptz not null default now(),
  check (estado = 'jugado' or (goles_favor is null and goles_contra is null))
);
create table partido_jugador (
  partido_id uuid not null references partido on delete cascade, jugador_id uuid not null references jugador,
  titular boolean not null default false, minutos int check (minutos between 0 and 60),
  goles int not null default 0 check (goles >= 0), asistencias int not null default 0 check (asistencias >= 0),
  faltas int not null default 0 check (faltas >= 0), amarillas int not null default 0 check (amarillas >= 0), rojas int not null default 0 check (rojas >= 0),
  primary key (partido_id, jugador_id)
);
create table scouting_rival (
  id uuid primary key default gen_random_uuid(),
  rival_id uuid not null references rival, seleccion_id text not null references seleccion, partido_id uuid references partido,
  fecha date not null default current_date,
  sistema text check (sistema in ('2-2','3-1','4-0','otro')), defensa text check (defensa in ('individual','zonal','mixta','alternativa')),
  usa_portero_jugador boolean,
  abp_observadas text check (length(abp_observadas) <= 600), fortalezas text check (length(fortalezas) <= 500), debilidades text check (length(debilidades) <= 500),
  creado_por uuid references perfil default auth.uid(), creado_en timestamptz not null default now()
);

-- ============ 3. Informes ============
create table informe (
  id uuid primary key default gen_random_uuid(),
  tipo text not null check (tipo in ('individual','colectivo','partido','temporada')),
  seleccion_id text not null references seleccion, temporada_id text not null references temporada,
  jugador_id uuid references jugador, partido_id uuid references partido,
  titulo text not null default 'Informe' check (length(trim(titulo)) between 3 and 120),
  periodo_desde date, periodo_hasta date,
  secciones jsonb not null default '[]' check (jsonb_typeof(secciones) = 'array' and length(secciones::text) <= 20000),
  estado text not null default 'borrador' check (estado in ('borrador','cerrado')),
  autor_id uuid not null references perfil default auth.uid(), creado_en timestamptz not null default now(), cerrado_en timestamptz,
  check ((tipo = 'individual') = (jugador_id is not null)), check ((tipo = 'partido') = (partido_id is not null)),
  check (periodo_hasta is null or periodo_desde is null or periodo_hasta >= periodo_desde)
);

-- ============ 4. ABP: catálogo PREPARADO y vacío; el grupo de trabajo decide qué jugadas se incorporan ============
-- No se carga ninguna jugada. Las familias y los campos salen de 03_Modelo_ABP.md (v0.2, Nacional A/B): situaciones con lectura de la
-- defensa y funciones que ROTAN (sin especializar roles pronto). Flujo: propuesta (cualquiera con 'abp:editar') → decisión del grupo
-- (aprobada / retirada) registrada por coordinación o administración con la referencia al acta.
create table abp_jugada (
  id uuid primary key default gen_random_uuid(),
  familia text not null check (familia in ('saque_banda','esquina','falta','saque_centro','saque_porteria','portero_jugador','defensa_abp')),
  nombre text not null check (length(trim(nombre)) between 3 and 80),
  descripcion text check (length(descripcion) <= 1000),
  objetivo text check (objetivo in ('conservar','progresar','finalizar')),
  lectura_defensa text[] not null default '{}' check (lectura_defensa <@ array['individual','zonal','mixta','alternativa']),
  selecciones text[] not null default '{}' check (selecciones <@ array['u15','u17','u18','u19','u21','u15f','u17f','u18f','u19f','u21f']),   -- las categorías femeninas son las mismas (sufijo f)
  nivel text check (nivel in ('N1','N2','N3','N4','N5','N6')),
  funciones jsonb not null default '[]' check (jsonb_typeof(funciones) = 'array' and jsonb_array_length(funciones) <= 8 and length(funciones::text) <= 3000),
  video_url text check (video_url is null or (length(video_url) <= 2048 and video_url ~* '^https://[a-z0-9]([a-z0-9.-]*[a-z0-9])?(:[0-9]{1,5})?(/[^[:space:]<>"''\\]*)?$')),
  video_sin_menores boolean not null default false,   -- quien lo añade confirma que NO aparecen menores identificables (o que hay consentimiento de imagen)
  variantes text check (length(variantes) <= 600), errores_previstos text check (length(errores_previstos) <= 600), correcciones text check (length(correcciones) <= 600),
  estado text not null default 'propuesta' check (estado in ('propuesta','aprobada','retirada')),
  propuesta_por uuid references perfil default auth.uid(), propuesta_en timestamptz not null default now(),
  decidida_por uuid references perfil, decidida_en timestamptz, acta_ref text check (length(acta_ref) <= 120),
  sustituye_a uuid references abp_jugada,
  check (video_url is null or video_sin_menores),
  check (estado = 'propuesta' or (decidida_por is not null and decidida_en is not null and coalesce(trim(acta_ref), '') <> ''))
);

-- ============ 5. Importación de calendarios ============
create table importacion_calendario (
  id uuid primary key default gen_random_uuid(),
  seleccion_id text not null references seleccion, fuente text not null check (length(fuente) between 3 and 120),
  recibidos int not null, creados int not null, duplicados int not null,
  creado_por uuid references perfil default auth.uid(), creado_en timestamptz not null default now()
);

-- ============ Reglas de contenido (triggers) ============
create function partido_sin_salud() returns trigger language plpgsql as $$
begin if texto_sensible(new.resumen) then raise exception 'el texto parece contener datos de salud o similares: RedSala no los almacena. Reformúlalo sin ellos'; end if; return new; end $$;
create trigger partido_texto_sensible before insert or update on partido for each row execute function partido_sin_salud();

create function scouting_reglas() returns trigger language plpgsql as $$
begin
  if texto_sensible(new.abp_observadas) or texto_sensible(new.fortalezas) or texto_sensible(new.debilidades) then
    raise exception 'el texto parece contener datos de salud o similares: RedSala no los almacena. Reformúlalo sin ellos'; end if;
  if texto_con_dorsal(new.abp_observadas) or texto_con_dorsal(new.fortalezas) or texto_con_dorsal(new.debilidades) then
    raise exception 'no se registran dorsales ni números de jugadores rivales (son menores): describe al equipo, no a las personas'; end if;
  return new;
end $$;
create trigger scouting_texto_sensible before insert or update on scouting_rival for each row execute function scouting_reglas();

-- Informe: título automático si es individual (evita nombres en el título); secciones con forma y sin salud; cerrado = inmutable.
create function informe_reglas() returns trigger language plpgsql as $$
declare s jsonb;
begin
  if tg_op = 'UPDATE' and old.estado = 'cerrado' then raise exception 'un informe cerrado no se modifica'; end if;
  if new.tipo = 'individual' then new.titulo := 'Informe individual ' || new.temporada_id; end if;
  for s in select * from jsonb_array_elements(new.secciones) loop
    if jsonb_typeof(s) <> 'object' or coalesce(length(s ->> 'titulo'), 0) not between 1 and 80 or coalesce(length(s ->> 'texto'), 0) > 1500 then
      raise exception 'cada sección debe tener título (1–80 caracteres) y texto (hasta 1500)'; end if;
  end loop;
  if texto_sensible(new.titulo) or texto_sensible(new.secciones::text) then
    raise exception 'el texto parece contener datos de salud o similares: RedSala no los almacena. Reformúlalo sin ellos'; end if;
  return new;
end $$;
create trigger informe_texto_sensible before insert or update on informe for each row execute function informe_reglas();
create function informe_no_borrar_cerrado() returns trigger language plpgsql as $$
begin if old.estado = 'cerrado' then raise exception 'un informe cerrado no se borra'; end if; return old; end $$;
create trigger informe_borrado before delete on informe for each row execute function informe_no_borrar_cerrado();

-- Dominio de un enlace de vídeo: solo los autorizados por administración (lista vacía = ninguno)
create function url_dominio_ok(p_url text) returns boolean language sql stable security definer set search_path = public as
  $$ select p_url is null or exists (select 1 from dominio_permitido d where lower(substring(p_url from '^https://([^/:?#]+)')) = d.dominio or lower(substring(p_url from '^https://([^/:?#]+)')) like '%.' || d.dominio) $$;
create function abp_reglas() returns trigger language plpgsql as $$
begin
  if new.video_url is not null and not url_dominio_ok(new.video_url) then raise exception 'dominio no autorizado para enlaces de vídeo'; end if;
  if texto_sensible(new.descripcion) or texto_sensible(new.variantes) or texto_sensible(new.errores_previstos) or texto_sensible(new.correcciones) or texto_sensible(new.funciones::text) then
    raise exception 'el texto parece contener datos de salud o similares: RedSala no los almacena. Reformúlalo sin ellos'; end if;
  if tg_op = 'UPDATE' and old.estado <> 'propuesta' and (new.familia, new.nombre, new.descripcion, new.objetivo, new.lectura_defensa, new.selecciones, new.nivel, new.funciones, new.video_url, new.variantes, new.errores_previstos, new.correcciones)
       is distinct from (old.familia, old.nombre, old.descripcion, old.objetivo, old.lectura_defensa, old.selecciones, old.nivel, old.funciones, old.video_url, old.variantes, old.errores_previstos, old.correcciones) then
    raise exception 'una jugada decidida no se edita: propón una nueva versión (sustituye_a)'; end if;
  return new;
end $$;
create trigger abp_texto_sensible before insert or update on abp_jugada for each row execute function abp_reglas();

-- ============ Privilegios y RLS ============
alter table rival enable row level security; alter table partido enable row level security; alter table partido_jugador enable row level security;
alter table scouting_rival enable row level security; alter table informe enable row level security; alter table abp_jugada enable row level security;
alter table importacion_calendario enable row level security;

-- Rivales y scouting (colectivo)
create policy rival_ver on rival for select using (es_personal());
create policy rival_alta on rival for insert with check (personal_con('partidos:editar'));
create policy scout_ver on scouting_rival for select using (ve_seleccion(seleccion_id));
create policy scout_edit on scouting_rival for all using (en_seleccion(seleccion_id, 'partidos:editar')) with check (en_seleccion(seleccion_id, 'partidos:editar') and creado_por = auth.uid());
revoke delete on rival, scouting_rival from authenticated;

-- Partidos (datos del equipo) y estadísticas (datos del menor: lectura solo por función)
create policy partido_ver on partido for select using (ve_seleccion(seleccion_id));
create policy partido_edit on partido for all using (en_seleccion(seleccion_id, 'partidos:editar')) with check (en_seleccion(seleccion_id, 'partidos:editar'));
create policy pj_edit on partido_jugador for all
  using (exists (select 1 from partido p where p.id = partido_id and en_seleccion(p.seleccion_id, 'partidos:editar')))
  with check (exists (select 1 from partido p where p.id = partido_id and en_seleccion(p.seleccion_id, 'partidos:editar')) and puede_ver_jugador(jugador_id));
revoke select on partido_jugador from authenticated;
grant select (partido_id, jugador_id) on partido_jugador to authenticated;       -- las estadísticas solo salen por leer_estadisticas_jugador()
revoke delete on partido from authenticated;

-- Informes: metadatos por consulta directa (sin jugador ni contenido); contenido solo por función con registro
create function informe_visible(i informe) returns boolean language sql stable security definer set search_path = public as $$
  select acceso_datos_menores() and (
    i.autor_id = auth.uid()
    or (i.tipo = 'individual' and en_seleccion(i.seleccion_id, 'informes:editar') and puede_ver_jugador(i.jugador_id))
    or (i.tipo <> 'individual' and ve_seleccion(i.seleccion_id))) $$;
create policy informe_ver on informe for select using (informe_visible(informe));
create policy informe_alta on informe for insert with check (
  en_seleccion(seleccion_id, 'informes:editar') and autor_id = auth.uid() and estado = 'borrador' and (jugador_id is null or puede_ver_jugador(jugador_id)));
create policy informe_edit on informe for update using (autor_id = auth.uid() and estado = 'borrador') with check (autor_id = auth.uid() and estado = 'borrador');
create policy informe_borra on informe for delete using (autor_id = auth.uid() and estado = 'borrador');
revoke select, insert, update on informe from authenticated;
grant select (id, tipo, seleccion_id, temporada_id, partido_id, titulo, periodo_desde, periodo_hasta, estado, autor_id, creado_en, cerrado_en) on informe to authenticated;
grant insert (tipo, seleccion_id, temporada_id, jugador_id, partido_id, titulo, periodo_desde, periodo_hasta, secciones) on informe to authenticated;
grant update (titulo, periodo_desde, periodo_hasta, secciones) on informe to authenticated;
grant delete on informe to authenticated;

-- ABP
create policy abp_ver on abp_jugada for select using (es_personal());
create policy abp_alta on abp_jugada for insert with check (personal_con('abp:editar') and propuesta_por = auth.uid() and estado = 'propuesta');
create policy abp_edit on abp_jugada for update using (propuesta_por = auth.uid() and estado = 'propuesta') with check (propuesta_por = auth.uid() and estado = 'propuesta');
revoke insert, update, delete on abp_jugada from authenticated;
grant insert (familia, nombre, descripcion, objetivo, lectura_defensa, selecciones, nivel, funciones, video_url, video_sin_menores, variantes, errores_previstos, correcciones, sustituye_a) on abp_jugada to authenticated;
grant update (nombre, descripcion, objetivo, lectura_defensa, selecciones, nivel, funciones, video_url, video_sin_menores, variantes, errores_previstos, correcciones) on abp_jugada to authenticated;

-- Importaciones: solo lectura para quien edita el calendario; el alta es por función
create policy imp_ver on importacion_calendario for select using (en_seleccion(seleccion_id, 'calendario:editar') or es_admin());
revoke insert, update, delete on importacion_calendario from authenticated;

-- ============ Funciones ============
-- Estadísticas de un jugador (datos de un menor: puerta, freno y registro)
create function leer_estadisticas_jugador(jid uuid)
returns table (partido_id uuid, fecha date, rival text, competicion text, seleccion_id text, titular boolean, minutos int, goles int, asistencias int,
               faltas int, amarillas int, rojas int)
language plpgsql security definer set search_path = public as $$
begin
  if not puede_ver_jugador(jid) then return; end if;
  perform _control_volumen(1, jid, 'estadisticas');
  return query select p.id, p.fecha, r.nombre, p.competicion, p.seleccion_id, pj.titular, pj.minutos, pj.goles, pj.asistencias, pj.faltas, pj.amarillas, pj.rojas
                 from partido_jugador pj join partido p on p.id = pj.partido_id left join rival r on r.id = p.rival_id
                where pj.jugador_id = jid and ve_seleccion(p.seleccion_id) order by p.fecha desc;
  if found then perform _log_acceso(jid, 'estadisticas'); end if;
end $$;

-- Comparativa de jugadores de una selección, disponible en todas las categorías (decisión del usuario, 03-11-2026: el rendimiento exige comparar).
-- Solo ids: los nombres salen de listar_jugadores(); cada consulta queda registrada.
create function estadisticas_seleccion(p_sel text)
returns table (jugador_id uuid, partidos bigint, minutos bigint, goles bigint, asistencias bigint, faltas bigint)
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not ve_seleccion(p_sel) then return; end if;
  select count(distinct pj.jugador_id) into n from partido_jugador pj join partido p on p.id = pj.partido_id where p.seleccion_id = p_sel and puede_ver_jugador(pj.jugador_id);
  if n = 0 then return; end if;
  perform _control_volumen(n);
  return query select pj.jugador_id, count(*), coalesce(sum(pj.minutos), 0), coalesce(sum(pj.goles), 0), coalesce(sum(pj.asistencias), 0), coalesce(sum(pj.faltas), 0)
                 from partido_jugador pj join partido p on p.id = pj.partido_id
                where p.seleccion_id = p_sel and puede_ver_jugador(pj.jugador_id) group by pj.jugador_id order by 4 desc;
  perform _log_listado(n);
end $$;

-- Resultados del equipo (sin datos personales; disponible en todas las categorías)
create function estadisticas_equipo(p_sel text)
returns table (jugados bigint, ganados bigint, empatados bigint, perdidos bigint, goles_favor bigint, goles_contra bigint)
language plpgsql stable security definer set search_path = public as $$
begin
  if not ve_seleccion(p_sel) then return; end if;
  return query select count(*), count(*) filter (where p.goles_favor > p.goles_contra), count(*) filter (where p.goles_favor = p.goles_contra),
                      count(*) filter (where p.goles_favor < p.goles_contra), coalesce(sum(p.goles_favor), 0), coalesce(sum(p.goles_contra), 0)
                 from partido p where p.seleccion_id = p_sel and p.estado = 'jugado';
end $$;

-- Informes: contenido solo por función (registra si es individual)
create function leer_informe(iid uuid) returns setof informe language plpgsql security definer set search_path = public as $$
declare i informe;
begin
  select * into i from informe where id = iid;
  if not found or not informe_visible(i) then return; end if;
  if i.jugador_id is not null then perform _control_volumen(1, i.jugador_id, 'informes'); end if;
  return next i;
  if i.jugador_id is not null then perform _log_acceso(i.jugador_id, 'informes'); end if;
end $$;
create function leer_informes_jugador(jid uuid) returns setof informe language plpgsql security definer set search_path = public as $$
begin
  if not puede_ver_jugador(jid) then return; end if;
  perform _control_volumen(1, jid, 'informes');
  return query select i.* from informe i where i.jugador_id = jid and informe_visible(i) order by i.creado_en desc;
  if found then perform _log_acceso(jid, 'informes'); end if;
end $$;
create function cerrar_informe(iid uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from informe where id = iid and autor_id = auth.uid() and estado = 'borrador') or not acceso_datos_menores() then
    raise exception 'solo el autor puede cerrar un informe en borrador'; end if;
  update informe set estado = 'cerrado', cerrado_en = now() where id = iid;
  insert into auditoria (usuario_id, accion, tabla, registro, detalle) values (auth.uid(), 'CERRAR', 'informe', iid::text, '{}');
end $$;

-- ABP: decisión del grupo de trabajo de ABP (la registra un miembro del grupo, con referencia al acta)
create function decidir_abp(jid uuid, p_estado text, p_acta_ref text) returns void language plpgsql security definer set search_path = public as $$
begin
  if not es_grupo('abp') then raise exception 'la decisión la registra el grupo de trabajo de ABP'; end if;
  if p_estado not in ('aprobada','retirada') then raise exception 'estado no válido: aprobada o retirada'; end if;
  if coalesce(trim(p_acta_ref), '') = '' then raise exception 'indica la referencia al acta del grupo de trabajo'; end if;
  if p_estado = 'aprobada' and not exists (select 1 from abp_jugada where id = jid and estado = 'propuesta') then raise exception 'solo se aprueba una propuesta'; end if;
  if p_estado = 'retirada' and not exists (select 1 from abp_jugada where id = jid and estado in ('propuesta','aprobada')) then raise exception 'la jugada no existe o ya está retirada'; end if;
  update abp_jugada set estado = p_estado, decidida_por = auth.uid(), decidida_en = now(), acta_ref = p_acta_ref where id = jid;
  insert into auditoria (usuario_id, accion, tabla, registro, detalle) values (auth.uid(), 'DECIDIR', 'abp_jugada', jid::text, jsonb_build_object('estado', p_estado, 'acta', p_acta_ref));
end $$;

-- Importar eventos (calendario oficial en JSON; la lectura de .ics/.csv la hace la aplicación). Todo o nada; entran sin confirmar.
create function importar_eventos(p_sel text, p_fuente text, p_eventos jsonb) returns table (creados int, duplicados int)
language plpgsql security definer set search_path = public as $$
declare e jsonb; i int := 0; c int := 0; d int := 0; v_ini timestamptz; v_fin timestamptz; v_tipo text; v_titulo text;
begin
  if not (es_admin() or en_seleccion(p_sel, 'calendario:editar')) then raise exception 'sin permiso para editar el calendario de esta selección'; end if;
  if jsonb_typeof(p_eventos) <> 'array' then raise exception 'se esperaba una lista de eventos'; end if;
  if jsonb_array_length(p_eventos) > 500 then raise exception 'máximo 500 eventos por importación'; end if;
  if p_fuente is null or length(p_fuente) not between 3 and 120 then raise exception 'indica la fuente (3–120 caracteres)'; end if;
  for e in select * from jsonb_array_elements(p_eventos) loop
    i := i + 1;
    v_titulo := e ->> 'titulo'; v_tipo := coalesce(e ->> 'tipo', 'otro');
    if v_titulo is null or length(trim(v_titulo)) not between 3 and 120 then raise exception 'evento %: título de 3 a 120 caracteres', i; end if;
    if texto_sensible(v_titulo) or texto_sensible(e ->> 'lugar') then raise exception 'evento %: el texto parece contener datos de salud o similares', i; end if;
    if v_tipo not in ('concentracion','entrenamiento','partido','campeonato','viaje','reunion','entrega','otro') then raise exception 'evento %: tipo no válido', i; end if;
    if length(coalesce(e ->> 'lugar', '')) > 120 then raise exception 'evento %: lugar de hasta 120 caracteres', i; end if;
    begin v_ini := (e ->> 'inicio')::timestamptz; v_fin := (e ->> 'fin')::timestamptz;
    exception when others then raise exception 'evento %: fecha u hora no válida', i; end;
    if v_ini is null then raise exception 'evento %: falta la fecha de inicio', i; end if;
    if v_fin is not null and v_fin < v_ini then raise exception 'evento %: el fin es anterior al inicio', i; end if;
    if exists (select 1 from evento v where v.seleccion_id = p_sel and v.titulo = v_titulo and v.inicio = v_ini) then d := d + 1;
    else insert into evento (seleccion_id, tipo, titulo, inicio, fin, lugar, confirmado) values (p_sel, v_tipo, v_titulo, v_ini, v_fin, e ->> 'lugar', false); c := c + 1; end if;
  end loop;
  insert into importacion_calendario (seleccion_id, fuente, recibidos, creados, duplicados) values (p_sel, p_fuente, i, c, d);
  insert into auditoria (usuario_id, accion, tabla, registro, detalle) values (auth.uid(), 'IMPORTAR', 'evento', p_sel, jsonb_build_object('fuente', p_fuente, 'creados', c));
  return query select c, d;
end $$;

revoke execute on function url_dominio_ok, personal_con, es_personal, texto_con_dorsal, informe_visible, leer_estadisticas_jugador, estadisticas_seleccion, estadisticas_equipo,
  leer_informe, leer_informes_jugador, cerrar_informe, decidir_abp, importar_eventos from public, anon;
grant execute on function url_dominio_ok, personal_con, es_personal, texto_con_dorsal, informe_visible, leer_estadisticas_jugador, estadisticas_seleccion, estadisticas_equipo,
  leer_informe, leer_informes_jugador, cerrar_informe, decidir_abp, importar_eventos to authenticated;


-- =====================================================================
-- 11_roles_mdj_plan_partido.sql
-- =====================================================================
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


-- =====================================================================
-- 13_grupos_de_trabajo.sql
-- =====================================================================
-- RedSala · grupos de trabajo (v0.13). Probado en local (PGlite); NO en Supabase real.
-- El ABP y el Modelo de Juego los deciden los GRUPOS DE TRABAJO: sus miembros proponen, crean y registran la decisión (con la referencia al acta).
-- Administración solo gestiona quién forma cada grupo (queda en la auditoría); no decide el contenido. Un grupo vacío no puede decidir nada.
-- Los miembros de un grupo pueden ser personas que no estén en ninguna selección (expertos).

create table grupo_trabajo (
  usuario_id uuid not null references perfil,
  ambito text not null check (ambito in ('abp','mdj','metodologia')),
  desde timestamptz not null default now(), anadido_por uuid default auth.uid(),
  primary key (usuario_id, ambito)
);
alter table grupo_trabajo enable row level security;
revoke insert, update, delete on grupo_trabajo from authenticated;       -- el alta y la baja van por funciones de administración

create function es_grupo(p_ambito text) returns boolean language sql stable security definer set search_path = public as $$
  select acceso_datos_menores() and exists (select 1 from grupo_trabajo g join perfil p on p.id = g.usuario_id
    where g.usuario_id = auth.uid() and g.ambito = p_ambito and p.activo) $$;
create function en_algun_grupo() returns boolean language sql stable security definer set search_path = public as $$
  select acceso_datos_menores() and exists (select 1 from grupo_trabajo g join perfil p on p.id = g.usuario_id where g.usuario_id = auth.uid() and p.activo) $$;

-- Quien está en un grupo puede ver los catálogos aunque no pertenezca a ninguna selección.
create or replace function es_personal() returns boolean language sql stable security definer set search_path = public as
  $$ select ve_global() or personal_con(null) or en_algun_grupo() $$;

create policy grupo_ver on grupo_trabajo for select using (acceso_datos_menores() and (es_admin() or usuario_id = auth.uid() or es_personal()));

-- Proponer jugadas de ABP y crear opciones del modelo de juego: quien tiene el permiso en su selección O forma parte del grupo.
drop policy abp_alta on abp_jugada;
create policy abp_alta on abp_jugada for insert with check ((personal_con('abp:editar') or es_grupo('abp')) and propuesta_por = auth.uid() and estado = 'propuesta');
drop policy mdj_op_alta on mdj_opcion;
create policy mdj_op_alta on mdj_opcion for insert with check ((personal_con('mdj:editar') or es_grupo('mdj')) and autor_id = auth.uid() and origen = 'grupo' and estado = 'pendiente_validacion');

create function admin_grupo_alta(uid uuid, p_ambito text) returns void language plpgsql security definer set search_path = public as $$
begin
  if not es_admin() then raise exception 'solo administración'; end if;
  if not exists (select 1 from perfil where id = uid and activo) then raise exception 'usuario inexistente o inactivo'; end if;
  insert into grupo_trabajo (usuario_id, ambito) values (uid, p_ambito) on conflict do nothing;
  insert into auditoria (usuario_id, accion, tabla, registro, detalle) values (auth.uid(), 'GRUPO_ALTA', 'grupo_trabajo', uid::text, jsonb_build_object('ambito', p_ambito));
end $$;
create function admin_grupo_baja(uid uuid, p_ambito text) returns void language plpgsql security definer set search_path = public as $$
begin
  if not es_admin() then raise exception 'solo administración'; end if;
  delete from grupo_trabajo where usuario_id = uid and ambito = p_ambito;
  insert into auditoria (usuario_id, accion, tabla, registro, detalle) values (auth.uid(), 'GRUPO_BAJA', 'grupo_trabajo', uid::text, jsonb_build_object('ambito', p_ambito));
end $$;

revoke execute on function es_grupo, en_algun_grupo, admin_grupo_alta, admin_grupo_baja from public, anon;
grant execute on function es_grupo, en_algun_grupo, admin_grupo_alta, admin_grupo_baja to authenticated;


-- =====================================================================
-- 14_grupos_crean_situaciones.sql
-- =====================================================================
-- RedSala · el grupo de trabajo crea y decide en el servidor las situaciones de Metodología, Modelo de juego y ABP (v0.16). Probado en local (PGlite); NO en Supabase real.
-- ABP (abp_jugada) y Modelo de juego (mdj_opcion) ya se crean y deciden por grupo (migraciones 09, 11 y 13). Aquí se iguala la Metodología:
-- los contenidos metodológicos los propone y decide el grupo de trabajo de «metodologia», con la referencia al acta. Administración no decide.

alter table contenido_metodologico drop constraint contenido_metodologico_estado_check;
alter table contenido_metodologico add constraint contenido_metodologico_estado_check
  check (estado in ('comun','adaptacion','propuesta','pendiente_validacion','retirada'));
alter table contenido_metodologico
  add column acta_ref text check (length(acta_ref) <= 120),
  add column decidida_por uuid references perfil, add column decidida_en timestamptz,
  add column creado_en timestamptz not null default now();
alter table contenido_metodologico add constraint contenido_decision_con_acta
  check (estado in ('propuesta','pendiente_validacion') or estado = 'adaptacion' or (decidida_por is not null and decidida_en is not null and coalesce(trim(acta_ref), '') <> '') or autor_id is null);

drop policy cont_alta on contenido_metodologico;
create policy cont_alta on contenido_metodologico for insert with check
  (es_grupo('metodologia') and autor_id = auth.uid() and estado = 'propuesta' and acta_ref is null and decidida_por is null);
drop policy cont_edit on contenido_metodologico;
create policy cont_edit on contenido_metodologico for update using (autor_id = auth.uid() and estado = 'propuesta')
  with check (autor_id = auth.uid() and estado = 'propuesta' and acta_ref is null and decidida_por is null);

-- Decisión del grupo (única vía para pasar a 'comun' o 'retirada'): exige el acta y deja rastro en la auditoría.
create function decidir_contenido(cid uuid, p_estado text, p_acta_ref text) returns void language plpgsql security definer set search_path = public as $$
begin
  if not es_grupo('metodologia') then raise exception 'la decisión la registra el grupo de trabajo de metodología'; end if;
  if p_estado not in ('comun','retirada') then raise exception 'estado no válido: comun o retirada'; end if;
  if coalesce(trim(p_acta_ref), '') = '' then raise exception 'indica la referencia al acta del grupo de trabajo'; end if;
  update contenido_metodologico set estado = p_estado, decidida_por = auth.uid(), decidida_en = now(), acta_ref = p_acta_ref
   where id = cid and estado in ('propuesta','pendiente_validacion','adaptacion','comun');
  if not found then raise exception 'contenido inexistente o ya retirado'; end if;
  insert into auditoria (usuario_id, accion, tabla, registro, detalle) values (auth.uid(), 'DECIDIR', 'contenido_metodologico', cid::text, jsonb_build_object('estado', p_estado, 'acta', p_acta_ref));
end $$;

revoke execute on function decidir_contenido from public, anon;
grant execute on function decidir_contenido to authenticated;


-- =====================================================================
-- 15_plan_y_scouting_ampliados.sql
-- =====================================================================
-- RedSala · plan de partido y scouting ampliados (v0.17). Probado en local (PGlite); NO en Supabase real.
-- Scouting: la ficha del rival se estructura por momentos del juego (siempre información COLECTIVA; sin nombres, dorsales ni salud).
-- Plan de partido: cinco secciones más (lista previa, individualidades, banquillo, plan B y guion de descanso).
-- Individualidades: decisión del usuario (03-11-2026). Se describen por función (pívot, cierre, ala…) o por dorsal, NUNCA con nombre ni datos de salud; los menores rivales no se identifican fuera del partido.

alter table scouting_rival
  add column fuente_observacion text check (fuente_observacion in ('video','presencial','estadisticas','otra')),
  add column altura_defensa text check (altura_defensa in ('alta','media','baja')),
  add column salida_presion text check (length(salida_presion) <= 500),
  add column ataque_posicional text check (length(ataque_posicional) <= 500),
  add column transicion_ofensiva text check (length(transicion_ofensiva) <= 500),
  add column transicion_defensiva text check (length(transicion_defensiva) <= 500),
  add column abp_defensivas text check (length(abp_defensivas) <= 600),
  add column portero_jugador_uso text check (length(portero_jugador_uso) <= 400),
  add column ritmo_y_gestion text check (length(ritmo_y_gestion) <= 400),
  add column recomendaciones text check (length(recomendaciones) <= 600),
  add column individualidades text check (length(individualidades) <= 800);   -- por FUNCIÓN o dorsal, sin nombres, sin salud (única columna donde se admite el dorsal)

create or replace function scouting_reglas() returns trigger language plpgsql as $$
declare t text := concat_ws(' ', new.abp_observadas, new.fortalezas, new.debilidades, new.salida_presion, new.ataque_posicional, new.transicion_ofensiva,
                            new.transicion_defensiva, new.abp_defensivas, new.portero_jugador_uso, new.ritmo_y_gestion, new.recomendaciones, new.individualidades);
begin
  if texto_sensible(t) then raise exception 'el texto parece contener datos de salud o similares: RedSala no los almacena. Reformúlalo sin ellos'; end if;
  if texto_con_dorsal(new.abp_observadas) or texto_con_dorsal(new.fortalezas) or texto_con_dorsal(new.debilidades) or texto_con_dorsal(new.salida_presion)
     or texto_con_dorsal(new.ataque_posicional) or texto_con_dorsal(new.transicion_ofensiva) or texto_con_dorsal(new.transicion_defensiva) or texto_con_dorsal(new.abp_defensivas)
     or texto_con_dorsal(new.portero_jugador_uso) or texto_con_dorsal(new.ritmo_y_gestion) or texto_con_dorsal(new.recomendaciones) then
    raise exception 'no se registran dorsales ni números de jugadores rivales (son menores): describe al equipo, no a las personas'; end if;
  return new;
end $$;

create or replace function plan_claves() returns text[] language sql immutable as
  $$ select array['contexto','checklist','rival','objetivos','ataque','defensa','transiciones','abp','situaciones_especiales','quintetos','individualidades','tiempos_y_faltas','banquillo','ajustes','plan_b','mensajes','descanso','post'] $$;


-- =====================================================================
-- 16_seguimiento_jugadores.sql
-- =====================================================================
-- RedSala · base de datos de jugadores: seguimiento (v0.19). Probado en local (PGlite); NO en Supabase real.
-- Dos cosas distintas:
--  1) ESTADO de seguimiento federativo (detectado … histórico): historial append-only por jugador, selección y temporada. Lo ve la selección que lo registra
--     (y coordinación/administración); no se edita ni se borra: un cambio es una fila nueva. La nota es opcional, breve y sin datos de salud.
--  2) «Sigo a este jugador»: marcador PERSONAL de cada usuario. Solo lo ve su dueño (ni administración).
-- No sustituye al criterio de los profesionales: es un registro, no una clasificación automática de talento.

create table seguimiento (
  id uuid primary key default gen_random_uuid(),
  jugador_id uuid not null references jugador,
  seleccion_id text not null references seleccion,
  temporada_id text not null references temporada,
  estado text not null check (estado in ('detectado','observacion','prioritario','evaluado','preseleccionado','convocado','desarrollo','historico')),
  nota text check (length(nota) <= 500),
  registrado_por uuid not null default auth.uid() references perfil,
  en timestamptz not null default now()
);
create index seguimiento_jugador on seguimiento (jugador_id, seleccion_id, temporada_id, en desc);
create index seguimiento_estado on seguimiento (seleccion_id, temporada_id, estado);

create table seguimiento_personal (
  usuario_id uuid not null default auth.uid() references perfil,
  jugador_id uuid not null references jugador,
  desde timestamptz not null default now(),
  primary key (usuario_id, jugador_id)
);

-- Reglas: sin salud; solo sobre un jugador con pertenencia vigente en esa selección (no se "adopta" a jugadores de otras selecciones).
create function seguimiento_reglas() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if texto_sensible(new.nota) then raise exception 'el texto parece contener datos de salud o similares: RedSala no los almacena. Reformúlalo sin ellos'; end if;
  if not exists (select 1 from pertenencia p where p.jugador_id = new.jugador_id and p.seleccion_id = new.seleccion_id and p.hasta is null) then
    raise exception 'el jugador no tiene pertenencia vigente en esa selección';
  end if;
  return new;
end $$;
create trigger seguimiento_reglas_t before insert on seguimiento for each row execute function seguimiento_reglas();
create trigger aud_seguimiento after insert on seguimiento for each row execute function auditar();

-- Estado vigente: la última fila por jugador, selección y temporada (con los permisos de quien consulta).
create view seguimiento_actual with (security_invoker = true) as
  select distinct on (jugador_id, seleccion_id, temporada_id) id, jugador_id, seleccion_id, temporada_id, estado, nota, registrado_por, en
  from seguimiento order by jugador_id, seleccion_id, temporada_id, en desc, id desc;

alter table seguimiento enable row level security;
alter table seguimiento_personal enable row level security;

create policy seg_ver on seguimiento for select using (activo() and (es_admin() or ve_global() or en_seleccion(seleccion_id)));
create policy seg_alta on seguimiento for insert with check (activo() and registrado_por = auth.uid() and (es_admin() or en_seleccion(seleccion_id, 'jugadores:editar')));
create policy segp_ver on seguimiento_personal for select using (activo() and usuario_id = auth.uid());
create policy segp_alta on seguimiento_personal for insert with check (activo() and usuario_id = auth.uid() and puede_ver_jugador(jugador_id));
create policy segp_baja on seguimiento_personal for delete using (activo() and usuario_id = auth.uid());

-- Privilegios: seguimiento solo se lee e inserta (sin update ni delete, ni siquiera administración).
revoke all on seguimiento, seguimiento_actual, seguimiento_personal from authenticated, anon;
grant select on seguimiento, seguimiento_actual, seguimiento_personal to authenticated;
grant insert (jugador_id, seleccion_id, temporada_id, estado, nota) on seguimiento to authenticated;
grant insert (jugador_id) on seguimiento_personal to authenticated;
grant delete on seguimiento_personal to authenticated;


-- =====================================================================
-- 17_porteros.sql
-- =====================================================================
-- RedSala · porteros (v0.18): estadísticas específicas del portero y lectura con registro. Sin datos de salud.
-- Decisión del usuario (03-11-2026): se reincorpora la sección de porteros siguiendo el encargo (§7.12 y §17).
-- Diseño: se reutilizan `partido_jugador` (mismos permisos y mismo freno de lecturas) y `evaluacion` (dimensiones = nodos POR.* de la semilla 17).
-- Los campos son recuentos introducidos por el cuerpo técnico (no hay medición automática).

alter table partido_jugador
  add column tiros_a_puerta_recibidos int check (tiros_a_puerta_recibidos >= 0),
  add column paradas int check (paradas >= 0),
  add column goles_encajados int check (goles_encajados >= 0),
  add column minutos_portero_jugador int check (minutos_portero_jugador between 0 and 60),   -- minutos jugando como jugador de campo extra (portero-jugador)
  add constraint pj_portero_coherente check (paradas is null or tiros_a_puerta_recibidos is null or paradas <= tiros_a_puerta_recibidos);

-- Solo los porteros (jugador.porta) pueden llevar estas estadísticas.
create function _pj_solo_portero() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if (new.tiros_a_puerta_recibidos is not null or new.paradas is not null or new.goles_encajados is not null or new.minutos_portero_jugador is not null)
     and not coalesce((select porta from jugador where id = new.jugador_id), false) then
    raise exception 'las estadísticas de portero solo se registran para jugadores marcados como porteros';
  end if;
  return new;
end $$;
create trigger pj_solo_portero before insert or update on partido_jugador for each row execute function _pj_solo_portero();

-- Estadísticas de un portero (datos de un menor: puerta, freno y registro, igual que leer_estadisticas_jugador)
create function leer_estadisticas_portero(jid uuid)
returns table (partido_id uuid, fecha date, rival text, competicion text, seleccion_id text, minutos int,
               tiros_a_puerta_recibidos int, paradas int, goles_encajados int, minutos_portero_jugador int)
language plpgsql security definer set search_path = public as $$
begin
  if not puede_ver_jugador(jid) then return; end if;
  if not coalesce((select porta from jugador where id = jid), false) then return; end if;
  perform _control_volumen(1, jid, 'estadisticas');
  return query select p.id, p.fecha, r.nombre, p.competicion, p.seleccion_id, pj.minutos, pj.tiros_a_puerta_recibidos, pj.paradas, pj.goles_encajados, pj.minutos_portero_jugador
                 from partido_jugador pj join partido p on p.id = pj.partido_id left join rival r on r.id = p.rival_id
                where pj.jugador_id = jid and ve_seleccion(p.seleccion_id) order by p.fecha desc;
  if found then perform _log_acceso(jid, 'estadisticas'); end if;
end $$;


-- =====================================================================
-- 19_limite_edad.sql
-- =====================================================================
-- RedSala · límite de edad por competición (v0.23). Probado en local (PGlite); NO en Supabase real.
-- U-N significa «Under N»: jugadores MENORES de N años. Cada competición fija un año de nacimiento mínimo («nacidos en ese año o después»).
-- Ese año lo indica el usuario al leer las bases de cada campeonato; mientras no exista, se usa el SUPUESTO «año en que termina la temporada − N» (la competición se juega en ese año: 2026-27 → 2027; decisión del usuario, 04-11-2026).
-- Se guarda con su origen (supuesto | confirmado) y, si está confirmado, con la fuente. Historial append-only: un cambio es una fila nueva.
-- Referencia de contraste (no es dato de esta base): el reglamento UEFA U-19 Futsal 2026/27 (art. 27.03) fija «nacidos el 1-1-2008 o después» = año de la fase final (2027) − 19, que coincide con el supuesto.

create table limite_edad (
  id uuid primary key default gen_random_uuid(),
  seleccion_id text not null references seleccion,
  temporada_id text not null references temporada,
  competicion text not null check (length(competicion) between 3 and 120),
  anio_nacimiento_min int not null check (anio_nacimiento_min between 1990 and 2040),
  origen text not null check (origen in ('supuesto','confirmado')),
  fuente text check (length(fuente) <= 300),
  registrado_por uuid not null default auth.uid() references perfil,
  en timestamptz not null default now(),
  check (origen = 'supuesto' or length(coalesce(fuente, '')) >= 3)    -- un límite confirmado exige citar la fuente (bases, circular, artículo)
);
create index limite_edad_clave on limite_edad (seleccion_id, temporada_id, competicion, en desc);

create view limite_edad_actual with (security_invoker = true) as
  select distinct on (seleccion_id, temporada_id, competicion) id, seleccion_id, temporada_id, competicion, anio_nacimiento_min, origen, fuente, registrado_por, en
  from limite_edad order by seleccion_id, temporada_id, competicion, en desc, id desc;

alter table limite_edad enable row level security;
create policy lim_ver on limite_edad for select using (activo() and (es_admin() or ve_global() or en_seleccion(seleccion_id)));
create policy lim_alta on limite_edad for insert with check (activo() and registrado_por = auth.uid() and (es_admin() or ve_global()));   -- lo fijan administración y coordinación
create trigger aud_limite_edad after insert on limite_edad for each row execute function auditar();

revoke all on limite_edad, limite_edad_actual from authenticated, anon;
grant select on limite_edad, limite_edad_actual to authenticated;
grant insert (seleccion_id, temporada_id, competicion, anio_nacimiento_min, origen, fuente) on limite_edad to authenticated;

-- Límite de referencia de una selección en una temporada: el último registrado; si no hay ninguno, el supuesto «año en que termina la temporada − N» (2026-27 → 2027 − N).
create function anio_limite_edad(p_seleccion text, p_temporada text)
returns table (anio int, origen text, competicion text, fuente text) language plpgsql stable as $$
declare n int := nullif(substring(p_seleccion from '^u(\d+)'), '')::int; a int := nullif(substring(p_temporada from '^(\d{4})'), '')::int + 1;   -- año en que termina la temporada
begin
  return query select l.anio_nacimiento_min, l.origen, l.competicion, l.fuente from limite_edad_actual l
    where l.seleccion_id = p_seleccion and l.temporada_id = p_temporada order by l.en desc limit 1;
  if found then return; end if;
  if n is null or a is null then return; end if;
  return query select a - n, 'supuesto_por_defecto'::text, null::text, null::text;
end $$;


-- =====================================================================
-- 20_dorsal_jugador.sql
-- =====================================================================
-- RedSala · dorsal de cada jugador por selección y temporada (v0.24). Probado en local (PGlite); NO en Supabase real.
-- Sirve para vincular las estadísticas de un informe de partido (que identifica a los jugadores solo por su DORSAL) con el expediente del jugador.
-- El informe no se guarda aquí: solo la correspondencia dorsal ↔ jugador. Un dorsal no puede estar en uso por dos jugadores de la misma selección y temporada.
-- Lo asigna quien tiene permiso `jugadores:editar` en esa selección (o administración); lo ve quien pertenece a la selección, coordinación y administración.

create table dorsal_jugador (
  jugador_id uuid not null references jugador,
  seleccion_id text not null references seleccion,
  temporada_id text not null references temporada,
  dorsal int not null check (dorsal between 0 and 99),
  registrado_por uuid not null default auth.uid() references perfil,
  en timestamptz not null default now(),
  primary key (seleccion_id, temporada_id, jugador_id),
  -- diferida: permite intercambiar dos dorsales dentro de una misma transacción
  constraint dorsal_unico unique (seleccion_id, temporada_id, dorsal) deferrable initially deferred
);

create function dorsal_reglas() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from pertenencia p where p.jugador_id = new.jugador_id and p.seleccion_id = new.seleccion_id and p.hasta is null) then
    raise exception 'el jugador no tiene pertenencia vigente en esa selección';
  end if;
  return new;
end $$;
create trigger dorsal_reglas_t before insert on dorsal_jugador for each row execute function dorsal_reglas();
create trigger aud_dorsal after insert or update or delete on dorsal_jugador for each row execute function auditar();

alter table dorsal_jugador enable row level security;
create policy dor_ver on dorsal_jugador for select using (activo() and (es_admin() or ve_global() or en_seleccion(seleccion_id)));
create policy dor_alta on dorsal_jugador for insert with check (activo() and registrado_por = auth.uid() and (es_admin() or en_seleccion(seleccion_id, 'jugadores:editar')));
create policy dor_mod on dorsal_jugador for update using (activo() and (es_admin() or en_seleccion(seleccion_id, 'jugadores:editar')))
  with check (activo() and (es_admin() or en_seleccion(seleccion_id, 'jugadores:editar')));
create policy dor_baja on dorsal_jugador for delete using (activo() and (es_admin() or en_seleccion(seleccion_id, 'jugadores:editar')));

revoke all on dorsal_jugador from authenticated, anon;
grant select on dorsal_jugador to authenticated;
grant insert (jugador_id, seleccion_id, temporada_id, dorsal) on dorsal_jugador to authenticated;
grant update (dorsal) on dorsal_jugador to authenticated;      -- solo se cambia el número; no se reasigna a otro jugador ni a otra selección
grant delete on dorsal_jugador to authenticated;


-- =====================================================================
-- 21_base_nacional.sql
-- =====================================================================
-- RedSala · base de datos nacional de jugadores: territorio, scouting, observaciones y filtros guardados (v0.1). Probado en local (PGlite); NO en Supabase real.
-- Amplía el expediente único (`jugador`) sin duplicarlo: un jugador sigue siendo UNA fila aunque cambie de categoría, club o selección.
-- Todo el texto libre rechaza datos de salud (decisión vigente: la plataforma no almacena salud). Ninguna cifra es una puntuación automática de talento:
-- prioridad e interés son valoraciones de los profesionales, con autor y fecha.

-- ============ 1. Expediente: identificación y territorio ============
alter table jugador
  add column segundo_apellido text check (length(segundo_apellido) <= 80),
  add column nacionalidad text check (length(nacionalidad) <= 60),
  add column id_federativo text check (length(id_federativo) <= 40),
  add column federacion_territorial text check (length(federacion_territorial) <= 80),
  add column comunidad_autonoma text check (length(comunidad_autonoma) <= 60),
  add column provincia text check (length(provincia) <= 60),
  add column municipio text check (length(municipio) <= 80),
  add column nivel_competitivo text check (length(nivel_competitivo) <= 60),
  add column competicion_habitual text check (length(competicion_habitual) <= 100),
  add column posiciones_alternativas text[] check (cardinality(posiciones_alternativas) <= 6);
grant insert (segundo_apellido, nacionalidad, id_federativo, federacion_territorial, comunidad_autonoma, provincia, municipio, nivel_competitivo, competicion_habitual, posiciones_alternativas) on jugador to authenticated;
grant update (segundo_apellido, nacionalidad, id_federativo, federacion_territorial, comunidad_autonoma, provincia, municipio, nivel_competitivo, competicion_habitual, posiciones_alternativas) on jugador to authenticated;
create index jugador_territorio on jugador (comunidad_autonoma, provincia);

-- ============ 2. Scouting del jugador (una ficha viva por jugador) ============
create table scouting_jugador (
  jugador_id uuid primary key references jugador,
  detectado_en date,
  detectado_por text check (length(detectado_por) <= 120),
  responsable_id uuid references perfil,
  territorio_seguimiento text check (length(territorio_seguimiento) <= 80),
  prioridad text check (prioridad in ('baja','media','alta')),
  interes int check (interes between 1 and 5),
  proxima_observacion date,
  perfil_jugador text check (length(perfil_jugador) <= 200),
  potencial_observado text check (length(potencial_observado) <= 600),
  fortalezas text check (length(fortalezas) <= 600),
  aspectos_mejora text check (length(aspectos_mejora) <= 600),
  recomendaciones text check (length(recomendaciones) <= 600),
  actualizado_por uuid not null default auth.uid() references perfil,
  actualizado_en timestamptz not null default now()
);
create index scouting_prioridad on scouting_jugador (prioridad, proxima_observacion);

-- ============ 3. Observaciones (partidos o sesiones vistas): historial que no se reescribe ============
create table observacion_jugador (
  id uuid primary key default gen_random_uuid(),
  jugador_id uuid not null references jugador,
  fecha date not null,
  contexto text not null check (length(contexto) between 3 and 160),   -- partido, torneo o sesión observada
  club_observado text check (length(club_observado) <= 100),
  nota text check (length(nota) <= 800),
  observador_id uuid not null default auth.uid() references perfil,
  creada_en timestamptz not null default now()
);
create index observacion_jugador_idx on observacion_jugador (jugador_id, fecha desc);

-- ============ 4. Filtros guardados (privados de cada usuario) ============
create table filtro_guardado (
  id uuid primary key default gen_random_uuid(),
  usuario_id uuid not null default auth.uid() references perfil,
  nombre text not null check (length(nombre) between 2 and 80),
  definicion jsonb not null check (jsonb_typeof(definicion) = 'object' and length(definicion::text) <= 4000),
  creado_en timestamptz not null default now(),
  unique (usuario_id, nombre)
);

-- ============ Reglas ============
create function nacional_sin_salud() returns trigger language plpgsql as $$
declare t text;
begin
  t := to_jsonb(new)::text;
  if texto_sensible(t) then raise exception 'el texto parece contener datos de salud o similares: RedSala no los almacena. Reformúlalo sin ellos'; end if;
  return new;
end $$;
create trigger scouting_sin_salud before insert or update on scouting_jugador for each row execute function nacional_sin_salud();
create trigger observacion_sin_salud before insert on observacion_jugador for each row execute function nacional_sin_salud();
create trigger filtro_sin_salud before insert or update on filtro_guardado for each row execute function nacional_sin_salud();

-- Quién puede escribir sobre un jugador: administración, o permiso `jugadores:editar` en una selección donde tenga pertenencia vigente.
create function puede_scoutear_jugador(jid uuid) returns boolean language sql stable security definer set search_path = public as
  $$ select activo() and (es_admin() or exists (select 1 from pertenencia p where p.jugador_id = jid and p.hasta is null and en_seleccion(p.seleccion_id, 'jugadores:editar'))) $$;

create function scouting_marca() returns trigger language plpgsql as $$
begin new.actualizado_por := auth.uid(); new.actualizado_en := now(); return new; end $$;
create trigger scouting_marca_t before insert or update on scouting_jugador for each row execute function scouting_marca();
create trigger aud_scouting after insert or update or delete on scouting_jugador for each row execute function auditar();
create trigger aud_observacion after insert on observacion_jugador for each row execute function auditar();

-- ============ RLS ============
alter table scouting_jugador enable row level security;
alter table observacion_jugador enable row level security;
alter table filtro_guardado enable row level security;

create policy sco_ver on scouting_jugador for select using (puede_ver_jugador(jugador_id));
create policy sco_alta on scouting_jugador for insert with check (puede_scoutear_jugador(jugador_id));
create policy sco_mod on scouting_jugador for update using (puede_scoutear_jugador(jugador_id)) with check (puede_scoutear_jugador(jugador_id));
create policy obs_ver on observacion_jugador for select using (puede_ver_jugador(jugador_id));
create policy obs_alta on observacion_jugador for insert with check (puede_scoutear_jugador(jugador_id) and observador_id = auth.uid());
create policy fil_ver on filtro_guardado for select using (activo() and usuario_id = auth.uid());
create policy fil_alta on filtro_guardado for insert with check (activo() and usuario_id = auth.uid());
create policy fil_mod on filtro_guardado for update using (activo() and usuario_id = auth.uid()) with check (activo() and usuario_id = auth.uid());
create policy fil_baja on filtro_guardado for delete using (activo() and usuario_id = auth.uid());

-- ============ Privilegios ============
revoke all on scouting_jugador, observacion_jugador, filtro_guardado from authenticated, anon;
grant select on scouting_jugador, observacion_jugador, filtro_guardado to authenticated;
grant insert (jugador_id, detectado_en, detectado_por, responsable_id, territorio_seguimiento, prioridad, interes, proxima_observacion, perfil_jugador, potencial_observado, fortalezas, aspectos_mejora, recomendaciones) on scouting_jugador to authenticated;
grant update (detectado_en, detectado_por, responsable_id, territorio_seguimiento, prioridad, interes, proxima_observacion, perfil_jugador, potencial_observado, fortalezas, aspectos_mejora, recomendaciones) on scouting_jugador to authenticated;
grant insert (jugador_id, fecha, contexto, club_observado, nota) on observacion_jugador to authenticated;   -- las observaciones no se editan ni se borran
grant insert (nombre, definicion) on filtro_guardado to authenticated;
grant update (nombre, definicion) on filtro_guardado to authenticated;
grant delete on filtro_guardado to authenticated;


-- =====================================================================
-- 22_documentos.sql
-- =====================================================================
-- RedSala · centro de documentos (v0.1). Probado en local (PGlite); NO en Supabase real.
-- Cada documento subido se conserva (original + texto extraído + huella SHA-256), pasa por revisión humana y solo entonces queda «aprobado».
-- La clasificación y el destino propuesto los calcula la aplicación POR REGLAS (no es IA) y quedan como propuesta; los aprueba una persona.
-- Duplicados: la huella es única entre documentos no rechazados. Versiones: un documento puede reemplazar a otro (versión + 1), sin borrar el anterior.

create table documento (
  id uuid primary key default gen_random_uuid(),
  nombre text not null check (length(nombre) between 1 and 255),
  mime text check (length(mime) <= 120),
  tamano int not null check (tamano >= 0),
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  tipo_detectado text check (length(tipo_detectado) <= 60),
  destino_propuesto text check (length(destino_propuesto) <= 80),
  estado text not null default 'pendiente' check (estado in ('pendiente','aprobado','rechazado')),
  contenido text check (length(contenido) <= 400000),
  paginas int check (paginas >= 0),
  metadatos jsonb not null default '{}'::jsonb check (length(metadatos::text) <= 20000),
  seleccion_id text references seleccion,
  version int not null default 1,
  reemplaza uuid references documento,
  original bytea check (length(original) <= 8000000),
  subido_por uuid not null default auth.uid() references perfil,
  subido_en timestamptz not null default now(),
  revisado_por uuid references perfil,
  revisado_en timestamptz
);
create unique index documento_huella_unica on documento (sha256) where estado <> 'rechazado';
create index documento_estado on documento (estado, subido_en desc);

create function documento_antes() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.reemplaza is not null then
    new.version := (select d.version + 1 from documento d where d.id = new.reemplaza);
    if new.version is null then raise exception 'el documento que se reemplaza no existe o no es visible'; end if;
  end if;
  new.estado := 'pendiente'; new.revisado_por := null; new.revisado_en := null;   -- siempre nace pendiente
  return new;
end $$;
create trigger documento_antes_t before insert on documento for each row execute function documento_antes();
create trigger aud_documento after insert or update on documento for each row execute function auditar();

create function puede_ver_documento(did uuid) returns boolean language sql stable security definer set search_path = public as
  $$ select activo() and exists (select 1 from documento d where d.id = did and (
       d.subido_por = auth.uid() or es_admin() or ve_global()
       or (d.estado = 'aprobado' and d.seleccion_id is not null and en_seleccion(d.seleccion_id)))) $$;

alter table documento enable row level security;
-- (condición escrita directamente sobre la fila: una función STABLE no ve la fila recién insertada y rompería INSERT … RETURNING)
create policy doc_ver on documento for select using (activo() and (subido_por = auth.uid() or es_admin() or ve_global()
  or (estado = 'aprobado' and seleccion_id is not null and en_seleccion(seleccion_id))));
create policy doc_alta on documento for insert with check (activo() and subido_por = auth.uid());

-- Fragmentos del texto que activan la alerta de salud (para que una persona decida con el contexto delante). Se usa el mismo patrón que texto_sensible().
create function fragmentos_sensibles(t text) returns text[] language sql immutable as $$
  select coalesce(array(select substr(m[1], 1, 130) from regexp_matches(translate(lower(coalesce(t, '')), 'áéíóúü', 'aeiouu'),
    '(.{0,50}\m(?:lesion[a-z]*|dolor(?:es)?|molestias?|fractur[a-z]*|esguince|desgarr[a-z]*|tendinitis|operacion|operad[oa]s?|cirugia|enferm[a-z]*|diagnostic[a-z]*|medicacion|medicament[a-z]*|alergi[a-z]*|asma|diabet[a-z]*|epilep[a-z]*|tdah|autis[a-z]*|depresi[a-z]*|ansiedad|psicolog[a-z]*|psiquiatr[a-z]*|discapacidad|covid|medic[oa]s?|baja medica)\M.{0,50})', 'g') as m limit 12), '{}'::text[]) $$;

-- Revisión: la hace quien subió el documento, coordinación o administración.
-- Un texto con términos de salud NO se aprueba… salvo confirmación EXPRESA de la persona que revisa de que son términos de un reglamento o documento normativo
-- (p. ej. «sustitución por lesión») y de que no hay datos de salud de ninguna persona. La confirmación queda en los metadatos y en la auditoría.
create function revisar_documento(p_id uuid, p_estado text, p_destino text default null, p_confirmo boolean default false) returns void language plpgsql security definer set search_path = public as $$
declare d documento;
begin
  if p_estado not in ('aprobado','rechazado') then raise exception 'estado de revisión no válido'; end if;
  select * into d from documento where id = p_id;
  if not found or not activo() or not (d.subido_por = auth.uid() or es_admin() or ve_global()) then raise exception 'sin permiso para revisar este documento'; end if;
  if d.estado <> 'pendiente' then raise exception 'el documento ya fue revisado'; end if;
  if p_estado = 'aprobado' and texto_sensible(d.contenido) and not coalesce(p_confirmo, false) then
    raise exception 'el texto parece contener datos de salud o similares: RedSala no los almacena; no se puede aprobar sin la confirmación expresa de que son términos de un reglamento y no datos de una persona';
  end if;
  update documento set estado = p_estado, destino_propuesto = coalesce(p_destino, destino_propuesto), revisado_por = auth.uid(), revisado_en = now(),
    metadatos = case when p_estado = 'aprobado' and texto_sensible(d.contenido) then metadatos || jsonb_build_object('confirmacion_sin_datos_de_salud', jsonb_build_object('por', auth.uid(), 'en', now())) else metadatos end
   where id = p_id;
end $$;

create function documento_original(p_id uuid) returns bytea language plpgsql security definer set search_path = public as $$
begin
  if not puede_ver_documento(p_id) then raise exception 'sin permiso para ver este documento'; end if;
  return (select original from documento where id = p_id);
end $$;

revoke all on documento from authenticated, anon;
grant select (id, nombre, mime, tamano, sha256, tipo_detectado, destino_propuesto, estado, contenido, paginas, metadatos, seleccion_id, version, reemplaza, subido_por, subido_en, revisado_por, revisado_en) on documento to authenticated;
grant insert (nombre, mime, tamano, sha256, tipo_detectado, destino_propuesto, contenido, paginas, metadatos, seleccion_id, reemplaza, original) on documento to authenticated;


-- =====================================================================
-- 23_informes_jugador.sql
-- =====================================================================
-- RedSala · informes del expediente del jugador (v0.1). Probado en local (PGlite); NO en Supabase real.
-- Los informes forman parte del expediente (no son archivos sueltos): cada uno tiene autor, fecha, contexto, categoría, temporada, fuente, evidencias,
-- observaciones y conclusiones. Un informe CERRADO no se modifica: una corrección es una VERSIÓN NUEVA que lo reemplaza (el anterior se conserva).
-- Los borradores solo los ve su autor (y administración). Sin datos de salud. Las conclusiones son del profesional que las firma, no de la plataforma.

create table informe_jugador (
  id uuid primary key default gen_random_uuid(),
  jugador_id uuid not null references jugador,
  tipo text not null check (tipo in ('inicial','scouting','tecnico','tactico','fisico','partido','evolucion','comparativo','seguimiento','objetivos','convocatoria','historico')),
  titulo text not null check (length(trim(titulo)) between 3 and 120),
  seleccion_id text references seleccion,
  temporada_id text not null references temporada,
  contexto text check (length(contexto) <= 400),
  fuente text check (length(fuente) <= 300),
  evidencias text check (length(evidencias) <= 4000),
  observaciones text check (length(observaciones) <= 4000),
  conclusiones text check (length(conclusiones) <= 4000),
  estado text not null default 'borrador' check (estado in ('borrador','cerrado')),
  version int not null default 1,
  reemplaza uuid references informe_jugador,
  autor_id uuid not null default auth.uid() references perfil,
  creado_en timestamptz not null default now(),
  cerrado_en timestamptz,
  check ((estado = 'cerrado') = (cerrado_en is not null))
);
create index informe_jugador_idx on informe_jugador (jugador_id, tipo, version desc);
create unique index informe_una_version_siguiente on informe_jugador (reemplaza) where reemplaza is not null;   -- una versión solo puede tener un sucesor

-- Quién puede informar sobre un jugador: administración, o permiso `informes:editar` en una selección donde tenga pertenencia vigente.
create function puede_informar_jugador(jid uuid) returns boolean language sql stable security definer set search_path = public as
  $$ select activo() and (es_admin() or exists (select 1 from pertenencia p where p.jugador_id = jid and p.hasta is null and en_seleccion(p.seleccion_id, 'informes:editar'))) $$;

create function informe_jugador_reglas() returns trigger language plpgsql security definer set search_path = public as $$
declare prev informe_jugador;
begin
  if tg_op = 'INSERT' then
    new.estado := 'borrador'; new.cerrado_en := null; new.version := 1; new.autor_id := auth.uid();
    if new.reemplaza is not null then
      select * into prev from informe_jugador where id = new.reemplaza;
      if not found then raise exception 'el informe que se reemplaza no existe o no es visible'; end if;
      if prev.estado <> 'cerrado' then raise exception 'solo se puede crear una versión nueva de un informe cerrado'; end if;
      if prev.jugador_id <> new.jugador_id or prev.tipo <> new.tipo then raise exception 'la versión nueva debe ser del mismo jugador y del mismo tipo'; end if;
      new.version := prev.version + 1;
    end if;
  end if;
  if texto_sensible(concat_ws(' ', new.titulo, new.contexto, new.fuente, new.evidencias, new.observaciones, new.conclusiones)) then
    raise exception 'el texto parece contener datos de salud o similares: RedSala no los almacena. Reformúlalo sin ellos';
  end if;
  return new;
end $$;
create trigger informe_jugador_reglas_t before insert or update on informe_jugador for each row execute function informe_jugador_reglas();
create trigger aud_informe_jugador after insert or update or delete on informe_jugador for each row execute function auditar();

alter table informe_jugador enable row level security;
-- Condiciones escritas sobre la propia fila (una función STABLE no ve la fila recién insertada y rompería INSERT … RETURNING).
create policy inf_ver on informe_jugador for select using (activo() and (es_admin() or autor_id = auth.uid() or (estado = 'cerrado' and puede_ver_jugador(jugador_id))));
create policy inf_alta on informe_jugador for insert with check (puede_informar_jugador(jugador_id) and autor_id = auth.uid());
create policy inf_mod on informe_jugador for update using (activo() and autor_id = auth.uid() and estado = 'borrador') with check (activo() and autor_id = auth.uid() and estado = 'borrador');
create policy inf_baja on informe_jugador for delete using (activo() and autor_id = auth.uid() and estado = 'borrador');

-- Cerrar: solo el autor, desde borrador; exige título y al menos observaciones o conclusiones.
create function cerrar_informe_jugador(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
declare i informe_jugador;
begin
  select * into i from informe_jugador where id = p_id;
  if not found or i.autor_id <> auth.uid() or not activo() then raise exception 'sin permiso para cerrar este informe'; end if;
  if i.estado <> 'borrador' then raise exception 'el informe ya está cerrado'; end if;
  if coalesce(i.observaciones, '') = '' and coalesce(i.conclusiones, '') = '' then raise exception 'un informe cerrado necesita observaciones o conclusiones'; end if;
  update informe_jugador set estado = 'cerrado', cerrado_en = now() where id = p_id;
end $$;

revoke all on informe_jugador from authenticated, anon;
grant select on informe_jugador to authenticated;
grant insert (jugador_id, tipo, titulo, seleccion_id, temporada_id, contexto, fuente, evidencias, observaciones, conclusiones, reemplaza) on informe_jugador to authenticated;
grant update (titulo, contexto, fuente, evidencias, observaciones, conclusiones) on informe_jugador to authenticated;
grant delete on informe_jugador to authenticated;


-- =====================================================================
-- 24_conocimiento.sql
-- =====================================================================
-- RedSala · biblioteca de conocimiento del fútbol sala: conceptos y relaciones (v0.1). Probado en local (PGlite); NO en Supabase real.
-- Cada concepto es una ficha (definición, nivel 1-8, fase, comportamientos observables, errores frecuentes, cómo se evalúa y se enseña) conectada con otros
-- por relaciones (requiere / habilita / relacionado / variante_de). La taxonomía base entra como BORRADOR; la validan los grupos de trabajo con acta.
-- No impone ningún modelo de juego: un sistema (cómo se ocupa el espacio) no es un modelo (principios, mecanismos, roles, transiciones, estrategia).

create table concepto (
  id uuid primary key default gen_random_uuid(),
  codigo text not null unique check (codigo ~ '^[A-Z0-9][A-Z0-9._-]{1,30}$'),
  nombre text not null check (length(trim(nombre)) between 2 and 120),
  area text not null check (area in ('logica','tecnica','percepcion','tac_ind','grupal','principio','sistema','mecanismo','especial','modelo')),
  nivel int not null check (nivel between 1 and 8),
  fase text not null default 'transversal' check (fase in ('transversal','ataque','defensa','transicion_of','transicion_df','especial')),
  definicion text not null check (length(definicion) between 10 and 1500),
  observables text[] not null default '{}' check (cardinality(observables) <= 12),
  errores text[] not null default '{}' check (cardinality(errores) <= 12),
  evaluacion text check (length(evaluacion) <= 800),
  ensenanza text check (length(ensenanza) <= 800),
  categorias_recomendadas text[] not null default '{}',
  fuentes text check (length(fuentes) <= 400),
  estado text not null default 'borrador' check (estado in ('borrador','validado','retirado')),
  origen text not null default 'grupo' check (origen in ('taxonomia_base','grupo')),
  autor_id uuid references perfil default auth.uid(),
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now()
);
create index concepto_area_nivel on concepto (area, nivel);

create table concepto_relacion (
  origen uuid not null references concepto on delete cascade,
  destino uuid not null references concepto on delete cascade,
  tipo text not null check (tipo in ('requiere','habilita','relacionado','variante_de')),
  nota text check (length(nota) <= 300),
  primary key (origen, destino, tipo),
  check (origen <> destino)
);

create table concepto_decision (
  id uuid primary key default gen_random_uuid(),
  concepto_id uuid not null references concepto,
  estado text not null check (estado in ('borrador','validado','retirado')),
  acta text not null check (length(trim(acta)) >= 10),
  decidido_por uuid not null default auth.uid() references perfil,
  en timestamptz not null default now()
);

-- Los conceptos no contienen datos de personas ni de salud.
create function concepto_reglas() returns trigger language plpgsql as $$
begin
  if texto_sensible(to_jsonb(new)::text) then raise exception 'el texto parece contener datos de salud o similares: RedSala no los almacena. Reformúlalo sin ellos'; end if;
  new.actualizado_en := now();
  -- Quien inserta desde la aplicación (rol authenticated) siempre crea un borrador de origen «grupo»; la carga de la taxonomía base la hace el propietario de la base.
  if tg_op = 'INSERT' and current_user in ('authenticated','anon') then new.estado := 'borrador'; new.origen := 'grupo'; new.autor_id := auth.uid(); end if;
  return new;
end $$;
create trigger concepto_reglas_t before insert or update on concepto for each row execute function concepto_reglas();
create trigger aud_concepto after insert or update on concepto for each row execute function auditar();

-- «requiere» no puede formar ciclos (A requiere B requiere … A).
create function relacion_sin_ciclos() returns trigger language plpgsql as $$
begin
  if new.tipo = 'requiere' and exists (
    with recursive r(id) as (select new.destino union select cr.destino from concepto_relacion cr join r on cr.origen = r.id where cr.tipo = 'requiere')
    select 1 from r where id = new.origen) then
    raise exception 'la relación «requiere» formaría un ciclo';
  end if;
  return new;
end $$;
create trigger relacion_sin_ciclos_t before insert on concepto_relacion for each row execute function relacion_sin_ciclos();

alter table concepto enable row level security;
alter table concepto_relacion enable row level security;
alter table concepto_decision enable row level security;
create policy con_ver on concepto for select using (activo());
create policy con_alta on concepto for insert with check (es_grupo('metodologia') and autor_id = auth.uid());
create policy con_mod on concepto for update using (es_grupo('metodologia') and estado <> 'retirado') with check (es_grupo('metodologia'));
create policy rel_ver on concepto_relacion for select using (activo());
create policy rel_alta on concepto_relacion for insert with check (es_grupo('metodologia'));
create policy rel_baja on concepto_relacion for delete using (es_grupo('metodologia'));
create policy dec_ver on concepto_decision for select using (activo());

-- Validar, retirar o devolver a borrador un concepto: solo el grupo de trabajo de metodología, con acta (queda registrada y auditada).
create function decidir_concepto(p_id uuid, p_estado text, p_acta text) returns void language plpgsql security definer set search_path = public as $$
begin
  if not es_grupo('metodologia') then raise exception 'solo el grupo de trabajo de metodología decide'; end if;
  if p_estado not in ('borrador','validado','retirado') then raise exception 'estado no válido'; end if;
  if length(trim(coalesce(p_acta, ''))) < 10 then raise exception 'la decisión exige acta (mínimo 10 caracteres)'; end if;
  if not exists (select 1 from concepto where id = p_id) then raise exception 'concepto inexistente'; end if;
  insert into concepto_decision (concepto_id, estado, acta) values (p_id, p_estado, p_acta);
  update concepto set estado = p_estado where id = p_id;
end $$;

revoke all on concepto, concepto_relacion, concepto_decision from authenticated, anon;
grant select on concepto, concepto_relacion, concepto_decision to authenticated;
grant insert (codigo, nombre, area, nivel, fase, definicion, observables, errores, evaluacion, ensenanza, categorias_recomendadas, fuentes) on concepto to authenticated;
grant update (nombre, area, nivel, fase, definicion, observables, errores, evaluacion, ensenanza, categorias_recomendadas, fuentes) on concepto to authenticated;   -- el estado solo cambia por decidir_concepto()
grant insert (origen, destino, tipo, nota) on concepto_relacion to authenticated;
grant delete on concepto_relacion to authenticated;


-- =====================================================================
-- 25_convocatorias.sql
-- =====================================================================
-- RedSala · convocatorias de las selecciones (v0.1). Probado en local (PGlite); NO en Supabase real.
-- Amplía `convocatoria` / `convocado` (migración 01) sin rehacerlas: tipo (preselección, ampliada, definitiva), estado del ciclo (borrador → publicada → cerrada),
-- suplentes y bajas, historial de cambios inmutable, derivación de una lista a la siguiente y consulta del historial de convocatorias de un jugador entre categorías.
-- Las decisiones deportivas son de los profesionales; la plataforma solo registra. Las notas de justificación (convocado_nota) no admiten datos de salud.

alter table convocatoria
  add column titulo text check (length(trim(titulo)) between 3 and 120),
  add column tipo text not null default 'definitiva' check (tipo in ('preseleccion','ampliada','definitiva')),
  add column estado text not null default 'borrador' check (estado in ('borrador','publicada','cerrada')),
  add column temporada_id text references temporada,
  add column deriva_de uuid references convocatoria,
  add column publicada_en timestamptz,
  add column cerrada_en timestamptz;
alter table convocatoria add constraint conv_notas_longitud check (length(notas) <= 600);
alter table convocado drop constraint convocado_estado_check;
alter table convocado add constraint convocado_estado_check check (estado in ('convocado','confirmado','suplente','reserva','baja','no_disponible','ausente','presente'));

create table convocatoria_cambio (
  id uuid primary key default gen_random_uuid(),
  convocatoria_id uuid not null references convocatoria,
  jugador_id uuid not null,
  accion text not null check (accion in ('alta','cambio','quitado')),
  estado_anterior text, estado_nuevo text,
  por uuid default auth.uid(), en timestamptz not null default now()
);
create index convocatoria_cambio_idx on convocatoria_cambio (convocatoria_id, en);

-- ============ Reglas de la convocatoria ============
create function convocatoria_reglas() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' and old.estado = 'cerrada' then raise exception 'una convocatoria cerrada no se modifica'; end if;
  if texto_sensible(concat_ws(' ', new.titulo, new.notas)) then raise exception 'el texto parece contener datos de salud o similares: RedSala no los almacena. Reformúlalo sin ellos'; end if;
  if tg_op = 'INSERT' and current_user in ('authenticated','anon') then new.estado := 'borrador'; new.publicada_en := null; new.cerrada_en := null; end if;
  return new;
end $$;
create trigger convocatoria_reglas_t before insert or update on convocatoria for each row execute function convocatoria_reglas();
create trigger aud_convocatoria after insert or update on convocatoria for each row execute function auditar();

-- ============ Reglas de los convocados ============
create function convocado_reglas() returns trigger language plpgsql security definer set search_path = public as $$
declare c convocatoria; cid uuid := coalesce(new.convocatoria_id, old.convocatoria_id);
begin
  select * into c from convocatoria where id = cid;
  if c.estado = 'cerrada' then raise exception 'una convocatoria cerrada no se modifica'; end if;
  if tg_op = 'INSERT' and not exists (select 1 from pertenencia p where p.jugador_id = new.jugador_id and p.seleccion_id = c.seleccion_id and p.hasta is null) then
    raise exception 'el jugador no tiene pertenencia vigente en esa selección';
  end if;
  if tg_op = 'DELETE' and c.estado <> 'borrador' then raise exception 'en una convocatoria publicada no se elimina a nadie: cambia su estado a baja'; end if;
  return coalesce(new, old);
end $$;
create trigger convocado_reglas_t before insert or update or delete on convocado for each row execute function convocado_reglas();

create function convocado_registro() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then insert into convocatoria_cambio (convocatoria_id, jugador_id, accion, estado_nuevo) values (new.convocatoria_id, new.jugador_id, 'alta', new.estado);
  elsif tg_op = 'UPDATE' then
    if new.estado is distinct from old.estado then insert into convocatoria_cambio (convocatoria_id, jugador_id, accion, estado_anterior, estado_nuevo) values (new.convocatoria_id, new.jugador_id, 'cambio', old.estado, new.estado); end if;
  else insert into convocatoria_cambio (convocatoria_id, jugador_id, accion, estado_anterior) values (old.convocatoria_id, old.jugador_id, 'quitado', old.estado); end if;
  return null;
end $$;
create trigger convocado_registro_t after insert or update or delete on convocado for each row execute function convocado_registro();

-- ============ Ciclo de vida ============
create function publicar_convocatoria(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
declare c convocatoria;
begin
  select * into c from convocatoria where id = p_id;
  if not found or not activo() or not en_seleccion(c.seleccion_id, 'convocar') then raise exception 'sin permiso para publicar esta convocatoria'; end if;
  if c.estado <> 'borrador' then raise exception 'solo se publica una convocatoria en borrador'; end if;
  if not exists (select 1 from convocado where convocatoria_id = p_id) then raise exception 'una convocatoria publicada necesita al menos un jugador'; end if;
  update convocatoria set estado = 'publicada', publicada_en = now() where id = p_id;
end $$;
create function cerrar_convocatoria(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
declare c convocatoria;
begin
  select * into c from convocatoria where id = p_id;
  if not found or not activo() or not en_seleccion(c.seleccion_id, 'convocar') then raise exception 'sin permiso para cerrar esta convocatoria'; end if;
  if c.estado <> 'publicada' then raise exception 'solo se cierra una convocatoria publicada'; end if;
  update convocatoria set estado = 'cerrada', cerrada_en = now() where id = p_id;
end $$;
-- Deriva la lista siguiente (preselección → ampliada → definitiva) copiando a quienes siguen disponibles; nace en borrador.
create function derivar_convocatoria(p_id uuid, p_tipo text) returns uuid language plpgsql security definer set search_path = public as $$
declare c convocatoria; nuevo uuid;
begin
  select * into c from convocatoria where id = p_id;
  if not found or not activo() or not en_seleccion(c.seleccion_id, 'convocar') then raise exception 'sin permiso para derivar esta convocatoria'; end if;
  if c.estado = 'borrador' then raise exception 'solo se deriva una convocatoria publicada o cerrada'; end if;
  if p_tipo not in ('ampliada','definitiva') or p_tipo = c.tipo then raise exception 'tipo de lista no válido para derivar'; end if;
  insert into convocatoria (evento_id, seleccion_id, titulo, tipo, estado, temporada_id, deriva_de, creado_por)
    values (c.evento_id, c.seleccion_id, coalesce(c.titulo, 'Convocatoria') || ' · ' || p_tipo, p_tipo, 'borrador', c.temporada_id, c.id, auth.uid()) returning id into nuevo;
  insert into convocado (convocatoria_id, jugador_id, estado)
    select nuevo, jugador_id, case when estado = 'suplente' then 'suplente' else 'convocado' end from convocado where convocatoria_id = p_id and estado not in ('baja','no_disponible','ausente');
  return nuevo;
end $$;

-- Historial de convocatorias de un jugador en TODAS las categorías (para el seguimiento longitudinal): solo datos de la lista, no las notas.
create function historial_convocatorias(p_jugador uuid)
returns table (convocatoria_id uuid, seleccion_id text, tipo text, titulo text, estado_convocatoria text, estado_jugador text, fecha timestamptz, temporada_id text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not puede_ver_jugador(p_jugador) then return; end if;
  return query select c.id, c.seleccion_id, c.tipo, c.titulo, c.estado, cd.estado, coalesce(e.inicio, c.publicada_en), c.temporada_id
    from convocado cd join convocatoria c on c.id = cd.convocatoria_id left join evento e on e.id = c.evento_id
    where cd.jugador_id = p_jugador and c.estado <> 'borrador' order by coalesce(e.inicio, c.publicada_en) desc nulls last;
end $$;

alter table convocatoria_cambio enable row level security;
create policy cc_ver on convocatoria_cambio for select using (exists (select 1 from convocatoria c where c.id = convocatoria_id and ve_seleccion(c.seleccion_id)));
revoke all on convocatoria_cambio from authenticated, anon;
grant select on convocatoria_cambio to authenticated;

-- Privilegios de columna: el estado de la convocatoria solo cambia por las funciones de arriba.
revoke insert, update on convocatoria from authenticated;
grant insert (id, evento_id, seleccion_id, titulo, tipo, notas, temporada_id, deriva_de) on convocatoria to authenticated;
grant update (titulo, notas, evento_id) on convocatoria to authenticated;
revoke update on convocado from authenticated;
grant update (estado) on convocado to authenticated;


-- =====================================================================
-- 26_concentraciones.sql
-- =====================================================================
-- RedSala · concentraciones de las selecciones (v0.1). Probado en local (PGlite); NO en Supabase real.
-- Cada concentración tiene su expediente: datos y logística (ubicación, instalaciones, alojamiento, transporte, material), convocatoria vinculada, programa diario
-- (sesiones, partidos, reuniones, comidas, traslados…), incidencias, documentos aprobados y balance final. Lo escribe quien tiene `calendario:editar` en la selección;
-- lo ve quien pertenece a ella (más coordinación y administración). NO admite datos de salud (tampoco restricciones alimentarias con motivo médico):
-- cualquier texto con términos de salud se rechaza. Los datos de contacto de menores o de sus familias no se guardan aquí.

create table concentracion (
  id uuid primary key default gen_random_uuid(),
  seleccion_id text not null references seleccion,
  temporada_id text not null references temporada,
  titulo text not null check (length(trim(titulo)) between 3 and 120),
  evento_id uuid references evento,
  convocatoria_id uuid references convocatoria,
  inicio date not null, fin date not null,
  ubicacion text check (length(ubicacion) <= 200),
  instalaciones text check (length(instalaciones) <= 600),
  alojamiento text check (length(alojamiento) <= 600),
  transporte text check (length(transporte) <= 600),
  material text check (length(material) <= 600),
  observaciones text check (length(observaciones) <= 1000),
  estado text not null default 'planificada' check (estado in ('planificada','en_curso','finalizada','cancelada')),
  objetivos_cumplidos text check (length(objetivos_cumplidos) <= 1500),
  aspectos_mejora text check (length(aspectos_mejora) <= 1500),
  conclusiones text check (length(conclusiones) <= 1500),
  creado_por uuid not null default auth.uid() references perfil,
  creado_en timestamptz not null default now(),
  finalizada_en timestamptz,
  check (fin >= inicio)
);
create index concentracion_idx on concentracion (seleccion_id, inicio desc);

create table concentracion_actividad (
  id uuid primary key default gen_random_uuid(),
  concentracion_id uuid not null references concentracion on delete cascade,
  dia date not null,
  hora_inicio time not null, hora_fin time,
  tipo text not null check (tipo in ('sesion','partido','reunion','comida','traslado','descanso','actividad','otro')),
  titulo text not null check (length(trim(titulo)) between 2 and 120),
  lugar text check (length(lugar) <= 120),
  responsable text check (length(responsable) <= 120),
  notas text check (length(notas) <= 600),
  realizada boolean not null default false,
  registro text check (length(registro) <= 800),          -- qué se hizo realmente (tras la actividad)
  check (hora_fin is null or hora_fin > hora_inicio)
);
create index concentracion_actividad_idx on concentracion_actividad (concentracion_id, dia, hora_inicio);

create table concentracion_incidencia (
  id uuid primary key default gen_random_uuid(),
  concentracion_id uuid not null references concentracion on delete cascade,
  fecha date not null,
  tipo text not null check (tipo in ('logistica','transporte','alojamiento','material','organizacion','otra')),
  descripcion text not null check (length(trim(descripcion)) between 3 and 800),
  resuelta boolean not null default false,
  resolucion text check (length(resolucion) <= 800),
  registrada_por uuid not null default auth.uid() references perfil,
  creada_en timestamptz not null default now()
);

create table concentracion_documento (
  concentracion_id uuid not null references concentracion on delete cascade,
  documento_id uuid not null references documento,
  vinculado_por uuid not null default auth.uid() references perfil,
  en timestamptz not null default now(),
  primary key (concentracion_id, documento_id)
);

-- ============ Reglas ============
create function concentracion_reglas() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if texto_sensible(to_jsonb(new)::text) then raise exception 'el texto parece contener datos de salud o similares: RedSala no los almacena. Reformúlalo sin ellos'; end if;
  if tg_op = 'INSERT' and current_user in ('authenticated','anon') then new.estado := 'planificada'; new.finalizada_en := null; new.creado_por := auth.uid(); end if;
  if tg_op = 'UPDATE' and old.estado in ('finalizada','cancelada') and (new.inicio, new.fin, new.seleccion_id) is distinct from (old.inicio, old.fin, old.seleccion_id) then
    raise exception 'una concentración finalizada o cancelada no cambia de fechas ni de selección';
  end if;
  if new.convocatoria_id is not null and not exists (select 1 from convocatoria c where c.id = new.convocatoria_id and c.seleccion_id = new.seleccion_id) then
    raise exception 'la convocatoria debe ser de la misma selección';
  end if;
  return new;
end $$;
create trigger concentracion_reglas_t before insert or update on concentracion for each row execute function concentracion_reglas();
create trigger aud_concentracion after insert or update on concentracion for each row execute function auditar();

create function concentracion_hija_reglas() returns trigger language plpgsql security definer set search_path = public as $$
declare c concentracion; cid uuid := coalesce(new.concentracion_id, old.concentracion_id);
begin
  select * into c from concentracion where id = cid;
  if tg_op <> 'DELETE' and texto_sensible(to_jsonb(new)::text) then raise exception 'el texto parece contener datos de salud o similares: RedSala no los almacena. Reformúlalo sin ellos'; end if;
  if tg_table_name = 'concentracion_actividad' then
    if tg_op <> 'UPDATE' and c.estado in ('finalizada','cancelada') then raise exception 'la concentración está finalizada o cancelada: no se añaden ni se quitan actividades'; end if;
    if tg_op <> 'DELETE' and (new.dia < c.inicio or new.dia > c.fin) then raise exception 'la actividad debe caer dentro de las fechas de la concentración'; end if;
  end if;
  return coalesce(new, old);
end $$;
create trigger actividad_reglas_t before insert or update or delete on concentracion_actividad for each row execute function concentracion_hija_reglas();
create trigger incidencia_reglas_t before insert or update on concentracion_incidencia for each row execute function concentracion_hija_reglas();
create trigger aud_incidencia after insert or update on concentracion_incidencia for each row execute function auditar();

-- Solo se vinculan documentos APROBADOS y visibles para quien vincula.
create function concentracion_documento_reglas() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from documento d where d.id = new.documento_id and d.estado = 'aprobado') then raise exception 'solo se vinculan documentos aprobados'; end if;
  if not puede_ver_documento(new.documento_id) then raise exception 'sin permiso sobre ese documento'; end if;
  return new;
end $$;
create trigger concentracion_documento_t before insert on concentracion_documento for each row execute function concentracion_documento_reglas();

-- Estados: en_curso, cancelada y finalizada solo por funciones (la finalización exige conclusiones).
create function cambiar_estado_concentracion(p_id uuid, p_estado text) returns void language plpgsql security definer set search_path = public as $$
declare c concentracion;
begin
  select * into c from concentracion where id = p_id;
  if not found or not activo() or not (es_admin() or en_seleccion(c.seleccion_id, 'calendario:editar')) then raise exception 'sin permiso para cambiar el estado'; end if;
  if p_estado not in ('en_curso','finalizada','cancelada') then raise exception 'estado no válido'; end if;
  if c.estado in ('finalizada','cancelada') then raise exception 'la concentración ya está cerrada'; end if;
  if p_estado = 'finalizada' and length(trim(coalesce(c.conclusiones, ''))) < 10 then raise exception 'para finalizar, escribe las conclusiones del balance (mínimo 10 caracteres)'; end if;
  update concentracion set estado = p_estado, finalizada_en = case when p_estado = 'en_curso' then null else now() end where id = p_id;
end $$;

-- ============ RLS ============
alter table concentracion enable row level security;
alter table concentracion_actividad enable row level security;
alter table concentracion_incidencia enable row level security;
alter table concentracion_documento enable row level security;
create function puede_editar_concentracion(cid uuid) returns boolean language sql stable security definer set search_path = public as
  $$ select activo() and exists (select 1 from concentracion c where c.id = cid and (es_admin() or en_seleccion(c.seleccion_id, 'calendario:editar'))) $$;
create function puede_ver_concentracion(cid uuid) returns boolean language sql stable security definer set search_path = public as
  $$ select activo() and exists (select 1 from concentracion c where c.id = cid and ve_seleccion(c.seleccion_id)) $$;

create policy con_ver on concentracion for select using (activo() and ve_seleccion(seleccion_id));
create policy con_alta on concentracion for insert with check (activo() and (es_admin() or en_seleccion(seleccion_id, 'calendario:editar')) and creado_por = auth.uid());
create policy con_mod on concentracion for update using (activo() and (es_admin() or en_seleccion(seleccion_id, 'calendario:editar'))) with check (activo() and (es_admin() or en_seleccion(seleccion_id, 'calendario:editar')));
create policy act_ver on concentracion_actividad for select using (puede_ver_concentracion(concentracion_id));
create policy act_alta on concentracion_actividad for insert with check (puede_editar_concentracion(concentracion_id));
create policy act_mod on concentracion_actividad for update using (puede_editar_concentracion(concentracion_id)) with check (puede_editar_concentracion(concentracion_id));
create policy act_baja on concentracion_actividad for delete using (puede_editar_concentracion(concentracion_id));
create policy inc_ver on concentracion_incidencia for select using (puede_ver_concentracion(concentracion_id));
create policy inc_alta on concentracion_incidencia for insert with check (puede_editar_concentracion(concentracion_id) and registrada_por = auth.uid());
create policy inc_mod on concentracion_incidencia for update using (puede_editar_concentracion(concentracion_id)) with check (puede_editar_concentracion(concentracion_id));
create policy cdoc_ver on concentracion_documento for select using (puede_ver_concentracion(concentracion_id));
create policy cdoc_alta on concentracion_documento for insert with check (puede_editar_concentracion(concentracion_id) and vinculado_por = auth.uid());
create policy cdoc_baja on concentracion_documento for delete using (puede_editar_concentracion(concentracion_id));

-- ============ Privilegios ============
revoke all on concentracion, concentracion_actividad, concentracion_incidencia, concentracion_documento from authenticated, anon;
grant select on concentracion, concentracion_actividad, concentracion_incidencia, concentracion_documento to authenticated;
grant insert (seleccion_id, temporada_id, titulo, evento_id, convocatoria_id, inicio, fin, ubicacion, instalaciones, alojamiento, transporte, material, observaciones) on concentracion to authenticated;
grant update (titulo, evento_id, convocatoria_id, inicio, fin, ubicacion, instalaciones, alojamiento, transporte, material, observaciones, objetivos_cumplidos, aspectos_mejora, conclusiones) on concentracion to authenticated;
grant insert (concentracion_id, dia, hora_inicio, hora_fin, tipo, titulo, lugar, responsable, notas) on concentracion_actividad to authenticated;
grant update (dia, hora_inicio, hora_fin, tipo, titulo, lugar, responsable, notas, realizada, registro) on concentracion_actividad to authenticated;
grant delete on concentracion_actividad to authenticated;
grant insert (concentracion_id, fecha, tipo, descripcion) on concentracion_incidencia to authenticated;
grant update (resuelta, resolucion) on concentracion_incidencia to authenticated;
grant insert (concentracion_id, documento_id) on concentracion_documento to authenticated;
grant delete on concentracion_documento to authenticated;


-- =====================================================================
-- 27_campeonatos.sql
-- =====================================================================
-- RedSala · campeonatos y torneos de las selecciones (v0.1). Probado en local (PGlite); NO en Supabase real.
-- Cada campeonato tiene su expediente: datos (organizador, sede, formato, normativa con su fuente), fases, clasificación transcrita de la fuente oficial,
-- partidos (reutiliza `partido` y `rival`), convocatorias, documentos aprobados, incidencias, balance y el LÍMITE DE EDAD de la competición
-- (lo fija administración o coordinación al leer las bases, con su fuente; ver `limite_edad`). No se inventa ningún dato institucional: lo que no se ha
-- registrado queda vacío. Sin datos de salud. La clasificación la teclean los profesionales (no hay conexión con ninguna federación).

create table campeonato (
  id uuid primary key default gen_random_uuid(),
  seleccion_id text not null references seleccion,
  temporada_id text not null references temporada,
  nombre text not null check (length(trim(nombre)) between 3 and 120),
  organizador text check (length(organizador) <= 120),
  ambito text not null default 'oficial' check (ambito in ('oficial','internacional','amistoso','preparacion')),
  pais text check (length(pais) <= 60),
  sede text check (length(sede) <= 160),
  inicio date, fin date,
  formato text check (length(formato) <= 1000),
  normativa text check (length(normativa) <= 2000),
  fuente_normativa text check (length(fuente_normativa) <= 300),
  estado text not null default 'planificado' check (estado in ('planificado','en_curso','finalizado')),
  observaciones text check (length(observaciones) <= 1000),
  balance text check (length(balance) <= 3000),
  creado_por uuid not null default auth.uid() references perfil,
  creado_en timestamptz not null default now(),
  check (inicio is null or fin is null or fin >= inicio),
  unique (seleccion_id, temporada_id, nombre)
);

create table campeonato_fase (
  id uuid primary key default gen_random_uuid(),
  campeonato_id uuid not null references campeonato on delete cascade,
  orden int not null check (orden between 1 and 20),
  nombre text not null check (length(trim(nombre)) between 2 and 80),
  tipo text not null check (tipo in ('clasificacion','grupos','eliminatoria','semifinal','final','amistoso','otra')),
  inicio date, fin date,
  formato text check (length(formato) <= 600),
  check (inicio is null or fin is null or fin >= inicio),
  unique (campeonato_id, orden)
);

create table campeonato_clasificacion (
  id uuid primary key default gen_random_uuid(),
  fase_id uuid not null references campeonato_fase on delete cascade,
  grupo text not null default '' check (length(grupo) <= 40),
  equipo text not null check (length(trim(equipo)) between 2 and 80),
  propio boolean not null default false,
  pj int not null default 0 check (pj >= 0), g int not null default 0 check (g >= 0), e int not null default 0 check (e >= 0), p int not null default 0 check (p >= 0),
  gf int not null default 0 check (gf >= 0), gc int not null default 0 check (gc >= 0),
  pts int generated always as (3 * g + e) stored,
  fuente text check (length(fuente) <= 300),
  actualizado_por uuid not null default auth.uid() references perfil,
  actualizado_en timestamptz not null default now(),
  check (pj = g + e + p),
  unique (fase_id, grupo, equipo)
);

create table campeonato_incidencia (
  id uuid primary key default gen_random_uuid(),
  campeonato_id uuid not null references campeonato on delete cascade,
  fecha date not null,
  tipo text not null check (tipo in ('normativa','arbitraje','organizacion','logistica','disciplina','otra')),
  descripcion text not null check (length(trim(descripcion)) between 3 and 800),
  resuelta boolean not null default false,
  resolucion text check (length(resolucion) <= 800),
  registrada_por uuid not null default auth.uid() references perfil,
  creada_en timestamptz not null default now()
);
create table campeonato_convocatoria (
  campeonato_id uuid not null references campeonato on delete cascade,
  convocatoria_id uuid not null references convocatoria,
  vinculado_por uuid not null default auth.uid() references perfil,
  primary key (campeonato_id, convocatoria_id)
);
create table campeonato_documento (
  campeonato_id uuid not null references campeonato on delete cascade,
  documento_id uuid not null references documento,
  vinculado_por uuid not null default auth.uid() references perfil,
  en timestamptz not null default now(),
  primary key (campeonato_id, documento_id)
);

-- Partidos y límite de edad quedan ligados al campeonato.
alter table partido add column campeonato_id uuid references campeonato, add column fase_id uuid references campeonato_fase, add column jornada int check (jornada between 1 and 60);
alter table limite_edad add column campeonato_id uuid references campeonato;
grant insert (campeonato_id) on limite_edad to authenticated;
create index partido_campeonato on partido (campeonato_id, fecha);
-- La vista del límite vigente incorpora la columna nueva (al final, para poder reemplazarla).
create or replace view limite_edad_actual with (security_invoker = true) as
  select distinct on (seleccion_id, temporada_id, competicion) id, seleccion_id, temporada_id, competicion, anio_nacimiento_min, origen, fuente, registrado_por, en, campeonato_id
  from limite_edad order by seleccion_id, temporada_id, competicion, en desc, id desc;

-- ============ Reglas ============
create function campeonato_reglas() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if texto_sensible(to_jsonb(new)::text) then raise exception 'el texto parece contener datos de salud o similares: RedSala no los almacena. Reformúlalo sin ellos'; end if;
  if tg_op = 'INSERT' and current_user in ('authenticated','anon') then new.estado := 'planificado'; new.creado_por := auth.uid(); end if;
  if tg_op = 'UPDATE' and old.estado = 'finalizado' and (new.seleccion_id, new.temporada_id, new.inicio, new.fin) is distinct from (old.seleccion_id, old.temporada_id, old.inicio, old.fin) then
    raise exception 'un campeonato finalizado no cambia de selección, temporada ni fechas';
  end if;
  return new;
end $$;
create trigger campeonato_reglas_t before insert or update on campeonato for each row execute function campeonato_reglas();
create trigger aud_campeonato after insert or update on campeonato for each row execute function auditar();

create function campeonato_hija_reglas() returns trigger language plpgsql security definer set search_path = public as $$
declare c campeonato; f campeonato_fase;
begin
  if tg_op <> 'DELETE' and texto_sensible(to_jsonb(new)::text) then raise exception 'el texto parece contener datos de salud o similares: RedSala no los almacena. Reformúlalo sin ellos'; end if;
  if tg_table_name = 'campeonato_fase' then
    select * into c from campeonato where id = new.campeonato_id;
    if c.estado = 'finalizado' and tg_op = 'INSERT' then raise exception 'el campeonato está finalizado: no se añaden fases'; end if;
    if (new.inicio is not null and c.inicio is not null and new.inicio < c.inicio) or (new.fin is not null and c.fin is not null and new.fin > c.fin) then raise exception 'la fase debe caer dentro de las fechas del campeonato'; end if;
  elsif tg_table_name = 'campeonato_clasificacion' then
    new.actualizado_por := auth.uid(); new.actualizado_en := now();
  end if;
  return new;
end $$;
create trigger fase_reglas_t before insert or update on campeonato_fase for each row execute function campeonato_hija_reglas();
create trigger clasif_reglas_t before insert or update on campeonato_clasificacion for each row execute function campeonato_hija_reglas();
create trigger incid_camp_reglas_t before insert or update on campeonato_incidencia for each row execute function campeonato_hija_reglas();
create trigger aud_incid_camp after insert or update on campeonato_incidencia for each row execute function auditar();

create function partido_campeonato_reglas() returns trigger language plpgsql security definer set search_path = public as $$
declare c campeonato;
begin
  if new.campeonato_id is not null then
    select * into c from campeonato where id = new.campeonato_id;
    if not found or c.seleccion_id <> new.seleccion_id or c.temporada_id <> new.temporada_id then raise exception 'el partido debe ser de la misma selección y temporada que el campeonato'; end if;
    if new.fase_id is not null and not exists (select 1 from campeonato_fase f where f.id = new.fase_id and f.campeonato_id = new.campeonato_id) then raise exception 'la fase no pertenece a ese campeonato'; end if;
    new.competicion := coalesce(new.competicion, left(c.nombre, 80));
  elsif new.fase_id is not null then raise exception 'una fase exige un campeonato';
  end if;
  return new;
end $$;
create trigger partido_campeonato_t before insert or update on partido for each row execute function partido_campeonato_reglas();

create function campeonato_vinculo_reglas() returns trigger language plpgsql security definer set search_path = public as $$
declare c campeonato;
begin
  select * into c from campeonato where id = new.campeonato_id;
  if tg_table_name = 'campeonato_convocatoria' then
    if not exists (select 1 from convocatoria v where v.id = new.convocatoria_id and v.seleccion_id = c.seleccion_id) then raise exception 'la convocatoria debe ser de la misma selección'; end if;
  else
    if not exists (select 1 from documento d where d.id = new.documento_id and d.estado = 'aprobado') then raise exception 'solo se vinculan documentos aprobados'; end if;
    if not puede_ver_documento(new.documento_id) then raise exception 'sin permiso sobre ese documento'; end if;
  end if;
  return new;
end $$;
create trigger camp_conv_t before insert on campeonato_convocatoria for each row execute function campeonato_vinculo_reglas();
create trigger camp_doc_t before insert on campeonato_documento for each row execute function campeonato_vinculo_reglas();

-- El límite de edad ligado a un campeonato debe ser de su misma selección y temporada, y llevar su nombre como competición.
create function limite_edad_campeonato() returns trigger language plpgsql security definer set search_path = public as $$
declare c campeonato;
begin
  if new.campeonato_id is not null then
    select * into c from campeonato where id = new.campeonato_id;
    if not found or c.seleccion_id <> new.seleccion_id or c.temporada_id <> new.temporada_id then raise exception 'el límite debe ser de la misma selección y temporada que el campeonato'; end if;
    new.competicion := left(c.nombre, 120);
  end if;
  return new;
end $$;
create trigger limite_edad_campeonato_t before insert on limite_edad for each row execute function limite_edad_campeonato();

create function cambiar_estado_campeonato(p_id uuid, p_estado text) returns void language plpgsql security definer set search_path = public as $$
declare c campeonato;
begin
  select * into c from campeonato where id = p_id;
  if not found or not activo() or not (es_admin() or en_seleccion(c.seleccion_id, 'calendario:editar')) then raise exception 'sin permiso para cambiar el estado'; end if;
  if p_estado not in ('en_curso','finalizado') then raise exception 'estado no válido'; end if;
  if c.estado = 'finalizado' then raise exception 'el campeonato ya está finalizado'; end if;
  if p_estado = 'finalizado' and length(trim(coalesce(c.balance, ''))) < 10 then raise exception 'para finalizar, escribe el balance del campeonato (mínimo 10 caracteres)'; end if;
  update campeonato set estado = p_estado where id = p_id;
end $$;

-- ============ RLS ============
create function puede_editar_campeonato(cid uuid) returns boolean language sql stable security definer set search_path = public as
  $$ select activo() and exists (select 1 from campeonato c where c.id = cid and (es_admin() or en_seleccion(c.seleccion_id, 'calendario:editar'))) $$;
create function puede_ver_campeonato(cid uuid) returns boolean language sql stable security definer set search_path = public as
  $$ select activo() and exists (select 1 from campeonato c where c.id = cid and ve_seleccion(c.seleccion_id)) $$;
create function puede_editar_fase(fid uuid) returns boolean language sql stable security definer set search_path = public as
  $$ select exists (select 1 from campeonato_fase f where f.id = fid and puede_editar_campeonato(f.campeonato_id)) $$;
create function puede_ver_fase(fid uuid) returns boolean language sql stable security definer set search_path = public as
  $$ select exists (select 1 from campeonato_fase f where f.id = fid and puede_ver_campeonato(f.campeonato_id)) $$;

alter table campeonato enable row level security; alter table campeonato_fase enable row level security; alter table campeonato_clasificacion enable row level security;
alter table campeonato_incidencia enable row level security; alter table campeonato_convocatoria enable row level security; alter table campeonato_documento enable row level security;
create policy camp_ver on campeonato for select using (activo() and ve_seleccion(seleccion_id));
create policy camp_alta on campeonato for insert with check (activo() and (es_admin() or en_seleccion(seleccion_id, 'calendario:editar')) and creado_por = auth.uid());
create policy camp_mod on campeonato for update using (activo() and (es_admin() or en_seleccion(seleccion_id, 'calendario:editar'))) with check (activo() and (es_admin() or en_seleccion(seleccion_id, 'calendario:editar')));
create policy fase_ver on campeonato_fase for select using (puede_ver_campeonato(campeonato_id));
create policy fase_alta on campeonato_fase for insert with check (puede_editar_campeonato(campeonato_id));
create policy fase_mod on campeonato_fase for update using (puede_editar_campeonato(campeonato_id)) with check (puede_editar_campeonato(campeonato_id));
create policy fase_baja on campeonato_fase for delete using (puede_editar_campeonato(campeonato_id));
create policy cla_ver on campeonato_clasificacion for select using (puede_ver_fase(fase_id));
create policy cla_alta on campeonato_clasificacion for insert with check (puede_editar_fase(fase_id));
create policy cla_mod on campeonato_clasificacion for update using (puede_editar_fase(fase_id)) with check (puede_editar_fase(fase_id));
create policy cla_baja on campeonato_clasificacion for delete using (puede_editar_fase(fase_id));
create policy cinc_ver on campeonato_incidencia for select using (puede_ver_campeonato(campeonato_id));
create policy cinc_alta on campeonato_incidencia for insert with check (puede_editar_campeonato(campeonato_id) and registrada_por = auth.uid());
create policy cinc_mod on campeonato_incidencia for update using (puede_editar_campeonato(campeonato_id)) with check (puede_editar_campeonato(campeonato_id));
create policy cconv_ver on campeonato_convocatoria for select using (puede_ver_campeonato(campeonato_id));
create policy cconv_alta on campeonato_convocatoria for insert with check (puede_editar_campeonato(campeonato_id) and vinculado_por = auth.uid());
create policy cconv_baja on campeonato_convocatoria for delete using (puede_editar_campeonato(campeonato_id));
create policy cdoc2_ver on campeonato_documento for select using (puede_ver_campeonato(campeonato_id));
create policy cdoc2_alta on campeonato_documento for insert with check (puede_editar_campeonato(campeonato_id) and vinculado_por = auth.uid());
create policy cdoc2_baja on campeonato_documento for delete using (puede_editar_campeonato(campeonato_id));

-- ============ Privilegios ============
revoke all on campeonato, campeonato_fase, campeonato_clasificacion, campeonato_incidencia, campeonato_convocatoria, campeonato_documento from authenticated, anon;
grant select on campeonato, campeonato_fase, campeonato_clasificacion, campeonato_incidencia, campeonato_convocatoria, campeonato_documento to authenticated;
grant insert (seleccion_id, temporada_id, nombre, organizador, ambito, pais, sede, inicio, fin, formato, normativa, fuente_normativa, observaciones) on campeonato to authenticated;
grant update (nombre, organizador, ambito, pais, sede, inicio, fin, formato, normativa, fuente_normativa, observaciones, balance) on campeonato to authenticated;
grant insert (campeonato_id, orden, nombre, tipo, inicio, fin, formato) on campeonato_fase to authenticated;
grant update (orden, nombre, tipo, inicio, fin, formato) on campeonato_fase to authenticated;
grant delete on campeonato_fase to authenticated;
grant insert (fase_id, grupo, equipo, propio, pj, g, e, p, gf, gc, fuente) on campeonato_clasificacion to authenticated;
grant update (grupo, equipo, propio, pj, g, e, p, gf, gc, fuente) on campeonato_clasificacion to authenticated;
grant delete on campeonato_clasificacion to authenticated;
grant insert (campeonato_id, fecha, tipo, descripcion) on campeonato_incidencia to authenticated;
grant update (resuelta, resolucion) on campeonato_incidencia to authenticated;
grant insert (campeonato_id, convocatoria_id) on campeonato_convocatoria to authenticated;
grant delete on campeonato_convocatoria to authenticated;
grant insert (campeonato_id, documento_id) on campeonato_documento to authenticated;
grant delete on campeonato_documento to authenticated;


-- =====================================================================
-- 28_tareas_conocimiento.sql
-- =====================================================================
-- RedSala · vínculo de las tareas y de las sesiones con la biblioteca de conocimiento (v0.1). Probado en local (PGlite); NO en Supabase real.
-- Una tarea puede trabajar varios conceptos (fundamentos, principios, sistemas, mecanismos…) y una sesión también: así lo que se entrena queda conectado
-- con lo que se enseña, se observa y se evalúa. Visibilidad heredada de la tarea o de la sesión; solo su autor edita los vínculos.

create table tarea_concepto (
  tarea_id uuid not null references tarea on delete cascade,
  concepto_id uuid not null references concepto on delete cascade,
  primary key (tarea_id, concepto_id)
);
create table sesion_concepto (
  sesion_id uuid not null references sesion on delete cascade,
  concepto_id uuid not null references concepto on delete cascade,
  primary key (sesion_id, concepto_id)
);
alter table tarea_concepto enable row level security;
alter table sesion_concepto enable row level security;
create policy tc_ver on tarea_concepto for select using (exists (select 1 from tarea t where t.id = tarea_id));
create policy tc_alta on tarea_concepto for insert with check (exists (select 1 from tarea t where t.id = tarea_id and t.autor_id = auth.uid()));
create policy tc_baja on tarea_concepto for delete using (exists (select 1 from tarea t where t.id = tarea_id and t.autor_id = auth.uid()));
create policy sc_ver on sesion_concepto for select using (exists (select 1 from sesion s where s.id = sesion_id));
create policy sc_alta on sesion_concepto for insert with check (exists (select 1 from sesion s where s.id = sesion_id and s.autor_id = auth.uid()));
create policy sc_baja on sesion_concepto for delete using (exists (select 1 from sesion s where s.id = sesion_id and s.autor_id = auth.uid()));
revoke all on tarea_concepto, sesion_concepto from authenticated, anon;
grant select, insert, delete on tarea_concepto, sesion_concepto to authenticated;


-- =====================================================================
-- 29_modelo_juego.sql
-- =====================================================================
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


-- =====================================================================
-- 30_estadisticas_futbol_sala.sql
-- =====================================================================
-- RedSala · estadísticas de partido propias del fútbol sala (v0.1): tiros, tiros a puerta, pérdidas y recuperaciones por jugador y partido.
-- Son RECUENTOS introducidos por el cuerpo técnico (no hay medición automática). NULL = no registrado; 0 = registrado y ninguno: nunca se confunden.
-- Misma tabla, mismos permisos y mismo freno de lecturas que el resto de estadísticas (las columnas no se leen directamente: solo por leer_estadisticas_jugador).
-- Sin datos de salud. Probado en local (PGlite); NO en Supabase real.

alter table partido_jugador
  add column tiros int check (tiros >= 0),                         -- finalizaciones del jugador
  add column tiros_a_puerta int check (tiros_a_puerta >= 0),       -- las que iban a puerta (incluye los goles)
  add column perdidas int check (perdidas >= 0),                   -- pérdidas de balón
  add column recuperaciones int check (recuperaciones >= 0),       -- recuperaciones de balón
  add constraint pj_tiros_coherentes check (tiros_a_puerta is null or tiros is null or tiros_a_puerta <= tiros);

-- La lectura devuelve ahora también los recuentos nuevos (cambia el tipo de retorno: se recrea).
drop function leer_estadisticas_jugador(uuid);
create function leer_estadisticas_jugador(jid uuid)
returns table (partido_id uuid, fecha date, rival text, competicion text, seleccion_id text, titular boolean, minutos int, goles int, asistencias int,
               faltas int, amarillas int, rojas int, tiros int, tiros_a_puerta int, perdidas int, recuperaciones int)
language plpgsql security definer set search_path = public as $$
begin
  if not puede_ver_jugador(jid) then return; end if;
  perform _control_volumen(1, jid, 'estadisticas');
  return query select p.id, p.fecha, r.nombre, p.competicion, p.seleccion_id, pj.titular, pj.minutos, pj.goles, pj.asistencias, pj.faltas, pj.amarillas, pj.rojas,
                      pj.tiros, pj.tiros_a_puerta, pj.perdidas, pj.recuperaciones
                 from partido_jugador pj join partido p on p.id = pj.partido_id left join rival r on r.id = p.rival_id
                where pj.jugador_id = jid and ve_seleccion(p.seleccion_id) order by p.fecha desc;
  if found then perform _log_acceso(jid, 'estadisticas'); end if;
end $$;
revoke execute on function leer_estadisticas_jugador(uuid) from public, anon;
grant execute on function leer_estadisticas_jugador(uuid) to authenticated;


-- =====================================================================
-- 31_coordinacion_metodologia.sql
-- =====================================================================
-- RedSala · coordinación de selecciones y dirección metodológica (v0.1). Probado en local (PGlite); NO en Supabase real.
-- Coordinación: cumplimiento por selección, conflictos del calendario, promociones entre categorías.
-- Metodología: implantación nacional del modelo, tareas recomendadas, expectativas por etapa y formación del cuerpo técnico.
-- Principios: lectura agregada sin datos de menores cuando basta; los umbrales y criterios NO se inventan (se muestran hechos: sí/no, cuántos);
-- lo que decide el grupo de trabajo exige referencia al acta; sin datos de salud.

-- ============ Utilidades ============
-- Fin de un evento: si no se indicó, se entiende que dura hasta el final de ese día (supuesto, para detectar solapes).
create function _fin_evento(p_inicio timestamptz, p_fin timestamptz) returns timestamptz language sql stable as
  $$ select coalesce(p_fin, date_trunc('day', p_inicio) + interval '1 day' - interval '1 second') $$;
create function etapa_valida(p text) returns boolean language sql immutable as
  $$ select p is null or p in ('iniciacion','desarrollo','tecnificacion','perfeccionamiento') $$;

-- ============ COORDINACIÓN 1: cumplimiento por selección ============
-- Hechos, no puntuaciones: ¿tiene etapa, modelo publicado, plantilla? ¿cuántas fichas y revisiones pendientes, incidencias abiertas? Sin datos personales.
create function cumplimiento_selecciones(p_temporada text)
returns table (seleccion_id text, nombre text, etapa text, jugadores int, modelo_version int, hay_borrador boolean, derivado_del_marco boolean,
               sin_ficha_scouting int, revisiones_vencidas int, incidencias_abiertas int, convocatorias_publicadas int, proximo_evento text, proximo_inicio timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not ve_global() then raise exception 'solo coordinación o administración'; end if;
  return query
  select s.id, s.nombre,
    (select se.etapa_id from seleccion_etapa se where se.seleccion_id = s.id and se.validado limit 1),
    (select count(*)::int from pertenencia p where p.seleccion_id = s.id and p.hasta is null),
    (select m.version from modelo_juego m where m.seleccion_id = s.id and m.temporada_id = p_temporada and m.estado = 'publicado'),
    exists (select 1 from modelo_juego m where m.seleccion_id = s.id and m.temporada_id = p_temporada and m.estado = 'borrador'),
    exists (select 1 from modelo_juego m where m.seleccion_id = s.id and m.temporada_id = p_temporada and m.estado = 'publicado' and m.marco_id is not null),
    (select count(*)::int from pertenencia p where p.seleccion_id = s.id and p.hasta is null and not exists (select 1 from scouting_jugador sj where sj.jugador_id = p.jugador_id)),
    (select count(*)::int from pertenencia p join scouting_jugador sj on sj.jugador_id = p.jugador_id where p.seleccion_id = s.id and p.hasta is null and sj.proxima_observacion < current_date),
    coalesce((select count(*) from concentracion_incidencia i join concentracion c on c.id = i.concentracion_id where c.seleccion_id = s.id and not i.resuelta), 0)::int
      + coalesce((select count(*) from campeonato_incidencia i join campeonato c on c.id = i.campeonato_id where c.seleccion_id = s.id and not i.resuelta), 0)::int,
    (select count(*)::int from convocatoria c where c.seleccion_id = s.id and c.estado <> 'borrador'),
    (select e.titulo from evento e where e.seleccion_id = s.id and e.inicio >= now() order by e.inicio limit 1),
    (select e.inicio from evento e where e.seleccion_id = s.id and e.inicio >= now() order by e.inicio limit 1)
  from seleccion s where ve_seleccion(s.id) order by s.orden;
end $$;

-- ============ COORDINACIÓN 2: conflictos del calendario ============
-- tipo 'jugador': un jugador convocado (lista no borrador, no baja) a dos selecciones con eventos solapados (referencia = jugador).
-- tipo 'lugar': el mismo lugar en dos selecciones a la vez. tipo 'tecnico': un miembro del cuerpo técnico en dos selecciones a la vez (referencia = usuario).
create function conflictos_calendario(p_desde timestamptz default now(), p_hasta timestamptz default now() + interval '90 days')
returns table (tipo text, evento_a uuid, evento_b uuid, seleccion_a text, seleccion_b text, titulo_a text, titulo_b text, inicio timestamptz, referencia uuid)
language plpgsql stable security definer set search_path = public as $$
begin
  if not ve_global() then raise exception 'solo coordinación o administración'; end if;
  return query
  with ev as (select e.id, e.seleccion_id, e.titulo, e.lugar, e.inicio, _fin_evento(e.inicio, e.fin) as fin from evento e
              where e.seleccion_id is not null and e.inicio between p_desde and p_hasta and ve_seleccion(e.seleccion_id)),
  par as (select a.id ida, b.id idb, a.seleccion_id sa, b.seleccion_id sb, a.titulo ta, b.titulo tb, greatest(a.inicio, b.inicio) ini, a.lugar la, b.lugar lb
          from ev a join ev b on a.id < b.id and a.seleccion_id <> b.seleccion_id and a.inicio < b.fin and b.inicio < a.fin)
  select 'jugador'::text, p.ida, p.idb, p.sa, p.sb, p.ta, p.tb, p.ini, x.jugador_id
    from par p
    join convocatoria ca on ca.evento_id = p.ida and ca.estado <> 'borrador' join convocado x on x.convocatoria_id = ca.id and x.estado not in ('baja','no_disponible','ausente')
    join convocatoria cb on cb.evento_id = p.idb and cb.estado <> 'borrador' join convocado y on y.convocatoria_id = cb.id and y.estado not in ('baja','no_disponible','ausente') and y.jugador_id = x.jugador_id
  union all
  select 'lugar'::text, p.ida, p.idb, p.sa, p.sb, p.ta, p.tb, p.ini, null::uuid from par p
    where coalesce(trim(p.la), '') <> '' and lower(trim(p.la)) = lower(trim(coalesce(p.lb, '')))
  union all
  select 'tecnico'::text, p.ida, p.idb, p.sa, p.sb, p.ta, p.tb, p.ini, ma.usuario_id
    from par p join miembro ma on ma.seleccion_id = p.sa join miembro mb on mb.seleccion_id = p.sb and mb.usuario_id = ma.usuario_id
  order by 8, 1 limit 300;
end $$;

-- ============ COORDINACIÓN 3: promociones entre categorías ============
-- Jugadores cuya fecha de nacimiento queda fuera del límite de su selección actual (nacidos ANTES del año mínimo) y selecciones de su rama que sí los admiten.
create function propuestas_promocion(p_temporada text)
returns table (jugador_id uuid, seleccion_actual text, anio_nacimiento int, anio_limite int, candidatas text[])
language plpgsql stable security definer set search_path = public as $$
begin
  if not ve_global() then raise exception 'solo coordinación o administración'; end if;
  return query
  select j.id, p.seleccion_id, extract(year from j.nacimiento)::int, (select l.anio from anio_limite_edad(p.seleccion_id, p_temporada) l limit 1),
    coalesce((select array_agg(s2.id order by s2.orden) from seleccion s2 join seleccion s1 on s1.id = p.seleccion_id
               where s2.rama = s1.rama and s2.orden > s1.orden
                 and extract(year from j.nacimiento)::int >= coalesce((select l2.anio from anio_limite_edad(s2.id, p_temporada) l2 limit 1), 0)), '{}')
  from pertenencia p join jugador j on j.id = p.jugador_id
  where p.hasta is null and ve_seleccion(p.seleccion_id)
    and extract(year from j.nacimiento)::int < coalesce((select l.anio from anio_limite_edad(p.seleccion_id, p_temporada) l limit 1), 0)
  order by p.seleccion_id, j.nacimiento;
end $$;

-- Registrar el paso de un jugador a otra selección de su rama: se cierra la pertenencia vigente y se abre otra (el historial no se edita). Queda en la auditoría.
create function pasar_jugador(p_jugador uuid, p_destino text, p_temporada text) returns void language plpgsql security definer set search_path = public as $$
declare actual record;
begin
  if not ve_global() then raise exception 'solo coordinación o administración'; end if;
  select p.*, s.rama into actual from pertenencia p join seleccion s on s.id = p.seleccion_id where p.jugador_id = p_jugador and p.hasta is null order by p.desde desc limit 1;
  if actual.id is null then raise exception 'el jugador no tiene pertenencia vigente'; end if;
  if actual.seleccion_id = p_destino then raise exception 'el jugador ya está en esa selección'; end if;
  if not exists (select 1 from seleccion s where s.id = p_destino and s.rama = actual.rama) then raise exception 'la selección de destino no existe o es de otra rama'; end if;
  update pertenencia set hasta = current_date where jugador_id = p_jugador and hasta is null;
  insert into pertenencia (jugador_id, seleccion_id, temporada_id, estado) values (p_jugador, p_destino, p_temporada, 'seguimiento');
  insert into auditoria (usuario_id, accion, tabla, registro, detalle) values (auth.uid(), 'PASO_DE_CATEGORIA', 'pertenencia', p_jugador::text, jsonb_build_object('desde', actual.seleccion_id, 'hasta', p_destino));
end $$;

-- ============ METODOLOGÍA 1: implantación nacional del modelo ============
-- Hechos por selección (sin ranking): estado del modelo, si deriva del marco y cuántos elementos entrenables tienen al menos una tarea enlazada.
create function implantacion_modelo(p_temporada text)
returns table (seleccion_id text, nombre text, estado text, version int, derivado_del_marco boolean, marco_version int, elementos int, con_tarea int)
language plpgsql stable security definer set search_path = public as $$
begin
  if not (ve_global() or es_grupo('metodologia') or es_grupo('mdj')) then raise exception 'solo coordinación, administración o el grupo de trabajo'; end if;
  return query
  select s.id, s.nombre, m.estado, m.version, (m.marco_id is not null), (select x.version from modelo_juego x where x.id = m.marco_id),
    (select count(*)::int from modelo_elemento e where e.modelo_id = m.id and e.tipo in ('principio','subprincipio','sistema')),
    (select count(*)::int from modelo_elemento e where e.modelo_id = m.id and e.tipo in ('principio','subprincipio','sistema') and exists (select 1 from modelo_elemento_tarea t where t.elemento_id = e.id))
  from seleccion s
  left join lateral (select * from modelo_juego mm where mm.seleccion_id = s.id and mm.temporada_id = p_temporada and mm.estado in ('publicado','borrador') order by (mm.estado = 'publicado') desc, mm.version desc limit 1) m on true
  order by s.orden;
end $$;

-- ============ METODOLOGÍA 2: tareas recomendadas (biblioteca común con revisión) ============
create table tarea_recomendada (
  tarea_id uuid primary key references tarea on delete cascade,
  estado text not null default 'propuesta' check (estado in ('propuesta','recomendada','retirada')),
  etapa text check (etapa_valida(etapa)),                                      -- etapa para la que se recomienda (null = todas)
  propuesta_por uuid not null default auth.uid() references perfil, propuesta_en timestamptz not null default now(),
  decidido_por uuid references perfil, decidido_en timestamptz,
  acta_ref text check (length(acta_ref) <= 120), nota text check (length(nota) <= 400),
  check (estado = 'propuesta' or (decidido_por is not null and coalesce(trim(acta_ref), '') <> ''))
);
alter table tarea_recomendada enable row level security;
create policy tr_ver on tarea_recomendada for select using (
  (estado = 'recomendada' and es_personal()) or propuesta_por = auth.uid() or es_grupo('metodologia') or ve_global());
revoke insert, update, delete on tarea_recomendada from authenticated, anon;
grant select on tarea_recomendada to authenticated;

create function proponer_tarea_recomendada(p_tarea uuid, p_etapa text default null) returns void language plpgsql security definer set search_path = public as $$
declare t record;
begin
  select * into t from tarea where id = p_tarea;
  if t.id is null or t.autor_id <> auth.uid() then raise exception 'solo el autor de la tarea puede proponerla'; end if;
  if t.visibilidad in ('privado','usuarios') then raise exception 'comparte la tarea con tu selección antes de proponerla'; end if;
  if not etapa_valida(p_etapa) then raise exception 'etapa no válida'; end if;
  insert into tarea_recomendada (tarea_id, etapa) values (p_tarea, p_etapa)
    on conflict (tarea_id) do update set estado = 'propuesta', etapa = excluded.etapa, propuesta_por = auth.uid(), propuesta_en = now(), decidido_por = null, decidido_en = null, acta_ref = null, nota = null
    where tarea_recomendada.estado = 'retirada';
  if not found then raise exception 'esa tarea ya está propuesta o recomendada'; end if;
  insert into auditoria (usuario_id, accion, tabla, registro, detalle) values (auth.uid(), 'PROPONER_TAREA', 'tarea_recomendada', p_tarea::text, jsonb_build_object('etapa', p_etapa));
end $$;

-- Decide el grupo de metodología (o administración) con la referencia al acta. Al recomendar, la tarea pasa a ser visible para todas las selecciones
-- (su autor ya la compartió al proponerla).
create function decidir_tarea_recomendada(p_tarea uuid, p_estado text, p_etapa text, p_acta text, p_nota text default null) returns void language plpgsql security definer set search_path = public as $$
begin
  if not (es_grupo('metodologia') or es_admin()) then raise exception 'la decisión la registra el grupo de trabajo de metodología'; end if;
  if p_estado not in ('recomendada','retirada') then raise exception 'estado no válido: recomendada o retirada'; end if;
  if coalesce(trim(p_acta), '') = '' then raise exception 'indica la referencia al acta del grupo de trabajo'; end if;
  if not etapa_valida(p_etapa) then raise exception 'etapa no válida'; end if;
  if texto_sensible(p_nota) then raise exception 'el texto parece contener datos de salud o similares: RedSala no los almacena. Reformúlalo sin ellos'; end if;
  update tarea_recomendada set estado = p_estado, etapa = p_etapa, decidido_por = auth.uid(), decidido_en = now(), acta_ref = trim(p_acta), nota = nullif(trim(p_nota), '') where tarea_id = p_tarea;
  if not found then raise exception 'la tarea no está propuesta'; end if;
  if p_estado = 'recomendada' then update tarea set visibilidad = 'todas' where id = p_tarea and visibilidad not in ('todas','plataforma'); end if;
  insert into auditoria (usuario_id, accion, tabla, registro, detalle) values (auth.uid(), 'DECIDIR_TAREA_RECOMENDADA', 'tarea_recomendada', p_tarea::text, jsonb_build_object('estado', p_estado, 'acta', p_acta));
end $$;

-- ============ METODOLOGÍA 3: expectativas por etapa ============
-- Lo que se espera al final de cada etapa lo define el grupo de trabajo (no se trae ninguna). Se mide lo que existe: tareas y sesiones que lo trabajan.
create table expectativa_etapa (
  id uuid primary key default gen_random_uuid(),
  etapa text not null check (etapa in ('iniciacion','desarrollo','tecnificacion','perfeccionamiento')),
  concepto_id uuid references concepto,                                         -- concepto de la biblioteca sobre el que se mide (opcional)
  titulo text not null check (length(trim(titulo)) between 3 and 160),
  descripcion text check (length(descripcion) <= 800),
  estado text not null default 'borrador' check (estado in ('borrador','vigente','retirada')),
  autor_id uuid not null default auth.uid() references perfil, creado_en timestamptz not null default now(),
  decidido_por uuid references perfil, decidido_en timestamptz, acta_ref text check (length(acta_ref) <= 120),
  check (estado = 'borrador' or (decidido_por is not null and coalesce(trim(acta_ref), '') <> ''))
);
alter table expectativa_etapa enable row level security;
create policy ee_ver on expectativa_etapa for select using ((estado = 'vigente' and es_personal()) or es_grupo('metodologia') or ve_global());
create policy ee_alta on expectativa_etapa for insert with check ((es_grupo('metodologia') or es_admin()) and estado = 'borrador' and autor_id = auth.uid());
create policy ee_edit on expectativa_etapa for update using ((es_grupo('metodologia') or es_admin()) and estado = 'borrador') with check ((es_grupo('metodologia') or es_admin()) and estado = 'borrador');
create policy ee_baja on expectativa_etapa for delete using ((es_grupo('metodologia') or es_admin()) and estado = 'borrador');
revoke insert, update, delete on expectativa_etapa from authenticated, anon;
grant select on expectativa_etapa to authenticated;
grant insert (etapa, concepto_id, titulo, descripcion) on expectativa_etapa to authenticated;
grant update (etapa, concepto_id, titulo, descripcion) on expectativa_etapa to authenticated;
grant delete on expectativa_etapa to authenticated;
create function expectativa_reglas() returns trigger language plpgsql as $$
begin
  if texto_sensible(new.titulo) or texto_sensible(new.descripcion) then raise exception 'el texto parece contener datos de salud o similares: RedSala no los almacena. Reformúlalo sin ellos'; end if;
  return new;
end $$;
create trigger expectativa_texto before insert or update on expectativa_etapa for each row execute function expectativa_reglas();
create function decidir_expectativa(p_id uuid, p_estado text, p_acta text) returns void language plpgsql security definer set search_path = public as $$
begin
  if not (es_grupo('metodologia') or es_admin()) then raise exception 'la decisión la registra el grupo de trabajo de metodología'; end if;
  if p_estado not in ('vigente','retirada') then raise exception 'estado no válido: vigente o retirada'; end if;
  if coalesce(trim(p_acta), '') = '' then raise exception 'indica la referencia al acta del grupo de trabajo'; end if;
  update expectativa_etapa set estado = p_estado, decidido_por = auth.uid(), decidido_en = now(), acta_ref = trim(p_acta) where id = p_id;
  if not found then raise exception 'expectativa inexistente'; end if;
  insert into auditoria (usuario_id, accion, tabla, registro, detalle) values (auth.uid(), 'DECIDIR_EXPECTATIVA', 'expectativa_etapa', p_id::text, jsonb_build_object('estado', p_estado, 'acta', p_acta));
end $$;

-- Avance por selección (agregado, sin personas): tareas y sesiones de cada selección de esa etapa que trabajan el concepto de la expectativa.
create function avance_expectativas()
returns table (expectativa_id uuid, seleccion_id text, tareas int, sesiones int)
language plpgsql stable security definer set search_path = public as $$
begin
  if not (ve_global() or es_grupo('metodologia')) then raise exception 'solo coordinación, administración o el grupo de metodología'; end if;
  return query
  select x.id, se.seleccion_id,
    (select count(distinct t.id)::int from tarea t join tarea_concepto tc on tc.tarea_id = t.id where tc.concepto_id = x.concepto_id and t.seleccion_id = se.seleccion_id),
    (select count(distinct s.id)::int from sesion s join sesion_tarea st on st.sesion_id = s.id join tarea_concepto tc on tc.tarea_id = st.tarea_id where tc.concepto_id = x.concepto_id and s.seleccion_id = se.seleccion_id)
  from expectativa_etapa x join seleccion_etapa se on se.etapa_id = x.etapa and se.validado
  where x.estado = 'vigente' and x.concepto_id is not null
  order by x.etapa, x.titulo, se.seleccion_id;
end $$;

-- ============ METODOLOGÍA 4: formación del cuerpo técnico ============
create table formacion_recurso (
  id uuid primary key default gen_random_uuid(),
  titulo text not null check (length(trim(titulo)) between 3 and 160),
  tipo text not null check (tipo in ('documento','video','sesion_modelo','curso','otro')),
  descripcion text check (length(descripcion) <= 600),
  enlace text check (length(enlace) <= 500 and enlace ~* '^https?://'),
  etapa text check (etapa_valida(etapa)), tema text check (length(tema) <= 80),
  autor_id uuid not null default auth.uid() references perfil, creado_en timestamptz not null default now()
);
create table formacion_visto (
  recurso_id uuid not null references formacion_recurso on delete cascade,
  usuario_id uuid not null default auth.uid() references perfil,
  visto_en timestamptz not null default now(), nota text check (length(nota) <= 300),
  primary key (recurso_id, usuario_id)
);
alter table formacion_recurso enable row level security; alter table formacion_visto enable row level security;
create policy fr_ver on formacion_recurso for select using (es_personal());
create policy fr_alta on formacion_recurso for insert with check ((es_grupo('metodologia') or es_admin()) and autor_id = auth.uid());
create policy fr_edit on formacion_recurso for update using (es_grupo('metodologia') or es_admin()) with check (es_grupo('metodologia') or es_admin());
create policy fr_baja on formacion_recurso for delete using (es_grupo('metodologia') or es_admin());
revoke insert, update, delete on formacion_recurso from authenticated, anon;
grant select on formacion_recurso to authenticated;
grant insert (titulo, tipo, descripcion, enlace, etapa, tema) on formacion_recurso to authenticated;
grant update (titulo, tipo, descripcion, enlace, etapa, tema) on formacion_recurso to authenticated;
grant delete on formacion_recurso to authenticated;
-- El registro de lo visto es del propio profesional; lo ven él, el grupo de metodología y la coordinación (son datos del personal, no de menores).
create policy fv_ver on formacion_visto for select using (usuario_id = auth.uid() or es_grupo('metodologia') or ve_global());
create policy fv_alta on formacion_visto for insert with check (usuario_id = auth.uid() and es_personal());
create policy fv_baja on formacion_visto for delete using (usuario_id = auth.uid());
revoke insert, update, delete on formacion_visto from authenticated, anon;
grant select on formacion_visto to authenticated;
grant insert (recurso_id, nota) on formacion_visto to authenticated;
grant delete on formacion_visto to authenticated;
create function formacion_reglas() returns trigger language plpgsql as $$
begin
  if texto_sensible(new.titulo) or texto_sensible(new.descripcion) or texto_sensible(new.tema) then raise exception 'el texto parece contener datos de salud o similares: RedSala no los almacena. Reformúlalo sin ellos'; end if;
  return new;
end $$;
create trigger formacion_texto before insert or update on formacion_recurso for each row execute function formacion_reglas();

revoke execute on function _fin_evento, etapa_valida, cumplimiento_selecciones, conflictos_calendario, propuestas_promocion, pasar_jugador, implantacion_modelo, proponer_tarea_recomendada,
  decidir_tarea_recomendada, decidir_expectativa, avance_expectativas from public, anon;
grant execute on function _fin_evento, etapa_valida, cumplimiento_selecciones, conflictos_calendario, propuestas_promocion, pasar_jugador, implantacion_modelo, proponer_tarea_recomendada,
  decidir_tarea_recomendada, decidir_expectativa, avance_expectativas to authenticated;


-- =====================================================================
-- 32_cuerpo_tecnico_concentracion.sql
-- =====================================================================
-- RedSala · herramientas del cuerpo técnico en concentración y torneo (v0.1). Probado en local (PGlite); NO en Supabase real.
-- 1) Una actividad de tipo «sesión» del programa puede enlazar una sesión (tareas y conceptos planificados).
-- 2) Registro de la sesión: por cada tarea, hecha / modificada / omitida (+ minutos reales) y qué conceptos se trabajaron DE VERDAD.
-- 3) Minutos previstos por jugador en una concentración y comparación con los minutos jugados (solo minutos y participación: ninguna carga fisiológica).
-- 4) Quintetos: qué cinco jugadores estuvieron en pista, cuánto tiempo y el parcial. Lectura solo por función (freno y registro de lecturas).
-- 5) Porteros: trabajo específico por fecha (contenidos POR.*) y recuentos del equipo con portero-jugador.
-- 6) Clips: referencias https a un minuto de un vídeo alojado fuera (RedSala no guarda vídeo). Exigen declaración de autorización.
-- 7) Feedback individual: hoja breve de 1 a 3 puntos a mejorar, solo para el cuerpo técnico (no existe vía de entrega al jugador ni a su familia).
-- Todo texto libre pasa por el bloqueo de datos de salud. Los recuentos los introduce el cuerpo técnico; NULL = no registrado, 0 = registrado y ninguno.

-- ============ 1. Actividad ↔ sesión ============
alter table concentracion_actividad add column sesion_id uuid references sesion on delete set null;
grant insert (sesion_id) on concentracion_actividad to authenticated;
grant update (sesion_id) on concentracion_actividad to authenticated;

create or replace function concentracion_hija_reglas() returns trigger language plpgsql security definer set search_path = public as $$
declare c concentracion; cid uuid := coalesce(new.concentracion_id, old.concentracion_id);
begin
  select * into c from concentracion where id = cid;
  if tg_op <> 'DELETE' and texto_sensible(to_jsonb(new)::text) then raise exception 'el texto parece contener datos de salud o similares: RedSala no los almacena. Reformúlalo sin ellos'; end if;
  if tg_table_name = 'concentracion_actividad' then
    if tg_op <> 'UPDATE' and c.estado in ('finalizada','cancelada') then raise exception 'la concentración está finalizada o cancelada: no se añaden ni se quitan actividades'; end if;
    if tg_op <> 'DELETE' and (new.dia < c.inicio or new.dia > c.fin) then raise exception 'la actividad debe caer dentro de las fechas de la concentración'; end if;
    if tg_op <> 'DELETE' and new.sesion_id is not null then
      if new.tipo <> 'sesion' then raise exception 'solo una actividad de tipo sesión puede enlazar una sesión'; end if;
      if not exists (select 1 from sesion s where s.id = new.sesion_id and s.seleccion_id = c.seleccion_id) then raise exception 'la sesión debe ser de la misma selección'; end if;
    end if;
  end if;
  return coalesce(new, old);
end $$;

-- ============ 2. Registro de la sesión ============
create table sesion_tarea_registro (
  sesion_id uuid not null, tarea_id uuid not null, orden int not null,
  estado text not null check (estado in ('hecha','modificada','omitida')),
  minutos_reales int check (minutos_reales between 0 and 300),
  nota text check (length(nota) <= 300),
  registrado_por uuid not null default auth.uid() references perfil,
  registrado_en timestamptz not null default now(),
  primary key (sesion_id, tarea_id, orden),
  foreign key (sesion_id, tarea_id, orden) references sesion_tarea on delete cascade
);
create table sesion_concepto_real (
  sesion_id uuid not null references sesion on delete cascade,
  concepto_id uuid not null references concepto on delete cascade,
  registrado_por uuid not null default auth.uid() references perfil,
  primary key (sesion_id, concepto_id)
);
create function puede_editar_sesion(sid uuid) returns boolean language sql stable security definer set search_path = public as
  $$ select acceso_datos_menores() and exists (select 1 from sesion s where s.id = sid and en_seleccion(s.seleccion_id, 'sesiones:editar')) $$;
create function tg_texto_sin_salud() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if texto_sensible(to_jsonb(new)::text) then raise exception 'el texto parece contener datos de salud o similares: RedSala no los almacena. Reformúlalo sin ellos'; end if;
  return new;
end $$;
create trigger str_sin_salud before insert or update on sesion_tarea_registro for each row execute function tg_texto_sin_salud();
alter table sesion_tarea_registro enable row level security;
alter table sesion_concepto_real enable row level security;
create policy str_ver on sesion_tarea_registro for select using (exists (select 1 from sesion s where s.id = sesion_id));
create policy str_alta on sesion_tarea_registro for insert with check (puede_editar_sesion(sesion_id) and registrado_por = auth.uid());
create policy str_mod on sesion_tarea_registro for update using (puede_editar_sesion(sesion_id)) with check (puede_editar_sesion(sesion_id));
create policy str_baja on sesion_tarea_registro for delete using (puede_editar_sesion(sesion_id));
create policy scr_ver on sesion_concepto_real for select using (exists (select 1 from sesion s where s.id = sesion_id));
create policy scr_alta on sesion_concepto_real for insert with check (puede_editar_sesion(sesion_id) and registrado_por = auth.uid());
create policy scr_baja on sesion_concepto_real for delete using (puede_editar_sesion(sesion_id));
revoke all on sesion_tarea_registro, sesion_concepto_real from authenticated, anon;
grant select on sesion_tarea_registro, sesion_concepto_real to authenticated;
grant insert (sesion_id, tarea_id, orden, estado, minutos_reales, nota) on sesion_tarea_registro to authenticated;
grant update (estado, minutos_reales, nota) on sesion_tarea_registro to authenticated;
grant delete on sesion_tarea_registro to authenticated;
grant insert (sesion_id, concepto_id) on sesion_concepto_real to authenticated;
grant delete on sesion_concepto_real to authenticated;

-- Conceptos trabajados de verdad (según el registro de las sesiones) en una selección. Hechos, sin valoración.
create function trabajo_real_conceptos(p_seleccion text)
returns table (concepto_id uuid, codigo text, nombre text, sesiones int, ultima date)
language plpgsql stable security definer set search_path = public as $$
begin
  if not acceso_datos_menores() or not ve_seleccion(p_seleccion) then return; end if;
  return query select c.id, c.codigo, c.nombre, count(*)::int, max(e.inicio::date)
                 from sesion_concepto_real r join sesion s on s.id = r.sesion_id join concepto c on c.id = r.concepto_id left join evento e on e.id = s.evento_id
                where s.seleccion_id = p_seleccion group by c.id, c.codigo, c.nombre order by c.codigo;
end $$;

-- ============ 3. Minutos previstos y jugados en una concentración ============
create table minutos_previstos (
  concentracion_id uuid not null references concentracion on delete cascade,
  jugador_id uuid not null references jugador,
  minutos int not null check (minutos between 0 and 600),
  actualizado_por uuid not null default auth.uid() references perfil,
  actualizado_en timestamptz not null default now(),
  primary key (concentracion_id, jugador_id)
);
create function minutos_previstos_sello() returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.actualizado_por := auth.uid(); new.actualizado_en := now();      -- el sello lo pone la base, no el cliente
  return new;
end $$;
create trigger minutos_previstos_sello_t before update on minutos_previstos for each row execute function minutos_previstos_sello();
alter table minutos_previstos enable row level security;
create policy mp_ver on minutos_previstos for select using (puede_ver_concentracion(concentracion_id) and puede_ver_jugador(jugador_id));
create policy mp_alta on minutos_previstos for insert with check (puede_editar_concentracion(concentracion_id) and puede_ver_jugador(jugador_id) and actualizado_por = auth.uid());
create policy mp_mod on minutos_previstos for update using (puede_editar_concentracion(concentracion_id)) with check (puede_editar_concentracion(concentracion_id) and puede_ver_jugador(jugador_id));
create policy mp_baja on minutos_previstos for delete using (puede_editar_concentracion(concentracion_id));
revoke all on minutos_previstos from authenticated, anon;
grant select on minutos_previstos to authenticated;
grant insert (concentracion_id, jugador_id, minutos) on minutos_previstos to authenticated;
grant update (minutos) on minutos_previstos to authenticated;
grant delete on minutos_previstos to authenticated;

-- Convocados de la convocatoria vinculada (más quienes tengan minutos previstos): previstos, jugados y partidos con dato.
-- Partidos de la concentración = partidos JUGADOS de esa selección con fecha dentro de [inicio, fin] (supuesto declarado).
create function minutos_concentracion(p_conc uuid)
returns table (jugador_id uuid, nombre text, previstos int, jugados int, partidos_con_minutos int, partidos_jugados int)
language plpgsql security definer set search_path = public as $$
declare c concentracion; ids uuid[]; npart int;
begin
  if not puede_ver_concentracion(p_conc) then return; end if;
  select * into c from concentracion where id = p_conc;
  select coalesce(array_agg(x.j), '{}') into ids from (
    select cv.jugador_id as j from convocado cv where cv.convocatoria_id = c.convocatoria_id
    union select m.jugador_id from minutos_previstos m where m.concentracion_id = p_conc) x
   where puede_ver_jugador(x.j);
  if cardinality(ids) = 0 then return; end if;
  perform _control_volumen(cardinality(ids));
  select count(*)::int into npart from partido p where p.seleccion_id = c.seleccion_id and p.estado = 'jugado' and p.fecha between c.inicio and c.fin;
  return query
    select j.id, j.nombre || ' ' || j.apellidos, mp.minutos,
           (select sum(pj.minutos)::int from partido_jugador pj join partido p on p.id = pj.partido_id
             where pj.jugador_id = j.id and p.seleccion_id = c.seleccion_id and p.estado = 'jugado' and p.fecha between c.inicio and c.fin),
           (select count(pj.minutos)::int from partido_jugador pj join partido p on p.id = pj.partido_id
             where pj.jugador_id = j.id and p.seleccion_id = c.seleccion_id and p.estado = 'jugado' and p.fecha between c.inicio and c.fin),
           npart
      from jugador j left join minutos_previstos mp on mp.concentracion_id = p_conc and mp.jugador_id = j.id
     where j.id = any(ids) order by j.apellidos, j.nombre;
  insert into acceso (usuario_id, jugador_id, ambito) select auth.uid(), i, 'estadisticas' from unnest(ids) i;
end $$;

-- ============ 4. Quintetos ============
create table partido_quinteto (
  id uuid primary key default gen_random_uuid(),
  partido_id uuid not null references partido on delete cascade,
  parte smallint not null check (parte in (1, 2)),
  jugadores uuid[] not null check (cardinality(jugadores) = 5),
  segundos int not null check (segundos between 1 and 3600),
  goles_favor int not null default 0 check (goles_favor >= 0),
  goles_contra int not null default 0 check (goles_contra >= 0),
  registrado_por uuid not null default auth.uid() references perfil,
  registrado_en timestamptz not null default now()
);
create index partido_quinteto_idx on partido_quinteto (partido_id);
create function quinteto_reglas() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if (select count(distinct x) from unnest(new.jugadores) x) <> 5 then raise exception 'un quinteto son cinco jugadores distintos'; end if;
  if exists (select 1 from unnest(new.jugadores) x where not exists (select 1 from partido_jugador pj where pj.partido_id = new.partido_id and pj.jugador_id = x)) then
    raise exception 'cada jugador del quinteto debe figurar en el partido (con su fila de estadísticas)';
  end if;
  if tg_op = 'UPDATE' and new.partido_id <> old.partido_id then raise exception 'un quinteto no cambia de partido'; end if;
  new.jugadores := (select array_agg(x order by x) from unnest(new.jugadores) x);     -- forma canónica: el mismo quinteto siempre se agrupa igual
  return new;
end $$;
create trigger quinteto_reglas_t before insert or update on partido_quinteto for each row execute function quinteto_reglas();
alter table partido_quinteto enable row level security;
create policy pq_edit on partido_quinteto for all
  using (exists (select 1 from partido p where p.id = partido_id and en_seleccion(p.seleccion_id, 'partidos:editar')))
  with check (exists (select 1 from partido p where p.id = partido_id and en_seleccion(p.seleccion_id, 'partidos:editar')) and registrado_por = auth.uid());
revoke all on partido_quinteto from authenticated, anon;
grant select (id, partido_id) on partido_quinteto to authenticated;                 -- el contenido solo sale por funciones con registro
grant insert (partido_id, parte, jugadores, segundos, goles_favor, goles_contra) on partido_quinteto to authenticated;
grant update (parte, jugadores, segundos, goles_favor, goles_contra) on partido_quinteto to authenticated;
grant delete on partido_quinteto to authenticated;

create function leer_quintetos(p_partido uuid)
returns table (id uuid, parte smallint, jugadores uuid[], nombres text[], segundos int, goles_favor int, goles_contra int)
language plpgsql security definer set search_path = public as $$
declare sel text; ids uuid[];
begin
  select p.seleccion_id into sel from partido p where p.id = p_partido;
  if sel is null or not acceso_datos_menores() or not ve_seleccion(sel) then return; end if;
  select coalesce(array_agg(distinct x), '{}') into ids from partido_quinteto q, unnest(q.jugadores) x where q.partido_id = p_partido;
  if cardinality(ids) = 0 then return; end if;
  perform _control_volumen(cardinality(ids));
  return query select q.id, q.parte, q.jugadores,
      (select array_agg(case when puede_ver_jugador(x) then (select j.nombre || ' ' || j.apellidos from jugador j where j.id = x) end order by x) from unnest(q.jugadores) x),
      q.segundos, q.goles_favor, q.goles_contra
    from partido_quinteto q where q.partido_id = p_partido order by q.parte, q.registrado_en;
  insert into acceso (usuario_id, jugador_id, ambito) select auth.uid(), i, 'estadisticas' from unnest(ids) i;
end $$;

-- Resumen por quinteto (mismos cinco jugadores) en un periodo. Sin orden de «mejor»: se ordena por tiempo en pista.
create function resumen_quintetos(p_seleccion text, p_desde date default null, p_hasta date default null)
returns table (jugadores uuid[], nombres text[], partidos int, segundos int, goles_favor int, goles_contra int)
language plpgsql security definer set search_path = public as $$
declare ids uuid[];
begin
  if not acceso_datos_menores() or not ve_seleccion(p_seleccion) then return; end if;
  select coalesce(array_agg(distinct x), '{}') into ids from partido_quinteto q join partido p on p.id = q.partido_id, unnest(q.jugadores) x
   where p.seleccion_id = p_seleccion and (p_desde is null or p.fecha >= p_desde) and (p_hasta is null or p.fecha <= p_hasta);
  if cardinality(ids) = 0 then return; end if;
  perform _control_volumen(cardinality(ids));
  return query select q.jugadores,
      (select array_agg(case when puede_ver_jugador(x) then (select j.nombre || ' ' || j.apellidos from jugador j where j.id = x) end order by x) from unnest(q.jugadores) x),
      count(distinct q.partido_id)::int, sum(q.segundos)::int, sum(q.goles_favor)::int, sum(q.goles_contra)::int
    from partido_quinteto q join partido p on p.id = q.partido_id
   where p.seleccion_id = p_seleccion and (p_desde is null or p.fecha >= p_desde) and (p_hasta is null or p.fecha <= p_hasta)
   group by q.jugadores order by sum(q.segundos) desc, q.jugadores;
  insert into acceso (usuario_id, jugador_id, ambito) select auth.uid(), i, 'estadisticas' from unnest(ids) i;
end $$;

-- ============ 5. Porteros ============
alter table partido
  add column pjug_goles_favor int check (pjug_goles_favor >= 0),      -- goles a favor jugando con portero-jugador (equipo)
  add column pjug_goles_contra int check (pjug_goles_contra >= 0),    -- goles en contra mientras se jugaba con portero-jugador (incluye puerta vacía)
  add column pjug_perdidas int check (pjug_perdidas >= 0);            -- pérdidas de balón en esa situación

create table portero_trabajo (
  id uuid primary key default gen_random_uuid(),
  jugador_id uuid not null references jugador,
  seleccion_id text not null references seleccion,
  fecha date not null default current_date,
  contenido_id uuid not null references contenido_metodologico,
  sesion_id uuid references sesion on delete set null,
  minutos int check (minutos between 1 and 300),
  nota text check (length(nota) <= 300),
  registrado_por uuid not null default auth.uid() references perfil,
  registrado_en timestamptz not null default now()
);
create index portero_trabajo_idx on portero_trabajo (jugador_id, fecha desc);
create function portero_trabajo_reglas() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if texto_sensible(to_jsonb(new)::text) then raise exception 'el texto parece contener datos de salud o similares: RedSala no los almacena. Reformúlalo sin ellos'; end if;
  if not coalesce((select porta from jugador where id = new.jugador_id), false) then raise exception 'el trabajo de portero solo se registra para jugadores marcados como porteros'; end if;
  if not exists (select 1 from contenido_metodologico c where c.id = new.contenido_id and c.codigo like 'POR.%') then raise exception 'el contenido debe ser del currículo de porteros (POR.*)'; end if;
  if not exists (select 1 from pertenencia p where p.jugador_id = new.jugador_id and p.seleccion_id = new.seleccion_id and p.hasta is null) then raise exception 'el portero no pertenece ahora a esa selección'; end if;
  if new.sesion_id is not null and not exists (select 1 from sesion s where s.id = new.sesion_id and s.seleccion_id = new.seleccion_id) then raise exception 'la sesión debe ser de la misma selección'; end if;
  return new;
end $$;
create trigger portero_trabajo_reglas_t before insert or update on portero_trabajo for each row execute function portero_trabajo_reglas();
alter table portero_trabajo enable row level security;
create policy pt_edit on portero_trabajo for all
  using (en_seleccion(seleccion_id, 'sesiones:editar') and puede_ver_jugador(jugador_id))
  with check (en_seleccion(seleccion_id, 'sesiones:editar') and puede_ver_jugador(jugador_id) and registrado_por = auth.uid());
revoke all on portero_trabajo from authenticated, anon;
grant select (id, seleccion_id) on portero_trabajo to authenticated;               -- el contenido solo sale por leer_trabajo_portero()
grant insert (jugador_id, seleccion_id, fecha, contenido_id, sesion_id, minutos, nota) on portero_trabajo to authenticated;
grant update (fecha, contenido_id, minutos, nota) on portero_trabajo to authenticated;
grant delete on portero_trabajo to authenticated;

create function leer_trabajo_portero(jid uuid)
returns table (id uuid, fecha date, seleccion_id text, codigo text, contenido text, minutos int, nota text, sesion_id uuid)
language plpgsql security definer set search_path = public as $$
begin
  if not puede_ver_jugador(jid) then return; end if;
  perform _control_volumen(1, jid, 'estadisticas');
  return query select t.id, t.fecha, t.seleccion_id, c.codigo, c.titulo, t.minutos, t.nota, t.sesion_id
                 from portero_trabajo t join contenido_metodologico c on c.id = t.contenido_id
                where t.jugador_id = jid and ve_seleccion(t.seleccion_id) order by t.fecha desc, t.registrado_en desc;
  if found then perform _log_acceso(jid, 'estadisticas'); end if;
end $$;

-- ============ 6. Clips de vídeo (referencias) ============
create table clip_video (
  id uuid primary key default gen_random_uuid(),
  seleccion_id text not null references seleccion,
  partido_id uuid references partido on delete set null,
  titulo text not null check (length(trim(titulo)) between 3 and 120),
  url text not null check (length(url) <= 2048 and url ~* '^https://[a-z0-9]([a-z0-9.-]*[a-z0-9])?(:[0-9]{1,5})?(/[^[:space:]<>"''\\]*)?$'),
  inicio_seg int not null check (inicio_seg between 0 and 86400),
  fin_seg int check (fin_seg is null or (fin_seg > inicio_seg and fin_seg <= 86400)),
  jugador_id uuid references jugador,
  concepto_id uuid references concepto,
  autorizado boolean not null check (autorizado),     -- declaración: hay autorización para usar ese vídeo (revisión RGPD de imagen de menores pendiente)
  nota text check (length(nota) <= 300),
  registrado_por uuid not null default auth.uid() references perfil,
  registrado_en timestamptz not null default now()
);
create function clip_reglas() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if texto_sensible(new.titulo || ' ' || coalesce(new.nota, '')) then raise exception 'el texto parece contener datos de salud o similares: RedSala no los almacena. Reformúlalo sin ellos'; end if;
  if new.partido_id is not null and not exists (select 1 from partido p where p.id = new.partido_id and p.seleccion_id = new.seleccion_id) then raise exception 'el partido debe ser de la misma selección'; end if;
  if new.jugador_id is not null and not puede_ver_jugador(new.jugador_id) then raise exception 'sin permiso sobre ese jugador'; end if;
  return new;
end $$;
create trigger clip_reglas_t before insert or update on clip_video for each row execute function clip_reglas();
alter table clip_video enable row level security;
create policy clip_ver on clip_video for select using (acceso_datos_menores() and ve_seleccion(seleccion_id) and (jugador_id is null or puede_ver_jugador(jugador_id)));
create policy clip_alta on clip_video for insert with check (acceso_datos_menores() and registrado_por = auth.uid() and (en_seleccion(seleccion_id, 'sesiones:editar') or en_seleccion(seleccion_id, 'partidos:editar')));
create policy clip_mod on clip_video for update using (en_seleccion(seleccion_id, 'sesiones:editar') or en_seleccion(seleccion_id, 'partidos:editar'))
  with check (en_seleccion(seleccion_id, 'sesiones:editar') or en_seleccion(seleccion_id, 'partidos:editar'));
create policy clip_baja on clip_video for delete using (en_seleccion(seleccion_id, 'sesiones:editar') or en_seleccion(seleccion_id, 'partidos:editar'));
revoke all on clip_video from authenticated, anon;
grant select on clip_video to authenticated;
grant insert (seleccion_id, partido_id, titulo, url, inicio_seg, fin_seg, jugador_id, concepto_id, autorizado, nota) on clip_video to authenticated;
grant update (titulo, url, inicio_seg, fin_seg, concepto_id, nota) on clip_video to authenticated;
grant delete on clip_video to authenticated;

-- ============ 7. Feedback individual (solo cuerpo técnico) ============
create table feedback_jugador (
  id uuid primary key default gen_random_uuid(),
  jugador_id uuid not null references jugador,
  seleccion_id text not null references seleccion,
  temporada_id text not null references temporada,
  fecha date not null default current_date,
  contexto text not null default 'otro' check (contexto in ('sesion','partido','concentracion','otro')),
  fortaleza text check (length(fortaleza) <= 300),
  mejora_1 text not null check (length(trim(mejora_1)) between 3 and 300),
  mejora_2 text check (length(mejora_2) <= 300),
  mejora_3 text check (length(mejora_3) <= 300),
  estado text not null default 'borrador' check (estado in ('borrador','cerrado')),
  autor_id uuid not null default auth.uid() references perfil,
  creado_en timestamptz not null default now(),
  cerrado_en timestamptz
);
create index feedback_jugador_idx on feedback_jugador (jugador_id, fecha desc);
create function feedback_reglas() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if texto_sensible(to_jsonb(new)::text) then raise exception 'el texto parece contener datos de salud o similares: RedSala no los almacena. Reformúlalo sin ellos'; end if;
  if tg_op = 'INSERT' then
    if not exists (select 1 from pertenencia p where p.jugador_id = new.jugador_id and p.seleccion_id = new.seleccion_id and p.hasta is null) then raise exception 'el jugador no pertenece ahora a esa selección'; end if;
    if current_user in ('authenticated','anon') then new.estado := 'borrador'; new.cerrado_en := null; new.autor_id := auth.uid(); end if;
  end if;
  return new;
end $$;
create trigger feedback_reglas_t before insert or update on feedback_jugador for each row execute function feedback_reglas();
alter table feedback_jugador enable row level security;
create policy fb_ver on feedback_jugador for select using (acceso_datos_menores() and (autor_id = auth.uid() or (estado = 'cerrado' and puede_ver_jugador(jugador_id))));
create policy fb_alta on feedback_jugador for insert with check (puede_informar_jugador(jugador_id) and autor_id = auth.uid());
create policy fb_mod on feedback_jugador for update using (autor_id = auth.uid() and estado = 'borrador') with check (autor_id = auth.uid() and estado = 'borrador');
create policy fb_baja on feedback_jugador for delete using (autor_id = auth.uid() and estado = 'borrador');
create function cerrar_feedback_jugador(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
declare f feedback_jugador;
begin
  select * into f from feedback_jugador where id = p_id;
  if not found or f.autor_id <> auth.uid() or not acceso_datos_menores() then raise exception 'sin permiso para cerrar este feedback'; end if;
  if f.estado <> 'borrador' then raise exception 'el feedback ya está cerrado'; end if;
  update feedback_jugador set estado = 'cerrado', cerrado_en = now() where id = p_id;
end $$;
revoke all on feedback_jugador from authenticated, anon;
grant select on feedback_jugador to authenticated;
grant insert (jugador_id, seleccion_id, temporada_id, fecha, contexto, fortaleza, mejora_1, mejora_2, mejora_3) on feedback_jugador to authenticated;
grant update (fecha, contexto, fortaleza, mejora_1, mejora_2, mejora_3) on feedback_jugador to authenticated;
grant delete on feedback_jugador to authenticated;

-- ============ Funciones: solo usuarios autenticados ============
revoke execute on function minutos_previstos_sello, puede_editar_sesion, tg_texto_sin_salud, trabajo_real_conceptos, minutos_concentracion, quinteto_reglas, leer_quintetos, resumen_quintetos,
  portero_trabajo_reglas, leer_trabajo_portero, clip_reglas, feedback_reglas, cerrar_feedback_jugador from public, anon;
grant execute on function puede_editar_sesion, trabajo_real_conceptos, minutos_concentracion, leer_quintetos, resumen_quintetos, leer_trabajo_portero, cerrar_feedback_jugador to authenticated;


-- =====================================================================
-- 33_continuidad_entre_ventanas.sql
-- =====================================================================
-- RedSala · continuidad entre ventanas y red de seguimiento (v0.1). Probado en local (PGlite); NO en Supabase real.
-- Pensado para quien dirige una selección a distancia casi todo el año y tiene pocas ventanas de trabajo juntos (concentraciones y torneos).
-- 1) Qué elementos del modelo se planifican en cada concentración, y qué se trabajó de verdad (según el registro de sus sesiones).
-- 2) Agenda de observación: quién ve a quién, cuándo y dónde (un jugador, un responsable del cuerpo técnico, una fecha).
-- 3) Tareas y acuerdos del cuerpo técnico con responsable y fecha de vencimiento.
-- 4) Cambios de club de los jugadores (historial) y «fuente» de cada observación (presencial, vídeo, otra).
-- 5) Seguimiento «desde la última vez», minutos acumulados en un campeonato y comprobaciones de calidad de la red de seguimiento.
-- Todo son HECHOS registrados por el cuerpo técnico: no hay puntuaciones ni clasificaciones automáticas. Sin datos de salud.

-- ============ 1. Contenidos planificados por ventana ============
create table concentracion_elemento (
  concentracion_id uuid not null references concentracion on delete cascade,
  elemento_id uuid not null references modelo_elemento on delete cascade,
  registrado_por uuid not null default auth.uid() references perfil,
  primary key (concentracion_id, elemento_id)
);
create function concentracion_elemento_reglas() returns trigger language plpgsql security definer set search_path = public as $$
declare c concentracion; m modelo_juego; e modelo_elemento;
begin
  select * into c from concentracion where id = new.concentracion_id;
  select * into e from modelo_elemento where id = new.elemento_id;
  select * into m from modelo_juego where id = e.modelo_id;
  if e.tipo not in ('principio','subprincipio','sistema') then raise exception 'solo se planifican principios, subprincipios y sistemas'; end if;
  if m.seleccion_id is distinct from c.seleccion_id then raise exception 'el elemento debe ser del modelo de la misma selección'; end if;
  if m.estado = 'archivado' then raise exception 'el elemento pertenece a una versión archivada del modelo'; end if;
  if c.estado in ('finalizada','cancelada') then raise exception 'la concentración está cerrada'; end if;
  return new;
end $$;
create trigger concentracion_elemento_t before insert on concentracion_elemento for each row execute function concentracion_elemento_reglas();
alter table concentracion_elemento enable row level security;
create policy cel_ver on concentracion_elemento for select using (puede_ver_concentracion(concentracion_id));
create policy cel_alta on concentracion_elemento for insert with check (puede_editar_concentracion(concentracion_id) and registrado_por = auth.uid());
create policy cel_baja on concentracion_elemento for delete using (puede_editar_concentracion(concentracion_id));
revoke all on concentracion_elemento from authenticated, anon;
grant select on concentracion_elemento to authenticated;
grant insert (concentracion_id, elemento_id) on concentracion_elemento to authenticated;
grant delete on concentracion_elemento to authenticated;

-- Matriz elemento × ventana. Modelo: el publicado de la selección y temporada; si no hay, el borrador. «trabajado» = alguna sesión enlazada a esa
-- concentración tiene una tarea ligada al elemento que se registró como hecha o modificada (no omitida).
create function reparto_ventanas(p_seleccion text, p_temporada text)
returns table (elemento_id uuid, elemento text, tipo text, momento text, concentracion_id uuid, ventana text, inicio date, estado text, planificado boolean, trabajado boolean)
language plpgsql stable security definer set search_path = public as $$
declare mid uuid;
begin
  if not acceso_datos_menores() or not ve_seleccion(p_seleccion) then return; end if;
  select m.id into mid from modelo_juego m where m.seleccion_id = p_seleccion and m.temporada_id = p_temporada and m.estado <> 'archivado'
   order by (m.estado = 'publicado') desc, m.version desc limit 1;
  if mid is null then return; end if;
  return query
    select e.id, e.titulo, e.tipo, e.momento, c.id, c.titulo, c.inicio, c.estado,
           exists (select 1 from concentracion_elemento ce where ce.concentracion_id = c.id and ce.elemento_id = e.id),
           exists (select 1 from concentracion_actividad a join sesion_tarea_registro r on r.sesion_id = a.sesion_id and r.estado in ('hecha','modificada')
                     join modelo_elemento_tarea t on t.tarea_id = r.tarea_id where a.concentracion_id = c.id and t.elemento_id = e.id)
      from modelo_elemento e cross join concentracion c
     where e.modelo_id = mid and e.tipo in ('principio','subprincipio','sistema')
       and c.seleccion_id = p_seleccion and c.temporada_id = p_temporada and c.estado <> 'cancelada'
     order by e.momento, e.orden, e.titulo, c.inicio;
end $$;

-- ============ 2. Agenda de observación ============
create table agenda_observacion (
  id uuid primary key default gen_random_uuid(),
  seleccion_id text not null references seleccion,
  jugador_id uuid not null references jugador,
  fecha date not null,
  lugar text check (length(lugar) <= 160),
  competicion text check (length(competicion) <= 100),
  responsable_id uuid not null default auth.uid() references perfil,
  estado text not null default 'pendiente' check (estado in ('pendiente','hecha','cancelada')),
  nota text check (length(nota) <= 300),
  creado_por uuid not null default auth.uid() references perfil,
  creado_en timestamptz not null default now(),
  resuelta_en timestamptz
);
create index agenda_observacion_idx on agenda_observacion (seleccion_id, fecha);
create function agenda_reglas() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if texto_sensible(to_jsonb(new)::text) then raise exception 'el texto parece contener datos de salud o similares: RedSala no los almacena. Reformúlalo sin ellos'; end if;
  if tg_op = 'INSERT' then
    if current_user in ('authenticated','anon') then new.estado := 'pendiente'; new.resuelta_en := null; new.creado_por := auth.uid(); end if;
    if not exists (select 1 from pertenencia p where p.jugador_id = new.jugador_id and p.seleccion_id = new.seleccion_id and p.hasta is null) then
      raise exception 'el jugador no pertenece ahora a esa selección';
    end if;
  else
    if old.estado <> 'pendiente' then raise exception 'una observación hecha o cancelada no se modifica'; end if;
    new.jugador_id := old.jugador_id; new.seleccion_id := old.seleccion_id;
    if new.estado <> 'pendiente' then new.resuelta_en := now(); end if;
  end if;
  if not exists (select 1 from miembro m where m.usuario_id = new.responsable_id and m.seleccion_id = new.seleccion_id) and not exists (select 1 from perfil p where p.id = new.responsable_id and p.es_admin) then
    raise exception 'el responsable debe ser del cuerpo técnico de la selección';
  end if;
  return new;
end $$;
create trigger agenda_reglas_t before insert or update on agenda_observacion for each row execute function agenda_reglas();
alter table agenda_observacion enable row level security;
create policy ago_ver on agenda_observacion for select using (acceso_datos_menores() and ve_seleccion(seleccion_id) and puede_ver_jugador(jugador_id));
create policy ago_alta on agenda_observacion for insert with check (en_seleccion(seleccion_id, 'jugadores:editar') and puede_ver_jugador(jugador_id) and creado_por = auth.uid());
create policy ago_mod on agenda_observacion for update using (en_seleccion(seleccion_id, 'jugadores:editar')) with check (en_seleccion(seleccion_id, 'jugadores:editar'));
revoke all on agenda_observacion from authenticated, anon;
grant select on agenda_observacion to authenticated;
grant insert (seleccion_id, jugador_id, fecha, lugar, competicion, responsable_id, nota) on agenda_observacion to authenticated;
grant update (fecha, lugar, competicion, responsable_id, estado, nota) on agenda_observacion to authenticated;

-- ============ 3. Tareas y acuerdos del cuerpo técnico ============
create table acuerdo_staff (
  id uuid primary key default gen_random_uuid(),
  seleccion_id text not null references seleccion,
  titulo text not null check (length(trim(titulo)) between 3 and 160),
  detalle text check (length(detalle) <= 600),
  responsable_id uuid not null references perfil,
  vence date,
  origen text check (length(origen) <= 120),            -- p. ej. «reunión del 12-11»
  estado text not null default 'pendiente' check (estado in ('pendiente','en_curso','hecho','descartado')),
  creado_por uuid not null default auth.uid() references perfil,
  creado_en timestamptz not null default now(),
  cerrado_en timestamptz
);
create index acuerdo_staff_idx on acuerdo_staff (seleccion_id, estado, vence);
create function acuerdo_reglas() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if texto_sensible(to_jsonb(new)::text) then raise exception 'el texto parece contener datos de salud o similares: RedSala no los almacena. Reformúlalo sin ellos'; end if;
  if not exists (select 1 from miembro m where m.usuario_id = new.responsable_id and m.seleccion_id = new.seleccion_id) then
    raise exception 'el responsable debe ser del cuerpo técnico de la selección';
  end if;
  if tg_op = 'INSERT' then
    if current_user in ('authenticated','anon') then new.estado := 'pendiente'; new.cerrado_en := null; new.creado_por := auth.uid(); end if;
  else
    if old.estado in ('hecho','descartado') then raise exception 'un acuerdo cerrado no se reabre ni se modifica'; end if;
    new.seleccion_id := old.seleccion_id;
    if new.estado in ('hecho','descartado') then new.cerrado_en := now(); end if;
  end if;
  return new;
end $$;
create trigger acuerdo_reglas_t before insert or update on acuerdo_staff for each row execute function acuerdo_reglas();
alter table acuerdo_staff enable row level security;
create policy acu_ver on acuerdo_staff for select using (acceso_datos_menores() and ve_seleccion(seleccion_id));
create policy acu_alta on acuerdo_staff for insert with check (en_seleccion(seleccion_id) and creado_por = auth.uid());
create policy acu_mod on acuerdo_staff for update using (activo() and (creado_por = auth.uid() or responsable_id = auth.uid() or en_seleccion(seleccion_id, 'calendario:editar')))
  with check (activo() and (creado_por = auth.uid() or responsable_id = auth.uid() or en_seleccion(seleccion_id, 'calendario:editar')));
revoke all on acuerdo_staff from authenticated, anon;
grant select on acuerdo_staff to authenticated;
grant insert (seleccion_id, titulo, detalle, responsable_id, vence, origen) on acuerdo_staff to authenticated;
grant update (titulo, detalle, responsable_id, vence, origen, estado) on acuerdo_staff to authenticated;

-- ============ 4. Cambios de club y fuente de la observación ============
create table jugador_club_cambio (
  id uuid primary key default gen_random_uuid(),
  jugador_id uuid not null references jugador,
  club_anterior text, club_nuevo text,
  cambiado_en timestamptz not null default now(),
  registrado_por uuid references perfil
);
create index jugador_club_cambio_idx on jugador_club_cambio (jugador_id, cambiado_en desc);
create function jugador_club_registrar() returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into jugador_club_cambio (jugador_id, club_anterior, club_nuevo, registrado_por) values (new.id, old.club_actual, new.club_actual, auth.uid());
  return new;
end $$;
create trigger jugador_club_t after update of club_actual on jugador for each row when (old.club_actual is distinct from new.club_actual) execute function jugador_club_registrar();
alter table jugador_club_cambio enable row level security;
create policy jcc_ver on jugador_club_cambio for select using (puede_ver_jugador(jugador_id));
revoke all on jugador_club_cambio from authenticated, anon;
grant select on jugador_club_cambio to authenticated;                 -- solo lo escribe el trigger

alter table observacion_jugador add column fuente text check (fuente in ('presencial','video','otra'));
grant insert (fuente) on observacion_jugador to authenticated;

-- ============ 5. Lecturas ============
-- Seguimiento «desde la última vez»: por cada jugador con pertenencia vigente, observaciones posteriores a p_desde, la última observación y cambios de club.
-- Solo recuentos y fechas (los nombres se obtienen por el listado habitual, con su registro). Se ejecuta con los permisos de quien consulta.
create function seguimiento_desde(p_seleccion text, p_desde date)
returns table (jugador_id uuid, observaciones int, ultima date, cambios_club int)
language sql stable as $$
  select p.jugador_id,
         (select count(*)::int from observacion_jugador o where o.jugador_id = p.jugador_id and o.fecha > p_desde),
         (select max(o.fecha) from observacion_jugador o where o.jugador_id = p.jugador_id),
         (select count(*)::int from jugador_club_cambio c where c.jugador_id = p.jugador_id and c.cambiado_en::date > p_desde)
    from pertenencia p where p.seleccion_id = p_seleccion and p.hasta is null $$;

-- Minutos acumulados por jugador en los partidos JUGADOS de un campeonato (suma de los minutos registrados). NULL = ninguno registrado.
create function minutos_campeonato(p_camp uuid)
returns table (jugador_id uuid, nombre text, minutos int, partidos_con_minutos int, partidos_jugados int)
language plpgsql security definer set search_path = public as $$
declare ids uuid[]; npart int;
begin
  if not acceso_datos_menores() then return; end if;
  select count(*)::int into npart from partido p where p.campeonato_id = p_camp and p.estado = 'jugado' and ve_seleccion(p.seleccion_id);
  select coalesce(array_agg(distinct pj.jugador_id), '{}') into ids from partido_jugador pj join partido p on p.id = pj.partido_id
   where p.campeonato_id = p_camp and p.estado = 'jugado' and ve_seleccion(p.seleccion_id) and puede_ver_jugador(pj.jugador_id);
  if cardinality(ids) = 0 then return; end if;
  perform _control_volumen(cardinality(ids));
  return query
    select j.id, j.nombre || ' ' || j.apellidos,
           (select sum(pj.minutos)::int from partido_jugador pj join partido p on p.id = pj.partido_id where pj.jugador_id = j.id and p.campeonato_id = p_camp and p.estado = 'jugado'),
           (select count(pj.minutos)::int from partido_jugador pj join partido p on p.id = pj.partido_id where pj.jugador_id = j.id and p.campeonato_id = p_camp and p.estado = 'jugado'),
           npart
      from jugador j where j.id = any(ids) order by j.apellidos, j.nombre;
  insert into acceso (usuario_id, jugador_id, ambito) select auth.uid(), i, 'estadisticas' from unnest(ids) i;
end $$;

-- Comprobaciones de calidad de la red de seguimiento de una selección: hechos objetivos, una fila por problema y jugador.
create function calidad_red(p_seleccion text)
returns table (problema text, jugador_id uuid)
language plpgsql security definer set search_path = public as $$
declare ids uuid[];
begin
  if not acceso_datos_menores() or not ve_seleccion(p_seleccion) then return; end if;
  select coalesce(array_agg(p.jugador_id), '{}') into ids from pertenencia p where p.seleccion_id = p_seleccion and p.hasta is null and puede_ver_jugador(p.jugador_id);
  if cardinality(ids) = 0 then return; end if;
  perform _control_volumen(cardinality(ids));
  perform _log_listado(cardinality(ids));
  return query
    select 'sin_ficha', i from unnest(ids) i where not exists (select 1 from scouting_jugador s where s.jugador_id = i)
    union all select 'sin_observacion', i from unnest(ids) i where not exists (select 1 from observacion_jugador o where o.jugador_id = i)
    union all select 'sin_responsable', s.jugador_id from scouting_jugador s where s.jugador_id = any(ids) and s.responsable_id is null
    union all select 'proxima_vencida', s.jugador_id from scouting_jugador s where s.jugador_id = any(ids) and s.proxima_observacion < current_date
    union all select 'sin_territorio', j.id from jugador j where j.id = any(ids) and coalesce(trim(j.comunidad_autonoma), '') = '' and coalesce(trim(j.provincia), '') = ''
    union all select 'posible_duplicado', j.id from jugador j where j.id = any(ids) and exists (
      select 1 from jugador k where k.id <> j.id and k.nacimiento = j.nacimiento and lower(trim(k.nombre)) = lower(trim(j.nombre)) and lower(trim(k.apellidos)) = lower(trim(j.apellidos)));
end $$;

-- Categoría lógica = la que marca la EDAD: la selección de su rama de menor edad cuyo año de nacimiento mínimo admite al jugador. Un jugador con edad de U-15
-- que está en la U-18 sigue teniendo como categoría lógica la U-15: juega POR ENCIMA de su edad. Es un hecho informativo, no un error ni un cambio de selección.
create function juega_por_encima(p_seleccion text, p_temporada text)
returns table (jugador_id uuid, categoria_logica text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not acceso_datos_menores() or not ve_seleccion(p_seleccion) then return; end if;
  return query
    select x.jid, x.cat from (
      select p.jugador_id as jid,
             (select s2.id from seleccion s2 join seleccion s1 on s1.id = p_seleccion
               where s2.rama = s1.rama and s2.orden <= s1.orden
                 and extract(year from j.nacimiento)::int >= coalesce((select l.anio from anio_limite_edad(s2.id, p_temporada) l limit 1), 0)
               order by s2.orden limit 1) as cat
        from pertenencia p join jugador j on j.id = p.jugador_id
       where p.seleccion_id = p_seleccion and p.hasta is null and puede_ver_jugador(p.jugador_id)) x
     where x.cat is not null and x.cat <> p_seleccion;
end $$;

-- ============ 6. Derechos de los titulares: supresión y exportación completas ============
-- Corrección de un defecto anterior: _aplicar_supresiones (migración 07) y exportar_jugador (06) no se habían ampliado con las tablas creadas después
-- (seguimiento, scouting, observaciones, estadísticas, informes, dorsales, etc.): borrar un jugador con esos datos fallaba por clave ajena y la exportación
-- quedaba incompleta. Ahora cubren TODAS las tablas con datos de un jugador; una prueba comprueba que ninguna tabla nueva con clave ajena a jugador se olvide.
create or replace function _aplicar_supresiones() returns int language plpgsql security definer set search_path = public as $$
declare n int := 0; s record;
begin
  for s in select * from supresion order by en loop
    if s.tipo = 'jugador_seudonimizar' then
      update jugador set nombre = '[seudonimizado]', apellidos = '[seudonimizado]', nacimiento = date_trunc('year', nacimiento)::date,
             club_actual = null, localidad = null, perfil_juego = null, demarcacion_principal = null, demarcaciones_sec = null, pierna = null,
             anonimizado_en = coalesce(anonimizado_en, now())
        where id = s.jugador_id;
      update evaluacion set observacion = null, evidencia_url = null, aspectos_mejora = null, proximo_objetivo = null where jugador_id = s.jugador_id;
      delete from convocado_nota where jugador_id = s.jugador_id;
      update lista_jugador set club = '[suprimido]', club_matriz = null, club_nivel = null where jugador_id = s.jugador_id;
      update consentimiento set evidencia_ref = '[suprimida]' where jugador_id = s.jugador_id;          -- se conserva la constancia, no la referencia al original
      alter table scouting_jugador disable trigger scouting_marca_t;
      update scouting_jugador set perfil_jugador = null, potencial_observado = null, fortalezas = null, aspectos_mejora = null, recomendaciones = null, detectado_por = null where jugador_id = s.jugador_id;
      alter table scouting_jugador enable trigger scouting_marca_t;
      update observacion_jugador set nota = null, club_observado = null, contexto = '[suprimido]' where jugador_id = s.jugador_id;
      update seguimiento set nota = null where jugador_id = s.jugador_id;
      update informe_jugador set titulo = '[suprimido]', contexto = null, fuente = null, evidencias = null, observaciones = null, conclusiones = null where jugador_id = s.jugador_id;
      update informe set titulo = '[suprimido]', secciones = '[]'::jsonb where jugador_id = s.jugador_id;
      update feedback_jugador set fortaleza = null, mejora_1 = '[suprimido]', mejora_2 = null, mejora_3 = null where jugador_id = s.jugador_id;
      alter table portero_trabajo disable trigger portero_trabajo_reglas_t;
      update portero_trabajo set nota = null where jugador_id = s.jugador_id;
      alter table portero_trabajo enable trigger portero_trabajo_reglas_t;
      update clip_video set titulo = '[suprimido]', nota = null, jugador_id = null where jugador_id = s.jugador_id;
      update jugador_club_cambio set club_anterior = null, club_nuevo = null where jugador_id = s.jugador_id;      -- después del update de jugador, que genera una fila
      delete from agenda_observacion where jugador_id = s.jugador_id;
      delete from seguimiento_personal where jugador_id = s.jugador_id;
    elsif s.tipo = 'jugador_borrar' then
      delete from lista_jugador where jugador_id = s.jugador_id;
      delete from convocado where jugador_id = s.jugador_id;
      delete from convocatoria_cambio where jugador_id = s.jugador_id;
      delete from convocado_nota where jugador_id = s.jugador_id;
      delete from evaluacion where jugador_id = s.jugador_id;
      delete from consentimiento where jugador_id = s.jugador_id;
      delete from seguimiento_personal where jugador_id = s.jugador_id;
      delete from seguimiento where jugador_id = s.jugador_id;
      delete from observacion_jugador where jugador_id = s.jugador_id;
      delete from scouting_jugador where jugador_id = s.jugador_id;
      delete from informe_jugador where jugador_id = s.jugador_id;
      delete from informe where jugador_id = s.jugador_id;
      delete from feedback_jugador where jugador_id = s.jugador_id;
      delete from portero_trabajo where jugador_id = s.jugador_id;
      delete from clip_video where jugador_id = s.jugador_id;
      delete from agenda_observacion where jugador_id = s.jugador_id;
      delete from minutos_previstos where jugador_id = s.jugador_id;
      delete from partido_quinteto where s.jugador_id = any(jugadores);
      delete from partido_jugador where jugador_id = s.jugador_id;
      delete from dorsal_jugador where jugador_id = s.jugador_id;
      delete from jugador_club_cambio where jugador_id = s.jugador_id;
      delete from pertenencia where jugador_id = s.jugador_id;
      delete from jugador where id = s.jugador_id;
    else
      update evaluacion set observacion = null, evidencia_url = null, aspectos_mejora = null, proximo_objetivo = null where id = s.evaluacion_id;
    end if;
    n := n + 1;
  end loop;
  return n;
end $$;
revoke execute on function _aplicar_supresiones from public, anon, authenticated;

create or replace function exportar_jugador(jid uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare r jsonb;
begin
  if not es_admin() then raise exception 'solo administración'; end if;
  if not compromiso_ok() then raise exception 'compromiso del personal no aceptado'; end if;
  if not exists (select 1 from jugador where id = jid) then raise exception 'jugador inexistente'; end if;
  r := jsonb_build_object(
    'jugador',       (select to_jsonb(j) from jugador j where j.id = jid),
    'pertenencias',  coalesce((select jsonb_agg(to_jsonb(p)) from pertenencia p where p.jugador_id = jid), '[]'),
    'evaluaciones',  coalesce((select jsonb_agg(to_jsonb(e)) from evaluacion e where e.jugador_id = jid), '[]'),
    'convocatorias', coalesce((select jsonb_agg(to_jsonb(c)) from convocado c where c.jugador_id = jid), '[]'),
    'notas_convocatoria', coalesce((select jsonb_agg(to_jsonb(n)) from convocado_nota n where n.jugador_id = jid), '[]'),
    'consentimientos', coalesce((select jsonb_agg(to_jsonb(c)) from consentimiento c where c.jugador_id = jid), '[]'),
    'listas',        coalesce((select jsonb_agg(to_jsonb(l)) from lista_jugador l where l.jugador_id = jid), '[]'),
    'seguimiento',   coalesce((select jsonb_agg(to_jsonb(x)) from seguimiento x where x.jugador_id = jid), '[]'),
    'ficha_scouting', (select to_jsonb(x) from scouting_jugador x where x.jugador_id = jid),
    'observaciones', coalesce((select jsonb_agg(to_jsonb(x)) from observacion_jugador x where x.jugador_id = jid), '[]'),
    'informes_jugador', coalesce((select jsonb_agg(to_jsonb(x)) from informe_jugador x where x.jugador_id = jid), '[]'),
    'informes',      coalesce((select jsonb_agg(to_jsonb(x)) from informe x where x.jugador_id = jid), '[]'),
    'estadisticas',  coalesce((select jsonb_agg(to_jsonb(x)) from partido_jugador x where x.jugador_id = jid), '[]'),
    'quintetos',     coalesce((select jsonb_agg(jsonb_build_object('partido_id', q.partido_id, 'parte', q.parte, 'segundos', q.segundos, 'goles_favor', q.goles_favor, 'goles_contra', q.goles_contra)) from partido_quinteto q where jid = any(q.jugadores)), '[]'),
    'dorsales',      coalesce((select jsonb_agg(to_jsonb(x)) from dorsal_jugador x where x.jugador_id = jid), '[]'),
    'feedback',      coalesce((select jsonb_agg(to_jsonb(x)) from feedback_jugador x where x.jugador_id = jid), '[]'),
    'trabajo_portero', coalesce((select jsonb_agg(to_jsonb(x)) from portero_trabajo x where x.jugador_id = jid), '[]'),
    'clips',         coalesce((select jsonb_agg(to_jsonb(x)) from clip_video x where x.jugador_id = jid), '[]'),
    'agenda_observacion', coalesce((select jsonb_agg(to_jsonb(x)) from agenda_observacion x where x.jugador_id = jid), '[]'),
    'minutos_previstos', coalesce((select jsonb_agg(to_jsonb(x)) from minutos_previstos x where x.jugador_id = jid), '[]'),
    'cambios_club',  coalesce((select jsonb_agg(to_jsonb(x)) from jugador_club_cambio x where x.jugador_id = jid), '[]'));
  insert into auditoria (usuario_id, accion, tabla, registro, detalle) values (auth.uid(), 'EXPORTAR', 'jugador', jid::text, '{}');
  perform _log_acceso(jid, 'exportacion');
  return r;
end $$;

-- ============ Funciones: solo usuarios autenticados ============
revoke execute on function concentracion_elemento_reglas, agenda_reglas, acuerdo_reglas, jugador_club_registrar, reparto_ventanas, seguimiento_desde, minutos_campeonato, calidad_red, juega_por_encima from public, anon;
grant execute on function reparto_ventanas, seguimiento_desde, minutos_campeonato, calidad_red, juega_por_encima to authenticated;


-- =====================================================================
-- 34_decision_convocatoria.sql
-- =====================================================================
-- RedSala · decisión de convocatoria defendible, notas privadas y puntos ciegos (v0.1). Probado en local (PGlite); NO en Supabase real.
-- Pensado para quien dirige una selección y debe poder explicar, meses después, por qué convocó a cada jugador.
-- 1) Motivo de cada convocado, con las observaciones que se tenían en cuenta y una INSTANTÁNEA de los hechos registrados al publicar (inmutable).
-- 2) Notas privadas: solo las ve quien las escribe (ni administración ni otros del cuerpo técnico), salvo el derecho de acceso del titular.
-- 3) Puntos ciegos: RECUENTOS de plantilla y convocados por trimestre de nacimiento, comunidad y observación previa. Sin umbrales ni conclusiones.
-- No hay puntuaciones ni recomendaciones: la plataforma deja el rastro, decide el profesional. Sin datos de salud.

-- ============ 1. Motivo de la convocatoria ============
create table convocatoria_motivo (
  convocatoria_id uuid not null, jugador_id uuid not null,
  motivo text check (length(trim(motivo)) between 3 and 600),
  observaciones uuid[] not null default '{}',                    -- observaciones del jugador que se tenían en cuenta (máx. 10)
  instantanea jsonb,                                              -- hechos registrados en el momento de publicar (no editable por el cliente)
  registrado_por uuid default auth.uid() references perfil,          -- nulo si la instantánea la guarda un proceso sin usuario
  actualizado_en timestamptz not null default now(),
  primary key (convocatoria_id, jugador_id),
  foreign key (convocatoria_id, jugador_id) references convocado on delete cascade
);
create function convocatoria_motivo_reglas() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if texto_sensible(coalesce(new.motivo, '')) then raise exception 'el texto parece contener datos de salud o similares: RedSala no los almacena. Reformúlalo sin ellos'; end if;
  if cardinality(new.observaciones) > 10 then raise exception 'se pueden citar como máximo 10 observaciones'; end if;
  if exists (select 1 from unnest(new.observaciones) o where not exists (select 1 from observacion_jugador x where x.id = o and x.jugador_id = new.jugador_id)) then
    raise exception 'una observación citada no es de este jugador';
  end if;
  new.actualizado_en := now();
  return new;
end $$;
create trigger convocatoria_motivo_reglas_t before insert or update on convocatoria_motivo for each row execute function convocatoria_motivo_reglas();

-- Hechos registrados sobre el jugador en este momento (no valoraciones). Se guarda al publicar y al añadir a una lista ya publicada.
create function _instantanea(p_conv uuid, p_jug uuid) returns void language plpgsql security definer set search_path = public as $$
declare d jsonb;
begin
  select jsonb_build_object(
      'n_observaciones', count(o.id),
      'ultima_observacion', max(o.fecha),
      'n_observadores', count(distinct o.observador_id),
      'fuentes', coalesce(jsonb_agg(distinct o.fuente) filter (where o.fuente is not null), '[]'::jsonb))
    into d from observacion_jugador o where o.jugador_id = p_jug;
  d := d || jsonb_build_object(
      'convocatorias_previas', (select count(*) from convocado cd join convocatoria c on c.id = cd.convocatoria_id
                                 where cd.jugador_id = p_jug and c.estado <> 'borrador' and c.id <> p_conv),
      'con_motivo', exists (select 1 from convocatoria_motivo m where m.convocatoria_id = p_conv and m.jugador_id = p_jug and m.motivo is not null),
      'registrada_en', now());
  insert into convocatoria_motivo (convocatoria_id, jugador_id, instantanea) values (p_conv, p_jug, d)
    on conflict (convocatoria_id, jugador_id) do update set instantanea = excluded.instantanea;
end $$;

create function convocado_instantanea() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from convocatoria c where c.id = new.convocatoria_id and c.estado <> 'borrador') then perform _instantanea(new.convocatoria_id, new.jugador_id); end if;
  return null;
end $$;
create trigger convocado_instantanea_t after insert on convocado for each row execute function convocado_instantanea();

create or replace function publicar_convocatoria(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
declare c convocatoria; j uuid;
begin
  select * into c from convocatoria where id = p_id;
  if not found or not activo() or not en_seleccion(c.seleccion_id, 'convocar') then raise exception 'sin permiso para publicar esta convocatoria'; end if;
  if c.estado <> 'borrador' then raise exception 'solo se publica una convocatoria en borrador'; end if;
  if not exists (select 1 from convocado where convocatoria_id = p_id) then raise exception 'una convocatoria publicada necesita al menos un jugador'; end if;
  update convocatoria set estado = 'publicada', publicada_en = now() where id = p_id;
  for j in select jugador_id from convocado where convocatoria_id = p_id loop perform _instantanea(p_id, j); end loop;
end $$;

alter table convocatoria_motivo enable row level security;
create policy cm_ver on convocatoria_motivo for select using (
  exists (select 1 from convocatoria c where c.id = convocatoria_id and en_seleccion(c.seleccion_id, 'convocar')) and puede_ver_jugador(jugador_id));
create policy cm_alta on convocatoria_motivo for insert with check (
  registrado_por = auth.uid() and puede_ver_jugador(jugador_id)
  and exists (select 1 from convocatoria c where c.id = convocatoria_id and c.estado = 'borrador' and en_seleccion(c.seleccion_id, 'convocar')));
create policy cm_cambio on convocatoria_motivo for update
  using (exists (select 1 from convocatoria c where c.id = convocatoria_id and c.estado = 'borrador' and en_seleccion(c.seleccion_id, 'convocar')))
  with check (exists (select 1 from convocatoria c where c.id = convocatoria_id and c.estado = 'borrador' and en_seleccion(c.seleccion_id, 'convocar')));
create policy cm_baja on convocatoria_motivo for delete
  using (exists (select 1 from convocatoria c where c.id = convocatoria_id and c.estado = 'borrador' and en_seleccion(c.seleccion_id, 'convocar')));
revoke all on convocatoria_motivo from authenticated, anon;
grant select on convocatoria_motivo to authenticated;
grant insert (convocatoria_id, jugador_id, motivo, observaciones) on convocatoria_motivo to authenticated;
grant update (motivo, observaciones) on convocatoria_motivo to authenticated;
grant delete on convocatoria_motivo to authenticated;

-- ============ 2. Notas privadas ============
-- Solo su autor las lee y las escribe. No llevan trigger de auditoría (la auditoría copia el contenido y la leería administración).
-- Excepción legal: el derecho de acceso del titular (exportar_jugador) las incluye, y la supresión las borra.
create table nota_privada (
  id uuid primary key default gen_random_uuid(),
  autor_id uuid not null default auth.uid() references perfil,
  jugador_id uuid not null references jugador,
  texto text not null check (length(trim(texto)) between 1 and 1000),
  creada_en timestamptz not null default now(),
  actualizada_en timestamptz not null default now()
);
create index nota_privada_idx on nota_privada (autor_id, jugador_id);
create function nota_privada_reglas() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if texto_sensible(new.texto) then raise exception 'el texto parece contener datos de salud o similares: RedSala no los almacena. Reformúlalo sin ellos'; end if;
  new.actualizada_en := now();
  return new;
end $$;
create trigger nota_privada_reglas_t before insert or update on nota_privada for each row execute function nota_privada_reglas();
alter table nota_privada enable row level security;
create policy np_ver on nota_privada for select using (activo() and autor_id = auth.uid());
create policy np_alta on nota_privada for insert with check (activo() and autor_id = auth.uid() and puede_ver_jugador(jugador_id));
create policy np_cambio on nota_privada for update using (activo() and autor_id = auth.uid()) with check (activo() and autor_id = auth.uid());
create policy np_baja on nota_privada for delete using (activo() and autor_id = auth.uid());
revoke all on nota_privada from authenticated, anon;
grant select on nota_privada to authenticated;
grant insert (jugador_id, texto) on nota_privada to authenticated;
grant update (texto) on nota_privada to authenticated;
grant delete on nota_privada to authenticated;

-- ============ 3. Puntos ciegos: recuentos ============
-- «Convocados» = jugadores de las listas publicadas o cerradas de la selección en la temporada, sin contar las bajas.
-- Plantilla = pertenencia vigente. Solo recuentos: no se interpreta ni se fija umbral alguno.
create function puntos_ciegos(p_seleccion text, p_temporada text)
returns table (dimension text, categoria text, en_plantilla int, convocados int)
language plpgsql security definer set search_path = public as $$
declare pool uuid[]; conv uuid[];
begin
  if not acceso_datos_menores() or not ve_seleccion(p_seleccion) then return; end if;
  select coalesce(array_agg(p.jugador_id), '{}') into pool from pertenencia p where p.seleccion_id = p_seleccion and p.hasta is null and puede_ver_jugador(p.jugador_id);
  if cardinality(pool) = 0 then return; end if;
  perform _control_volumen(cardinality(pool));
  perform _log_listado(cardinality(pool));
  select coalesce(array_agg(distinct cd.jugador_id), '{}') into conv
    from convocado cd join convocatoria c on c.id = cd.convocatoria_id
   where c.seleccion_id = p_seleccion and c.temporada_id = p_temporada and c.estado in ('publicada','cerrada')
     and cd.estado <> 'baja' and cd.jugador_id = any(pool);
  return query
    select 'trimestre_nacimiento', 'T' || extract(quarter from j.nacimiento)::int,
           count(*)::int, (count(*) filter (where j.id = any(conv)))::int
      from jugador j where j.id = any(pool) group by 2
    union all
    select 'comunidad', coalesce(nullif(trim(j.comunidad_autonoma), ''), 'sin indicar'),
           count(*)::int, (count(*) filter (where j.id = any(conv)))::int
      from jugador j where j.id = any(pool) group by 2
    union all
    select 'sin_observacion_previa', 'jugadores',
           (count(*) filter (where not exists (select 1 from observacion_jugador o where o.jugador_id = j.id)))::int,
           (count(*) filter (where j.id = any(conv) and not exists (select 1 from observacion_jugador o where o.jugador_id = j.id)))::int
      from jugador j where j.id = any(pool)
    union all
    select 'total', 'jugadores', cardinality(pool), cardinality(conv)
    order by 1, 2;
end $$;

-- ============ 4. Derechos de los titulares: incluir las tablas nuevas ============
-- Hallazgo al preparar esta migración: convocado_reglas bloqueaba TODO borrado de convocados en listas publicadas o cerradas, también el de la supresión.
-- Se permite solo dentro de _aplicar_supresiones (marca de sesión local a la transacción).
create or replace function convocado_reglas() returns trigger language plpgsql security definer set search_path = public as $$
declare c convocatoria; cid uuid := coalesce(new.convocatoria_id, old.convocatoria_id);
begin
  if current_setting('redsala.supresion', true) = '1' then return coalesce(new, old); end if;
  select * into c from convocatoria where id = cid;
  if c.estado = 'cerrada' then raise exception 'una convocatoria cerrada no se modifica'; end if;
  if tg_op = 'INSERT' and not exists (select 1 from pertenencia p where p.jugador_id = new.jugador_id and p.seleccion_id = c.seleccion_id and p.hasta is null) then
    raise exception 'el jugador no tiene pertenencia vigente en esa selección';
  end if;
  if tg_op = 'DELETE' and c.estado <> 'borrador' then raise exception 'en una convocatoria publicada no se elimina a nadie: cambia su estado a baja'; end if;
  return coalesce(new, old);
end $$;

create or replace function _aplicar_supresiones() returns int language plpgsql security definer set search_path = public as $$
declare n int := 0; s record;
begin
  perform set_config('redsala.supresion', '1', true);       -- permite borrar convocados de listas publicadas o cerradas (solo aquí)
  for s in select * from supresion order by en loop
    if s.tipo = 'jugador_seudonimizar' then
      update jugador set nombre = '[seudonimizado]', apellidos = '[seudonimizado]', nacimiento = date_trunc('year', nacimiento)::date,
             club_actual = null, localidad = null, perfil_juego = null, demarcacion_principal = null, demarcaciones_sec = null, pierna = null,
             anonimizado_en = coalesce(anonimizado_en, now())
        where id = s.jugador_id;
      update evaluacion set observacion = null, evidencia_url = null, aspectos_mejora = null, proximo_objetivo = null where jugador_id = s.jugador_id;
      delete from convocado_nota where jugador_id = s.jugador_id;
      update lista_jugador set club = '[suprimido]', club_matriz = null, club_nivel = null where jugador_id = s.jugador_id;
      update consentimiento set evidencia_ref = '[suprimida]' where jugador_id = s.jugador_id;          -- se conserva la constancia, no la referencia al original
      alter table scouting_jugador disable trigger scouting_marca_t;
      update scouting_jugador set perfil_jugador = null, potencial_observado = null, fortalezas = null, aspectos_mejora = null, recomendaciones = null, detectado_por = null where jugador_id = s.jugador_id;
      alter table scouting_jugador enable trigger scouting_marca_t;
      update observacion_jugador set nota = null, club_observado = null, contexto = '[suprimido]' where jugador_id = s.jugador_id;
      update seguimiento set nota = null where jugador_id = s.jugador_id;
      update informe_jugador set titulo = '[suprimido]', contexto = null, fuente = null, evidencias = null, observaciones = null, conclusiones = null where jugador_id = s.jugador_id;
      update informe set titulo = '[suprimido]', secciones = '[]'::jsonb where jugador_id = s.jugador_id;
      update feedback_jugador set fortaleza = null, mejora_1 = '[suprimido]', mejora_2 = null, mejora_3 = null where jugador_id = s.jugador_id;
      alter table portero_trabajo disable trigger portero_trabajo_reglas_t;
      update portero_trabajo set nota = null where jugador_id = s.jugador_id;
      alter table portero_trabajo enable trigger portero_trabajo_reglas_t;
      update clip_video set titulo = '[suprimido]', nota = null, jugador_id = null where jugador_id = s.jugador_id;
      update jugador_club_cambio set club_anterior = null, club_nuevo = null where jugador_id = s.jugador_id;      -- después del update de jugador, que genera una fila
      delete from agenda_observacion where jugador_id = s.jugador_id;
      delete from seguimiento_personal where jugador_id = s.jugador_id;
      delete from nota_privada where jugador_id = s.jugador_id;
      update convocatoria_motivo set motivo = null, observaciones = '{}' where jugador_id = s.jugador_id;
    elsif s.tipo = 'jugador_borrar' then
      delete from lista_jugador where jugador_id = s.jugador_id;
      delete from nota_privada where jugador_id = s.jugador_id;
      delete from convocatoria_motivo where jugador_id = s.jugador_id;
      delete from convocado where jugador_id = s.jugador_id;
      delete from convocatoria_cambio where jugador_id = s.jugador_id;
      delete from convocado_nota where jugador_id = s.jugador_id;
      delete from evaluacion where jugador_id = s.jugador_id;
      delete from consentimiento where jugador_id = s.jugador_id;
      delete from seguimiento_personal where jugador_id = s.jugador_id;
      delete from seguimiento where jugador_id = s.jugador_id;
      delete from observacion_jugador where jugador_id = s.jugador_id;
      delete from scouting_jugador where jugador_id = s.jugador_id;
      delete from informe_jugador where jugador_id = s.jugador_id;
      delete from informe where jugador_id = s.jugador_id;
      delete from feedback_jugador where jugador_id = s.jugador_id;
      delete from portero_trabajo where jugador_id = s.jugador_id;
      delete from clip_video where jugador_id = s.jugador_id;
      delete from agenda_observacion where jugador_id = s.jugador_id;
      delete from minutos_previstos where jugador_id = s.jugador_id;
      delete from partido_quinteto where s.jugador_id = any(jugadores);
      delete from partido_jugador where jugador_id = s.jugador_id;
      delete from dorsal_jugador where jugador_id = s.jugador_id;
      delete from jugador_club_cambio where jugador_id = s.jugador_id;
      delete from pertenencia where jugador_id = s.jugador_id;
      delete from jugador where id = s.jugador_id;
    else
      update evaluacion set observacion = null, evidencia_url = null, aspectos_mejora = null, proximo_objetivo = null where id = s.evaluacion_id;
    end if;
    n := n + 1;
  end loop;
  perform set_config('redsala.supresion', '', true);
  return n;
end $$;
revoke execute on function _aplicar_supresiones from public, anon, authenticated;

create or replace function exportar_jugador(jid uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare r jsonb;
begin
  if not es_admin() then raise exception 'solo administración'; end if;
  if not compromiso_ok() then raise exception 'compromiso del personal no aceptado'; end if;
  if not exists (select 1 from jugador where id = jid) then raise exception 'jugador inexistente'; end if;
  r := jsonb_build_object(
    'jugador',       (select to_jsonb(j) from jugador j where j.id = jid),
    'pertenencias',  coalesce((select jsonb_agg(to_jsonb(p)) from pertenencia p where p.jugador_id = jid), '[]'),
    'evaluaciones',  coalesce((select jsonb_agg(to_jsonb(e)) from evaluacion e where e.jugador_id = jid), '[]'),
    'convocatorias', coalesce((select jsonb_agg(to_jsonb(c)) from convocado c where c.jugador_id = jid), '[]'),
    'notas_convocatoria', coalesce((select jsonb_agg(to_jsonb(n)) from convocado_nota n where n.jugador_id = jid), '[]'),
    'consentimientos', coalesce((select jsonb_agg(to_jsonb(c)) from consentimiento c where c.jugador_id = jid), '[]'),
    'listas',        coalesce((select jsonb_agg(to_jsonb(l)) from lista_jugador l where l.jugador_id = jid), '[]'),
    'seguimiento',   coalesce((select jsonb_agg(to_jsonb(x)) from seguimiento x where x.jugador_id = jid), '[]'),
    'ficha_scouting', (select to_jsonb(x) from scouting_jugador x where x.jugador_id = jid),
    'observaciones', coalesce((select jsonb_agg(to_jsonb(x)) from observacion_jugador x where x.jugador_id = jid), '[]'),
    'informes_jugador', coalesce((select jsonb_agg(to_jsonb(x)) from informe_jugador x where x.jugador_id = jid), '[]'),
    'informes',      coalesce((select jsonb_agg(to_jsonb(x)) from informe x where x.jugador_id = jid), '[]'),
    'estadisticas',  coalesce((select jsonb_agg(to_jsonb(x)) from partido_jugador x where x.jugador_id = jid), '[]'),
    'quintetos',     coalesce((select jsonb_agg(jsonb_build_object('partido_id', q.partido_id, 'parte', q.parte, 'segundos', q.segundos, 'goles_favor', q.goles_favor, 'goles_contra', q.goles_contra)) from partido_quinteto q where jid = any(q.jugadores)), '[]'),
    'dorsales',      coalesce((select jsonb_agg(to_jsonb(x)) from dorsal_jugador x where x.jugador_id = jid), '[]'),
    'feedback',      coalesce((select jsonb_agg(to_jsonb(x)) from feedback_jugador x where x.jugador_id = jid), '[]'),
    'trabajo_portero', coalesce((select jsonb_agg(to_jsonb(x)) from portero_trabajo x where x.jugador_id = jid), '[]'),
    'clips',         coalesce((select jsonb_agg(to_jsonb(x)) from clip_video x where x.jugador_id = jid), '[]'),
    'agenda_observacion', coalesce((select jsonb_agg(to_jsonb(x)) from agenda_observacion x where x.jugador_id = jid), '[]'),
    'minutos_previstos', coalesce((select jsonb_agg(to_jsonb(x)) from minutos_previstos x where x.jugador_id = jid), '[]'),
    'decisiones_convocatoria', coalesce((select jsonb_agg(to_jsonb(x)) from convocatoria_motivo x where x.jugador_id = jid), '[]'),
    'notas_privadas', coalesce((select jsonb_agg(to_jsonb(x)) from nota_privada x where x.jugador_id = jid), '[]'),
    'cambios_club',  coalesce((select jsonb_agg(to_jsonb(x)) from jugador_club_cambio x where x.jugador_id = jid), '[]'));
  insert into auditoria (usuario_id, accion, tabla, registro, detalle) values (auth.uid(), 'EXPORTAR', 'jugador', jid::text, '{}');
  perform _log_acceso(jid, 'exportacion');
  return r;
end $$;

revoke execute on function convocatoria_motivo_reglas, convocado_instantanea, nota_privada_reglas, puntos_ciegos from public, anon;
grant execute on function puntos_ciegos to authenticated;


-- =====================================================================
-- 35_traspaso_y_uso.sql
-- =====================================================================
-- RedSala · traspaso de cargo entre seleccionadores y medición de uso agregada (v0.35)
-- Probado en local (PGlite). NO ejecutado en Supabase real.

-- ============ 1. Traspaso de cargo ============
-- El saliente deja por escrito lo que quiere que el entrante sepa: notas generales de la selección y notas por jugador.
-- Es deliberado: las notas privadas (nota_privada) NO se traspasan solas; solo lo que el autor copia aquí.
-- Visibilidad: mientras es borrador, solo su autor; entregado, el personal con «convocar» de esa selección (también quien llegue
-- después). Quien deja de ser miembro pierde el acceso: debe entregar antes de irse. Administración y coordinación no lo leen.
-- Las notas no pueden contener datos de salud (texto_sensible) ni referirse a jugadores que el autor no puede ver.
create table traspaso (
  id uuid primary key default gen_random_uuid(),
  seleccion_id text not null references seleccion,
  temporada_id text not null references temporada,
  autor_id uuid not null default auth.uid() references perfil,
  titulo text not null check (length(trim(titulo)) between 3 and 120),
  estado text not null default 'borrador' check (estado in ('borrador','entregado')),
  creado_en timestamptz not null default now(),
  entregado_en timestamptz
);
create table traspaso_item (
  id uuid primary key default gen_random_uuid(),
  traspaso_id uuid not null references traspaso on delete cascade,
  jugador_id uuid references jugador,                -- nulo = nota general de la selección
  texto text not null check (length(trim(texto)) between 1 and 1000),
  creada_en timestamptz not null default now()
);
create index traspaso_item_idx on traspaso_item (traspaso_id);
create index traspaso_item_jug on traspaso_item (jugador_id);

create function traspaso_item_reglas() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if texto_sensible(new.texto) then raise exception 'el texto parece contener datos de salud o similares: RedSala no los almacena. Reformúlalo sin ellos'; end if;
  return new;
end $$;
create trigger traspaso_item_reglas_t before insert or update on traspaso_item for each row execute function traspaso_item_reglas();

create function traspaso_reglas() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if texto_sensible(new.titulo) then raise exception 'el título parece contener datos de salud o similares: RedSala no los almacena'; end if;
  return new;
end $$;
create trigger traspaso_reglas_t before insert or update on traspaso for each row execute function traspaso_reglas();

alter table traspaso enable row level security;
alter table traspaso_item enable row level security;
create policy tr_ver on traspaso for select using (en_seleccion(seleccion_id, 'convocar') and (estado = 'entregado' or autor_id = auth.uid()));
create policy tr_alta on traspaso for insert with check (en_seleccion(seleccion_id, 'convocar') and autor_id = auth.uid() and estado = 'borrador');
create policy tr_cambio on traspaso for update using (en_seleccion(seleccion_id, 'convocar') and autor_id = auth.uid() and estado = 'borrador')
  with check (en_seleccion(seleccion_id, 'convocar') and autor_id = auth.uid() and estado = 'borrador');
create policy tr_baja on traspaso for delete using (en_seleccion(seleccion_id, 'convocar') and autor_id = auth.uid() and estado = 'borrador');
-- Las notas siguen al traspaso: lo que se ve del traspaso (la subconsulta pasa por la política de arriba) y, si citan jugador, que se pueda ver.
create policy ti_ver on traspaso_item for select using (
  exists (select 1 from traspaso t where t.id = traspaso_id) and (jugador_id is null or puede_ver_jugador(jugador_id)));
create policy ti_alta on traspaso_item for insert with check (
  exists (select 1 from traspaso t where t.id = traspaso_id and t.estado = 'borrador' and t.autor_id = auth.uid())
  and (jugador_id is null or puede_ver_jugador(jugador_id)));
create policy ti_cambio on traspaso_item for update using (
  exists (select 1 from traspaso t where t.id = traspaso_id and t.estado = 'borrador' and t.autor_id = auth.uid()))
  with check (exists (select 1 from traspaso t where t.id = traspaso_id and t.estado = 'borrador' and t.autor_id = auth.uid()));
create policy ti_baja on traspaso_item for delete using (
  exists (select 1 from traspaso t where t.id = traspaso_id and t.estado = 'borrador' and t.autor_id = auth.uid()));
revoke all on traspaso, traspaso_item from authenticated, anon;
grant select on traspaso, traspaso_item to authenticated;
grant insert (seleccion_id, temporada_id, titulo) on traspaso to authenticated;
grant update (titulo) on traspaso to authenticated;
grant delete on traspaso, traspaso_item to authenticated;
grant insert (traspaso_id, jugador_id, texto) on traspaso_item to authenticated;
grant update (texto) on traspaso_item to authenticated;

-- Entregar: pasa a «entregado», ya no se cambia. Solo el autor y solo con al menos una nota.
create function entregar_traspaso(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
declare t traspaso;
begin
  select * into t from traspaso where id = p_id;
  if not found or t.autor_id is distinct from auth.uid() or not en_seleccion(t.seleccion_id, 'convocar') then raise exception 'sin acceso a este traspaso'; end if;
  if t.estado <> 'borrador' then raise exception 'el traspaso ya está entregado'; end if;
  if not exists (select 1 from traspaso_item where traspaso_id = p_id) then raise exception 'un traspaso sin notas no se puede entregar'; end if;
  update traspaso set estado = 'entregado', entregado_en = now() where id = p_id;
end $$;

-- ============ 2. Medición de uso (agregada, sin identidad) ============
-- Solo cuenta cuántas veces se abre cada sección por día. NO guarda quién, ni qué jugador, ni contenido: no es una vigilancia
-- del personal y no sirve para evaluar a nadie. LIMITES: no distingue personas distintas de una misma persona repetida; el
-- cliente puede inflar el contador (es una medida de adopción, no de seguridad).
create table uso_diario (
  dia date not null default current_date,
  seccion text not null check (seccion ~ '^[a-z0-9_]{1,30}$'),
  n int not null default 0,
  primary key (dia, seccion)
);
alter table uso_diario enable row level security;
revoke all on uso_diario from authenticated, anon;           -- sin políticas ni privilegios: solo las funciones de abajo
create function registrar_uso(p_seccion text) returns void language plpgsql security definer set search_path = public as $$
begin
  if not activo() then return; end if;
  if p_seccion !~ '^[a-z0-9_]{1,30}$' then raise exception 'sección no válida'; end if;
  insert into uso_diario (dia, seccion, n) values (current_date, p_seccion, 1)
    on conflict (dia, seccion) do update set n = uso_diario.n + 1;
end $$;
create function resumen_uso(p_desde date default current_date - 30, p_hasta date default current_date)
returns table (seccion text, dias_con_uso int, aperturas int) language plpgsql security definer set search_path = public as $$
begin
  if not (es_admin() or ve_global()) then raise exception 'solo administración y coordinación'; end if;
  return query select u.seccion, count(*)::int, sum(u.n)::int from uso_diario u
    where u.dia between p_desde and p_hasta group by u.seccion order by sum(u.n) desc, u.seccion;
end $$;

-- ============ 3. Supresión y exportación (copiadas de la 34 con las tablas nuevas) ============
create or replace function _aplicar_supresiones() returns int language plpgsql security definer set search_path = public as $$
declare n int := 0; s record;
begin
  perform set_config('redsala.supresion', '1', true);       -- permite borrar convocados de listas publicadas o cerradas (solo aquí)
  for s in select * from supresion order by en loop
    if s.tipo = 'jugador_seudonimizar' then
      update jugador set nombre = '[seudonimizado]', apellidos = '[seudonimizado]', nacimiento = date_trunc('year', nacimiento)::date,
             club_actual = null, localidad = null, perfil_juego = null, demarcacion_principal = null, demarcaciones_sec = null, pierna = null,
             anonimizado_en = coalesce(anonimizado_en, now())
        where id = s.jugador_id;
      update evaluacion set observacion = null, evidencia_url = null, aspectos_mejora = null, proximo_objetivo = null where jugador_id = s.jugador_id;
      delete from convocado_nota where jugador_id = s.jugador_id;
      update lista_jugador set club = '[suprimido]', club_matriz = null, club_nivel = null where jugador_id = s.jugador_id;
      update consentimiento set evidencia_ref = '[suprimida]' where jugador_id = s.jugador_id;          -- se conserva la constancia, no la referencia al original
      alter table scouting_jugador disable trigger scouting_marca_t;
      update scouting_jugador set perfil_jugador = null, potencial_observado = null, fortalezas = null, aspectos_mejora = null, recomendaciones = null, detectado_por = null where jugador_id = s.jugador_id;
      alter table scouting_jugador enable trigger scouting_marca_t;
      update observacion_jugador set nota = null, club_observado = null, contexto = '[suprimido]' where jugador_id = s.jugador_id;
      update seguimiento set nota = null where jugador_id = s.jugador_id;
      update informe_jugador set titulo = '[suprimido]', contexto = null, fuente = null, evidencias = null, observaciones = null, conclusiones = null where jugador_id = s.jugador_id;
      update informe set titulo = '[suprimido]', secciones = '[]'::jsonb where jugador_id = s.jugador_id;
      update feedback_jugador set fortaleza = null, mejora_1 = '[suprimido]', mejora_2 = null, mejora_3 = null where jugador_id = s.jugador_id;
      alter table portero_trabajo disable trigger portero_trabajo_reglas_t;
      update portero_trabajo set nota = null where jugador_id = s.jugador_id;
      alter table portero_trabajo enable trigger portero_trabajo_reglas_t;
      update clip_video set titulo = '[suprimido]', nota = null, jugador_id = null where jugador_id = s.jugador_id;
      update jugador_club_cambio set club_anterior = null, club_nuevo = null where jugador_id = s.jugador_id;      -- después del update de jugador, que genera una fila
      delete from agenda_observacion where jugador_id = s.jugador_id;
      delete from seguimiento_personal where jugador_id = s.jugador_id;
      delete from nota_privada where jugador_id = s.jugador_id;
      update convocatoria_motivo set motivo = null, observaciones = '{}' where jugador_id = s.jugador_id;
      update traspaso_item set texto = '[suprimido]' where jugador_id = s.jugador_id;
    elsif s.tipo = 'jugador_borrar' then
      delete from lista_jugador where jugador_id = s.jugador_id;
      delete from nota_privada where jugador_id = s.jugador_id;
      delete from convocatoria_motivo where jugador_id = s.jugador_id;
      delete from traspaso_item where jugador_id = s.jugador_id;
      delete from convocado where jugador_id = s.jugador_id;
      delete from convocatoria_cambio where jugador_id = s.jugador_id;
      delete from convocado_nota where jugador_id = s.jugador_id;
      delete from evaluacion where jugador_id = s.jugador_id;
      delete from consentimiento where jugador_id = s.jugador_id;
      delete from seguimiento_personal where jugador_id = s.jugador_id;
      delete from seguimiento where jugador_id = s.jugador_id;
      delete from observacion_jugador where jugador_id = s.jugador_id;
      delete from scouting_jugador where jugador_id = s.jugador_id;
      delete from informe_jugador where jugador_id = s.jugador_id;
      delete from informe where jugador_id = s.jugador_id;
      delete from feedback_jugador where jugador_id = s.jugador_id;
      delete from portero_trabajo where jugador_id = s.jugador_id;
      delete from clip_video where jugador_id = s.jugador_id;
      delete from agenda_observacion where jugador_id = s.jugador_id;
      delete from minutos_previstos where jugador_id = s.jugador_id;
      delete from partido_quinteto where s.jugador_id = any(jugadores);
      delete from partido_jugador where jugador_id = s.jugador_id;
      delete from dorsal_jugador where jugador_id = s.jugador_id;
      delete from jugador_club_cambio where jugador_id = s.jugador_id;
      delete from pertenencia where jugador_id = s.jugador_id;
      delete from jugador where id = s.jugador_id;
    else
      update evaluacion set observacion = null, evidencia_url = null, aspectos_mejora = null, proximo_objetivo = null where id = s.evaluacion_id;
    end if;
    n := n + 1;
  end loop;
  perform set_config('redsala.supresion', '', true);
  return n;
end $$;
revoke execute on function _aplicar_supresiones from public, anon, authenticated;

create or replace function exportar_jugador(jid uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare r jsonb;
begin
  if not es_admin() then raise exception 'solo administración'; end if;
  if not compromiso_ok() then raise exception 'compromiso del personal no aceptado'; end if;
  if not exists (select 1 from jugador where id = jid) then raise exception 'jugador inexistente'; end if;
  r := jsonb_build_object(
    'jugador',       (select to_jsonb(j) from jugador j where j.id = jid),
    'pertenencias',  coalesce((select jsonb_agg(to_jsonb(p)) from pertenencia p where p.jugador_id = jid), '[]'),
    'evaluaciones',  coalesce((select jsonb_agg(to_jsonb(e)) from evaluacion e where e.jugador_id = jid), '[]'),
    'convocatorias', coalesce((select jsonb_agg(to_jsonb(c)) from convocado c where c.jugador_id = jid), '[]'),
    'notas_convocatoria', coalesce((select jsonb_agg(to_jsonb(n)) from convocado_nota n where n.jugador_id = jid), '[]'),
    'consentimientos', coalesce((select jsonb_agg(to_jsonb(c)) from consentimiento c where c.jugador_id = jid), '[]'),
    'listas',        coalesce((select jsonb_agg(to_jsonb(l)) from lista_jugador l where l.jugador_id = jid), '[]'),
    'seguimiento',   coalesce((select jsonb_agg(to_jsonb(x)) from seguimiento x where x.jugador_id = jid), '[]'),
    'ficha_scouting', (select to_jsonb(x) from scouting_jugador x where x.jugador_id = jid),
    'observaciones', coalesce((select jsonb_agg(to_jsonb(x)) from observacion_jugador x where x.jugador_id = jid), '[]'),
    'informes_jugador', coalesce((select jsonb_agg(to_jsonb(x)) from informe_jugador x where x.jugador_id = jid), '[]'),
    'informes',      coalesce((select jsonb_agg(to_jsonb(x)) from informe x where x.jugador_id = jid), '[]'),
    'estadisticas',  coalesce((select jsonb_agg(to_jsonb(x)) from partido_jugador x where x.jugador_id = jid), '[]'),
    'quintetos',     coalesce((select jsonb_agg(jsonb_build_object('partido_id', q.partido_id, 'parte', q.parte, 'segundos', q.segundos, 'goles_favor', q.goles_favor, 'goles_contra', q.goles_contra)) from partido_quinteto q where jid = any(q.jugadores)), '[]'),
    'dorsales',      coalesce((select jsonb_agg(to_jsonb(x)) from dorsal_jugador x where x.jugador_id = jid), '[]'),
    'feedback',      coalesce((select jsonb_agg(to_jsonb(x)) from feedback_jugador x where x.jugador_id = jid), '[]'),
    'trabajo_portero', coalesce((select jsonb_agg(to_jsonb(x)) from portero_trabajo x where x.jugador_id = jid), '[]'),
    'clips',         coalesce((select jsonb_agg(to_jsonb(x)) from clip_video x where x.jugador_id = jid), '[]'),
    'agenda_observacion', coalesce((select jsonb_agg(to_jsonb(x)) from agenda_observacion x where x.jugador_id = jid), '[]'),
    'minutos_previstos', coalesce((select jsonb_agg(to_jsonb(x)) from minutos_previstos x where x.jugador_id = jid), '[]'),
    'decisiones_convocatoria', coalesce((select jsonb_agg(to_jsonb(x)) from convocatoria_motivo x where x.jugador_id = jid), '[]'),
    'notas_privadas', coalesce((select jsonb_agg(to_jsonb(x)) from nota_privada x where x.jugador_id = jid), '[]'),
    'notas_traspaso', coalesce((select jsonb_agg(to_jsonb(x)) from traspaso_item x where x.jugador_id = jid), '[]'),
    'cambios_club',  coalesce((select jsonb_agg(to_jsonb(x)) from jugador_club_cambio x where x.jugador_id = jid), '[]'));
  insert into auditoria (usuario_id, accion, tabla, registro, detalle) values (auth.uid(), 'EXPORTAR', 'jugador', jid::text, '{}');
  perform _log_acceso(jid, 'exportacion');
  return r;
end $$;

revoke execute on function traspaso_item_reglas, traspaso_reglas from public, anon;
revoke execute on function entregar_traspaso, registrar_uso, resumen_uso from public, anon;
grant execute on function entregar_traspaso, registrar_uso, resumen_uso to authenticated;


-- =====================================================================
-- 36_traspaso_hechos_y_estado.sql
-- =====================================================================
-- RedSala · traspaso: hechos automáticos fijados al entregar y estado de entrega para administración (v0.36)
-- Probado en local (PGlite). NO ejecutado en Supabase real.

-- ============ 1. Hechos de la selección (solo recuentos) ============
-- Los recuentos no contienen nombres ni texto libre. Al entregar se guardan en el traspaso (columna sin permiso de escritura del cliente).
alter table traspaso add column hechos jsonb;
create function _hechos_seleccion(p_sel text) returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'temporada', (select max(temporada_id) from seleccion_temporada where seleccion_id = p_sel),
    'jugadores_en_plantilla', (select count(*)::int from pertenencia where seleccion_id = p_sel and hasta is null),
    'convocatorias_publicadas', (select count(*)::int from convocatoria where seleccion_id = p_sel and estado = 'publicada'),
    'convocatorias_cerradas', (select count(*)::int from convocatoria where seleccion_id = p_sel and estado = 'cerrada'),
    'convocatorias_en_borrador', (select count(*)::int from convocatoria where seleccion_id = p_sel and estado = 'borrador'),
    'concentraciones_pendientes', (select count(*)::int from concentracion where seleccion_id = p_sel and estado in ('planificada','en_curso')),
    'acuerdos_pendientes', (select count(*)::int from acuerdo_staff where seleccion_id = p_sel and estado in ('pendiente','en_curso')),
    'observaciones_pendientes_agenda', (select count(*)::int from agenda_observacion where seleccion_id = p_sel and estado = 'pendiente'),
    'calculado_en', now()) $$;
create function hechos_traspaso(p_sel text) returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not en_seleccion(p_sel, 'convocar') then raise exception 'sin acceso a esta selección'; end if;
  return _hechos_seleccion(p_sel);
end $$;

create or replace function entregar_traspaso(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
declare t traspaso;
begin
  select * into t from traspaso where id = p_id;
  if not found or t.autor_id is distinct from auth.uid() or not en_seleccion(t.seleccion_id, 'convocar') then raise exception 'sin acceso a este traspaso'; end if;
  if t.estado <> 'borrador' then raise exception 'el traspaso ya está entregado'; end if;
  if not exists (select 1 from traspaso_item where traspaso_id = p_id) then raise exception 'un traspaso sin notas no se puede entregar'; end if;
  update traspaso set estado = 'entregado', entregado_en = now(), hechos = _hechos_seleccion(t.seleccion_id) where id = p_id;
end $$;

-- ============ 2. Estado de entrega para administración y coordinación (sin contenido) ============
-- Para saber, antes de dar de baja a alguien, si ha dejado su traspaso. Solo estado; nunca las notas.
create function estado_traspasos(p_temporada text default '2026-27')
returns table (seleccion_id text, usuario text, rol_tecnico text, estado text) language plpgsql stable security definer set search_path = public as $$
begin
  if not (es_admin() or ve_global()) then raise exception 'solo administración y coordinación'; end if;
  return query
    select m.seleccion_id, p.nombre, m.rol_tecnico,
      case when exists (select 1 from traspaso t where t.autor_id = m.usuario_id and t.seleccion_id = m.seleccion_id and t.temporada_id = p_temporada and t.estado = 'entregado') then 'entregado'
           when exists (select 1 from traspaso t where t.autor_id = m.usuario_id and t.seleccion_id = m.seleccion_id and t.temporada_id = p_temporada) then 'borrador'
           else 'sin traspaso' end
    from miembro m join perfil p on p.id = m.usuario_id
    where p.activo and (m.rol_tecnico = 'seleccionador' or 'convocar' = any(m.permisos)) and ve_seleccion(m.seleccion_id)
    order by m.seleccion_id, p.nombre;
end $$;

revoke execute on function _hechos_seleccion from public, anon, authenticated;
revoke execute on function hechos_traspaso, estado_traspasos from public, anon;
grant execute on function hechos_traspaso, estado_traspasos to authenticated;


-- =====================================================================
-- 37_centro_documental_v2.sql
-- =====================================================================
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


-- =====================================================================
-- 38_fuentes_federativas.sql
-- =====================================================================
-- RedSala · directorio de fuentes oficiales (RFEF y federaciones territoriales) (v0.38)
-- Probado en local (PGlite). NO ejecutado en Supabase real.
-- Cada fila nace de una COMPROBACIÓN real (2026-11-21): la lista y los nombres salen de la web de la RFEF; la web propia de cada federación se abrió
-- y su título de página confirma la identidad. Los enlaces por tipo son los que la propia web muestra; los que no se vieron no se rellenan.
-- Esto NO es una búsqueda en vivo ni un seguimiento de novedades (eso exige un servicio externo): es un directorio de enlaces con fecha de comprobación.
create table fuente_federativa (
  id text primary key check (id ~ '^[a-z]{3,8}$'),
  nombre_oficial text not null check (length(nombre_oficial) between 3 and 150),
  ambito text not null check (ambito in ('nacional','autonomico')),
  territorio text not null check (length(territorio) <= 80),
  url_oficial text not null check (url_oficial ~ '^https?://' and length(url_oficial) <= 300),
  titulo_pagina text check (length(titulo_pagina) <= 200),           -- lo que la propia página dice de sí misma
  rfef_pagina text check (rfef_pagina ~ '^https://'),
  enlaces jsonb not null default '{}'::jsonb check (jsonb_typeof(enlaces) = 'object' and length(enlaces::text) <= 6000),
  verificada_en date,
  metodo_verificacion text check (length(metodo_verificacion) <= 300),
  estado text not null default 'sin_comprobar' check (estado in ('verificada','sin_comprobar','no_disponible')),
  notas text check (length(notas) <= 600),
  actualizado_por uuid references perfil,
  actualizado_en timestamptz not null default now(),
  -- «verificada» exige fecha y método: no se marca verificada sin decir cuándo y cómo.
  check (estado <> 'verificada' or (verificada_en is not null and metodo_verificacion is not null))
);
create function fuente_federativa_reglas() returns trigger language plpgsql security definer set search_path = public as $$
declare k text; v jsonb;
begin
  for k, v in select * from jsonb_each(new.enlaces) loop
    if k !~ '^(futsal|normativa|circulares|competiciones|licencias|formacion|selecciones|disciplina)$' then raise exception 'tipo de enlace no válido: %', k; end if;
    if jsonb_typeof(v) <> 'object' or (v->>'url') !~ '^https?://' or length(coalesce(v->>'etiqueta', '')) not between 1 and 120 then raise exception 'enlace no válido en %', k; end if;
  end loop;
  new.actualizado_en := now(); new.actualizado_por := auth.uid();
  return new;
end $$;
create trigger fuente_federativa_reglas_t before insert or update on fuente_federativa for each row execute function fuente_federativa_reglas();
alter table fuente_federativa enable row level security;
create policy ff_ver on fuente_federativa for select using (activo());
create policy ff_cambio on fuente_federativa for update using (es_admin()) with check (es_admin());
revoke all on fuente_federativa from authenticated, anon;
grant select on fuente_federativa to authenticated;
grant update (url_oficial, titulo_pagina, enlaces, verificada_en, metodo_verificacion, estado, notas) on fuente_federativa to authenticated;

-- Los datos comprobados están en sql/semilla_fuentes_federativas.sql (catálogo de referencia, como las demás semillas: no forma parte de las migraciones para que una restauración no choque con ellos).

-- La auditoría se activa después de la carga inicial (que no es obra de ningún usuario)
create trigger aud_fuente_federativa after insert or update on fuente_federativa for each row execute function auditar();


-- =====================================================================
-- 39_organizacion_y_sugerencias.sql
-- =====================================================================
-- RedSala · configuración de la organización, preferencias personales y sugerencias por reglas (v0.39)
-- Probado en local (PGlite). NO ejecutado en Supabase real. UNA sola organización (decisión del usuario, 21-11-2026): no hay multi-organización.
-- Sin IA: las sugerencias son reglas fijas sobre datos que el usuario ya puede ver; no perfilan personas ni puntúan jugadores.

-- ============ 1. Configuración de la organización (una fila) ============
create table organizacion_config (
  id boolean primary key default true check (id),
  nombre text not null default 'RedSala' check (length(trim(nombre)) between 2 and 60),
  lema text check (length(lema) <= 100),
  color_principal text not null default '#C8102E' check (color_principal ~ '^#[0-9A-Fa-f]{6}$'),
  color_acento text not null default '#FFC400' check (color_acento ~ '^#[0-9A-Fa-f]{6}$'),
  modulos_ocultos text[] not null default '{}' check (cardinality(modulos_ocultos) <= 60),
  titulos jsonb not null default '{}'::jsonb check (jsonb_typeof(titulos) = 'object' and length(titulos::text) <= 4000),
  actualizado_por uuid references perfil,
  actualizado_en timestamptz not null default now()
);

-- Contraste del color principal con el texto blanco de la cabecera (WCAG): mínimo 4,5. Medible, no una opinión.
create function _contraste_blanco(p_hex text) returns numeric language sql immutable as $$
  with c as (select (('x' || substr(p_hex, 2, 2))::bit(8)::int / 255.0) r, (('x' || substr(p_hex, 4, 2))::bit(8)::int / 255.0) g, (('x' || substr(p_hex, 6, 2))::bit(8)::int / 255.0) b),
       l as (select 0.2126 * (case when r <= 0.03928 then r / 12.92 else power((r + 0.055) / 1.055, 2.4) end)
                  + 0.7152 * (case when g <= 0.03928 then g / 12.92 else power((g + 0.055) / 1.055, 2.4) end)
                  + 0.0722 * (case when b <= 0.03928 then b / 12.92 else power((b + 0.055) / 1.055, 2.4) end) as y from c)
  select round(1.05 / (y + 0.05), 2) from l $$;

-- Secciones sin las que no se puede administrar ni ver lo propio: no se pueden ocultar.
create function _modulos_protegidos() returns text[] language sql immutable as $$ select array['perfil','posib','organiza','hoy','resumen'] $$;

create function guardar_config_organizacion(p_nombre text, p_lema text, p_color_principal text, p_color_acento text, p_modulos_ocultos text[], p_titulos jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare m text; k text; v jsonb;
begin
  if not es_admin() then raise exception 'solo administración'; end if;
  if _contraste_blanco(p_color_principal) < 4.5 then
    raise exception 'el color principal tiene poco contraste con el texto blanco de la cabecera (%:1; mínimo 4,5:1). Elige uno más oscuro', _contraste_blanco(p_color_principal);
  end if;
  foreach m in array coalesce(p_modulos_ocultos, '{}') loop
    if m !~ '^[a-z0-9]{2,12}$' then raise exception 'identificador de sección no válido: %', m; end if;
    if m = any(_modulos_protegidos()) then raise exception 'la sección «%» no se puede ocultar', m; end if;
  end loop;
  for k, v in select * from jsonb_each(coalesce(p_titulos, '{}'::jsonb)) loop
    if k !~ '^[a-z0-9]{2,12}$' or jsonb_typeof(v) <> 'string' or length(trim(v #>> '{}')) not between 2 and 40 then raise exception 'título no válido para %', k; end if;
    if texto_sensible(v #>> '{}') then raise exception 'el título parece contener datos de salud o similares'; end if;
  end loop;
  insert into organizacion_config (id, nombre, lema, color_principal, color_acento, modulos_ocultos, titulos, actualizado_por, actualizado_en)
  values (true, trim(p_nombre), nullif(trim(p_lema), ''), upper(p_color_principal), upper(p_color_acento), coalesce(p_modulos_ocultos, '{}'), coalesce(p_titulos, '{}'::jsonb), auth.uid(), now())
  on conflict (id) do update set nombre = excluded.nombre, lema = excluded.lema, color_principal = excluded.color_principal, color_acento = excluded.color_acento,
    modulos_ocultos = excluded.modulos_ocultos, titulos = excluded.titulos, actualizado_por = excluded.actualizado_por, actualizado_en = excluded.actualizado_en;
end $$;

-- Lectura: la configuración vigente o los valores por defecto si nadie la ha guardado.
create function config_organizacion() returns table (nombre text, lema text, color_principal text, color_acento text, modulos_ocultos text[], titulos jsonb, personalizada boolean)
language sql stable security definer set search_path = public as $$
  select coalesce(c.nombre, 'RedSala'), c.lema, coalesce(c.color_principal, '#C8102E'), coalesce(c.color_acento, '#FFC400'), coalesce(c.modulos_ocultos, '{}'), coalesce(c.titulos, '{}'::jsonb), c.id is not null
  from (select 1) x left join organizacion_config c on true $$;

alter table organizacion_config enable row level security;
revoke all on organizacion_config from authenticated, anon;
create trigger aud_organizacion_config after insert or update on organizacion_config for each row execute function auditar();

-- ============ 2. Preferencias personales ============
create table preferencia_usuario (
  usuario_id uuid primary key default auth.uid() references perfil on delete cascade,
  inicio text check (inicio ~ '^[a-z0-9]{2,12}$'),
  favoritos text[] not null default '{}' check (cardinality(favoritos) <= 8),
  sugerencias_desactivadas text[] not null default '{}' check (cardinality(sugerencias_desactivadas) <= 20),
  actualizado_en timestamptz not null default now()
);
create function preferencia_usuario_reglas() returns trigger language plpgsql as $$
declare f text;
begin
  foreach f in array new.favoritos loop if f !~ '^[a-z0-9]{2,12}$' then raise exception 'favorito no válido: %', f; end if; end loop;
  foreach f in array new.sugerencias_desactivadas loop if f !~ '^[a-z_]{3,30}$' then raise exception 'tipo de sugerencia no válido: %', f; end if; end loop;
  new.actualizado_en := now();
  return new;
end $$;
create trigger preferencia_usuario_reglas_t before insert or update on preferencia_usuario for each row execute function preferencia_usuario_reglas();
alter table preferencia_usuario enable row level security;
create policy pu_ver on preferencia_usuario for select using (activo() and usuario_id = auth.uid());
create policy pu_alta on preferencia_usuario for insert with check (activo() and usuario_id = auth.uid());
create policy pu_cambio on preferencia_usuario for update using (activo() and usuario_id = auth.uid()) with check (activo() and usuario_id = auth.uid());
revoke all on preferencia_usuario from authenticated, anon;
grant select on preferencia_usuario to authenticated;
grant insert (inicio, favoritos, sugerencias_desactivadas) on preferencia_usuario to authenticated;
grant update (inicio, favoritos, sugerencias_desactivadas) on preferencia_usuario to authenticated;

create table sugerencia_estado (
  usuario_id uuid not null default auth.uid() references perfil on delete cascade,
  clave text not null check (clave ~ '^[a-z_]{3,30}:[a-z0-9]{0,12}$'),
  estado text not null check (estado in ('descartada','pospuesta')),
  hasta date,
  primary key (usuario_id, clave),
  check (estado = 'descartada' or hasta is not null)
);
alter table sugerencia_estado enable row level security;
create policy se_todo on sugerencia_estado for all using (activo() and usuario_id = auth.uid()) with check (activo() and usuario_id = auth.uid());
revoke all on sugerencia_estado from authenticated, anon;
grant select, delete on sugerencia_estado to authenticated;
grant insert (clave, estado, hasta) on sugerencia_estado to authenticated;
grant update (estado, hasta) on sugerencia_estado to authenticated;

-- ============ 3. Sugerencias por reglas ============
-- Se ejecuta con los permisos de quien pregunta (no es security definer): solo cuenta lo que ya puede ver. Devuelve recuentos, nunca nombres de jugadores.
-- p_dias es un SUPUESTO ajustable (por defecto 60 días sin observar); no es un criterio de la federación.
create function sugerencias_para(p_sel text, p_dias int default 60, p_incluir_ocultas boolean default false)
returns table (tipo text, clave text, titulo text, detalle text, ruta text, n int, oculta text)
language plpgsql stable set search_path = public as $$
declare yo uuid := auth.uid(); pref preferencia_usuario;
begin
  if not activo() then return; end if;
  select * into pref from preferencia_usuario where usuario_id = yo;
  return query
  with cand as (
    select 'conv_borrador'::text t, 'Convocatorias sin publicar'::text ti, (select count(*)::int from convocatoria where seleccion_id = p_sel and estado = 'borrador') nn,
           'lista(s) en borrador'::text de, 'conv'::text ru
    union all
    select 'sin_observar', 'Jugadores sin observar hace tiempo',
           (select count(*)::int from pertenencia pe where pe.seleccion_id = p_sel and pe.hasta is null
              and not exists (select 1 from observacion_jugador o where o.jugador_id = pe.jugador_id and o.fecha >= current_date - p_dias)),
           'jugador(es) de la plantilla sin observación en ' || p_dias || ' días (supuesto ajustable)', 'agenda'
      where ve_global() or en_seleccion(p_sel, 'convocar') or en_seleccion(p_sel, 'evaluar')
    union all
    select 'acuerdos_vencidos', 'Acuerdos del cuerpo técnico vencidos',
           (select count(*)::int from acuerdo_staff where seleccion_id = p_sel and estado in ('pendiente','en_curso') and vence < current_date), 'acuerdo(s) con la fecha pasada', 'acuerdos'
    union all
    select 'agenda_vencida', 'Observaciones programadas que ya pasaron',
           (select count(*)::int from agenda_observacion where seleccion_id = p_sel and estado = 'pendiente' and fecha < current_date), 'observación(es) pendiente(s) con fecha pasada', 'agenda'
    union all
    select 'docs_pendientes', 'Documentos tuyos pendientes de revisar',
           (select count(*)::int from documento where estado = 'pendiente' and subido_por = yo), 'documento(s) subido(s) y sin aprobar ni rechazar', 'docs'
    union all
    select 'docs_sin_vigencia', 'Documentos aprobados sin vigencia comprobada',
           (select count(*)::int from documento where estado = 'aprobado' and vigencia = 'sin_comprobar'), 'documento(s) con la vigencia «sin comprobar»', 'docs'
    union all
    select 'traspaso_pendiente', 'Traspaso de cargo sin entregar',
           case when en_seleccion(p_sel, 'convocar') and not exists (select 1 from traspaso t where t.autor_id = yo and t.seleccion_id = p_sel and t.estado = 'entregado') then 1 else 0 end,
           'traspaso por entregar (no has entregado ninguno en esta selección)', 'traspaso'
    union all
    select 'fuentes_antiguas', 'Fuentes oficiales sin comprobar hace tiempo',
           case when es_admin() then (select count(*)::int from fuente_federativa where verificada_en < current_date - 90) else 0 end, 'fuente(s) con la comprobación de hace más de 90 días', 'fuentes'
  )
  select c.t, c.t || ':' || p_sel, c.ti, c.nn::text || ' ' || c.de, c.ru, c.nn,
         case when c.t = any(coalesce(pref.sugerencias_desactivadas, '{}')) then 'desactivada'
              when se.estado = 'descartada' then 'descartada'
              when se.estado = 'pospuesta' and se.hasta > current_date then 'pospuesta' end
    from cand c left join sugerencia_estado se on se.usuario_id = yo and se.clave = c.t || ':' || p_sel
   where c.nn > 0
     and (p_incluir_ocultas or not (c.t = any(coalesce(pref.sugerencias_desactivadas, '{}')) or coalesce(se.estado = 'descartada', false) or coalesce(se.estado = 'pospuesta' and se.hasta > current_date, false)));   -- coalesce: sin fila de estado no hay NULL que excluya
end $$;

revoke execute on function _contraste_blanco, _modulos_protegidos from public, anon, authenticated;
revoke execute on function guardar_config_organizacion, config_organizacion, sugerencias_para from public, anon;
grant execute on function guardar_config_organizacion, config_organizacion, sugerencias_para to authenticated;


-- =====================================================================
-- 40_capa_ia.sql
-- =====================================================================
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


-- =====================================================================
-- 41_personalizacion_campos.sql
-- =====================================================================
-- RedSala · personalización: logotipo, tipografía y campos personalizados del jugador (v0.41)
-- Probado en local (PGlite). NO ejecutado en Supabase real. Una sola organización.

-- ============ 1. Logotipo y tipografía ============
-- El logotipo se guarda como imagen incrustada (PNG, JPEG o WebP, hasta ~150 KB). SVG no se admite: puede llevar scripts.
-- La tipografía es una de las pilas del sistema: no se descarga nada de terceros.
alter table organizacion_config
  add column logo text check (logo ~ '^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$' and length(logo) <= 200000),
  add column tipografia text not null default 'sistema' check (tipografia in ('sistema','serif','mono','redondeada'));

drop function guardar_config_organizacion(text, text, text, text, text[], jsonb);
create function guardar_config_organizacion(p_nombre text, p_lema text, p_color_principal text, p_color_acento text, p_modulos_ocultos text[], p_titulos jsonb, p_logo text default null, p_tipografia text default 'sistema')
returns void language plpgsql security definer set search_path = public as $$
declare m text; k text; v jsonb;
begin
  if not es_admin() then raise exception 'solo administración'; end if;
  if _contraste_blanco(p_color_principal) < 4.5 then
    raise exception 'el color principal tiene poco contraste con el texto blanco de la cabecera (%:1; mínimo 4,5:1). Elige uno más oscuro', _contraste_blanco(p_color_principal);
  end if;
  foreach m in array coalesce(p_modulos_ocultos, '{}') loop
    if m !~ '^[a-z0-9]{2,12}$' then raise exception 'identificador de sección no válido: %', m; end if;
    if m = any(_modulos_protegidos()) then raise exception 'la sección «%» no se puede ocultar', m; end if;
  end loop;
  for k, v in select * from jsonb_each(coalesce(p_titulos, '{}'::jsonb)) loop
    if k !~ '^[a-z0-9]{2,12}$' or jsonb_typeof(v) <> 'string' or length(trim(v #>> '{}')) not between 2 and 40 then raise exception 'título no válido para %', k; end if;
    if texto_sensible(v #>> '{}') then raise exception 'el título parece contener datos de salud o similares'; end if;
  end loop;
  if nullif(p_logo, '') is not null and p_logo !~ '^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$' then raise exception 'el logotipo debe ser una imagen PNG, JPEG o WebP'; end if;
  if length(coalesce(p_logo, '')) > 200000 then raise exception 'el logotipo pesa demasiado (máximo unos 150 KB)'; end if;
  insert into organizacion_config (id, nombre, lema, color_principal, color_acento, modulos_ocultos, titulos, logo, tipografia, actualizado_por, actualizado_en)
  values (true, trim(p_nombre), nullif(trim(p_lema), ''), upper(p_color_principal), upper(p_color_acento), coalesce(p_modulos_ocultos, '{}'), coalesce(p_titulos, '{}'::jsonb), nullif(p_logo, ''), p_tipografia, auth.uid(), now())
  on conflict (id) do update set nombre = excluded.nombre, lema = excluded.lema, color_principal = excluded.color_principal, color_acento = excluded.color_acento,
    modulos_ocultos = excluded.modulos_ocultos, titulos = excluded.titulos, logo = excluded.logo, tipografia = excluded.tipografia, actualizado_por = excluded.actualizado_por, actualizado_en = excluded.actualizado_en;
end $$;

drop function config_organizacion();
create function config_organizacion() returns table (nombre text, lema text, color_principal text, color_acento text, modulos_ocultos text[], titulos jsonb, personalizada boolean, logo text, tipografia text)
language sql stable security definer set search_path = public as $$
  select coalesce(c.nombre, 'RedSala'), c.lema, coalesce(c.color_principal, '#C8102E'), coalesce(c.color_acento, '#FFC400'), coalesce(c.modulos_ocultos, '{}'), coalesce(c.titulos, '{}'::jsonb), c.id is not null,
         c.logo, coalesce(c.tipografia, 'sistema')
  from (select 1) x left join organizacion_config c on true $$;

-- ============ 2. Campos personalizados del jugador ============
-- La organización añade sus propios datos al expediente (p. ej. un criterio de evaluación propio). Los define administración; los rellena quien puede editar al jugador.
-- Tipos fijos: no se puede romper el esquema. NUNCA datos de salud (se bloquean etiquetas, opciones y textos). Los valores se exportan al titular y se suprimen con él.
create table campo_personalizado (
  id uuid primary key default gen_random_uuid(),
  entidad text not null default 'jugador' check (entidad = 'jugador'),
  clave text not null unique check (clave ~ '^[a-z0-9_]{2,40}$'),
  etiqueta text not null check (length(trim(etiqueta)) between 2 and 60),
  tipo text not null check (tipo in ('texto','lista','fecha','numero','si_no')),
  opciones text[] not null default '{}',
  orden int not null default 0,
  activo boolean not null default true,
  creado_en timestamptz not null default now(),
  check ((tipo = 'lista' and cardinality(opciones) between 2 and 20) or (tipo <> 'lista' and cardinality(opciones) = 0))
);
create function campo_personalizado_reglas() returns trigger language plpgsql security definer set search_path = public as $$
declare o text;
begin
  if texto_sensible(new.etiqueta) then raise exception 'la etiqueta parece contener datos de salud o similares: RedSala no los almacena'; end if;
  foreach o in array new.opciones loop
    if length(trim(o)) not between 1 and 40 then raise exception 'cada opción debe tener entre 1 y 40 caracteres'; end if;
    if texto_sensible(o) then raise exception 'una opción parece contener datos de salud o similares'; end if;
  end loop;
  if tg_op = 'INSERT' and (select count(*) from campo_personalizado where activo) >= 30 then raise exception 'máximo 30 campos activos'; end if;
  return new;
end $$;
create trigger campo_personalizado_reglas_t before insert or update on campo_personalizado for each row execute function campo_personalizado_reglas();
alter table campo_personalizado enable row level security;
create policy cp_ver on campo_personalizado for select using (activo());
revoke all on campo_personalizado from authenticated, anon;
grant select on campo_personalizado to authenticated;
create trigger aud_campo_personalizado after insert or update on campo_personalizado for each row execute function auditar();

create function crear_campo_personalizado(p_etiqueta text, p_tipo text, p_opciones text[] default '{}') returns uuid language plpgsql security definer set search_path = public as $$
declare base text; k text; n int := 1; id uuid;
begin
  if not es_admin() then raise exception 'solo administración'; end if;
  base := left(regexp_replace(lower(translate(trim(p_etiqueta), 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[^a-z0-9]+', '_', 'g'), 36);
  base := trim(both '_' from base);
  if length(base) < 2 then raise exception 'la etiqueta no es válida'; end if;
  k := base;
  while exists (select 1 from campo_personalizado where clave = k) loop n := n + 1; k := base || '_' || n; end loop;
  insert into campo_personalizado (clave, etiqueta, tipo, opciones, orden)
  values (k, trim(p_etiqueta), p_tipo, coalesce(p_opciones, '{}'), (select coalesce(max(orden), 0) + 1 from campo_personalizado)) returning campo_personalizado.id into id;
  return id;
end $$;
-- Cambiar etiqueta, opciones (solo ampliar en uso real: aquí se permite reemplazar) o desactivar. El tipo no cambia nunca.
create function cambiar_campo_personalizado(p_id uuid, p_etiqueta text, p_opciones text[], p_activo boolean) returns void language plpgsql security definer set search_path = public as $$
begin
  if not es_admin() then raise exception 'solo administración'; end if;
  update campo_personalizado set etiqueta = coalesce(nullif(trim(p_etiqueta), ''), etiqueta), opciones = coalesce(p_opciones, opciones), activo = coalesce(p_activo, activo) where id = p_id;
end $$;

create table valor_campo_jugador (
  campo_id uuid not null references campo_personalizado,
  jugador_id uuid not null references jugador,
  valor text not null check (length(valor) between 1 and 200),
  actualizado_por uuid references perfil,
  actualizado_en timestamptz not null default now(),
  primary key (campo_id, jugador_id)
);
create index valor_campo_jugador_idx on valor_campo_jugador (jugador_id);
create function valor_campo_jugador_reglas() returns trigger language plpgsql security definer set search_path = public as $$
declare c campo_personalizado;
begin
  select * into c from campo_personalizado where id = new.campo_id;
  if not found or not c.activo then raise exception 'el campo no existe o está desactivado'; end if;
  new.valor := trim(new.valor);
  if c.tipo = 'numero' and new.valor !~ '^-?[0-9]+([.,][0-9]+)?$' then raise exception 'el valor de «%» debe ser un número', c.etiqueta; end if;
  if c.tipo = 'fecha' then begin perform new.valor::date; exception when others then raise exception 'el valor de «%» debe ser una fecha AAAA-MM-DD', c.etiqueta; end; end if;
  if c.tipo = 'si_no' and new.valor not in ('si','no') then raise exception 'el valor de «%» debe ser sí o no', c.etiqueta; end if;
  if c.tipo = 'lista' and not (new.valor = any(c.opciones)) then raise exception 'el valor de «%» debe ser una de las opciones', c.etiqueta; end if;
  if texto_sensible(new.valor) then raise exception 'el texto parece contener datos de salud o similares: RedSala no los almacena'; end if;
  new.actualizado_por := auth.uid(); new.actualizado_en := now();
  return new;
end $$;
create trigger valor_campo_jugador_reglas_t before insert or update on valor_campo_jugador for each row execute function valor_campo_jugador_reglas();
alter table valor_campo_jugador enable row level security;
create policy vc_ver on valor_campo_jugador for select using (puede_ver_jugador(jugador_id));
create policy vc_alta on valor_campo_jugador for insert with check (puede_editar_jugador(jugador_id));
create policy vc_cambio on valor_campo_jugador for update using (puede_editar_jugador(jugador_id)) with check (puede_editar_jugador(jugador_id));
create policy vc_baja on valor_campo_jugador for delete using (puede_editar_jugador(jugador_id));
revoke all on valor_campo_jugador from authenticated, anon;
grant select, delete on valor_campo_jugador to authenticated;
grant insert (campo_id, jugador_id, valor) on valor_campo_jugador to authenticated;
grant update (valor) on valor_campo_jugador to authenticated;

revoke execute on function campo_personalizado_reglas, valor_campo_jugador_reglas from public, anon;
revoke execute on function guardar_config_organizacion, config_organizacion, crear_campo_personalizado, cambiar_campo_personalizado from public, anon;
grant execute on function guardar_config_organizacion, config_organizacion, crear_campo_personalizado, cambiar_campo_personalizado to authenticated;

-- ============ 3. Derechos del titular: supresión y exportación incluyen los valores personalizados ============
create or replace function _aplicar_supresiones() returns int language plpgsql security definer set search_path = public as $$
declare n int := 0; s record;
begin
  perform set_config('redsala.supresion', '1', true);       -- permite borrar convocados de listas publicadas o cerradas (solo aquí)
  for s in select * from supresion order by en loop
    if s.tipo = 'jugador_seudonimizar' then
      update jugador set nombre = '[seudonimizado]', apellidos = '[seudonimizado]', nacimiento = date_trunc('year', nacimiento)::date,
             club_actual = null, localidad = null, perfil_juego = null, demarcacion_principal = null, demarcaciones_sec = null, pierna = null,
             anonimizado_en = coalesce(anonimizado_en, now())
        where id = s.jugador_id;
      update evaluacion set observacion = null, evidencia_url = null, aspectos_mejora = null, proximo_objetivo = null where jugador_id = s.jugador_id;
      delete from convocado_nota where jugador_id = s.jugador_id;
      update lista_jugador set club = '[suprimido]', club_matriz = null, club_nivel = null where jugador_id = s.jugador_id;
      update consentimiento set evidencia_ref = '[suprimida]' where jugador_id = s.jugador_id;          -- se conserva la constancia, no la referencia al original
      alter table scouting_jugador disable trigger scouting_marca_t;
      update scouting_jugador set perfil_jugador = null, potencial_observado = null, fortalezas = null, aspectos_mejora = null, recomendaciones = null, detectado_por = null where jugador_id = s.jugador_id;
      alter table scouting_jugador enable trigger scouting_marca_t;
      update observacion_jugador set nota = null, club_observado = null, contexto = '[suprimido]' where jugador_id = s.jugador_id;
      update seguimiento set nota = null where jugador_id = s.jugador_id;
      update informe_jugador set titulo = '[suprimido]', contexto = null, fuente = null, evidencias = null, observaciones = null, conclusiones = null where jugador_id = s.jugador_id;
      update informe set titulo = '[suprimido]', secciones = '[]'::jsonb where jugador_id = s.jugador_id;
      update feedback_jugador set fortaleza = null, mejora_1 = '[suprimido]', mejora_2 = null, mejora_3 = null where jugador_id = s.jugador_id;
      alter table portero_trabajo disable trigger portero_trabajo_reglas_t;
      update portero_trabajo set nota = null where jugador_id = s.jugador_id;
      alter table portero_trabajo enable trigger portero_trabajo_reglas_t;
      update clip_video set titulo = '[suprimido]', nota = null, jugador_id = null where jugador_id = s.jugador_id;
      update jugador_club_cambio set club_anterior = null, club_nuevo = null where jugador_id = s.jugador_id;      -- después del update de jugador, que genera una fila
      delete from agenda_observacion where jugador_id = s.jugador_id;
      delete from seguimiento_personal where jugador_id = s.jugador_id;
      delete from nota_privada where jugador_id = s.jugador_id;
      delete from valor_campo_jugador where jugador_id = s.jugador_id;
      update convocatoria_motivo set motivo = null, observaciones = '{}' where jugador_id = s.jugador_id;
      update traspaso_item set texto = '[suprimido]' where jugador_id = s.jugador_id;
    elsif s.tipo = 'jugador_borrar' then
      delete from lista_jugador where jugador_id = s.jugador_id;
      delete from nota_privada where jugador_id = s.jugador_id;
      delete from convocatoria_motivo where jugador_id = s.jugador_id;
      delete from traspaso_item where jugador_id = s.jugador_id;
      delete from valor_campo_jugador where jugador_id = s.jugador_id;
      delete from convocado where jugador_id = s.jugador_id;
      delete from convocatoria_cambio where jugador_id = s.jugador_id;
      delete from convocado_nota where jugador_id = s.jugador_id;
      delete from evaluacion where jugador_id = s.jugador_id;
      delete from consentimiento where jugador_id = s.jugador_id;
      delete from seguimiento_personal where jugador_id = s.jugador_id;
      delete from seguimiento where jugador_id = s.jugador_id;
      delete from observacion_jugador where jugador_id = s.jugador_id;
      delete from scouting_jugador where jugador_id = s.jugador_id;
      delete from informe_jugador where jugador_id = s.jugador_id;
      delete from informe where jugador_id = s.jugador_id;
      delete from feedback_jugador where jugador_id = s.jugador_id;
      delete from portero_trabajo where jugador_id = s.jugador_id;
      delete from clip_video where jugador_id = s.jugador_id;
      delete from agenda_observacion where jugador_id = s.jugador_id;
      delete from minutos_previstos where jugador_id = s.jugador_id;
      delete from partido_quinteto where s.jugador_id = any(jugadores);
      delete from partido_jugador where jugador_id = s.jugador_id;
      delete from dorsal_jugador where jugador_id = s.jugador_id;
      delete from jugador_club_cambio where jugador_id = s.jugador_id;
      delete from pertenencia where jugador_id = s.jugador_id;
      delete from jugador where id = s.jugador_id;
    else
      update evaluacion set observacion = null, evidencia_url = null, aspectos_mejora = null, proximo_objetivo = null where id = s.evaluacion_id;
    end if;
    n := n + 1;
  end loop;
  perform set_config('redsala.supresion', '', true);
  return n;
end $$;
revoke execute on function _aplicar_supresiones from public, anon, authenticated;

create or replace function exportar_jugador(jid uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare r jsonb;
begin
  if not es_admin() then raise exception 'solo administración'; end if;
  if not compromiso_ok() then raise exception 'compromiso del personal no aceptado'; end if;
  if not exists (select 1 from jugador where id = jid) then raise exception 'jugador inexistente'; end if;
  r := jsonb_build_object(
    'jugador',       (select to_jsonb(j) from jugador j where j.id = jid),
    'pertenencias',  coalesce((select jsonb_agg(to_jsonb(p)) from pertenencia p where p.jugador_id = jid), '[]'),
    'evaluaciones',  coalesce((select jsonb_agg(to_jsonb(e)) from evaluacion e where e.jugador_id = jid), '[]'),
    'convocatorias', coalesce((select jsonb_agg(to_jsonb(c)) from convocado c where c.jugador_id = jid), '[]'),
    'notas_convocatoria', coalesce((select jsonb_agg(to_jsonb(n)) from convocado_nota n where n.jugador_id = jid), '[]'),
    'consentimientos', coalesce((select jsonb_agg(to_jsonb(c)) from consentimiento c where c.jugador_id = jid), '[]'),
    'listas',        coalesce((select jsonb_agg(to_jsonb(l)) from lista_jugador l where l.jugador_id = jid), '[]'),
    'seguimiento',   coalesce((select jsonb_agg(to_jsonb(x)) from seguimiento x where x.jugador_id = jid), '[]'),
    'ficha_scouting', (select to_jsonb(x) from scouting_jugador x where x.jugador_id = jid),
    'observaciones', coalesce((select jsonb_agg(to_jsonb(x)) from observacion_jugador x where x.jugador_id = jid), '[]'),
    'informes_jugador', coalesce((select jsonb_agg(to_jsonb(x)) from informe_jugador x where x.jugador_id = jid), '[]'),
    'informes',      coalesce((select jsonb_agg(to_jsonb(x)) from informe x where x.jugador_id = jid), '[]'),
    'estadisticas',  coalesce((select jsonb_agg(to_jsonb(x)) from partido_jugador x where x.jugador_id = jid), '[]'),
    'quintetos',     coalesce((select jsonb_agg(jsonb_build_object('partido_id', q.partido_id, 'parte', q.parte, 'segundos', q.segundos, 'goles_favor', q.goles_favor, 'goles_contra', q.goles_contra)) from partido_quinteto q where jid = any(q.jugadores)), '[]'),
    'dorsales',      coalesce((select jsonb_agg(to_jsonb(x)) from dorsal_jugador x where x.jugador_id = jid), '[]'),
    'feedback',      coalesce((select jsonb_agg(to_jsonb(x)) from feedback_jugador x where x.jugador_id = jid), '[]'),
    'trabajo_portero', coalesce((select jsonb_agg(to_jsonb(x)) from portero_trabajo x where x.jugador_id = jid), '[]'),
    'clips',         coalesce((select jsonb_agg(to_jsonb(x)) from clip_video x where x.jugador_id = jid), '[]'),
    'agenda_observacion', coalesce((select jsonb_agg(to_jsonb(x)) from agenda_observacion x where x.jugador_id = jid), '[]'),
    'minutos_previstos', coalesce((select jsonb_agg(to_jsonb(x)) from minutos_previstos x where x.jugador_id = jid), '[]'),
    'decisiones_convocatoria', coalesce((select jsonb_agg(to_jsonb(x)) from convocatoria_motivo x where x.jugador_id = jid), '[]'),
    'notas_privadas', coalesce((select jsonb_agg(to_jsonb(x)) from nota_privada x where x.jugador_id = jid), '[]'),
    'campos_personalizados', coalesce((select jsonb_agg(jsonb_build_object('campo', c.etiqueta, 'valor', v.valor)) from valor_campo_jugador v join campo_personalizado c on c.id = v.campo_id where v.jugador_id = jid), '[]'),
    'notas_traspaso', coalesce((select jsonb_agg(to_jsonb(x)) from traspaso_item x where x.jugador_id = jid), '[]'),
    'cambios_club',  coalesce((select jsonb_agg(to_jsonb(x)) from jugador_club_cambio x where x.jugador_id = jid), '[]'));
  insert into auditoria (usuario_id, accion, tabla, registro, detalle) values (auth.uid(), 'EXPORTAR', 'jugador', jid::text, '{}');
  perform _log_acceso(jid, 'exportacion');
  return r;
end $$;

revoke execute on function exportar_jugador from public, anon;
grant execute on function exportar_jugador to authenticated;


-- =====================================================================
-- 42_clasificacion_parametros_panel.sql
-- =====================================================================
-- RedSala · clasificación con IA al subir, parámetros de procesos configurables y panel personal (v0.42)
-- Probado en local (PGlite). NO ejecutado en Supabase real.

-- ============ 1. IA: operación de clasificación (antes de que el documento exista) ============
-- La clasificación propone entidad, fecha, temporada, ámbito y tipo a partir del texto de un documento que AÚN no está en la biblioteca.
-- Solo se permite si la IA está activada (proveedor local) y respeta el límite diario. El texto no se guarda ni se registra.
alter table ia_operacion drop constraint ia_operacion_tipo_check;
alter table ia_operacion add constraint ia_operacion_tipo_check check (tipo in ('consulta','resumen','clasificacion'));
create function iniciar_clasificacion_ia() returns bigint language plpgsql security definer set search_path = public as $$
declare c ia_config; hoy int; op bigint;
begin
  if not activo() then raise exception 'sin acceso'; end if;
  select * into c from ia_config;
  if not found or not c.activa or c.proveedor = 'ninguno' then raise exception 'la IA no está activada'; end if;
  select count(*) into hoy from ia_operacion where usuario_id = auth.uid() and en >= date_trunc('day', now());
  if hoy >= c.limite_diario then raise exception 'se alcanzó el límite diario de operaciones de IA'; end if;
  insert into ia_operacion (proveedor, modelo, tipo, documentos, fragmentos) values (c.proveedor, c.modelo, 'clasificacion', '{}', 0) returning id into op;
  return op;
end $$;

-- ============ 2. Parámetros de procesos configurables por la organización ============
-- Son los umbrales que usan las sugerencias. Antes eran supuestos fijos del desarrollador.
alter table organizacion_config
  add column dias_sin_observar int not null default 60 check (dias_sin_observar between 7 and 365),
  add column dias_fuentes int not null default 90 check (dias_fuentes between 30 and 730);
create function guardar_parametros_procesos(p_dias_sin_observar int, p_dias_fuentes int) returns void language plpgsql security definer set search_path = public as $$
begin
  if not es_admin() then raise exception 'solo administración'; end if;
  insert into organizacion_config (id, dias_sin_observar, dias_fuentes, actualizado_por, actualizado_en) values (true, p_dias_sin_observar, p_dias_fuentes, auth.uid(), now())
  on conflict (id) do update set dias_sin_observar = excluded.dias_sin_observar, dias_fuentes = excluded.dias_fuentes, actualizado_por = excluded.actualizado_por, actualizado_en = excluded.actualizado_en;
end $$;
create function parametros_procesos() returns table (dias_sin_observar int, dias_fuentes int, personalizados boolean)
language sql stable security definer set search_path = public as $$
  select coalesce(c.dias_sin_observar, 60), coalesce(c.dias_fuentes, 90), c.id is not null from (select 1) x left join organizacion_config c on true where activo() $$;

-- Las sugerencias leen esos parámetros (p_dias nulo = el parámetro de la organización).
create or replace function sugerencias_para(p_sel text, p_dias int default 60, p_incluir_ocultas boolean default false)
returns table (tipo text, clave text, titulo text, detalle text, ruta text, n int, oculta text)
language plpgsql stable set search_path = public as $$
declare yo uuid := auth.uid(); pref preferencia_usuario; d_obs int; d_fuentes int;
begin
  if not activo() then return; end if;
  select * into pref from preferencia_usuario where usuario_id = yo;
  select p.dias_sin_observar, p.dias_fuentes into d_obs, d_fuentes from parametros_procesos() p;
  d_obs := coalesce(p_dias, d_obs, 60); d_fuentes := coalesce(d_fuentes, 90);   -- los días vienen de la organización salvo que se pasen expresamente
  return query
  with cand as (
    select 'conv_borrador'::text t, 'Convocatorias sin publicar'::text ti, (select count(*)::int from convocatoria where seleccion_id = p_sel and estado = 'borrador') nn,
           'lista(s) en borrador'::text de, 'conv'::text ru
    union all
    select 'sin_observar', 'Jugadores sin observar hace tiempo',
           (select count(*)::int from pertenencia pe where pe.seleccion_id = p_sel and pe.hasta is null
              and not exists (select 1 from observacion_jugador o where o.jugador_id = pe.jugador_id and o.fecha >= current_date - d_obs)),
           'jugador(es) de la plantilla sin observación en ' || d_obs || ' días (parámetro ajustable en Organización)', 'agenda'
      where ve_global() or en_seleccion(p_sel, 'convocar') or en_seleccion(p_sel, 'evaluar')
    union all
    select 'acuerdos_vencidos', 'Acuerdos del cuerpo técnico vencidos',
           (select count(*)::int from acuerdo_staff where seleccion_id = p_sel and estado in ('pendiente','en_curso') and vence < current_date), 'acuerdo(s) con la fecha pasada', 'acuerdos'
    union all
    select 'agenda_vencida', 'Observaciones programadas que ya pasaron',
           (select count(*)::int from agenda_observacion where seleccion_id = p_sel and estado = 'pendiente' and fecha < current_date), 'observación(es) pendiente(s) con fecha pasada', 'agenda'
    union all
    select 'docs_pendientes', 'Documentos tuyos pendientes de revisar',
           (select count(*)::int from documento where estado = 'pendiente' and subido_por = yo), 'documento(s) subido(s) y sin aprobar ni rechazar', 'docs'
    union all
    select 'docs_sin_vigencia', 'Documentos aprobados sin vigencia comprobada',
           (select count(*)::int from documento where estado = 'aprobado' and vigencia = 'sin_comprobar'), 'documento(s) con la vigencia «sin comprobar»', 'docs'
    union all
    select 'traspaso_pendiente', 'Traspaso de cargo sin entregar',
           case when en_seleccion(p_sel, 'convocar') and not exists (select 1 from traspaso t where t.autor_id = yo and t.seleccion_id = p_sel and t.estado = 'entregado') then 1 else 0 end,
           'traspaso por entregar (no has entregado ninguno en esta selección)', 'traspaso'
    union all
    select 'fuentes_antiguas', 'Fuentes oficiales sin comprobar hace tiempo',
           case when es_admin() then (select count(*)::int from fuente_federativa where verificada_en < current_date - d_fuentes) else 0 end, 'fuente(s) con la comprobación de hace más de ' || d_fuentes || ' días', 'fuentes'
  )
  select c.t, c.t || ':' || p_sel, c.ti, c.nn::text || ' ' || c.de, c.ru, c.nn,
         case when c.t = any(coalesce(pref.sugerencias_desactivadas, '{}')) then 'desactivada'
              when se.estado = 'descartada' then 'descartada'
              when se.estado = 'pospuesta' and se.hasta > current_date then 'pospuesta' end
    from cand c left join sugerencia_estado se on se.usuario_id = yo and se.clave = c.t || ':' || p_sel
   where c.nn > 0
     and (p_incluir_ocultas or not (c.t = any(coalesce(pref.sugerencias_desactivadas, '{}')) or coalesce(se.estado = 'descartada', false) or coalesce(se.estado = 'pospuesta' and se.hasta > current_date, false)));   -- coalesce: sin fila de estado no hay NULL que excluya
end $$;


-- ============ 3. Panel personal: tarjetas elegidas por cada usuario ============
alter table preferencia_usuario add column widgets text[] not null default '{}' check (widgets <@ array['sugerencias','favoritos']::text[] and cardinality(widgets) <= 2);
grant insert (widgets) on preferencia_usuario to authenticated;
grant update (widgets) on preferencia_usuario to authenticated;

revoke execute on function iniciar_clasificacion_ia, guardar_parametros_procesos, parametros_procesos from public, anon;
grant execute on function iniciar_clasificacion_ia, guardar_parametros_procesos, parametros_procesos to authenticated;


-- =====================================================================
-- 43_salud_autorizaciones_lesiones.sql
-- =====================================================================
-- RedSala · salud: autorizaciones firmadas, lesiones y disponibilidad (v0.43). Diseño: docs/10_Fase2_estudio_Gemini_Supabase_lesiones.md
-- Probado en local (PGlite). NO ejecutado en Supabase real.
-- Decisión del usuario (11-12-2026): SE ALMACENAN lesiones, con autorización firmada obligatoria. Revoca la regla de «sin salud» (02-11).
-- Regla de oro: sin autorización vigente (firmada, no revocada, con esa finalidad) NO se puede dar de alta ni leer nada de salud.
-- Los datos de salud NUNCA se leen con SELECT: las tablas no tienen permisos ni políticas; solo las funciones de abajo, y cada lectura se registra.
-- texto_sensible() sigue bloqueando salud en el resto del sistema; solo estas tablas admiten campos clínicos.

-- ============ 1. Roles sanitarios ============
alter table miembro drop constraint rol_tecnico_valido;
alter table miembro add constraint rol_tecnico_valido check (rol_tecnico in ('seleccionador','ayudante','preparador_fisico','analista','colaborador','fisioterapeuta','medico'));
alter table acceso drop constraint acceso_ambito_check;
alter table acceso add constraint acceso_ambito_check check (ambito in ('ficha','evaluaciones','exportacion','consulta_registro','listado','estadisticas','informes','salud'));

-- Personal sanitario con pertenencia vigente del jugador a su selección (la coordinación y administración NO leen salud).
create function _es_sanitario_de(jid uuid) returns boolean language sql stable security definer set search_path = public as $$
  select activo() and exists (select 1 from pertenencia p join miembro m on m.seleccion_id = p.seleccion_id
    where p.jugador_id = jid and p.hasta is null and m.usuario_id = auth.uid() and m.rol_tecnico in ('fisioterapeuta','medico')) $$;

-- ============ 2. Autorizaciones firmadas ============
create table autorizacion_salud (
  id uuid primary key default gen_random_uuid(),
  jugador_id uuid not null references jugador,
  firmante text not null check (length(trim(firmante)) between 3 and 120),
  relacion text not null check (relacion in ('jugador_mayor','madre_padre_tutor')),
  permite_lesiones boolean not null default true,
  permite_disponibilidad boolean not null default false,   -- el cuerpo técnico ve solo disponible / limitado / no disponible
  permite_ia_externa boolean not null default false,       -- datos seudonimizados hacia un proveedor externo (Gemini)
  documento_id uuid references documento,                  -- PDF firmado en el centro documental (confidencial)
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  firmada_el date not null,
  vigente_hasta date,
  revocada_en timestamptz,
  registrado_por uuid not null default auth.uid() references perfil,
  registrado_en timestamptz not null default now(),
  check (vigente_hasta is null or vigente_hasta >= firmada_el)
);
create index autorizacion_salud_jugador on autorizacion_salud (jugador_id);

create function _autorizacion_vigente(jid uuid, fin text) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from autorizacion_salud a
    where a.jugador_id = jid and a.revocada_en is null and a.firmada_el <= current_date and (a.vigente_hasta is null or a.vigente_hasta >= current_date)
      and a.permite_lesiones
      and case fin when 'lesiones' then true when 'disponibilidad' then a.permite_disponibilidad when 'ia_externa' then a.permite_ia_externa else false end) $$;

-- ============ 3. Catálogo anatómico (la fuente de verdad de las zonas del cuerpo SVG) ============
create table zona_anatomica (
  id text primary key, region text not null, nombre text not null,
  lado text not null check (lado in ('izq','der','central')), vistas text[] not null
);
insert into zona_anatomica (id, region, nombre, lado, vistas)
select r.region || '_' || l.lado, r.region, r.nombre || case l.lado when 'izq' then ' (izquierda)' when 'der' then ' (derecha)' else '' end, l.lado, r.vistas
  from (values
    ('hombro','Hombro',true,'{frontal,posterior}'::text[]), ('brazo','Brazo',true,'{frontal,posterior}'), ('codo','Codo',true,'{frontal,posterior}'),
    ('antebrazo','Antebrazo',true,'{frontal,posterior}'), ('muneca_mano','Muñeca y mano',true,'{frontal,posterior}'), ('cadera','Cadera',true,'{frontal,posterior}'),
    ('muslo_ant','Muslo anterior',true,'{frontal}'), ('muslo_post','Muslo posterior',true,'{posterior}'), ('rodilla','Rodilla',true,'{frontal,posterior}'),
    ('pierna_ant','Pierna anterior',true,'{frontal}'), ('gemelo','Gemelos y sóleo',true,'{posterior}'), ('tobillo','Tobillo',true,'{frontal,posterior}'), ('pie','Pie',true,'{frontal,posterior}'),
    ('cabeza_cuello','Cabeza y cuello',false,'{frontal,posterior}'), ('torax','Región torácica',false,'{frontal}'), ('lumbar','Región lumbar',false,'{posterior}'), ('pelvis','Pelvis',false,'{frontal}')
  ) r(region, nombre, par, vistas)
  join (values ('izq', true), ('der', true), ('central', false)) l(lado, par) on l.par = r.par;
alter table zona_anatomica enable row level security;
create policy za_ver on zona_anatomica for select using (activo());
revoke all on zona_anatomica from authenticated, anon;
grant select on zona_anatomica to authenticated;

-- ============ 4. Lesiones y seguimiento (solo por funciones) ============
create table lesion (
  id uuid primary key default gen_random_uuid(),
  jugador_id uuid not null references jugador,
  zona_id text not null references zona_anatomica,
  fecha date not null,
  tipo text not null check (tipo in ('muscular','articular_ligamentosa','osea','contusion','sobrecarga','otra')),
  estado text not null default 'activa' check (estado in ('activa','seguimiento','recuperacion','reincorporacion','alta')),
  restriccion text not null default 'ninguna' check (restriccion in ('ninguna','parcial','sin_entrenar','baja_competicion')),
  nota text check (length(nota) <= 300),
  profesional_id uuid not null default auth.uid() references perfil,
  creado_en timestamptz not null default now(), actualizado_en timestamptz not null default now()
);
create index lesion_jugador on lesion (jugador_id, fecha desc);
create table lesion_seguimiento (            -- append-only: no hay función que modifique ni borre
  id bigserial primary key,
  lesion_id uuid not null references lesion, fecha date not null default current_date,
  estado text not null check (estado in ('activa','seguimiento','recuperacion','reincorporacion','alta')),
  restriccion text not null check (restriccion in ('ninguna','parcial','sin_entrenar','baja_competicion')),
  nota text check (length(nota) <= 300),
  profesional_id uuid not null default auth.uid() references perfil, en timestamptz not null default now()
);
alter table autorizacion_salud enable row level security;
alter table lesion enable row level security;
alter table lesion_seguimiento enable row level security;
revoke all on autorizacion_salud, lesion, lesion_seguimiento from authenticated, anon;   -- sin políticas ni permisos: solo las funciones

-- ============ 5. Funciones ============
-- Registrar una autorización (sanitario del jugador o administración, que solo gestiona el papel). Documento firmado: huella SHA-256 obligatoria.
create function registrar_autorizacion_salud(p_jugador uuid, p_firmante text, p_relacion text, p_lesiones boolean, p_disponibilidad boolean, p_ia_externa boolean,
  p_sha256 text, p_firmada date, p_hasta date default null, p_documento uuid default null) returns uuid language plpgsql security definer set search_path = public as $$
declare nid uuid;
begin
  if not (_es_sanitario_de(p_jugador) or es_admin()) then raise exception 'sin permiso'; end if;
  if not coalesce(p_lesiones, false) then raise exception 'la autorización debe incluir el registro de lesiones'; end if;
  insert into autorizacion_salud (jugador_id, firmante, relacion, permite_lesiones, permite_disponibilidad, permite_ia_externa, documento_id, sha256, firmada_el, vigente_hasta)
  values (p_jugador, p_firmante, p_relacion, true, coalesce(p_disponibilidad, false), coalesce(p_ia_externa, false), p_documento, p_sha256, p_firmada, p_hasta) returning id into nid;
  perform _log_acceso(p_jugador, 'salud');
  return nid;
end $$;

create function revocar_autorizacion_salud(p_jugador uuid) returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not (_es_sanitario_de(p_jugador) or es_admin()) then raise exception 'sin permiso'; end if;
  update autorizacion_salud set revocada_en = now() where jugador_id = p_jugador and revocada_en is null;
  get diagnostics n = row_count;
  perform _log_acceso(p_jugador, 'salud');
  return n;
end $$;

create function leer_autorizaciones_salud(p_jugador uuid) returns table (id uuid, firmante text, relacion text, permite_disponibilidad boolean, permite_ia_externa boolean, sha256 text, firmada_el date, vigente_hasta date, revocada_en timestamptz, vigente boolean)
language plpgsql security definer set search_path = public as $$
begin
  if not (_es_sanitario_de(p_jugador) or es_admin()) then raise exception 'sin permiso'; end if;
  perform _log_acceso(p_jugador, 'salud');
  return query select a.id, a.firmante, a.relacion, a.permite_disponibilidad, a.permite_ia_externa, a.sha256, a.firmada_el, a.vigente_hasta, a.revocada_en,
      (a.revocada_en is null and a.firmada_el <= current_date and (a.vigente_hasta is null or a.vigente_hasta >= current_date))
    from autorizacion_salud a where a.jugador_id = p_jugador order by a.firmada_el desc, a.registrado_en desc;
end $$;

create function registrar_lesion(p_jugador uuid, p_zona text, p_fecha date, p_tipo text, p_restriccion text default 'ninguna', p_nota text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare nid uuid;
begin
  if not _es_sanitario_de(p_jugador) then raise exception 'sin permiso'; end if;
  if not _autorizacion_vigente(p_jugador, 'lesiones') then raise exception 'no hay autorización firmada vigente para registrar lesiones de este jugador'; end if;
  insert into lesion (jugador_id, zona_id, fecha, tipo, restriccion, nota) values (p_jugador, p_zona, p_fecha, p_tipo, p_restriccion, nullif(trim(p_nota), '')) returning id into nid;
  insert into lesion_seguimiento (lesion_id, fecha, estado, restriccion, nota) values (nid, p_fecha, 'activa', p_restriccion, nullif(trim(p_nota), ''));
  perform _log_acceso(p_jugador, 'salud');
  return nid;
end $$;

create function seguimiento_lesion(p_lesion uuid, p_estado text, p_restriccion text, p_nota text default null) returns void
language plpgsql security definer set search_path = public as $$
declare l lesion; r text;
begin
  select * into l from lesion where id = p_lesion;
  if not found or not _es_sanitario_de(l.jugador_id) then raise exception 'sin permiso'; end if;
  if not _autorizacion_vigente(l.jugador_id, 'lesiones') then raise exception 'no hay autorización firmada vigente para este jugador'; end if;
  r := case when p_estado = 'alta' then 'ninguna' else p_restriccion end;
  insert into lesion_seguimiento (lesion_id, estado, restriccion, nota) values (p_lesion, p_estado, r, nullif(trim(p_nota), ''));
  update lesion set estado = p_estado, restriccion = r, actualizado_en = now() where id = p_lesion;
  perform _log_acceso(l.jugador_id, 'salud');
end $$;

create function leer_lesiones(p_jugador uuid) returns table (id uuid, zona_id text, zona text, lado text, fecha date, tipo text, estado text, restriccion text, nota text, seguimientos int, actualizado_en timestamptz)
language plpgsql security definer set search_path = public as $$
begin
  if not _es_sanitario_de(p_jugador) then raise exception 'sin permiso'; end if;
  if not _autorizacion_vigente(p_jugador, 'lesiones') then raise exception 'no hay autorización firmada vigente: los datos de salud de este jugador están bloqueados'; end if;
  perform _log_acceso(p_jugador, 'salud');
  return query select l.id, l.zona_id, z.nombre, z.lado, l.fecha, l.tipo, l.estado, l.restriccion, l.nota,
      (select count(*)::int from lesion_seguimiento s where s.lesion_id = l.id), l.actualizado_en
    from lesion l join zona_anatomica z on z.id = l.zona_id where l.jugador_id = p_jugador order by l.fecha desc, l.creado_en desc;
end $$;

create function leer_seguimiento_lesion(p_lesion uuid) returns table (fecha date, estado text, restriccion text, nota text, en timestamptz)
language plpgsql security definer set search_path = public as $$
declare jid uuid;
begin
  select jugador_id into jid from lesion where id = p_lesion;
  if jid is null or not _es_sanitario_de(jid) then raise exception 'sin permiso'; end if;
  if not _autorizacion_vigente(jid, 'lesiones') then raise exception 'no hay autorización firmada vigente: los datos de salud de este jugador están bloqueados'; end if;
  perform _log_acceso(jid, 'salud');
  return query select s.fecha, s.estado, s.restriccion, s.nota, s.en from lesion_seguimiento s where s.lesion_id = p_lesion order by s.id;
end $$;

-- Lo único que ve el cuerpo técnico: disponible / limitado / no_disponible. Sin autorización de disponibilidad: 'sin_datos' (no revela si hay lesión).
create function disponibilidad_jugador(p_jugador uuid) returns text language plpgsql security definer set search_path = public as $$
declare peor int;
begin
  if not puede_ver_jugador(p_jugador) then raise exception 'sin permiso'; end if;
  if not _autorizacion_vigente(p_jugador, 'disponibilidad') then return 'sin_datos'; end if;
  perform _log_acceso(p_jugador, 'salud');
  select coalesce(max(case restriccion when 'ninguna' then 0 when 'parcial' then 1 else 2 end), 0) into peor from lesion where jugador_id = p_jugador and estado <> 'alta';
  return case peor when 0 then 'disponible' when 1 then 'limitado' else 'no_disponible' end;
end $$;

-- ============ 6. IA: Gemini mediante proxy (la clave nunca está en la base ni en el navegador) ============
alter table ia_config drop constraint ia_config_proveedor_check;
alter table ia_config add constraint ia_config_proveedor_check check (proveedor in ('ninguno','ollama','gemini'));
alter table ia_config add column url_proxy text check (url_proxy ~ '^(https://[^ ]+|http://(localhost|127\.0\.0\.1)(:[0-9]{2,5})?(/[^ ]*)?)$');   -- https, o el proxy de desarrollo en el propio equipo
alter table ia_operacion drop constraint ia_operacion_tipo_check;
alter table ia_operacion add constraint ia_operacion_tipo_check check (tipo in ('consulta','resumen','clasificacion','salud'));

create function guardar_config_ia_gemini(p_activa boolean, p_modelo text, p_url_proxy text, p_limite int) returns void language plpgsql security definer set search_path = public as $$
begin
  if not es_admin() then raise exception 'solo administración'; end if;
  if p_activa and (nullif(trim(p_modelo), '') is null or nullif(trim(p_url_proxy), '') is null) then raise exception 'para activar Gemini hay que indicar modelo y URL del proxy'; end if;
  insert into ia_config (id, activa, proveedor, modelo, url_local, url_proxy, limite_diario, actualizado_por, actualizado_en)
  values (true, p_activa, 'gemini', nullif(trim(p_modelo), ''), null, nullif(trim(p_url_proxy), ''), p_limite, auth.uid(), now())
  on conflict (id) do update set activa = excluded.activa, proveedor = 'gemini', modelo = excluded.modelo, url_local = null, url_proxy = excluded.url_proxy,
    limite_diario = excluded.limite_diario, actualizado_por = excluded.actualizado_por, actualizado_en = excluded.actualizado_en;
end $$;

drop function config_ia();
create function config_ia() returns table (activa boolean, proveedor text, modelo text, url_local text, limite_diario int, url_proxy text)
language sql stable security definer set search_path = public as $$
  select coalesce(c.activa, false), coalesce(c.proveedor, 'ninguno'), c.modelo, c.url_local, coalesce(c.limite_diario, 100), c.url_proxy
  from (select 1) x left join ia_config c on true where activo() $$;

-- Único camino de datos de salud hacia un modelo: seudonimizado (sin nombre, sin fecha exacta, sin notas libres).
-- Con proveedor externo (gemini) exige la casilla «ia_externa» de la autorización; con proveedor local basta la de lesiones.
create function contexto_ia_salud(p_jugador uuid) returns table (op_id bigint, orden int, sujeto text, zona text, lado text, mes text, tipo text, estado text, restriccion text)
language plpgsql security definer set search_path = public as $$
declare c ia_config; hoy int; op bigint; n int;
begin
  if not _es_sanitario_de(p_jugador) then raise exception 'sin permiso'; end if;
  select * into c from ia_config;
  if not found or not c.activa or c.proveedor = 'ninguno' then raise exception 'la IA no está activada'; end if;
  if c.proveedor = 'gemini' and not _autorizacion_vigente(p_jugador, 'ia_externa') then raise exception 'la autorización firmada de este jugador no permite enviar sus datos a un proveedor externo'; end if;
  if not _autorizacion_vigente(p_jugador, 'lesiones') then raise exception 'no hay autorización firmada vigente para este jugador'; end if;
  select count(*) into hoy from ia_operacion where usuario_id = auth.uid() and en >= date_trunc('day', now());
  if hoy >= c.limite_diario then raise exception 'se alcanzó el límite diario de operaciones de IA'; end if;
  select count(*) into n from lesion where jugador_id = p_jugador;
  insert into ia_operacion (proveedor, modelo, tipo, documentos, fragmentos) values (c.proveedor, c.modelo, 'salud', '{}', n) returning id into op;
  perform _log_acceso(p_jugador, 'salud');
  return query select op, (row_number() over (order by l.fecha desc))::int, 'jugador A', z.nombre, z.lado, to_char(l.fecha, 'YYYY-MM'), l.tipo, l.estado, l.restriccion
    from lesion l join zona_anatomica z on z.id = l.zona_id where l.jugador_id = p_jugador order by l.fecha desc limit 30;
end $$;

revoke execute on function registrar_autorizacion_salud, revocar_autorizacion_salud, leer_autorizaciones_salud, registrar_lesion, seguimiento_lesion, leer_lesiones,
  leer_seguimiento_lesion, disponibilidad_jugador, guardar_config_ia_gemini, config_ia, contexto_ia_salud from public, anon;
grant execute on function registrar_autorizacion_salud, revocar_autorizacion_salud, leer_autorizaciones_salud, registrar_lesion, seguimiento_lesion, leer_lesiones,
  leer_seguimiento_lesion, disponibilidad_jugador, guardar_config_ia_gemini, config_ia, contexto_ia_salud to authenticated;

-- ============ 7. Derechos del titular: supresión y exportación incluyen la salud ============
-- Se parchean las definiciones vigentes (migración 41) en vez de copiarlas; si cambia el texto ancla, la migración falla en voz alta.
do $$
declare d text; nuevo text;
begin
  d := pg_get_functiondef('_aplicar_supresiones'::regproc);
  -- seudonimizar: se borra la salud y se vacía el nombre del firmante (la constancia de la firma y su huella se conservan)
  nuevo := replace(d, E'      delete from valor_campo_jugador where jugador_id = s.jugador_id;\n      update convocatoria_motivo',
    E'      delete from valor_campo_jugador where jugador_id = s.jugador_id;\n      delete from lesion_seguimiento where lesion_id in (select id from lesion where jugador_id = s.jugador_id);\n      delete from lesion where jugador_id = s.jugador_id;\n      update autorizacion_salud set firmante = ''[suprimido]'' where jugador_id = s.jugador_id;\n      update convocatoria_motivo');
  if nuevo = d then raise exception 'migración 43: no se encontró el punto de inserción de la seudonimización'; end if;
  d := nuevo;
  nuevo := replace(d, E'      delete from pertenencia where jugador_id = s.jugador_id;',
    E'      delete from lesion_seguimiento where lesion_id in (select id from lesion where jugador_id = s.jugador_id);\n      delete from lesion where jugador_id = s.jugador_id;\n      delete from autorizacion_salud where jugador_id = s.jugador_id;\n      delete from pertenencia where jugador_id = s.jugador_id;');
  if nuevo = d then raise exception 'migración 43: no se encontró el punto de inserción del borrado'; end if;
  execute nuevo;
  revoke execute on function _aplicar_supresiones from public, anon, authenticated;

  d := pg_get_functiondef('exportar_jugador'::regproc);
  nuevo := replace(d, E'from jugador_club_cambio x where x.jugador_id = jid), ''[]''));',
    E'from jugador_club_cambio x where x.jugador_id = jid), ''[]''),\n    ''autorizaciones_salud'', coalesce((select jsonb_agg(to_jsonb(x)) from autorizacion_salud x where x.jugador_id = jid), ''[]''),\n    ''lesiones'', coalesce((select jsonb_agg(to_jsonb(l) || jsonb_build_object(''seguimiento'', coalesce((select jsonb_agg(to_jsonb(s)) from lesion_seguimiento s where s.lesion_id = l.id), ''[]''))) from lesion l where l.jugador_id = jid), ''[]''));');
  if nuevo = d then raise exception 'migración 43: no se encontró el punto de inserción de la exportación'; end if;
  execute nuevo;
  revoke execute on function exportar_jugador from public, anon;
  grant execute on function exportar_jugador to authenticated;
end $$;


-- =====================================================================
-- 44_microciclos_rpe.sql
-- =====================================================================
-- RedSala · microciclos flexibles y RPE / carga interna (v0.44). Diseño: docs/10 §6 y §10.
-- Probado en local (PGlite). NO ejecutado en Supabase real.
-- Reutiliza `sesion` (no hay un segundo modelo de sesiones). RPE = esfuerzo percibido (1–10); carga interna = RPE × minutos.
-- El RPE de cada jugador NO se lee con SELECT: solo por funciones, con registro de lectura. Los umbrales del semáforo los fija el cuerpo técnico: NO hay valores por defecto.

-- ============ 1. Microciclos ============
create table microciclo (
  id uuid primary key default gen_random_uuid(),
  seleccion_id text not null references seleccion,
  temporada_id text references temporada,
  nombre text not null check (length(trim(nombre)) between 3 and 80),
  desde date not null, hasta date not null,
  objetivo text check (length(objetivo) <= 300),
  plantilla boolean not null default false,
  evento_id uuid references evento,                          -- competición o concentración a la que se asocia
  creado_por uuid not null default auth.uid() references perfil, creado_en timestamptz not null default now(),
  check (hasta >= desde and hasta - desde <= 20)
);
create index microciclo_sel on microciclo (seleccion_id, desde);
-- Cada día se configura de forma independiente: 0, 1 o 2 sesiones (franjas), partido, recuperación, viaje, libre o concentración.
create table microciclo_dia (
  microciclo_id uuid not null references microciclo on delete cascade, fecha date not null,
  tipo text not null check (tipo in ('entrenamiento','partido','recuperacion','viaje','libre','concentracion')),
  nota text check (length(nota) <= 200),
  primary key (microciclo_id, fecha)
);
create trigger mc_sin_salud before insert or update on microciclo for each row execute function tg_texto_sin_salud();
create trigger mcd_sin_salud before insert or update on microciclo_dia for each row execute function tg_texto_sin_salud();

alter table sesion add column fecha date, add column franja text check (franja in ('manana','tarde','unica')),
  add column microciclo_id uuid references microciclo on delete set null, add column rpe_previsto int check (rpe_previsto between 1 and 10);
create unique index sesion_microciclo_franja on sesion (microciclo_id, fecha, franja) where microciclo_id is not null;
create function sesion_en_microciclo() returns trigger language plpgsql as $$
declare m microciclo;
begin
  if new.microciclo_id is null then return new; end if;
  select * into m from microciclo where id = new.microciclo_id;
  if not found or m.seleccion_id <> new.seleccion_id then raise exception 'el microciclo es de otra selección'; end if;
  if new.fecha is null or new.fecha not between m.desde and m.hasta then raise exception 'la fecha de la sesión debe estar dentro del microciclo'; end if;
  return new;
end $$;
create trigger sesion_microciclo_t before insert or update of microciclo_id, fecha, seleccion_id on sesion for each row execute function sesion_en_microciclo();

alter table microciclo enable row level security; alter table microciclo_dia enable row level security;
create policy mc_ver on microciclo for select using (activo() and ve_seleccion(seleccion_id));
create policy mc_edit on microciclo for all using (acceso_datos_menores() and en_seleccion(seleccion_id, 'sesiones:editar'))
  with check (acceso_datos_menores() and en_seleccion(seleccion_id, 'sesiones:editar') and creado_por = auth.uid());
create policy mcd_ver on microciclo_dia for select using (exists (select 1 from microciclo m where m.id = microciclo_id));
create policy mcd_edit on microciclo_dia for all
  using (exists (select 1 from microciclo m where m.id = microciclo_id and acceso_datos_menores() and en_seleccion(m.seleccion_id, 'sesiones:editar')))
  with check (exists (select 1 from microciclo m where m.id = microciclo_id and acceso_datos_menores() and en_seleccion(m.seleccion_id, 'sesiones:editar')
                        and fecha between m.desde and m.hasta));
revoke all on microciclo, microciclo_dia from anon;

-- Duplicar (o guardar como plantilla): copia los días y sus tipos desplazados a la nueva fecha de inicio. Las sesiones no se copian: se programan sobre los días.
create function duplicar_microciclo(p_id uuid, p_desde date, p_nombre text, p_plantilla boolean default false) returns uuid
language plpgsql security definer set search_path = public as $$
declare m microciclo; nid uuid;
begin
  select * into m from microciclo where id = p_id;
  if not found or not acceso_datos_menores() or not en_seleccion(m.seleccion_id, 'sesiones:editar') then raise exception 'sin permiso'; end if;
  insert into microciclo (seleccion_id, temporada_id, nombre, desde, hasta, objetivo, plantilla) values
    (m.seleccion_id, m.temporada_id, p_nombre, p_desde, p_desde + (m.hasta - m.desde), m.objetivo, coalesce(p_plantilla, false)) returning id into nid;
  insert into microciclo_dia (microciclo_id, fecha, tipo, nota) select nid, d.fecha + (p_desde - m.desde), d.tipo, d.nota from microciclo_dia d where d.microciclo_id = p_id;
  return nid;
end $$;

-- ============ 2. RPE y carga interna ============
create function _puede_rpe(sel text) returns boolean language sql stable security definer set search_path = public as $$
  select acceso_datos_menores() and exists (select 1 from miembro m join perfil p on p.id = m.usuario_id
    where m.usuario_id = auth.uid() and m.seleccion_id = sel and p.activo and m.rol_tecnico in ('seleccionador','ayudante','preparador_fisico')) $$;

create table rpe_config (                                    -- sin valores por defecto: sin configuración no hay semáforo, solo valores
  seleccion_id text primary key references seleccion,
  rpe_alto int check (rpe_alto between 1 and 10), rpe_bajo int check (rpe_bajo between 1 and 10),
  carga_alta int check (carga_alta > 0), carga_baja int check (carga_baja >= 0),
  actualizado_por uuid references perfil default auth.uid(), actualizado_en timestamptz not null default now(),
  check (rpe_bajo is null or rpe_alto is null or rpe_bajo < rpe_alto), check (carga_baja is null or carga_alta is null or carga_baja < carga_alta)
);
create table rpe_registro (
  sesion_id uuid not null references sesion on delete cascade, jugador_id uuid not null references jugador,
  rpe int not null check (rpe between 1 and 10), minutos int not null check (minutos between 1 and 300),
  carga int generated always as (rpe * minutos) stored,
  registrado_por uuid not null default auth.uid() references perfil, en timestamptz not null default now(),
  primary key (sesion_id, jugador_id)
);
alter table rpe_config enable row level security; alter table rpe_registro enable row level security;
revoke all on rpe_config, rpe_registro from authenticated, anon;                 -- solo por funciones

create function guardar_umbrales_rpe(p_sel text, p_rpe_alto int, p_rpe_bajo int, p_carga_alta int, p_carga_baja int) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not _puede_rpe(p_sel) then raise exception 'sin permiso'; end if;
  insert into rpe_config (seleccion_id, rpe_alto, rpe_bajo, carga_alta, carga_baja) values (p_sel, p_rpe_alto, p_rpe_bajo, p_carga_alta, p_carga_baja)
  on conflict (seleccion_id) do update set rpe_alto = excluded.rpe_alto, rpe_bajo = excluded.rpe_bajo, carga_alta = excluded.carga_alta, carga_baja = excluded.carga_baja,
    actualizado_por = auth.uid(), actualizado_en = now();
end $$;
create function umbrales_rpe(p_sel text) returns table (rpe_alto int, rpe_bajo int, carga_alta int, carga_baja int) language sql stable security definer set search_path = public as $$
  select c.rpe_alto, c.rpe_bajo, c.carga_alta, c.carga_baja from rpe_config c where c.seleccion_id = p_sel and ve_seleccion(p_sel) and activo() $$;

create function registrar_rpe(p_sesion uuid, p_jugador uuid, p_rpe int, p_minutos int) returns void language plpgsql security definer set search_path = public as $$
declare s sesion;
begin
  select * into s from sesion where id = p_sesion;
  if not found or not _puede_rpe(s.seleccion_id) then raise exception 'sin permiso'; end if;
  if not exists (select 1 from pertenencia where jugador_id = p_jugador and seleccion_id = s.seleccion_id and hasta is null) then raise exception 'el jugador no pertenece ahora a esa selección'; end if;
  insert into rpe_registro (sesion_id, jugador_id, rpe, minutos) values (p_sesion, p_jugador, p_rpe, p_minutos)
  on conflict (sesion_id, jugador_id) do update set rpe = excluded.rpe, minutos = excluded.minutos, registrado_por = auth.uid(), en = now();
  perform _log_acceso(p_jugador, 'estadisticas');
end $$;

-- Semáforo: «pendiente» (sin registro), «sin_umbrales» (el cuerpo técnico no los ha fijado), o alto / medio / bajo según SUS umbrales. Siempre con el valor al lado.
create function _semaforo(sel text, r int, c int) returns text language sql stable security definer set search_path = public as $$
  select case when r is null then 'pendiente' when k.seleccion_id is null or (k.rpe_alto is null and k.rpe_bajo is null and k.carga_alta is null and k.carga_baja is null) then 'sin_umbrales'
    when (k.rpe_alto is not null and r >= k.rpe_alto) or (k.carga_alta is not null and c >= k.carga_alta) then 'alto'
    when (k.rpe_bajo is not null and r <= k.rpe_bajo) or (k.carga_baja is not null and c <= k.carga_baja) then 'bajo' else 'medio' end
  from (select 1) x left join rpe_config k on k.seleccion_id = sel $$;

-- Todos los jugadores con pertenencia vigente, con su RPE o «pendiente».
create function rpe_sesion(p_sesion uuid) returns table (jugador_id uuid, rpe int, minutos int, carga int, semaforo text)
language plpgsql security definer set search_path = public as $$
declare s sesion; j uuid;
begin
  select * into s from sesion where id = p_sesion;
  if not found or not _puede_rpe(s.seleccion_id) then raise exception 'sin permiso'; end if;
  for j in select p.jugador_id from pertenencia p where p.seleccion_id = s.seleccion_id and p.hasta is null loop perform _log_acceso(j, 'estadisticas'); end loop;
  return query select p.jugador_id, r.rpe, r.minutos, r.carga, _semaforo(s.seleccion_id, r.rpe, r.carga)
    from pertenencia p left join rpe_registro r on r.sesion_id = p_sesion and r.jugador_id = p.jugador_id
    where p.seleccion_id = s.seleccion_id and p.hasta is null order by (r.rpe is null) desc, r.carga desc nulls last;
end $$;

create function rpe_evolucion_jugador(p_jugador uuid, p_desde date default current_date - 90, p_hasta date default current_date)
returns table (fecha date, sesion_id uuid, rpe int, minutos int, carga int, semaforo text) language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from pertenencia p where p.jugador_id = p_jugador and p.hasta is null and _puede_rpe(p.seleccion_id)) then raise exception 'sin permiso'; end if;
  perform _log_acceso(p_jugador, 'estadisticas');
  return query select s.fecha, r.sesion_id, r.rpe, r.minutos, r.carga, _semaforo(s.seleccion_id, r.rpe, r.carga)
    from rpe_registro r join sesion s on s.id = r.sesion_id where r.jugador_id = p_jugador and s.fecha between p_desde and p_hasta order by s.fecha, s.franja;
end $$;

-- Planificado frente a realizado, por día del microciclo (agregado: sin identificar jugadores).
create function resumen_microciclo(p_id uuid) returns table (fecha date, tipo text, sesiones int, minutos_previstos int, carga_prevista int, registros int, pendientes int, rpe_medio numeric, carga_media numeric, carga_total int)
language plpgsql security definer set search_path = public as $$
declare m microciclo;
begin
  select * into m from microciclo where id = p_id;
  if not found or not _puede_rpe(m.seleccion_id) then raise exception 'sin permiso'; end if;
  perform _log_acceso(null, 'estadisticas');
  return query
    with plantel as (select count(*)::int n from pertenencia where seleccion_id = m.seleccion_id and hasta is null),
    dias as (select g::date f from generate_series(m.desde, m.hasta, interval '1 day') g)
    select d.f, coalesce(x.tipo, 'sin_definir'), coalesce(count(s.id), 0)::int, coalesce(sum(s.duracion_min), 0)::int,
           coalesce(sum(s.rpe_previsto * s.duracion_min), 0)::int,
           coalesce(sum((select count(*) from rpe_registro r where r.sesion_id = s.id)), 0)::int,
           coalesce(sum(pl.n - (select count(*) from rpe_registro r where r.sesion_id = s.id)), 0)::int,
           round(avg((select avg(r.rpe) from rpe_registro r where r.sesion_id = s.id)), 1),
           round(avg((select avg(r.carga) from rpe_registro r where r.sesion_id = s.id)), 0),
           coalesce(sum((select sum(r.carga) from rpe_registro r where r.sesion_id = s.id)), 0)::int
      from dias d cross join plantel pl left join microciclo_dia x on x.microciclo_id = p_id and x.fecha = d.f
      left join sesion s on s.microciclo_id = p_id and s.fecha = d.f
     group by d.f, x.tipo order by d.f;
end $$;

revoke execute on function _puede_rpe, _semaforo from public, anon, authenticated;
revoke execute on function duplicar_microciclo, guardar_umbrales_rpe, umbrales_rpe, registrar_rpe, rpe_sesion, rpe_evolucion_jugador, resumen_microciclo from public, anon;
grant execute on function duplicar_microciclo, guardar_umbrales_rpe, umbrales_rpe, registrar_rpe, rpe_sesion, rpe_evolucion_jugador, resumen_microciclo to authenticated;

-- ============ 3. Derechos del titular: supresión y exportación incluyen el RPE (mismo método que la migración 43) ============
do $$
declare d text; nuevo text;
begin
  d := pg_get_functiondef('_aplicar_supresiones'::regproc);
  nuevo := replace(d, E'      update autorizacion_salud set firmante = ''[suprimido]'' where jugador_id = s.jugador_id;', E'      update autorizacion_salud set firmante = ''[suprimido]'' where jugador_id = s.jugador_id;\n      delete from rpe_registro where jugador_id = s.jugador_id;');
  if nuevo = d then raise exception 'migración 44: punto de inserción de la seudonimización no encontrado'; end if;
  d := nuevo;
  nuevo := replace(d, E'      delete from autorizacion_salud where jugador_id = s.jugador_id;', E'      delete from autorizacion_salud where jugador_id = s.jugador_id;\n      delete from rpe_registro where jugador_id = s.jugador_id;');
  if nuevo = d then raise exception 'migración 44: punto de inserción del borrado no encontrado'; end if;
  execute nuevo;
  revoke execute on function _aplicar_supresiones from public, anon, authenticated;
  d := pg_get_functiondef('exportar_jugador'::regproc);
  nuevo := replace(d, '''autorizaciones_salud'', coalesce(', '''rpe'', coalesce((select jsonb_agg(to_jsonb(x)) from rpe_registro x where x.jugador_id = jid), ''[]''),' || E'\n    ' || '''autorizaciones_salud'', coalesce(');
  if nuevo = d then raise exception 'migración 44: punto de inserción de la exportación no encontrado'; end if;
  execute nuevo;
  revoke execute on function exportar_jugador from public, anon;
  grant execute on function exportar_jugador to authenticated;
end $$;


-- =====================================================================
-- 45_asistencia_sesion.sql
-- =====================================================================
-- RedSala · asistencia a la sesión (v0.45). Probado en local (PGlite). NO ejecutado en Supabase real.
-- El motivo de un retraso o una falta es texto libre SIN filtro de salud (decisión del usuario, 12-12-2026).
-- La ve y la anota quien puede editar la sesión. El motivo solo se lee por función y cada lectura queda registrada como «salud».

create table sesion_asistencia (
  sesion_id uuid not null references sesion on delete cascade, jugador_id uuid not null references jugador,
  estado text not null check (estado in ('presente','tarde','ausente')),
  motivo text check (motivo is null or (estado <> 'presente' and length(motivo) <= 200)),
  registrado_por uuid not null default auth.uid() references perfil, en timestamptz not null default now(),
  primary key (sesion_id, jugador_id)
);
alter table sesion_asistencia enable row level security;
create policy asis on sesion_asistencia for all
  using (puede_editar_sesion(sesion_id))
  with check (puede_editar_sesion(sesion_id) and registrado_por = auth.uid()
    and exists (select 1 from sesion s join pertenencia p on p.seleccion_id = s.seleccion_id and p.hasta is null where s.id = sesion_id and p.jugador_id = sesion_asistencia.jugador_id));
revoke all on sesion_asistencia from authenticated, anon;
grant select (sesion_id, jugador_id, estado), delete on sesion_asistencia to authenticated;
grant insert (sesion_id, jugador_id, estado) on sesion_asistencia to authenticated;
grant update (estado, motivo, registrado_por, en) on sesion_asistencia to authenticated;

create function leer_asistencia(p_sesion uuid) returns table (jugador_id uuid, estado text, motivo text)
language plpgsql security definer set search_path = public as $$
declare j uuid;
begin
  if not puede_editar_sesion(p_sesion) then raise exception 'sin permiso'; end if;
  for j in select a.jugador_id from sesion_asistencia a where a.sesion_id = p_sesion and a.motivo is not null loop perform _log_acceso(j, 'salud'); end loop;
  return query select a.jugador_id, a.estado, a.motivo from sesion_asistencia a where a.sesion_id = p_sesion;
end $$;
revoke execute on function leer_asistencia from public, anon;
grant execute on function leer_asistencia to authenticated;

-- Derechos del titular: supresión y exportación incluyen la asistencia (mismo método que la migración 44).
do $$
declare d text; nuevo text;
begin
  d := pg_get_functiondef('_aplicar_supresiones'::regproc);
  nuevo := replace(d, 'delete from rpe_registro where jugador_id = s.jugador_id;', E'delete from rpe_registro where jugador_id = s.jugador_id;\n      delete from sesion_asistencia where jugador_id = s.jugador_id;');
  if nuevo = d then raise exception 'migración 45: punto de inserción del borrado no encontrado'; end if;
  execute nuevo;
  revoke execute on function _aplicar_supresiones from public, anon, authenticated;
  d := pg_get_functiondef('exportar_jugador'::regproc);
  nuevo := replace(d, '''rpe'', coalesce(', '''asistencia'', coalesce((select jsonb_agg(to_jsonb(x)) from sesion_asistencia x where x.jugador_id = jid), ''[]''),' || E'\n    ' || '''rpe'', coalesce(');
  if nuevo = d then raise exception 'migración 45: punto de inserción de la exportación no encontrado'; end if;
  execute nuevo;
  revoke execute on function exportar_jugador from public, anon;
  grant execute on function exportar_jugador to authenticated;
end $$;


-- =====================================================================
-- 46_sin_filtro_salud.sql
-- =====================================================================
-- RedSala · fin del filtro de salud en los campos de texto (decisión del usuario, 12-12-2026). Probado en local (PGlite).
-- El detector se conserva como `texto_salud` SOLO para impedir que un documento con salud se marque como apto para IA.
-- Las lesiones siguen en su módulo, con autorización firmada obligatoria (sql/43).

do $$
declare d text; nuevo text;
begin
  d := pg_get_functiondef('texto_sensible'::regproc);
  nuevo := replace(d, 'texto_sensible', 'texto_salud');
  if nuevo = d then raise exception 'migración 46: no se pudo copiar el detector'; end if;
  execute nuevo;
  d := pg_get_functiondef('marcar_apto_ia'::regproc);
  nuevo := replace(d, 'texto_sensible(', 'texto_salud(');
  if nuevo = d then raise exception 'migración 46: marcar_apto_ia sin punto de sustitución'; end if;
  execute nuevo;
end $$;

-- Todos los disparadores y restricciones llaman a esta función: aquí se apaga de una vez.
create or replace function texto_sensible(t text) returns boolean language sql immutable as $$ select false $$;


-- =====================================================================
-- 47_mejoras_campo.sql
-- =====================================================================
-- RedSala · del entrenamiento al partido, revisión de decisiones y observación a ciegas (v0.47). Probado en local (PGlite). NO ejecutado en Supabase real.

-- 1) ¿Lo entrenado apareció en el partido?
create table traslado_partido (
  partido_id uuid not null references partido on delete cascade, concepto_id uuid not null references concepto,
  aparecio text not null check (aparecio in ('si','a_medias','no')), nota text check (length(nota) <= 300),
  clip_id uuid references clip_video on delete set null,
  registrado_por uuid not null default auth.uid() references perfil, en timestamptz not null default now(),
  primary key (partido_id, concepto_id)
);
alter table traslado_partido enable row level security;
create policy traslado_ver on traslado_partido for select using (exists (select 1 from partido p where p.id = partido_id and ve_seleccion(p.seleccion_id)));
create policy traslado_edit on traslado_partido for all
  using (exists (select 1 from partido p where p.id = partido_id and en_seleccion(p.seleccion_id, 'partidos:editar')))
  with check (registrado_por = auth.uid() and exists (select 1 from partido p where p.id = partido_id and en_seleccion(p.seleccion_id, 'partidos:editar')));
revoke all on traslado_partido from anon;

-- 2) Mis decisiones: qué espero ver y qué pasó. Solo su autor; lo esperado no se reescribe.
create table decision_revision (
  id uuid primary key default gen_random_uuid(),
  seleccion_id text not null references seleccion, jugador_id uuid not null references jugador,
  decision text not null check (decision in ('convocar','no_convocar','seguir')),
  espero text not null check (length(trim(espero)) between 5 and 500),
  revisar_el date not null,
  autor_id uuid not null default auth.uid() references perfil, en timestamptz not null default now(),
  paso text check (length(paso) <= 500), revisado_en timestamptz
);
alter table decision_revision enable row level security;
create policy decision_propia_ver on decision_revision for select
  using (acceso_datos_menores() and autor_id = auth.uid() and en_seleccion(seleccion_id));
create policy decision_propia_alta on decision_revision for insert
  with check (acceso_datos_menores() and autor_id = auth.uid() and en_seleccion(seleccion_id) and puede_ver_jugador(jugador_id));
create policy decision_propia_revisar on decision_revision for update
  using (acceso_datos_menores() and autor_id = auth.uid() and en_seleccion(seleccion_id)) with check (autor_id = auth.uid());
revoke all on decision_revision from authenticated, anon;
grant select on decision_revision to authenticated;
grant insert (seleccion_id, jugador_id, decision, espero, revisar_el) on decision_revision to authenticated;
grant update (paso, revisado_en) on decision_revision to authenticated;

-- 3) Observación a ciegas: nadie ve lo de los demás hasta que entrega lo suyo. Lo entregado no se cambia.
create table observacion_ronda (
  id uuid primary key default gen_random_uuid(),
  seleccion_id text not null references seleccion, jugador_id uuid not null references jugador,
  contexto text not null check (length(trim(contexto)) between 3 and 160),
  creada_por uuid not null default auth.uid() references perfil, en timestamptz not null default now()
);
create table observacion_ciega (
  ronda_id uuid not null references observacion_ronda on delete cascade,
  autor_id uuid not null default auth.uid() references perfil,
  tecnica text not null check (tecnica in ('destaca','correcto','a_mejorar','no_visto')),
  tactica text not null check (tactica in ('destaca','correcto','a_mejorar','no_visto')),
  actitud text not null check (actitud in ('destaca','correcto','a_mejorar','no_visto')),
  fisico  text not null check (fisico  in ('destaca','correcto','a_mejorar','no_visto')),
  nota text check (length(nota) <= 500), en timestamptz not null default now(),
  primary key (ronda_id, autor_id)
);
create function ha_opinado(rid uuid) returns boolean language sql stable security definer set search_path = public as
  $$ select exists (select 1 from observacion_ciega where ronda_id = rid and autor_id = auth.uid()) $$;
create function entregas_ronda(rid uuid) returns int language sql stable security definer set search_path = public as
  $$ select count(*)::int from observacion_ciega c join observacion_ronda r on r.id = c.ronda_id
     where r.id = rid and en_seleccion(r.seleccion_id) $$;
alter table observacion_ronda enable row level security;
alter table observacion_ciega enable row level security;
create policy ronda_ver on observacion_ronda for select using (acceso_datos_menores() and en_seleccion(seleccion_id));
create policy ronda_alta on observacion_ronda for insert
  with check (acceso_datos_menores() and en_seleccion(seleccion_id) and creada_por = auth.uid() and puede_ver_jugador(jugador_id));
create policy ciega_ver on observacion_ciega for select
  using (exists (select 1 from observacion_ronda r where r.id = ronda_id) and (autor_id = auth.uid() or ha_opinado(ronda_id)));
create policy ciega_alta on observacion_ciega for insert
  with check (autor_id = auth.uid() and exists (select 1 from observacion_ronda r where r.id = ronda_id));
revoke all on observacion_ronda, observacion_ciega from authenticated, anon;
grant select, insert on observacion_ronda to authenticated;
-- La nota libre sobre un menor solo sale por función, con la lectura registrada.
grant insert on observacion_ciega to authenticated;
grant select (ronda_id, autor_id, tecnica, tactica, actitud, fisico, en) on observacion_ciega to authenticated;
create function leer_ronda(rid uuid) returns table (autor text, mia boolean, tecnica text, tactica text, actitud text, fisico text, nota text)
language plpgsql security definer set search_path = public as $$
declare j uuid;
begin
  select r.jugador_id into j from observacion_ronda r where r.id = rid and acceso_datos_menores() and en_seleccion(r.seleccion_id);
  if j is null or not ha_opinado(rid) then raise exception 'sin permiso: entrega primero tu observación'; end if;
  perform _log_acceso(j, 'evaluaciones');
  return query select p.nombre, c.autor_id = auth.uid(), c.tecnica, c.tactica, c.actitud, c.fisico, c.nota
    from observacion_ciega c join perfil p on p.id = c.autor_id where c.ronda_id = rid order by c.en;
end $$;
revoke execute on function leer_ronda from public, anon;
grant execute on function leer_ronda to authenticated;

-- Derechos del titular: supresión y exportación (mismo método que la migración 45).
do $$
declare d text; nuevo text;
begin
  d := pg_get_functiondef('_aplicar_supresiones'::regproc);
  nuevo := replace(d, 'delete from sesion_asistencia where jugador_id = s.jugador_id;', E'delete from sesion_asistencia where jugador_id = s.jugador_id;\n      delete from decision_revision where jugador_id = s.jugador_id;\n      delete from observacion_ronda where jugador_id = s.jugador_id;');
  if nuevo = d then raise exception 'migración 47: punto de inserción del borrado no encontrado'; end if;
  execute nuevo;
  revoke execute on function _aplicar_supresiones from public, anon, authenticated;
  d := pg_get_functiondef('exportar_jugador'::regproc);
  nuevo := replace(d, '''rpe'', coalesce(', '''decisiones'', coalesce((select jsonb_agg(to_jsonb(x)) from decision_revision x where x.jugador_id = jid), ''[]''),' || E'\n    ' || '''observaciones_ciegas'', coalesce((select jsonb_agg(to_jsonb(xc) || to_jsonb(ron)) from observacion_ronda ron join observacion_ciega xc on xc.ronda_id = ron.id where ron.jugador_id = jid), ''[]''),' || E'\n    ' || '''rpe'', coalesce(');
  if nuevo = d then raise exception 'migración 47: punto de inserción de la exportación no encontrado'; end if;
  execute nuevo;
  revoke execute on function exportar_jugador from public, anon;
  grant execute on function exportar_jugador to authenticated;
end $$;


-- =====================================================================
-- 48_duplicar_con_sesiones.sql
-- =====================================================================
-- RedSala · duplicar un microciclo copia también sus sesiones (v0.48). Probado en local (PGlite).
-- Se copian el plan, las tareas y los conceptos. NO lo ya ocurrido (registro posterior, asistencia, RPE) ni el evento del calendario.

create or replace function duplicar_microciclo(p_id uuid, p_desde date, p_nombre text, p_plantilla boolean default false) returns uuid
language plpgsql security definer set search_path = public as $$
declare m microciclo; s sesion; nid uuid; sid uuid;
begin
  select * into m from microciclo where id = p_id;
  if not found or not acceso_datos_menores() or not en_seleccion(m.seleccion_id, 'sesiones:editar') then raise exception 'sin permiso'; end if;
  insert into microciclo (seleccion_id, temporada_id, nombre, desde, hasta, objetivo, plantilla) values
    (m.seleccion_id, m.temporada_id, p_nombre, p_desde, p_desde + (m.hasta - m.desde), m.objetivo, coalesce(p_plantilla, false)) returning id into nid;
  insert into microciclo_dia (microciclo_id, fecha, tipo, nota) select nid, d.fecha + (p_desde - m.desde), d.tipo, d.nota from microciclo_dia d where d.microciclo_id = p_id;
  for s in select * from sesion where microciclo_id = p_id loop
    insert into sesion (seleccion_id, objetivo_principal, duracion_min, plan, visibilidad, fecha, franja, microciclo_id, rpe_previsto)
      values (s.seleccion_id, s.objetivo_principal, s.duracion_min, s.plan, s.visibilidad, s.fecha + (p_desde - m.desde), s.franja, nid, s.rpe_previsto) returning id into sid;
    insert into sesion_tarea (sesion_id, tarea_id, orden, duracion_min) select sid, t.tarea_id, t.orden, t.duracion_min from sesion_tarea t where t.sesion_id = s.id;
    insert into sesion_concepto (sesion_id, concepto_id) select sid, c.concepto_id from sesion_concepto c where c.sesion_id = s.id;
  end loop;
  return nid;
end $$;


-- =====================================================================
-- 99_barrido_privilegios_funciones.sql
-- =====================================================================
-- RedSala · barrido de privilegios de funciones (v0.99). EJECUTAR SIEMPRE EL ÚLTIMO (por eso se llama 99).
-- Motivo: en PostgreSQL toda función nueva nace ejecutable por PUBLIC y `alter default privileges ... in schema public` NO lo evita
-- (el comentario de la migración 04 sobre esto era incorrecto). Este barrido deja el estado correcto con independencia de lo que se haya creado antes.
-- Regla: el rol anónimo no ejecuta nada en public; los usuarios autenticados ejecutan lo necesario menos las funciones internas (prefijo `_`).
revoke execute on all functions in schema public from public, anon;
grant execute on all functions in schema public to authenticated;
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as firma from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like '\_%' escape '\' loop
    execute format('revoke execute on function %s from authenticated', f.firma);
  end loop;
end $$;
