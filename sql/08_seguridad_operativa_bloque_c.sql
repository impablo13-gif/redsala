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
