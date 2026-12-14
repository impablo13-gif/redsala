-- Plataforma Selecciones Gallegas FS · migración 02 · v0.3
-- Añade: normativa por temporada, listas de campeonato con validadores, etapas RFEF, titulación del técnico, biblioteca de tareas.
-- Origen de los requisitos: Metodologia_Selecciones/14_Contraste_Apuntes_NacionalAB_y_Bases_CESA.md (bases CESA FS 2025/26, apuntes Nacional B).
-- Estado: probado en local (PGlite). NO ejecutado aún en Supabase.

-- ============ Normativa por temporada (las bases cambian cada año: nada cableado) ============
create table normativa_temporada (
  id uuid primary key default gen_random_uuid(),
  temporada_id text not null references temporada,
  ambito text not null,                         -- 'cesa_fs', 'rfgf_fs_base', ...
  documento text not null,                      -- p. ej. 'Circular 46 RFEF, mod. 15-12-2025'
  fuente text,                                  -- url o ruta de la copia
  estado text not null default 'no_publicada' check (estado in ('vigente','no_publicada','sustituida')),
  parametros jsonb not null default '{}',       -- cupos, plazos, tiempos, titulación mínima...
  verificado_en date,
  unique (temporada_id, ambito, documento)
);

-- ============ Etapas RFEF (vocabulario de las fichas de tarea de Nacional B) ============
create table etapa (
  id text primary key,                          -- 'iniciacion','desarrollo','tecnificacion','perfeccionamiento'
  orden int not null, nombre text not null,
  orientacion_pedagogica text, fuente text
);
create table seleccion_etapa (                  -- la correspondencia con las categorías NO viene en los apuntes: la valida administración
  seleccion_id text references seleccion, etapa_id text references etapa,
  validado boolean not null default false, nota text,
  primary key (seleccion_id, etapa_id)
);

-- ============ Perfil técnico: titulación y datos reservados ============
alter table perfil add column titulacion text;   -- 'nivel_basico','nivel_1','nacional_b','grado_medio','nacional_a',...
create table perfil_privado (                    -- solo el propio usuario y administración
  usuario_id uuid primary key references perfil,
  cert_delitos_sexuales_hasta date                -- solo la fecha de validez; el certificado no se almacena
);

-- ============ Listas de campeonato ============
-- Se guarda una "foto" del club de cada jugador en la lista (la RFEF pide club, y el cupo depende del nivel del club).
-- No se almacena DNI/pasaporte (minimización de datos): solo si se verificó el original.
create table lista_campeonato (
  id uuid primary key default gen_random_uuid(),
  seleccion_id text not null references seleccion, temporada_id text not null references temporada,
  normativa_id uuid references normativa_temporada,
  tipo text not null check (tipo in ('preinscripcion','definitiva')),
  fecha_limite date, creado_por uuid references perfil default auth.uid()
);
create table lista_jugador (
  lista_id uuid references lista_campeonato on delete cascade, jugador_id uuid references jugador,
  club text not null, club_matriz text, club_nivel text,        -- club_nivel: 'primera' | 'otros' (cupo U-19)
  documento_original_verificado boolean not null default false,
  primary key (lista_id, jugador_id)
);

-- ============ Biblioteca de tareas (campos de la ficha RFEF + errores previstos) ============
create table tarea (
  id uuid primary key default gen_random_uuid(),
  nombre text not null,
  tipo text check (tipo in ('fisica','tecnica','tactica','integrada','cognitiva','juego_real','simplificado','modificado','condicionado')),
  objetivo text not null, contenidos_txt text,
  etapa_desde text references etapa,
  n_jugadores text, espacio text, material text, duracion_min int,
  desarrollo text, consignas text, normas_provocacion text, variantes text, progresiones text,
  errores_previstos text, correcciones text,                      -- se anticipan por escrito (Nacional B, diseño de tareas, fase 3)
  oposicion text check (oposicion in ('sin','pasiva','activa','condicionada')),
  compromiso_motor text, recuperacion text, video_url text,
  seleccion_id text references seleccion,                          -- selección propietaria (null = personal)
  visibilidad visibilidad not null default 'privado',
  compartida_con text[] default '{}',
  autor_id uuid not null references perfil default auth.uid(), creado_en timestamptz default now()
);
create table tarea_contenido (tarea_id uuid references tarea on delete cascade, contenido_id uuid references contenido_metodologico, primary key (tarea_id, contenido_id));
create table sesion_tarea (sesion_id uuid references sesion on delete cascade, tarea_id uuid references tarea, orden int not null, duracion_min int, primary key (sesion_id, tarea_id, orden));

