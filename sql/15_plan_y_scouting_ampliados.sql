-- RedSala · plan de partido y scouting ampliados (v0.17). Probado en local (PGlite); NO en Supabase real.
-- Scouting: la ficha del rival se estructura por momentos del juego (siempre información COLECTIVA; sin nombres, dorsales ni salud).
-- Plan de partido: cinco secciones más (lista previa, individualidades, banquillo, plan B y guion de descanso).
-- Individualidades: decisión del usuario (03-11-2026). Se describen por función (pívot, cierre, ala…) o por dorsal, NUNCA con nombre ni datos de salud; los menores rivales no se identifican fuera del partido.

alter table scouting_rival
  add column fuente_observacion text check (fuente_observacion in ('video','presencial','estadisticas','otra')),
  add column altura_defensa text check (altura_defensa in ('alta','media','baja')),
  add column salida_presion text check (length(salida_presion) <= 500),
  add column ataque_posicional text check (length(ataque_posicional) <= 500),
  add column transicion_ofensiva text check (length(transicion_ofensiva) <= 500),
  add column transicion_defensiva text check (length(transicion_defensiva) <= 500),
  add column abp_defensivas text check (length(abp_defensivas) <= 600),
  add column portero_jugador_uso text check (length(portero_jugador_uso) <= 400),
  add column ritmo_y_gestion text check (length(ritmo_y_gestion) <= 400),
  add column recomendaciones text check (length(recomendaciones) <= 600),
  add column individualidades text check (length(individualidades) <= 800);   -- por FUNCIÓN o dorsal, sin nombres, sin salud (única columna donde se admite el dorsal)

create or replace function scouting_reglas() returns trigger language plpgsql as $$
declare t text := concat_ws(' ', new.abp_observadas, new.fortalezas, new.debilidades, new.salida_presion, new.ataque_posicional, new.transicion_ofensiva,
                            new.transicion_defensiva, new.abp_defensivas, new.portero_jugador_uso, new.ritmo_y_gestion, new.recomendaciones, new.individualidades);
begin
  if texto_sensible(t) then raise exception 'el texto parece contener datos de salud o similares: RedSala no los almacena. Reformúlalo sin ellos'; end if;
  if texto_con_dorsal(new.abp_observadas) or texto_con_dorsal(new.fortalezas) or texto_con_dorsal(new.debilidades) or texto_con_dorsal(new.salida_presion)
     or texto_con_dorsal(new.ataque_posicional) or texto_con_dorsal(new.transicion_ofensiva) or texto_con_dorsal(new.transicion_defensiva) or texto_con_dorsal(new.abp_defensivas)
     or texto_con_dorsal(new.portero_jugador_uso) or texto_con_dorsal(new.ritmo_y_gestion) or texto_con_dorsal(new.recomendaciones) then
    raise exception 'no se registran dorsales ni números de jugadores rivales (son menores): describe al equipo, no a las personas'; end if;
  return new;
end $$;

create or replace function plan_claves() returns text[] language sql immutable as
  $$ select array['contexto','checklist','rival','objetivos','ataque','defensa','transiciones','abp','situaciones_especiales','quintetos','individualidades','tiempos_y_faltas','banquillo','ajustes','plan_b','mensajes','descanso','post'] $$;
