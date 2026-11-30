-- Up Migration
create table topic_quizzes (
  topic_id uuid primary key references topics (id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'ready', 'failed')),
  questions jsonb not null default '[]',
  updated_at timestamptz not null default clock_timestamp()
);

create table quiz_attempts (
  id bigserial primary key,
  user_id uuid not null references users (id) on delete cascade,
  topic_id uuid not null references topics (id) on delete cascade,
  answers jsonb not null,
  score int not null,
  total int not null,
  created_at timestamptz not null default clock_timestamp()
);

create index quiz_attempts_user_topic_idx on quiz_attempts (user_id, topic_id);

-- Down Migration
drop table quiz_attempts;
drop table topic_quizzes;
