-- place_customer_order writes these ORM-managed rows directly, bypassing
-- Django's auto_now_add and auto_now fields.
alter table public.customer_data_customerorder
  alter column created_at set default clock_timestamp(),
  alter column updated_at set default clock_timestamp();

alter table public.pharmacies_pharmacyorder
  alter column created_at set default clock_timestamp();
