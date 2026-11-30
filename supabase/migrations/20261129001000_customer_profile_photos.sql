alter table public.accounts_customer
  add column if not exists profile_photo text;

comment on column public.accounts_customer.profile_photo
  is 'Private Supabase Storage object path for the account avatar.';
