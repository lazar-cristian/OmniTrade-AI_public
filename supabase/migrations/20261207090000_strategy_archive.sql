begin;

alter table public.strategies add column if not exists archived_at timestamptz;
alter table public.strategies add constraint strategies_archive_private
  check (archived_at is null or is_public is not true);

commit;
