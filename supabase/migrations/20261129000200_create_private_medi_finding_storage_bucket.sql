-- Private bucket for prescription, pharmacy application, and delivery evidence.
-- Access is mediated by authenticated Edge Functions; no client object policies
-- are created as part of this migration.
insert into storage.buckets (id, name, public)
values ('medifind-private', 'medifind-private', false)
on conflict (id) do nothing;
