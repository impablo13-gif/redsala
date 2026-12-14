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
