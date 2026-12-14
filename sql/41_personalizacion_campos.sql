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
