-- RedSala · correcciones de la auditoría (bloque B) · v0.7
-- Ver auditoria/01_Informe_Auditoria_Privacidad_y_Menores_v1.md §3. Probado en local (PGlite); NO en Supabase real.

-- ============ H-04 · Los privilegios (admin, coordinación, auditor) no son visibles para los compañeros ============
-- Antes un compañero de selección podía leer es_admin / ve_global / es_auditor de otro miembro.
revoke select on perfil from authenticated;
grant select (id, nombre, cargo, titulacion, activo) on perfil to authenticated;

create function mi_perfil() returns table (id uuid, nombre text, cargo text, titulacion text, activo boolean, es_admin boolean, ve_global boolean, es_auditor boolean)
language sql stable security definer set search_path = public as
  $$ select p.id, p.nombre, p.cargo, p.titulacion, p.activo, p.es_admin, p.ve_global, p.es_auditor from perfil p where p.id = auth.uid() $$;
create function admin_listar_perfiles() returns table (id uuid, nombre text, cargo text, titulacion text, activo boolean, es_admin boolean, ve_global boolean, es_auditor boolean)
language plpgsql stable security definer set search_path = public as $$
begin
  if not es_admin() then raise exception 'solo administración'; end if;
  return query select p.id, p.nombre, p.cargo, p.titulacion, p.activo, p.es_admin, p.ve_global, p.es_auditor from perfil p order by p.nombre;
end $$;

-- ============ H-06 · Una corrección solo puede enlazar con una evaluación del mismo jugador que el autor puede ver ============
-- Mismo mensaje para "no existe", "es de otro jugador" y "no la ves": no sirve de oráculo de existencia.
create function evaluacion_valida_correccion() returns trigger language plpgsql security definer set search_path = public as $$
declare e evaluacion;
begin
  if new.corrige_a is not null then
    select * into e from evaluacion where id = new.corrige_a;
    if not found or e.jugador_id <> new.jugador_id or not evaluacion_visible(e) then raise exception 'corrección no válida'; end if;
  end if;
  return new;
end $$;
create trigger eval_correccion before insert on evaluacion for each row execute function evaluacion_valida_correccion();

-- ============ H-07 · "Anonimizar" pasa a llamarse seudonimización y elimina más cuasi-identificadores ============
-- Conserva: año de nacimiento, indicador de portero y niveles técnicos. Mientras existan pertenencias (selección, temporada) y el id,
-- NO es anonimato estricto. Para una solicitud de supresión, el modo por defecto recomendado es 'borrar'.
create function motivos_supresion() returns text[] language sql immutable as
  $$ select array['solicitud_titular','solicitud_representante','fin_de_finalidad','plazo_de_conservacion','orden_de_autoridad','error_de_alta'] $$;
alter table supresion drop constraint supresion_tipo_check;
update supresion set tipo = 'jugador_seudonimizar' where tipo = 'jugador_anonimizar';
alter table supresion add constraint supresion_tipo_check check (tipo in ('jugador_seudonimizar','jugador_borrar','texto_evaluacion'));
alter table supresion add constraint supresion_motivo_codigo check (motivo = any (motivos_supresion()));    -- sin texto libre: no puede contener datos personales

create or replace function _aplicar_supresiones() returns int language plpgsql security definer set search_path = public as $$
declare n int := 0; s record;
begin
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
    elsif s.tipo = 'jugador_borrar' then
      delete from lista_jugador where jugador_id = s.jugador_id;
      delete from convocado where jugador_id = s.jugador_id;
      delete from evaluacion where jugador_id = s.jugador_id;
      delete from consentimiento where jugador_id = s.jugador_id;
      delete from pertenencia where jugador_id = s.jugador_id;
      delete from jugador where id = s.jugador_id;
    else
      update evaluacion set observacion = null, evidencia_url = null, aspectos_mejora = null, proximo_objetivo = null where id = s.evaluacion_id;
    end if;
    n := n + 1;
  end loop;
  return n;
end $$;
revoke execute on function _aplicar_supresiones from public, anon, authenticated;

