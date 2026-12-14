-- RedSala · el grupo de trabajo crea y decide en el servidor las situaciones de Metodología, Modelo de juego y ABP (v0.16). Probado en local (PGlite); NO en Supabase real.
-- ABP (abp_jugada) y Modelo de juego (mdj_opcion) ya se crean y deciden por grupo (migraciones 09, 11 y 13). Aquí se iguala la Metodología:
-- los contenidos metodológicos los propone y decide el grupo de trabajo de «metodologia», con la referencia al acta. Administración no decide.

alter table contenido_metodologico drop constraint contenido_metodologico_estado_check;
alter table contenido_metodologico add constraint contenido_metodologico_estado_check
  check (estado in ('comun','adaptacion','propuesta','pendiente_validacion','retirada'));
alter table contenido_metodologico
  add column acta_ref text check (length(acta_ref) <= 120),
  add column decidida_por uuid references perfil, add column decidida_en timestamptz,
  add column creado_en timestamptz not null default now();
alter table contenido_metodologico add constraint contenido_decision_con_acta
  check (estado in ('propuesta','pendiente_validacion') or estado = 'adaptacion' or (decidida_por is not null and decidida_en is not null and coalesce(trim(acta_ref), '') <> '') or autor_id is null);

drop policy cont_alta on contenido_metodologico;
create policy cont_alta on contenido_metodologico for insert with check
  (es_grupo('metodologia') and autor_id = auth.uid() and estado = 'propuesta' and acta_ref is null and decidida_por is null);
drop policy cont_edit on contenido_metodologico;
create policy cont_edit on contenido_metodologico for update using (autor_id = auth.uid() and estado = 'propuesta')
  with check (autor_id = auth.uid() and estado = 'propuesta' and acta_ref is null and decidida_por is null);

-- Decisión del grupo (única vía para pasar a 'comun' o 'retirada'): exige el acta y deja rastro en la auditoría.
create function decidir_contenido(cid uuid, p_estado text, p_acta_ref text) returns void language plpgsql security definer set search_path = public as $$
begin
  if not es_grupo('metodologia') then raise exception 'la decisión la registra el grupo de trabajo de metodología'; end if;
  if p_estado not in ('comun','retirada') then raise exception 'estado no válido: comun o retirada'; end if;
  if coalesce(trim(p_acta_ref), '') = '' then raise exception 'indica la referencia al acta del grupo de trabajo'; end if;
  update contenido_metodologico set estado = p_estado, decidida_por = auth.uid(), decidida_en = now(), acta_ref = p_acta_ref
   where id = cid and estado in ('propuesta','pendiente_validacion','adaptacion','comun');
  if not found then raise exception 'contenido inexistente o ya retirado'; end if;
  insert into auditoria (usuario_id, accion, tabla, registro, detalle) values (auth.uid(), 'DECIDIR', 'contenido_metodologico', cid::text, jsonb_build_object('estado', p_estado, 'acta', p_acta_ref));
end $$;

revoke execute on function decidir_contenido from public, anon;
grant execute on function decidir_contenido to authenticated;
