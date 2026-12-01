-- Up Migration
-- Courses made before this migration keep a null language ("same language as the idea").
alter table courses add column language text check (language in ('en', 'es'));

-- The lesson outline (planned parts) and the parts written so far; both are filled by the lesson pipeline.
alter table topics add column outline jsonb;
alter table topics add column parts jsonb not null default '[]';