-- ============ Validador de listas (SECURITY INVOKER: solo ve lo que el usuario puede ver) ============
-- Reglas leídas de normativa_temporada.parametros. Si falta un parámetro, la regla devuelve 'sin_parametro' (no inventa).
create function validar_lista(lid uuid) returns table (regla text, estado text, detalle text)
language plpgsql stable security invoker set search_path = public as $$
declare
  l lista_campeonato; p jsonb; n int; cupo int; cat text; permitido int[]; titulos jsonb; mal text;
begin
  select * into l from lista_campeonato where id = lid;
  if not found then regla := 'lista'; estado := 'error'; detalle := 'lista no encontrada o sin acceso'; return next; return; end if;
  select parametros into p from normativa_temporada where id = l.normativa_id;
  select count(*) into n from lista_jugador where lista_id = lid;
  cat := l.seleccion_id;

  -- 1) tamaño
  regla := 'tamano';
  if p is null then estado := 'sin_parametro'; detalle := 'lista sin normativa asociada';
  elsif l.tipo = 'preinscripcion' then
    if p ? 'preinscritos' then estado := case when n = (p->>'preinscritos')::int then 'ok' else 'error' end; detalle := n || ' de ' || (p->>'preinscritos') || ' preinscritos';
    else estado := 'sin_parametro'; detalle := 'falta preinscritos'; end if;
  else
    if p ? 'lista_definitiva' then
      select array_agg(x::int) into permitido from jsonb_array_elements_text(p->'lista_definitiva') x;
      estado := case when n = any(permitido) then 'ok' else 'error' end; detalle := n || ' jugadores; permitidos: ' || array_to_string(permitido, ' o ');
    else estado := 'sin_parametro'; detalle := 'falta lista_definitiva'; end if;
  end if; return next;

  -- 2) cupo por club (el primer portero de cada club no cuenta; filiales cuentan con su matriz)
  regla := 'cupo_club';
  if p is null or p->'cupo_club' is null or not (p->'cupo_club' ? cat) then estado := 'sin_parametro'; detalle := 'sin cupo definido para ' || cat;
  else
    cupo := case when jsonb_typeof(p->'cupo_club'->cat) = 'object'
                 then null else (p->'cupo_club'->>cat)::int end;
    select string_agg(club_ref || ' (' || cuenta || '>' || tope || ')', '; ') into mal from (
      select club_ref, count(*) as cuenta,
             coalesce(cupo, case when bool_or(club_nivel = 'primera') then (p->'cupo_club'->cat->>'primera')::int else (p->'cupo_club'->cat->>'otros')::int end) as tope
      from (
        select coalesce(lj.club_matriz, lj.club) as club_ref, lj.club_nivel,
               j.porta, row_number() over (partition by coalesce(lj.club_matriz, lj.club), j.porta order by lj.jugador_id) as rn
        from lista_jugador lj join jugador j on j.id = lj.jugador_id where lj.lista_id = lid
      ) q
      where not (porta and rn = 1)
      group by club_ref
    ) r where cuenta > tope;
    estado := case when mal is null then 'ok' else 'error' end; detalle := coalesce(mal, 'ningún club supera el cupo');
  end if; return next;

  -- 3) titulación mínima de seleccionador y ayudante
  regla := 'titulacion_tecnicos';
  if p is null or not (p ? 'titulacion_minima') then estado := 'sin_parametro'; detalle := 'falta titulacion_minima';
  else
    titulos := p->'titulacion_minima';
    select string_agg(pf.nombre || ' (' || coalesce(pf.titulacion, 'sin titulación') || ')', '; ') into mal
    from miembro m join perfil pf on pf.id = m.usuario_id
    where m.seleccion_id = l.seleccion_id and m.rol_tecnico in ('seleccionador','ayudante') and pf.activo
      and (pf.titulacion is null or not titulos ? pf.titulacion);
    estado := case when mal is null then 'ok' else 'error' end; detalle := coalesce('incumplen: ' || mal, 'cumplen la titulación mínima');
  end if; return next;

  -- 4) documentación original verificada
  regla := 'documento_original';
  select count(*) into n from lista_jugador where lista_id = lid and not documento_original_verificado;
  estado := case when n = 0 then 'ok' else 'pendiente' end; detalle := n || ' sin verificar'; return next;
