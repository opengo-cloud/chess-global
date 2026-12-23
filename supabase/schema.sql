-- ============================================================================
-- Chess Global · esquema completo (perfiles, seguidores/amistad, multijugador,
-- emparejamiento, salas e invitaciones).
--
-- Ejecuta TODO este archivo en: Supabase → SQL Editor → New query → Run.
-- Es seguro volver a ejecutarlo (usa IF NOT EXISTS / OR REPLACE / DROP IF EXISTS).
--
-- Seguridad:
--   · TODAS las tablas tienen RLS activado y FORZADO y NO tienen políticas para
--     anon ni authenticated → no pueden leer ni escribir nada directamente.
--   · Revocado todo permiso a public, anon y authenticated; solo service_role
--     (la secret key que usa el servidor de Vite) puede acceder.
--   · Restricciones CHECK validan longitudes, valores y estados.
-- ============================================================================

-- ---------------------------------------------------------------- perfiles
create table if not exists public.chess_profiles (
  firebase_uid text primary key,
  email text not null,
  name text not null,
  title text not null default '',
  description text not null default '',
  icon text not null default 'peon',
  look jsonb not null default '{"piezasEstilo":"clasico","piezas":"clasicas","tableroEstilo":"liso","tablero":"clasico"}'::jsonb,
  followers integer not null default 0,
  played integer not null default 0,
  wins integer not null default 0,
  losses integer not null default 0,
  draws integer not null default 0,
  multiplayer_mode boolean not null default false,
  allow_invites boolean not null default true,
  rooms_enabled boolean not null default true,
  last_seen_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint chess_profiles_uid_len check (char_length(firebase_uid) between 1 and 128),
  constraint chess_profiles_email_len check (char_length(email) between 3 and 320),
  constraint chess_profiles_name_len check (char_length(name) between 1 and 16),
  constraint chess_profiles_title_len check (char_length(title) <= 24),
  constraint chess_profiles_desc_len check (char_length(description) <= 120),
  constraint chess_profiles_icon_valid check (icon in ('peon','caballo','alfil','torre','dama','rey')),
  constraint chess_profiles_look_valid check (
    jsonb_typeof(look) = 'object'
    and look ?& array['piezasEstilo','piezas','tableroEstilo','tablero']
    and look->>'piezasEstilo' in ('clasico','contorno','neon','comic','sombra','aura','invertido','relieve')
    and look->>'piezas' in ('clasicas','ambar','bosque','carmesi','oceano','violeta','rosa','dorado')
    and look->>'tableroEstilo' in ('liso','madera','trama','puntos','rayas','cuadros','rombo','marco')
    and look->>'tablero' in ('clasico','noche','bosque','piedra','oceano','desierto','berenjena','teja')
  ),
  constraint chess_profiles_stats_valid check (
    followers between 0 and 100000000
    and played between 0 and 100000000
    and wins between 0 and 100000000
    and losses between 0 and 100000000
    and draws between 0 and 100000000
  )
);

-- Columnas nuevas para bases ya creadas.
alter table public.chess_profiles add column if not exists multiplayer_mode boolean not null default false;
alter table public.chess_profiles add column if not exists allow_invites boolean not null default true;
alter table public.chess_profiles add column if not exists rooms_enabled boolean not null default true;
alter table public.chess_profiles add column if not exists last_seen_at timestamptz;

create index if not exists chess_profiles_email_idx on public.chess_profiles (lower(email));
create index if not exists chess_profiles_updated_at_idx on public.chess_profiles (updated_at desc);

-- El usuario (name) es único sin distinguir mayúsculas: es la ruta pública del perfil.
-- Si ya había usuarios repetidos de antes, se renombran los duplicados (conserva el
-- más antiguo y a los demás les añade 2, 3, …) antes de crear el índice único.
do $$
declare
  r record;
  n integer;
  candidate text;
