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
