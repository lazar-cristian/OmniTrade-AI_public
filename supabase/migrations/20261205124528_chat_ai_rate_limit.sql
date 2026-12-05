begin;

create table if not exists public.chat_ai_rate_limits (
    user_id uuid primary key references auth.users(id) on delete cascade,
    window_started_at timestamptz not null,
    request_count integer not null check (request_count > 0)
);

alter table public.chat_ai_rate_limits enable row level security;
revoke all on public.chat_ai_rate_limits from public, anon, authenticated;
grant all on public.chat_ai_rate_limits to service_role;

create or replace function public.consume_chat_ai_rate_limit(
    p_user_id uuid,
    p_max_requests integer,
    p_window_seconds integer
)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
    v_window_started_at timestamptz;
    v_request_count integer;
    v_now timestamptz := clock_timestamp();
begin
    if p_user_id is null or p_max_requests < 1 or p_window_seconds < 1 then
        raise exception 'Invalid rate limit parameters';
    end if;

    insert into public.chat_ai_rate_limits as current_window (
        user_id,
        window_started_at,
        request_count
    )
    values (p_user_id, v_now, 1)
    on conflict (user_id) do update
    set window_started_at = case
            when current_window.window_started_at <= v_now - make_interval(secs => p_window_seconds) then v_now
            else current_window.window_started_at
        end,
        request_count = case
            when current_window.window_started_at <= v_now - make_interval(secs => p_window_seconds) then 1
            else current_window.request_count + 1
        end
    returning window_started_at, request_count
    into v_window_started_at, v_request_count;

    return v_request_count <= p_max_requests;
end;
$$;

revoke all on function public.consume_chat_ai_rate_limit(uuid, integer, integer) from public, anon, authenticated;
grant execute on function public.consume_chat_ai_rate_limit(uuid, integer, integer) to service_role;

commit;
