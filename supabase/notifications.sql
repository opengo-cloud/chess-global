-- ============================================================================
-- Chess Global · Buzón / Notificaciones
-- Ejecuta este archivo en: Supabase -> SQL Editor -> New query -> Run.
-- Es seguro volver a ejecutarlo (usa IF NOT EXISTS / DROP IF EXISTS).
-- ============================================================================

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

create index if not exists chess_notifications_recipient_idx
  on public.chess_notifications (recipient_uid, created_at desc);

create index if not exists chess_notifications_unread_idx
  on public.chess_notifications (recipient_uid)
  where read_at is null;

alter table public.chess_notifications enable row level security;
alter table public.chess_notifications force row level security;

revoke all on table public.chess_notifications from public, anon, authenticated;
grant select, insert, update, delete on table public.chess_notifications to service_role;

comment on table public.chess_notifications is 'Buzón de notificaciones (invitaciones, salidas de sala, partidas de sala). RLS activado sin políticas: solo service_role (servidor).';
