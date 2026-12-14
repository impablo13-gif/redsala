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
