-- Add PostgreSQL column defaults that Django previously populated in Python.
-- Without these defaults, direct inserts from Supabase Edge Functions and SQL RPCs
-- fail with 23502 (not_null_violation) on pharmacy, rider, admin, and customer flows.

alter table public.accounts_customer
  alter column first_name set default '',
  alter column last_name set default '',
  alter column full_name set default '',
  alter column phone set default '',
  alter column is_superuser set default false,
  alter column is_staff set default false,
  alter column is_active set default true,
  alter column date_joined set default now();

alter table public.administration_pharmacyapplication
  alter column id set default gen_random_uuid(),
  alter column phone set default '',
  alter column hours set default '',
  alter column status set default 'Pending',
  alter column notes set default '',
  alter column version set default 1,
  alter column is_open set default false,
  alter column accepts_orders set default false,
  alter column location_verified set default false,
  alter column contact_numbers set default '[]'::jsonb,
  alter column opening_schedule set default '[]'::jsonb,
  alter column created_at set default now(),
  alter column updated_at set default now();

alter table public.administration_pharmacydocument
  alter column created_at set default now();

alter table public.administration_medicinerequest
  alter column id set default gen_random_uuid(),
  alter column description set default '',
  alter column status set default 'Pending',
  alter column notes set default '',
  alter column version set default 1,
  alter column prescription set default false,
  alter column created_at set default now(),
  alter column updated_at set default now();

alter table public.administration_reviewevent
  alter column previous_status set default '',
  alter column notes set default '';

alter table public.customer_data_customerprescription
  alter column file set default '',
  alter column original_filename set default '',
  alter column created_at set default now(),
  alter column updated_at set default now();

alter table public.pharmacies_inventory
  alter column low_stock set default 5,
  alter column available set default true,
  alter column version set default 1;

alter table public.pharmacies_pharmacyaudit
  alter column target set default '',
  alter column note set default '',
  alter column payload set default '{}'::jsonb;

alter table public.pharmacies_pharmacyinvitation
  alter column id set default gen_random_uuid(),
  alter column status set default 'pending',
  alter column code_digest set default '',
  alter column created_at set default now();

alter table public.pharmacies_pharmacymember
  alter column verified_pharmacist set default false,
  alter column active set default true;

alter table public.pharmacies_pharmacyorder
  alter column version set default 1,
  alter column reservation set default 'none';

alter table public.pharmacies_prescriptionreview
  alter column revision set default 1,
  alter column approved set default '[]'::jsonb,
  alter column note set default '',
  alter column version set default 1;

alter table public.pharmacies_stocksettings
  alter column method set default 'manual',
  alter column column_mapping set default '{}'::jsonb,
  alter column version set default 1,
  alter column updated_at set default now();

alter table public.pharmacies_stockimport
  alter column id set default gen_random_uuid(),
  alter column headers set default '[]'::jsonb,
  alter column records set default '[]'::jsonb,
  alter column mapping set default '{}'::jsonb,
  alter column preview set default '[]'::jsonb,
  alter column plan set default '[]'::jsonb,
  alter column state set default 'uploaded',
  alter column version set default 1,
  alter column error_count set default 0,
  alter column row_count set default 0,
  alter column created_at set default now();

alter table public.riders_riderapplication
  alter column plate_number set default '',
  alter column status set default 'Pending',
  alter column notes set default '',
  alter column version set default 1,
  alter column submitted_at set default now();

alter table public.riders_riderapplicationevent
  alter column notes set default '',
  alter column created_at set default now();

alter table public.riders_riderprofile
  alter column approved set default false,
  alter column available set default false,
  alter column vehicle set default '',
  alter column created_at set default now();

alter table public.riders_riderdelivery
  alter column id set default gen_random_uuid(),
  alter column status set default 'offered',
  alter column delivery_address set default '{}'::jsonb,
  alter column cash_collected set default false,
  alter column confirmation_attempts set default 0,
  alter column proof set default '',
  alter column notes set default '',
  alter column created_at set default now(),
  alter column updated_at set default now();

alter table public.riders_deliveryevent
  alter column note set default '',
  alter column created_at set default now();

alter table public.riders_deliveryissue
  alter column photo set default '',
  alter column created_at set default now();
