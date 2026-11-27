-- Up Migration
create table topic_progress (
  user_id uuid not null references users (id) on delete cascade,
  topic_id uuid not null references topics (id) on delete cascade,
  last_section_index int not null check (last_section_index >= 0),
  completed_at timestamptz,
  updated_at timestamptz not null default clock_timestamp(),
  primary key (user_id, topic_id)
);

create table star_events (
  id bigserial primary key,
  user_id uuid not null references users (id) on delete cascade,
  reason text not null check (reason in ('topic_completed', 'course_completed')),
  amount int not null check (amount > 0),
  -- The topic or course the stars were earned for. Not a foreign key, so stars outlive it.
  ref_id uuid not null,
  created_at timestamptz not null default clock_timestamp(),
  unique (user_id, reason, ref_id)
);

-- Down Migration
drop table star_events;
drop table topic_progress;
