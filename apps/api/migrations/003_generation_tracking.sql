-- Up Migration
-- When the current generation run started; with topics.updated_at it tells a stalled run apart.
alter table courses add column generation_started_at timestamptz;
alter table topics add column updated_at timestamptz not null default clock_timestamp();

-- Down Migration
alter table topics drop column updated_at;
alter table courses drop column generation_started_at;
