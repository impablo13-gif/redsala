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
