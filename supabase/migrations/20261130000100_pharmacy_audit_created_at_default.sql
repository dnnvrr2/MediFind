alter table public.pharmacies_pharmacyaudit
  alter column created_at set default now();
