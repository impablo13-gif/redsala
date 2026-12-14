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