begin
  for r in
    select firebase_uid, name
    from (
      select firebase_uid, name,
             row_number() over (
               partition by lower(name)
               order by updated_at asc nulls last, created_at asc nulls last, firebase_uid asc
             ) as rn
      from public.chess_profiles
    ) ranked
    where rn > 1
  loop
    n := 2;
    loop
      candidate := left(r.name, greatest(1, 16 - char_length(n::text))) || n::text;
      exit when not exists (
        select 1 from public.chess_profiles p
        where lower(p.name) = lower(candidate) and p.firebase_uid <> r.firebase_uid
      );
      n := n + 1;
    end loop;
    update public.chess_profiles set name = candidate where firebase_uid = r.firebase_uid;
  end loop;
end $$;

create unique index if not exists chess_profiles_name_unique on public.chess_profiles (lower(name));

-- ---------------------------------------------------------------- seguidores / amistad
create table if not exists public.chess_follows (
  follower_uid text not null references public.chess_profiles(firebase_uid) on delete cascade,
  following_uid text not null references public.chess_profiles(firebase_uid) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (follower_uid, following_uid),
  constraint chess_follows_not_self check (follower_uid <> following_uid)
);

create index if not exists chess_follows_following_idx on public.chess_follows (following_uid);
create index if not exists chess_follows_follower_idx on public.chess_follows (follower_uid);

-- ---------------------------------------------------------------- cola de emparejamiento
create table if not exists public.chess_queue (
  firebase_uid text primary key references public.chess_profiles(firebase_uid) on delete cascade,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  game_id uuid,
  color text check (color in ('w','b')),
  constraint chess_queue_if_matched check ((game_id is null and color is null) or (game_id is not null and color is not null))
);

create index if not exists chess_queue_created_idx on public.chess_queue (created_at asc);

-- ---------------------------------------------------------------- partidas online
create table if not exists public.chess_games (
  id uuid primary key default gen_random_uuid(),
  white_uid text not null references public.chess_profiles(firebase_uid) on delete cascade,
  black_uid text not null references public.chess_profiles(firebase_uid) on delete cascade,
  fen text not null default 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
  turn text not null default 'w' check (turn in ('w','b')),
  moves jsonb not null default '[]'::jsonb,
  seq integer not null default 0 check (seq >= 0),
  status text not null default 'active' check (status in ('active','finished','aborted')),
  winner_uid text,
  result text,
  last_move jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint chess_games_players_differ check (white_uid <> black_uid)
);

create index if not exists chess_games_white_idx on public.chess_games (white_uid);
create index if not exists chess_games_black_idx on public.chess_games (black_uid);
create index if not exists chess_games_updated_idx on public.chess_games (updated_at desc);

