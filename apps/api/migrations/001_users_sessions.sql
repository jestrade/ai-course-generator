-- Up Migration
create table users (
  id uuid primary key default gen_random_uuid(),
  google_sub text not null unique,
  email text not null unique,
  name text not null,
  avatar_url text,
  role text not null default 'student' check (role in ('student', 'creator', 'admin')),
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table sessions (
  id_hash text primary key,
  user_id uuid not null references users (id) on delete cascade,
  expires_at timestamptz not null
);

create index sessions_user_id_idx on sessions (user_id);

-- Down Migration
drop table sessions;
drop table users;
