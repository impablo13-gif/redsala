-- RedSala · porteros (v0.18): estadísticas específicas del portero y lectura con registro. Sin datos de salud.
-- Decisión del usuario (03-11-2026): se reincorpora la sección de porteros siguiendo el encargo (§7.12 y §17).
-- Diseño: se reutilizan `partido_jugador` (mismos permisos y mismo freno de lecturas) y `evaluacion` (dimensiones = nodos POR.* de la semilla 17).
-- Los campos son recuentos introducidos por el cuerpo técnico (no hay medición automática).

alter table partido_jugador
  add column tiros_a_puerta_recibidos int check (tiros_a_puerta_recibidos >= 0),
  add column paradas int check (paradas >= 0),
  add column goles_encajados int check (goles_encajados >= 0),
  add column minutos_portero_jugador int check (minutos_portero_jugador between 0 and 60),   -- minutos jugando como jugador de campo extra (portero-jugador)
  add constraint pj_portero_coherente check (paradas is null or tiros_a_puerta_recibidos is null or paradas <= tiros_a_puerta_recibidos);

-- Solo los porteros (jugador.porta) pueden llevar estas estadísticas.
create function _pj_solo_portero() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if (new.tiros_a_puerta_recibidos is not null or new.paradas is not null or new.goles_encajados is not null or new.minutos_portero_jugador is not null)
     and not coalesce((select porta from jugador where id = new.jugador_id), false) then
    raise exception 'las estadísticas de portero solo se registran para jugadores marcados como porteros';
  end if;
  return new;
end $$;
create trigger pj_solo_portero before insert or update on partido_jugador for each row execute function _pj_solo_portero();

-- Estadísticas de un portero (datos de un menor: puerta, freno y registro, igual que leer_estadisticas_jugador)
create function leer_estadisticas_portero(jid uuid)
returns table (partido_id uuid, fecha date, rival text, competicion text, seleccion_id text, minutos int,
               tiros_a_puerta_recibidos int, paradas int, goles_encajados int, minutos_portero_jugador int)
language plpgsql security definer set search_path = public as $$
begin
  if not puede_ver_jugador(jid) then return; end if;
  if not coalesce((select porta from jugador where id = jid), false) then return; end if;
  perform _control_volumen(1, jid, 'estadisticas');
  return query select p.id, p.fecha, r.nombre, p.competicion, p.seleccion_id, pj.minutos, pj.tiros_a_puerta_recibidos, pj.paradas, pj.goles_encajados, pj.minutos_portero_jugador
                 from partido_jugador pj join partido p on p.id = pj.partido_id left join rival r on r.id = p.rival_id
                where pj.jugador_id = jid and ve_seleccion(p.seleccion_id) order by p.fecha desc;
  if found then perform _log_acceso(jid, 'estadisticas'); end if;
end $$;
