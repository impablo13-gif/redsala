-- RedSala · biblioteca de conocimiento del fútbol sala: conceptos y relaciones (v0.1). Probado en local (PGlite); NO en Supabase real.
-- Cada concepto es una ficha (definición, nivel 1-8, fase, comportamientos observables, errores frecuentes, cómo se evalúa y se enseña) conectada con otros
-- por relaciones (requiere / habilita / relacionado / variante_de). La taxonomía base entra como BORRADOR; la validan los grupos de trabajo con acta.
-- No impone ningún modelo de juego: un sistema (cómo se ocupa el espacio) no es un modelo (principios, mecanismos, roles, transiciones, estrategia).

create table concepto (
  id uuid primary key default gen_random_uuid(),
  codigo text not null unique check (codigo ~ '^[A-Z0-9][A-Z0-9._-]{1,30}$'),
  nombre text not null check (length(trim(nombre)) between 2 and 120),
  area text not null check (area in ('logica','tecnica','percepcion','tac_ind','grupal','principio','sistema','mecanismo','especial','modelo')),
  nivel int not null check (nivel between 1 and 8),
  fase text not null default 'transversal' check (fase in ('transversal','ataque','defensa','transicion_of','transicion_df','especial')),
  definicion text not null check (length(definicion) between 10 and 1500),
  observables text[] not null default '{}' check (cardinality(observables) <= 12),
  errores text[] not null default '{}' check (cardinality(errores) <= 12),
  evaluacion text check (length(evaluacion) <= 800),
  ensenanza text check (length(ensenanza) <= 800),
  categorias_recomendadas text[] not null default '{}',
  fuentes text check (length(fuentes) <= 400),
  estado text not null default 'borrador' check (estado in ('borrador','validado','retirado')),
  origen text not null default 'grupo' check (origen in ('taxonomia_base','grupo')),
  autor_id uuid references perfil default auth.uid(),
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now()
);
create index concepto_area_nivel on concepto (area, nivel);

create table concepto_relacion (
  origen uuid not null references concepto on delete cascade,
  destino uuid not null references concepto on delete cascade,
  tipo text not null check (tipo in ('requiere','habilita','relacionado','variante_de')),
  nota text check (length(nota) <= 300),
  primary key (origen, destino, tipo),
  check (origen <> destino)
);

create table concepto_decision (
  id uuid primary key default gen_random_uuid(),
  concepto_id uuid not null references concepto,
  estado text not null check (estado in ('borrador','validado','retirado')),
  acta text not null check (length(trim(acta)) >= 10),
  decidido_por uuid not null default auth.uid() references perfil,
  en timestamptz not null default now()
);

-- Los conceptos no contienen datos de personas ni de salud.
create function concepto_reglas() returns trigger language plpgsql as $$
begin
  if texto_sensible(to_jsonb(new)::text) then raise exception 'el texto parece contener datos de salud o similares: RedSala no los almacena. Reformúlalo sin ellos'; end if;
  new.actualizado_en := now();
  -- Quien inserta desde la aplicación (rol authenticated) siempre crea un borrador de origen «grupo»; la carga de la taxonomía base la hace el propietario de la base.
  if tg_op = 'INSERT' and current_user in ('authenticated','anon') then new.estado := 'borrador'; new.origen := 'grupo'; new.autor_id := auth.uid(); end if;
  return new;
end $$;
create trigger concepto_reglas_t before insert or update on concepto for each row execute function concepto_reglas();
create trigger aud_concepto after insert or update on concepto for each row execute function auditar();

-- «requiere» no puede formar ciclos (A requiere B requiere … A).
create function relacion_sin_ciclos() returns trigger language plpgsql as $$
begin
  if new.tipo = 'requiere' and exists (
    with recursive r(id) as (select new.destino union select cr.destino from concepto_relacion cr join r on cr.origen = r.id where cr.tipo = 'requiere')
    select 1 from r where id = new.origen) then
    raise exception 'la relación «requiere» formaría un ciclo';
  end if;
  return new;
end $$;
create trigger relacion_sin_ciclos_t before insert on concepto_relacion for each row execute function relacion_sin_ciclos();

alter table concepto enable row level security;
alter table concepto_relacion enable row level security;
alter table concepto_decision enable row level security;
create policy con_ver on concepto for select using (activo());
create policy con_alta on concepto for insert with check (es_grupo('metodologia') and autor_id = auth.uid());
create policy con_mod on concepto for update using (es_grupo('metodologia') and estado <> 'retirado') with check (es_grupo('metodologia'));
create policy rel_ver on concepto_relacion for select using (activo());
create policy rel_alta on concepto_relacion for insert with check (es_grupo('metodologia'));
create policy rel_baja on concepto_relacion for delete using (es_grupo('metodologia'));
create policy dec_ver on concepto_decision for select using (activo());

-- Validar, retirar o devolver a borrador un concepto: solo el grupo de trabajo de metodología, con acta (queda registrada y auditada).
create function decidir_concepto(p_id uuid, p_estado text, p_acta text) returns void language plpgsql security definer set search_path = public as $$
begin
  if not es_grupo('metodologia') then raise exception 'solo el grupo de trabajo de metodología decide'; end if;
  if p_estado not in ('borrador','validado','retirado') then raise exception 'estado no válido'; end if;
  if length(trim(coalesce(p_acta, ''))) < 10 then raise exception 'la decisión exige acta (mínimo 10 caracteres)'; end if;
  if not exists (select 1 from concepto where id = p_id) then raise exception 'concepto inexistente'; end if;
  insert into concepto_decision (concepto_id, estado, acta) values (p_id, p_estado, p_acta);
  update concepto set estado = p_estado where id = p_id;
end $$;

revoke all on concepto, concepto_relacion, concepto_decision from authenticated, anon;
grant select on concepto, concepto_relacion, concepto_decision to authenticated;
grant insert (codigo, nombre, area, nivel, fase, definicion, observables, errores, evaluacion, ensenanza, categorias_recomendadas, fuentes) on concepto to authenticated;
grant update (nombre, area, nivel, fase, definicion, observables, errores, evaluacion, ensenanza, categorias_recomendadas, fuentes) on concepto to authenticated;   -- el estado solo cambia por decidir_concepto()
grant insert (origen, destino, tipo, nota) on concepto_relacion to authenticated;
grant delete on concepto_relacion to authenticated;
