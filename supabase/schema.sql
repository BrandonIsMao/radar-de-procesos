-- Radar de Procesos: pegar completo en Supabase > SQL Editor > Run (una sola vez).

create table public.perfiles (
  id uuid primary key references auth.users(id) on delete cascade,
  correo text not null,
  nombre text not null default '' check (length(nombre) <= 120),
  rol text not null default 'usuario' check (rol in ('usuario','admin')),
  activo boolean not null default true,
  creado timestamptz not null default now()
);

create table public.alertas (
  id uuid primary key default gen_random_uuid(),
  usuario uuid not null default auth.uid() references public.perfiles(id) on delete cascade,
  nombre text not null check (length(nombre) between 1 and 80),
  areas text[] not null default '{}' check (cardinality(areas) <= 40),
  palabras text[] not null default '{}' check (cardinality(palabras) <= 40),
  excluir text[] not null default '{}' check (cardinality(excluir) <= 40),
  departamentos text[] not null default '{}' check (cardinality(departamentos) <= 40),
  valor_min bigint check (valor_min >= 0),
  valor_max bigint check (valor_max >= 0),
  nivel text not null default 'equilibrado' check (nivel in ('estricto','equilibrado','amplio')),
  activa boolean not null default true,
  creada timestamptz not null default now()
);
create index on public.alertas(usuario);

-- Base de proyectos abiertos. Fechas en hora de Colombia.
create table public.procesos (
  id text primary key,
  referencia text, titulo text, descripcion text, entidad text,
  departamento text, ciudad text, fase text, modalidad text, tipo text,
  valor numeric, publicado timestamp, cierre timestamp,
  codigo text, codigos text[] not null default '{}', url text,
  abierto boolean not null default true,
  visto_primera timestamptz not null default now()
);
create index on public.procesos(cierre) where abierto;

create table public.marcas (
  usuario uuid not null default auth.uid() references public.perfiles(id) on delete cascade,
  proceso text not null references public.procesos(id) on delete cascade,
  estado text not null check (estado in ('guardado','descartado')),
  primary key (usuario, proceso)
);

create table public.dispositivos (
  endpoint text primary key check (endpoint like 'https://%' and length(endpoint) < 1000),
  usuario uuid not null references public.perfiles(id) on delete cascade,
  p256dh text not null, auth text not null,
  creado timestamptz not null default now()
);

-- Evita avisar dos veces lo mismo; si el proceso cambia de fase, sí se avisa de nuevo.
create table public.avisos (
  usuario uuid not null references public.perfiles(id) on delete cascade,
  proceso text not null references public.procesos(id) on delete cascade,
  fase text not null, puntaje int not null, motivos text[] not null default '{}',
  creado timestamptz not null default now(), enviado timestamptz,
  primary key (usuario, proceso, fase)
);

create table public.estado_sistema (
  id int primary key default 1 check (id = 1),
  ultima_revision timestamptz, datos_hasta timestamp, abiertos int
);

-- Perfil automático al registrarse. La primera cuenta queda como administradora.
create function public.crear_perfil() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(724101);
  insert into public.perfiles(id, correo, nombre, rol)
  values (new.id, coalesce(new.email, ''), left(coalesce(new.raw_user_meta_data->>'nombre', ''), 120),
          case when exists (select 1 from public.perfiles) then 'usuario' else 'admin' end);
  return new;
end $$;
create trigger al_crear_usuario after insert on auth.users for each row execute function public.crear_perfil();

create function public.es_activo() returns boolean language sql stable security definer set search_path = '' as
$$ select exists (select 1 from public.perfiles where id = auth.uid() and activo) $$;
create function public.es_admin() returns boolean language sql stable security definer set search_path = '' as
$$ select exists (select 1 from public.perfiles where id = auth.uid() and activo and rol = 'admin') $$;

create function public.cambiar_usuario(p_id uuid, p_activo boolean, p_rol text) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.es_admin() then raise exception 'Solo un administrador puede hacer esto'; end if;
  if p_id = auth.uid() then raise exception 'No puedes cambiar tu propia cuenta'; end if;
  update public.perfiles set activo = p_activo, rol = p_rol where id = p_id;
end $$;

-- Un mismo teléfono puede pasar de una cuenta a otra: se reasigna al usuario actual.
create function public.registrar_dispositivo(p_endpoint text, p_p256dh text, p_auth text) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.es_activo() then raise exception 'Cuenta inactiva'; end if;
  insert into public.dispositivos(endpoint, usuario, p256dh, auth) values (p_endpoint, auth.uid(), p_p256dh, p_auth)
  on conflict (endpoint) do update set usuario = excluded.usuario, p256dh = excluded.p256dh, auth = excluded.auth;
end $$;

alter table public.perfiles enable row level security;
alter table public.alertas enable row level security;
alter table public.procesos enable row level security;
alter table public.marcas enable row level security;
alter table public.dispositivos enable row level security;
alter table public.avisos enable row level security;
alter table public.estado_sistema enable row level security;

create policy ver on public.perfiles for select to authenticated using (id = (select auth.uid()) or (select public.es_admin()));
create policy editar on public.perfiles for update to authenticated using (id = (select auth.uid()) and (select public.es_activo())) with check (id = (select auth.uid()));
create policy propias on public.alertas for all to authenticated using (usuario = (select auth.uid()) and (select public.es_activo())) with check (usuario = (select auth.uid()) and (select public.es_activo()));
create policy propias on public.marcas for all to authenticated using (usuario = (select auth.uid()) and (select public.es_activo())) with check (usuario = (select auth.uid()) and (select public.es_activo()));
create policy propios on public.dispositivos for select to authenticated using (usuario = (select auth.uid()));
create policy borrar on public.dispositivos for delete to authenticated using (usuario = (select auth.uid()));
create policy leer on public.procesos for select to authenticated using ((select public.es_activo()));
create policy leer on public.estado_sistema for select to authenticated using ((select public.es_activo()));

revoke all on all tables in schema public from anon, authenticated;
grant usage on schema public to authenticated;
grant select on public.perfiles, public.procesos, public.estado_sistema to authenticated;
grant update (nombre) on public.perfiles to authenticated;  -- nadie puede darse el rol admin
grant select, insert, update, delete on public.alertas, public.marcas to authenticated;
grant select, delete on public.dispositivos to authenticated;
revoke execute on all functions in schema public from public, anon;
grant execute on function public.es_activo(), public.es_admin(), public.cambiar_usuario(uuid, boolean, text), public.registrar_dispositivo(text, text, text) to authenticated;
