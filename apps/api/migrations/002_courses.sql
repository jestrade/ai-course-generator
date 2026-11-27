-- Up Migration
create table categories (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  icon text not null
);

insert into categories (name, icon) values
  ('Design', '🎨'),
  ('Data', '📊'),
  ('Code', '💻'),
  ('Business', '💼');

create table courses (
  id uuid primary key default gen_random_uuid(),
  creator_id uuid not null references users (id) on delete cascade,
  idea text not null,
  title text,
  level text not null check (level in ('beginner', 'intermediate', 'advanced')),
  category_id uuid not null references categories (id),
  status text not null default 'draft'
    check (status in ('draft', 'generating', 'failed', 'ready', 'published')),
  draft_topics jsonb not null default '[]',
  proposing_since timestamptz,
  error text,
  retry_count int not null default 0,
  created_at timestamptz not null default clock_timestamp(),
  published_at timestamptz
);

create index courses_creator_created_idx on courses (creator_id, created_at);

create table chat_messages (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references courses (id) on delete cascade,
  role text not null check (role in ('user', 'assistant')),
  content text not null,
  -- clock_timestamp keeps messages written in one transaction in order.
  created_at timestamptz not null default clock_timestamp()
);

create index chat_messages_course_idx on chat_messages (course_id, created_at);

create table topics (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references courses (id) on delete cascade,
  position int not null,
  title text not null,
  summary text not null,
  sections jsonb not null default '[]',
  status text not null default 'pending' check (status in ('pending', 'ready', 'failed')),
  unique (course_id, position)
);

create table ai_requests (
  id bigserial primary key,
  user_id uuid not null references users (id) on delete cascade,
  created_at timestamptz not null default clock_timestamp()
);

create index ai_requests_user_created_idx on ai_requests (user_id, created_at);

-- Down Migration
drop table ai_requests;
drop table topics;
drop table chat_messages;
drop table courses;
drop table categories;
