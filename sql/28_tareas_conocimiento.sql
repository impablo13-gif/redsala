-- RedSala · vínculo de las tareas y de las sesiones con la biblioteca de conocimiento (v0.1). Probado en local (PGlite); NO en Supabase real.
-- Una tarea puede trabajar varios conceptos (fundamentos, principios, sistemas, mecanismos…) y una sesión también: así lo que se entrena queda conectado
-- con lo que se enseña, se observa y se evalúa. Visibilidad heredada de la tarea o de la sesión; solo su autor edita los vínculos.

create table tarea_concepto (
  tarea_id uuid not null references tarea on delete cascade,
  concepto_id uuid not null references concepto on delete cascade,
  primary key (tarea_id, concepto_id)
);
create table sesion_concepto (
  sesion_id uuid not null references sesion on delete cascade,
  concepto_id uuid not null references concepto on delete cascade,
  primary key (sesion_id, concepto_id)
);
alter table tarea_concepto enable row level security;
alter table sesion_concepto enable row level security;
create policy tc_ver on tarea_concepto for select using (exists (select 1 from tarea t where t.id = tarea_id));
create policy tc_alta on tarea_concepto for insert with check (exists (select 1 from tarea t where t.id = tarea_id and t.autor_id = auth.uid()));
create policy tc_baja on tarea_concepto for delete using (exists (select 1 from tarea t where t.id = tarea_id and t.autor_id = auth.uid()));
create policy sc_ver on sesion_concepto for select using (exists (select 1 from sesion s where s.id = sesion_id));
create policy sc_alta on sesion_concepto for insert with check (exists (select 1 from sesion s where s.id = sesion_id and s.autor_id = auth.uid()));
create policy sc_baja on sesion_concepto for delete using (exists (select 1 from sesion s where s.id = sesion_id and s.autor_id = auth.uid()));
revoke all on tarea_concepto, sesion_concepto from authenticated, anon;
grant select, insert, delete on tarea_concepto, sesion_concepto to authenticated;
