alter table public.pharmacies_inventory
  alter column reserved set default 0;

alter table public.pharmacies_inventory
  alter column updated_at set default now();
