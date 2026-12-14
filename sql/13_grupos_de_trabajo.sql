-- RedSala · grupos de trabajo (v0.13). Probado en local (PGlite); NO en Supabase real.
-- El ABP y el Modelo de Juego los deciden los GRUPOS DE TRABAJO: sus miembros proponen, crean y registran la decisión (con la referencia al acta).
-- Administración solo gestiona quién forma cada grupo (queda en la auditoría); no decide el contenido. Un grupo vacío no puede decidir nada.
-- Los miembros de un grupo pueden ser personas que no estén en ninguna selección (expertos).

create table grupo_trabajo (
  usuario_id uuid not null references perfil,
  ambito text not null check (ambito in ('abp','mdj','metodologia')),
  desde timestamptz not null default now(), anadido_por uuid default auth.uid(),
  primary key (usuario_id, ambito)
);
alter table grupo_trabajo enable row level security;
revoke insert, update, delete on grupo_trabajo from authenticated;       -- el alta y la baja van por funciones de administración

create function es_grupo(p_ambito text) returns boolean language sql stable security definer set search_path = public as $$
  select acceso_datos_menores() and exists (select 1 from grupo_trabajo g join perfil p on p.id = g.usuario_id
    where g.usuario_id = auth.uid() and g.ambito = p_ambito and p.activo) $$;
create function en_algun_grupo() returns boolean language sql stable security definer set search_path = public as $$
  select acceso_datos_menores() and exists (select 1 from grupo_trabajo g join perfil p on p.id = g.usuario_id where g.usuario_id = auth.uid() and p.activo) $$;

-- Quien está en un grupo puede ver los catálogos aunque no pertenezca a ninguna selección.
create or replace function es_personal() returns boolean language sql stable security definer set search_path = public as
  $$ select ve_global() or personal_con(null) or en_algun_grupo() $$;

create policy grupo_ver on grupo_trabajo for select using (acceso_datos_menores() and (es_admin() or usuario_id = auth.uid() or es_personal()));

-- Proponer jugadas de ABP y crear opciones del modelo de juego: quien tiene el permiso en su selección O forma parte del grupo.
drop policy abp_alta on abp_jugada;
create policy abp_alta on abp_jugada for insert with check ((personal_con('abp:editar') or es_grupo('abp')) and propuesta_por = auth.uid() and estado = 'propuesta');
drop policy mdj_op_alta on mdj_opcion;
create policy mdj_op_alta on mdj_opcion for insert with check ((personal_con('mdj:editar') or es_grupo('mdj')) and autor_id = auth.uid() and origen = 'grupo' and estado = 'pendiente_validacion');

create function admin_grupo_alta(uid uuid, p_ambito text) returns void language plpgsql security definer set search_path = public as $$
begin
  if not es_admin() then raise exception 'solo administración'; end if;
  if not exists (select 1 from perfil where id = uid and activo) then raise exception 'usuario inexistente o inactivo'; end if;
  insert into grupo_trabajo (usuario_id, ambito) values (uid, p_ambito) on conflict do nothing;
  insert into auditoria (usuario_id, accion, tabla, registro, detalle) values (auth.uid(), 'GRUPO_ALTA', 'grupo_trabajo', uid::text, jsonb_build_object('ambito', p_ambito));
end $$;
create function admin_grupo_baja(uid uuid, p_ambito text) returns void language plpgsql security definer set search_path = public as $$
begin
  if not es_admin() then raise exception 'solo administración'; end if;
  delete from grupo_trabajo where usuario_id = uid and ambito = p_ambito;
  insert into auditoria (usuario_id, accion, tabla, registro, detalle) values (auth.uid(), 'GRUPO_BAJA', 'grupo_trabajo', uid::text, jsonb_build_object('ambito', p_ambito));
end $$;

revoke execute on function es_grupo, en_algun_grupo, admin_grupo_alta, admin_grupo_baja from public, anon;
grant execute on function es_grupo, en_algun_grupo, admin_grupo_alta, admin_grupo_baja to authenticated;
