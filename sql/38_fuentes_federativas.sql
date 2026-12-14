-- RedSala · directorio de fuentes oficiales (RFEF y federaciones territoriales) (v0.38)
-- Probado en local (PGlite). NO ejecutado en Supabase real.
-- Cada fila nace de una COMPROBACIÓN real (2026-11-21): la lista y los nombres salen de la web de la RFEF; la web propia de cada federación se abrió
-- y su título de página confirma la identidad. Los enlaces por tipo son los que la propia web muestra; los que no se vieron no se rellenan.
-- Esto NO es una búsqueda en vivo ni un seguimiento de novedades (eso exige un servicio externo): es un directorio de enlaces con fecha de comprobación.
create table fuente_federativa (
  id text primary key check (id ~ '^[a-z]{3,8}$'),
  nombre_oficial text not null check (length(nombre_oficial) between 3 and 150),
  ambito text not null check (ambito in ('nacional','autonomico')),
  territorio text not null check (length(territorio) <= 80),
  url_oficial text not null check (url_oficial ~ '^https?://' and length(url_oficial) <= 300),
  titulo_pagina text check (length(titulo_pagina) <= 200),           -- lo que la propia página dice de sí misma
  rfef_pagina text check (rfef_pagina ~ '^https://'),
  enlaces jsonb not null default '{}'::jsonb check (jsonb_typeof(enlaces) = 'object' and length(enlaces::text) <= 6000),
  verificada_en date,
  metodo_verificacion text check (length(metodo_verificacion) <= 300),
  estado text not null default 'sin_comprobar' check (estado in ('verificada','sin_comprobar','no_disponible')),
  notas text check (length(notas) <= 600),
  actualizado_por uuid references perfil,
  actualizado_en timestamptz not null default now(),
  -- «verificada» exige fecha y método: no se marca verificada sin decir cuándo y cómo.
  check (estado <> 'verificada' or (verificada_en is not null and metodo_verificacion is not null))
);
create function fuente_federativa_reglas() returns trigger language plpgsql security definer set search_path = public as $$
declare k text; v jsonb;
begin
  for k, v in select * from jsonb_each(new.enlaces) loop
    if k !~ '^(futsal|normativa|circulares|competiciones|licencias|formacion|selecciones|disciplina)$' then raise exception 'tipo de enlace no válido: %', k; end if;
    if jsonb_typeof(v) <> 'object' or (v->>'url') !~ '^https?://' or length(coalesce(v->>'etiqueta', '')) not between 1 and 120 then raise exception 'enlace no válido en %', k; end if;
  end loop;
  new.actualizado_en := now(); new.actualizado_por := auth.uid();
  return new;
end $$;
create trigger fuente_federativa_reglas_t before insert or update on fuente_federativa for each row execute function fuente_federativa_reglas();
alter table fuente_federativa enable row level security;
create policy ff_ver on fuente_federativa for select using (activo());
create policy ff_cambio on fuente_federativa for update using (es_admin()) with check (es_admin());
revoke all on fuente_federativa from authenticated, anon;
grant select on fuente_federativa to authenticated;
grant update (url_oficial, titulo_pagina, enlaces, verificada_en, metodo_verificacion, estado, notas) on fuente_federativa to authenticated;

-- Los datos comprobados están en sql/semilla_fuentes_federativas.sql (catálogo de referencia, como las demás semillas: no forma parte de las migraciones para que una restauración no choque con ellos).

-- La auditoría se activa después de la carga inicial (que no es obra de ningún usuario)
create trigger aud_fuente_federativa after insert or update on fuente_federativa for each row execute function auditar();
