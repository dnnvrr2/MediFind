-- Limit legacy PBKDF2 verification attempts by account during first-login
-- migration. The table is only accessible to trusted Edge Functions.
create table public.app_legacy_auth_attempts (
  customer_id bigint primary key references public.accounts_customer (id) on delete cascade,
  window_started_at timestamptz not null,
  attempts integer not null check (attempts > 0)
);

alter table public.app_legacy_auth_attempts enable row level security;
revoke all on table public.app_legacy_auth_attempts from public, anon, authenticated;
grant all on table public.app_legacy_auth_attempts to service_role;

create function public.consume_legacy_auth_attempt(
  p_customer_id bigint,
  p_max_attempts integer default 10,
  p_window_seconds integer default 900
) returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  permitted boolean;
begin
  if p_max_attempts < 1 or p_max_attempts > 20 or p_window_seconds < 60 or p_window_seconds > 3600 then
    raise exception 'Invalid legacy authentication rate limit';
  end if;

  insert into public.app_legacy_auth_attempts (customer_id, window_started_at, attempts)
  values (p_customer_id, clock_timestamp(), 1)
  on conflict (customer_id) do update
    set attempts = case
          when public.app_legacy_auth_attempts.window_started_at <= clock_timestamp() - make_interval(secs => p_window_seconds) then 1
          else public.app_legacy_auth_attempts.attempts + 1
        end,
        window_started_at = case
          when public.app_legacy_auth_attempts.window_started_at <= clock_timestamp() - make_interval(secs => p_window_seconds) then clock_timestamp()
          else public.app_legacy_auth_attempts.window_started_at
        end
  returning attempts <= p_max_attempts into permitted;

  return permitted;
end;
$$;

revoke all on function public.consume_legacy_auth_attempt(bigint, integer, integer) from public, anon, authenticated;
grant execute on function public.consume_legacy_auth_attempt(bigint, integer, integer) to service_role;
