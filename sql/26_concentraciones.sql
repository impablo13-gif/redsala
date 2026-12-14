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
