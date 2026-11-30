-- Keep existing Django-owned records linked while Supabase Auth becomes the
-- identity provider. customer_id remains nullable only during account linking.
create table public.app_user_identity (
  auth_user_id uuid primary key references auth.users (id) on delete cascade,
  customer_id bigint unique references public.accounts_customer (id) on delete restrict,
  created_at timestamptz not null default now()
);

alter table public.app_user_identity enable row level security;

-- Only trusted Edge Functions may read or write the identity bridge. Client
-- sessions must use the function layer, which performs account and role checks.
revoke all on table public.app_user_identity from public, anon, authenticated;
grant all on table public.app_user_identity to service_role;

comment on table public.app_user_identity is
  'Links Supabase Auth UUIDs to retained MediFind customer IDs during backend migration.';
