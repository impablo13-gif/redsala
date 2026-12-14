-- RedSala · centro de documentos (v0.1). Probado en local (PGlite); NO en Supabase real.
-- Cada documento subido se conserva (original + texto extraído + huella SHA-256), pasa por revisión humana y solo entonces queda «aprobado».
-- La clasificación y el destino propuesto los calcula la aplicación POR REGLAS (no es IA) y quedan como propuesta; los aprueba una persona.
-- Duplicados: la huella es única entre documentos no rechazados. Versiones: un documento puede reemplazar a otro (versión + 1), sin borrar el anterior.

create table documento (
  id uuid primary key default gen_random_uuid(),
  nombre text not null check (length(nombre) between 1 and 255),
  mime text check (length(mime) <= 120),
  tamano int not null check (tamano >= 0),
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  tipo_detectado text check (length(tipo_detectado) <= 60),
  destino_propuesto text check (length(destino_propuesto) <= 80),
  estado text not null default 'pendiente' check (estado in ('pendiente','aprobado','rechazado')),
  contenido text check (length(contenido) <= 400000),
  paginas int check (paginas >= 0),
  metadatos jsonb not null default '{}'::jsonb check (length(metadatos::text) <= 20000),
  seleccion_id text references seleccion,
  version int not null default 1,
  reemplaza uuid references documento,
  original bytea check (length(original) <= 8000000),
  subido_por uuid not null default auth.uid() references perfil,
  subido_en timestamptz not null default now(),
  revisado_por uuid references perfil,
  revisado_en timestamptz
);
create unique index documento_huella_unica on documento (sha256) where estado <> 'rechazado';
create index documento_estado on documento (estado, subido_en desc);

create function documento_antes() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.reemplaza is not null then
    new.version := (select d.version + 1 from documento d where d.id = new.reemplaza);
    if new.version is null then raise exception 'el documento que se reemplaza no existe o no es visible'; end if;
  end if;
  new.estado := 'pendiente'; new.revisado_por := null; new.revisado_en := null;   -- siempre nace pendiente
  return new;
end $$;
create trigger documento_antes_t before insert on documento for each row execute function documento_antes();
create trigger aud_documento after insert or update on documento for each row execute function auditar();

create function puede_ver_documento(did uuid) returns boolean language sql stable security definer set search_path = public as
  $$ select activo() and exists (select 1 from documento d where d.id = did and (
       d.subido_por = auth.uid() or es_admin() or ve_global()
       or (d.estado = 'aprobado' and d.seleccion_id is not null and en_seleccion(d.seleccion_id)))) $$;

alter table documento enable row level security;
-- (condición escrita directamente sobre la fila: una función STABLE no ve la fila recién insertada y rompería INSERT … RETURNING)
create policy doc_ver on documento for select using (activo() and (subido_por = auth.uid() or es_admin() or ve_global()
  or (estado = 'aprobado' and seleccion_id is not null and en_seleccion(seleccion_id))));
create policy doc_alta on documento for insert with check (activo() and subido_por = auth.uid());

-- Fragmentos del texto que activan la alerta de salud (para que una persona decida con el contexto delante). Se usa el mismo patrón que texto_sensible().
create function fragmentos_sensibles(t text) returns text[] language sql immutable as $$
  select coalesce(array(select substr(m[1], 1, 130) from regexp_matches(translate(lower(coalesce(t, '')), 'áéíóúü', 'aeiouu'),
    '(.{0,50}\m(?:lesion[a-z]*|dolor(?:es)?|molestias?|fractur[a-z]*|esguince|desgarr[a-z]*|tendinitis|operacion|operad[oa]s?|cirugia|enferm[a-z]*|diagnostic[a-z]*|medicacion|medicament[a-z]*|alergi[a-z]*|asma|diabet[a-z]*|epilep[a-z]*|tdah|autis[a-z]*|depresi[a-z]*|ansiedad|psicolog[a-z]*|psiquiatr[a-z]*|discapacidad|covid|medic[oa]s?|baja medica)\M.{0,50})', 'g') as m limit 12), '{}'::text[]) $$;

-- Revisión: la hace quien subió el documento, coordinación o administración.
-- Un texto con términos de salud NO se aprueba… salvo confirmación EXPRESA de la persona que revisa de que son términos de un reglamento o documento normativo
-- (p. ej. «sustitución por lesión») y de que no hay datos de salud de ninguna persona. La confirmación queda en los metadatos y en la auditoría.
create function revisar_documento(p_id uuid, p_estado text, p_destino text default null, p_confirmo boolean default false) returns void language plpgsql security definer set search_path = public as $$
declare d documento;
begin
  if p_estado not in ('aprobado','rechazado') then raise exception 'estado de revisión no válido'; end if;
  select * into d from documento where id = p_id;
  if not found or not activo() or not (d.subido_por = auth.uid() or es_admin() or ve_global()) then raise exception 'sin permiso para revisar este documento'; end if;
  if d.estado <> 'pendiente' then raise exception 'el documento ya fue revisado'; end if;
  if p_estado = 'aprobado' and texto_sensible(d.contenido) and not coalesce(p_confirmo, false) then
    raise exception 'el texto parece contener datos de salud o similares: RedSala no los almacena; no se puede aprobar sin la confirmación expresa de que son términos de un reglamento y no datos de una persona';
  end if;
  update documento set estado = p_estado, destino_propuesto = coalesce(p_destino, destino_propuesto), revisado_por = auth.uid(), revisado_en = now(),
    metadatos = case when p_estado = 'aprobado' and texto_sensible(d.contenido) then metadatos || jsonb_build_object('confirmacion_sin_datos_de_salud', jsonb_build_object('por', auth.uid(), 'en', now())) else metadatos end
   where id = p_id;
end $$;

create function documento_original(p_id uuid) returns bytea language plpgsql security definer set search_path = public as $$
begin
  if not puede_ver_documento(p_id) then raise exception 'sin permiso para ver este documento'; end if;
  return (select original from documento where id = p_id);
end $$;

revoke all on documento from authenticated, anon;
grant select (id, nombre, mime, tamano, sha256, tipo_detectado, destino_propuesto, estado, contenido, paginas, metadatos, seleccion_id, version, reemplaza, subido_por, subido_en, revisado_por, revisado_en) on documento to authenticated;
grant insert (nombre, mime, tamano, sha256, tipo_detectado, destino_propuesto, contenido, paginas, metadatos, seleccion_id, reemplaza, original) on documento to authenticated;