create or replace function suprimir_jugador(jid uuid, modo text, p_motivo text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not es_admin() then raise exception 'solo administración'; end if;
  if modo = 'anonimizar' then raise exception 'modo retirado: usar seudonimizar (no es anonimato estricto) o borrar'; end if;
  if modo not in ('seudonimizar','borrar') then raise exception 'modo no válido: usar seudonimizar o borrar'; end if;
  if p_motivo is null or p_motivo <> all (motivos_supresion()) then raise exception 'motivo no válido: usar uno de %', array_to_string(motivos_supresion(), ', '); end if;
  if not exists (select 1 from jugador where id = jid) then raise exception 'jugador inexistente'; end if;
  insert into supresion (tipo, jugador_id, motivo, ejecutada_por) values ('jugador_' || modo, jid, p_motivo, auth.uid());
  perform _aplicar_supresiones();
  insert into auditoria (usuario_id, accion, tabla, registro, detalle)
    values (auth.uid(), 'SUPRIMIR', 'jugador', jid::text, jsonb_build_object('modo', modo, 'motivo', p_motivo));
end $$;

create or replace function suprimir_texto_evaluacion(eid uuid, p_motivo text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not es_admin() then raise exception 'solo administración'; end if;
  if p_motivo is null or p_motivo <> all (motivos_supresion()) then raise exception 'motivo no válido: usar uno de %', array_to_string(motivos_supresion(), ', '); end if;
  if not exists (select 1 from evaluacion where id = eid) then raise exception 'evaluación inexistente'; end if;
  insert into supresion (tipo, evaluacion_id, motivo, ejecutada_por) values ('texto_evaluacion', eid, p_motivo, auth.uid());
  perform _aplicar_supresiones();
  insert into auditoria (usuario_id, accion, tabla, registro, detalle)
    values (auth.uid(), 'SUPRIMIR', 'evaluacion', eid::text, jsonb_build_object('motivo', p_motivo));
end $$;

-- ============ H-08 · Las funciones auxiliares ya no sirven de oráculo sobre menores ajenos ============
-- sin_pertenencia pasa a un esquema que la API de Supabase no expone (por defecto solo expone 'public'): las políticas la siguen usando,
-- pero un usuario ya no puede llamarla por RPC para comprobar si un uuid existe. consentimiento_vigente (más abajo) se queda en
-- public, pero solo responde sobre jugadores que el usuario puede ver.
create schema privado;
grant usage on schema privado to authenticated;
alter function sin_pertenencia(uuid) set schema privado;
grant execute on function privado.sin_pertenencia(uuid) to authenticated;
revoke execute on function privado.sin_pertenencia(uuid) from public, anon;
create or replace function puede_ver_jugador(jid uuid) returns boolean language sql stable security definer set search_path = public as
  $$ select activo() and compromiso_ok() and (
       (ve_global() and (es_admin() or exists (select 1 from pertenencia pe join seleccion s on s.id = pe.seleccion_id join perfil pf on pf.id = auth.uid()
                                                where pe.jugador_id = jid and s.rama = any(pf.ramas))))
       or exists (select 1 from jugador j where j.id = jid and j.creado_por = auth.uid() and privado.sin_pertenencia(jid))
       or exists (select 1 from pertenencia p where p.jugador_id = jid and en_seleccion(p.seleccion_id))) $$;
create or replace function puede_editar_jugador(jid uuid) returns boolean language sql stable security definer set search_path = public as
  $$ select activo() and compromiso_ok() and (es_admin()
       or exists (select 1 from jugador j where j.id = jid and j.creado_por = auth.uid() and privado.sin_pertenencia(jid))
       or exists (select 1 from pertenencia p where p.jugador_id = jid and p.hasta is null and en_seleccion(p.seleccion_id,'jugadores:editar'))) $$;

-- ============ H-16 · El consentimiento otorgado exige doble control (quien lo registra no lo verifica) ============
alter table consentimiento add column verificado_por uuid, add column verificado_en timestamptz;
revoke insert on consentimiento from authenticated;
grant insert (jugador_id, documento_id, resultado, otorgante, evidencia_ref, fecha, registrado_por) on consentimiento to authenticated;
drop policy consent_alta on consentimiento;
create policy consent_alta on consentimiento for insert with check (
  puede_editar_jugador(jugador_id) and registrado_por = auth.uid()
  and (resultado = 'informado' or coalesce(trim(evidencia_ref), '') <> ''));         -- consentimiento o denegación: obligatoria la referencia al original

create function verificar_consentimiento(cid uuid) returns void language plpgsql security definer set search_path = public as $$
declare c consentimiento;
begin
  select * into c from consentimiento where id = cid;
  if not found then raise exception 'consentimiento inexistente'; end if;
  if not puede_editar_jugador(c.jugador_id) then raise exception 'sin permiso'; end if;
  if c.registrado_por = auth.uid() then raise exception 'lo debe verificar una persona distinta de quien lo registró'; end if;
  if c.resultado = 'informado' then raise exception 'solo se verifican consentimientos otorgados o denegados'; end if;
  update consentimiento set verificado_por = auth.uid(), verificado_en = now() where id = cid and verificado_por is null;
  insert into auditoria (usuario_id, accion, tabla, registro, detalle) values (auth.uid(), 'VERIFICAR', 'consentimiento', cid::text, '{}');
end $$;

-- Vigente = último registro 'otorgado', verificado, de un documento aprobado, sin revocar. Y solo responde sobre jugadores que el usuario ve (H-08).
create or replace function consentimiento_vigente(jid uuid, p_tipo text) returns boolean language sql stable security definer set search_path = public as $$
  select puede_ver_jugador(jid) and coalesce((select c.resultado = 'otorgado' and c.revocado_en is null and c.verificado_por is not null
                     from consentimiento c join documento_legal d on d.id = c.documento_id
                    where c.jugador_id = jid and d.tipo = p_tipo and d.aprobado_por is not null
                    order by c.creado_en desc limit 1), false) $$;

-- ============ H-17 · El documento guarda su texto y la huella se calcula, no se declara ============
alter table documento_legal add column texto text;
create function documento_fija_huella() returns trigger language plpgsql as $$
begin
  if new.texto is null or length(trim(new.texto)) = 0 then raise exception 'el documento debe incluir su texto'; end if;
  new.sha256 := encode(sha256(convert_to(new.texto, 'UTF8')), 'hex');
  return new;
end $$;
create trigger documento_huella before insert or update on documento_legal for each row execute function documento_fija_huella();

-- ============ H-13 · Texto libre: límites y bloqueo de términos de salud ============
-- Heurística de apoyo, NO una garantía: detecta términos evidentes (con o sin tilde) para evitar el descuido; no detecta sinónimos ni errores.
create function texto_sensible(t text) returns boolean language sql immutable as $$
  select coalesce(translate(lower(t), 'áéíóúü', 'aeiouu') ~
    '\m(lesion[a-z]*|dolor(es)?|molestias?|fractur[a-z]*|esguince|desgarr[a-z]*|tendinitis|operacion|operad[oa]s?|cirugia|enferm[a-z]*|diagnostic[a-z]*|medicacion|medicament[a-z]*|alergi[a-z]*|asma|diabet[a-z]*|epilep[a-z]*|tdah|autis[a-z]*|depresi[a-z]*|ansiedad|psicolog[a-z]*|psiquiatr[a-z]*|discapacidad|covid|medic[oa]s?|baja medica)\M', false) $$;
-- Los límites son técnicos y ajustables.
alter table evaluacion add constraint eval_longitud check (length(observacion) <= 1000 and length(aspectos_mejora) <= 500 and length(proximo_objetivo) <= 500);
alter table convocado_nota add constraint nota_longitud check (length(nota) <= 300);
alter table sesion add constraint sesion_longitud check (length(plan::text) <= 20000 and length(registro_posterior::text) <= 20000);

create function eval_sin_salud() returns trigger language plpgsql as $$
begin
  if texto_sensible(new.observacion) or texto_sensible(new.aspectos_mejora) or texto_sensible(new.proximo_objetivo) then
    raise exception 'el texto parece contener datos de salud o similares: RedSala no los almacena. Reformúlalo sin ellos';
  end if;
  return new;
end $$;
create function nota_sin_salud() returns trigger language plpgsql as $$
begin
  if texto_sensible(new.nota) then
    raise exception 'el texto parece contener datos de salud o similares: RedSala no los almacena. Reformúlalo sin ellos';
  end if;
  return new;
end $$;
create function sesion_sin_salud() returns trigger language plpgsql as $$
begin
  if texto_sensible(new.plan::text) or texto_sensible(new.registro_posterior::text) then
    raise exception 'el texto parece contener datos de salud o similares: RedSala no los almacena. Reformúlalo sin ellos';
  end if;
  return new;
end $$;
create trigger eval_texto_sensible before insert on evaluacion for each row execute function eval_sin_salud();
create trigger nota_texto_sensible before insert or update on convocado_nota for each row execute function nota_sin_salud();
create trigger sesion_texto_sensible before insert or update on sesion for each row execute function sesion_sin_salud();

-- ============ H-14 · Una sesión compartida no incluye el registro de lo ocurrido y solo la ve el personal ============
create function sesion_compartida_sin_registro() returns trigger language plpgsql as $$
begin
  if new.visibilidad in ('todas','plataforma') and new.registro_posterior is not null then
    raise exception 'una sesión compartida con otras selecciones no puede incluir el registro posterior (lo ocurrido en la sesión)';
  end if;
  return new;
end $$;
create trigger sesion_regla_compartida before insert or update on sesion for each row execute function sesion_compartida_sin_registro();
drop policy sesion_ver on sesion;
create policy sesion_ver on sesion for select using (acceso_datos_menores() and (
  autor_id = auth.uid() or es_admin()
  or (visibilidad = 'seleccion' and en_seleccion(seleccion_id))
  or (visibilidad in ('todas','plataforma') and (ve_global() or exists (select 1 from miembro m where m.usuario_id = auth.uid())))));

-- ============ Privilegios de las funciones nuevas ============
revoke execute on function mi_perfil, admin_listar_perfiles, verificar_consentimiento, suprimir_jugador, suprimir_texto_evaluacion, motivos_supresion
  from public, anon;
grant execute on function mi_perfil, admin_listar_perfiles, verificar_consentimiento, suprimir_jugador, suprimir_texto_evaluacion, motivos_supresion
  to authenticated;