-- ---------------------------------------------------------------- salas / invitaciones
create table if not exists public.chess_rooms (
  id uuid primary key default gen_random_uuid(),
  host_uid text not null references public.chess_profiles(firebase_uid) on delete cascade,
  guest_uid text not null references public.chess_profiles(firebase_uid) on delete cascade,
  status text not null default 'invited' check (status in ('invited','open','declined','cancelled','playing','finished','expired')),
  host_ready boolean not null default false,
  guest_ready boolean not null default false,
  game_id uuid references public.chess_games(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint chess_rooms_players_differ check (host_uid <> guest_uid)
);

create index if not exists chess_rooms_host_idx on public.chess_rooms (host_uid, status);
create index if not exists chess_rooms_guest_idx on public.chess_rooms (guest_uid, status);

-- ---------------------------------------------------------------- buzón / notificaciones
create table if not exists public.chess_notifications (
  id uuid primary key default gen_random_uuid(),
  recipient_uid text not null references public.chess_profiles(firebase_uid) on delete cascade,
  type text not null,
  title text not null,
  body text not null default '',
  data jsonb not null default '{}'::jsonb,
  read_at timestamptz,
  created_at timestamptz not null default now(),
  constraint chess_notifications_type_valid check (type in ('room_invite','room_accept','room_decline','room_leave','room_game_leave')),
  constraint chess_notifications_title_len check (char_length(title) between 1 and 80),
  constraint chess_notifications_body_len check (char_length(body) <= 240),
  constraint chess_notifications_data_obj check (jsonb_typeof(data) = 'object')
);

create index if not exists chess_notifications_recipient_idx on public.chess_notifications (recipient_uid, created_at desc);
create index if not exists chess_notifications_unread_idx on public.chess_notifications (recipient_uid) where read_at is null;

-- ---------------------------------------------------------------- updated_at automático
create or replace function public.chess_touch_updated_at()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

revoke all on function public.chess_touch_updated_at() from public, anon, authenticated;
grant execute on function public.chess_touch_updated_at() to service_role;

drop trigger if exists chess_profiles_touch_updated_at on public.chess_profiles;
create trigger chess_profiles_touch_updated_at
before update on public.chess_profiles
for each row execute function public.chess_touch_updated_at();
-- Función de la versión anterior del esquema (ya no se usa).
drop function if exists public.chess_profiles_touch_updated_at();

drop trigger if exists chess_games_touch_updated_at on public.chess_games;
create trigger chess_games_touch_updated_at
before update on public.chess_games
for each row execute function public.chess_touch_updated_at();

drop trigger if exists chess_rooms_touch_updated_at on public.chess_rooms;
create trigger chess_rooms_touch_updated_at
before update on public.chess_rooms
for each row execute function public.chess_touch_updated_at();

-- Seguidores reales: sincroniza el contador con la tabla de follows.
update public.chess_profiles p
set followers = (
  select count(*)::integer from public.chess_follows f where f.following_uid = p.firebase_uid
);

-- ---------------------------------------------------------------- RLS + permisos (todas las tablas)
alter table public.chess_profiles enable row level security;
alter table public.chess_profiles force row level security;

alter table public.chess_follows enable row level security;
alter table public.chess_follows force row level security;

alter table public.chess_queue enable row level security;
alter table public.chess_queue force row level security;

alter table public.chess_games enable row level security;
alter table public.chess_games force row level security;

alter table public.chess_rooms enable row level security;
alter table public.chess_rooms force row level security;

alter table public.chess_notifications enable row level security;
alter table public.chess_notifications force row level security;

revoke all on table public.chess_profiles from public, anon, authenticated;
revoke all on table public.chess_follows from public, anon, authenticated;
revoke all on table public.chess_queue from public, anon, authenticated;
revoke all on table public.chess_games from public, anon, authenticated;
revoke all on table public.chess_rooms from public, anon, authenticated;
revoke all on table public.chess_notifications from public, anon, authenticated;

grant select, insert, update, delete on table public.chess_profiles to service_role;
grant select, insert, update, delete on table public.chess_follows to service_role;
grant select, insert, update, delete on table public.chess_queue to service_role;
grant select, insert, update, delete on table public.chess_games to service_role;
grant select, insert, update, delete on table public.chess_rooms to service_role;
grant select, insert, update, delete on table public.chess_notifications to service_role;

comment on table public.chess_profiles is 'Perfiles de Chess Global. RLS activado sin políticas: solo service_role (servidor).';
comment on table public.chess_follows is 'Seguidores. Amistad = follow mutuo. RLS activado sin políticas.';
comment on table public.chess_queue is 'Cola de emparejamiento online. RLS activado sin políticas.';
comment on table public.chess_games is 'Partidas online sincronizadas. RLS activado sin políticas.';
comment on table public.chess_rooms is 'Salas e invitaciones de 2 jugadores. RLS activado sin políticas.';
comment on table public.chess_notifications is 'Buzón de notificaciones (invitaciones, salidas de sala, partidas de sala). RLS activado sin políticas: solo service_role (servidor).';
