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