end $$;

-- ============ Privilegios y RLS ============
alter table normativa_temporada enable row level security;  alter table etapa enable row level security;
alter table seleccion_etapa enable row level security;      alter table perfil_privado enable row level security;
alter table lista_campeonato enable row level security;     alter table lista_jugador enable row level security;
alter table tarea enable row level security;                alter table tarea_contenido enable row level security;
alter table sesion_tarea enable row level security;

create policy norm_ver on normativa_temporada for select using (activo());
create policy norm_adm on normativa_temporada for all using (es_admin()) with check (es_admin());
create policy etapa_ver on etapa for select using (activo());
create policy etapa_adm on etapa for all using (es_admin()) with check (es_admin());
create policy seletapa_ver on seleccion_etapa for select using (activo());
create policy seletapa_adm on seleccion_etapa for all using (es_admin()) with check (es_admin());
create policy privado_ver on perfil_privado for select using (usuario_id = auth.uid() or es_admin());
create policy privado_adm on perfil_privado for all using (es_admin() or usuario_id = auth.uid()) with check (es_admin() or usuario_id = auth.uid());

revoke update on perfil from authenticated;
grant update (nombre, cargo, titulacion) on perfil to authenticated;   -- sustituye al grant de la migración 01

create policy lista_ver on lista_campeonato for select using (ve_seleccion(seleccion_id));
create policy lista_edit on lista_campeonato for all using (en_seleccion(seleccion_id, 'convocar')) with check (en_seleccion(seleccion_id, 'convocar'));
create policy listaj_ver on lista_jugador for select using (exists (select 1 from lista_campeonato l where l.id = lista_id));
create policy listaj_edit on lista_jugador for all
  using (exists (select 1 from lista_campeonato l where l.id = lista_id and en_seleccion(l.seleccion_id, 'convocar')))
  with check (exists (select 1 from lista_campeonato l where l.id = lista_id and en_seleccion(l.seleccion_id, 'convocar')) and puede_ver_jugador(jugador_id));

-- Tareas: privadas por defecto; el autor decide; las demás visibilidades como el resto de contenidos.
create policy tarea_ver on tarea for select using (activo() and (
  autor_id = auth.uid() or es_admin()
  or (visibilidad = 'seleccion' and seleccion_id is not null and en_seleccion(seleccion_id))
  or (visibilidad = 'selecciones' and exists (select 1 from miembro m where m.usuario_id = auth.uid() and m.seleccion_id = any(compartida_con)))
  or visibilidad in ('todas','plataforma')));
create policy tarea_alta on tarea for insert with check (activo() and autor_id = auth.uid() and exists (select 1 from miembro where usuario_id = auth.uid()));
create policy tarea_edit on tarea for update using (autor_id = auth.uid()) with check (autor_id = auth.uid());
create policy tarea_borra on tarea for delete using (autor_id = auth.uid() or es_admin());
create policy tcont_ver on tarea_contenido for select using (exists (select 1 from tarea t where t.id = tarea_id));
create policy tcont_edit on tarea_contenido for all using (exists (select 1 from tarea t where t.id = tarea_id and t.autor_id = auth.uid()))
  with check (exists (select 1 from tarea t where t.id = tarea_id and t.autor_id = auth.uid()));
create policy sestarea_ver on sesion_tarea for select using (exists (select 1 from sesion s where s.id = sesion_id));
create policy sestarea_edit on sesion_tarea for all
  using (exists (select 1 from sesion s where s.id = sesion_id and en_seleccion(s.seleccion_id, 'sesiones:editar')))
  with check (exists (select 1 from sesion s where s.id = sesion_id and en_seleccion(s.seleccion_id, 'sesiones:editar'))
              and exists (select 1 from tarea t where t.id = tarea_id));
