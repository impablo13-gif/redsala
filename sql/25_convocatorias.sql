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
