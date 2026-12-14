-- RedSala · estadísticas de partido propias del fútbol sala (v0.1): tiros, tiros a puerta, pérdidas y recuperaciones por jugador y partido.
-- Son RECUENTOS introducidos por el cuerpo técnico (no hay medición automática). NULL = no registrado; 0 = registrado y ninguno: nunca se confunden.
-- Misma tabla, mismos permisos y mismo freno de lecturas que el resto de estadísticas (las columnas no se leen directamente: solo por leer_estadisticas_jugador).
-- Sin datos de salud. Probado en local (PGlite); NO en Supabase real.

alter table partido_jugador
  add column tiros int check (tiros >= 0),                         -- finalizaciones del jugador
  add column tiros_a_puerta int check (tiros_a_puerta >= 0),       -- las que iban a puerta (incluye los goles)
  add column perdidas int check (perdidas >= 0),                   -- pérdidas de balón
  add column recuperaciones int check (recuperaciones >= 0),       -- recuperaciones de balón
  add constraint pj_tiros_coherentes check (tiros_a_puerta is null or tiros is null or tiros_a_puerta <= tiros);

-- La lectura devuelve ahora también los recuentos nuevos (cambia el tipo de retorno: se recrea).
drop function leer_estadisticas_jugador(uuid);
create function leer_estadisticas_jugador(jid uuid)
returns table (partido_id uuid, fecha date, rival text, competicion text, seleccion_id text, titular boolean, minutos int, goles int, asistencias int,
               faltas int, amarillas int, rojas int, tiros int, tiros_a_puerta int, perdidas int, recuperaciones int)
language plpgsql security definer set search_path = public as $$
begin
  if not puede_ver_jugador(jid) then return; end if;
  perform _control_volumen(1, jid, 'estadisticas');
  return query select p.id, p.fecha, r.nombre, p.competicion, p.seleccion_id, pj.titular, pj.minutos, pj.goles, pj.asistencias, pj.faltas, pj.amarillas, pj.rojas,
                      pj.tiros, pj.tiros_a_puerta, pj.perdidas, pj.recuperaciones
                 from partido_jugador pj join partido p on p.id = pj.partido_id left join rival r on r.id = p.rival_id
                where pj.jugador_id = jid and ve_seleccion(p.seleccion_id) order by p.fecha desc;
  if found then perform _log_acceso(jid, 'estadisticas'); end if;
end $$;
revoke execute on function leer_estadisticas_jugador(uuid) from public, anon;
grant execute on function leer_estadisticas_jugador(uuid) to authenticated;
