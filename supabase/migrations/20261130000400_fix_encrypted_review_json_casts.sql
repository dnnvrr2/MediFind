-- The encrypted values are returned by the API as ciphertext strings. Store
-- them as JSON string scalars in the JSONB columns instead of asking Postgres
-- to parse ciphertext as JSON text.
create or replace function public.medifind_review_prescription(
  p_review_id bigint,
  p_pharmacy_id uuid,
  p_actor_id bigint,
  p_version integer,
  p_status text,
  p_approved text,
  p_note text,
  p_prescription_data text,
  p_updated_at timestamptz,
  p_owner_id bigint,
  p_external_id text,
  p_event_marker text,
  p_audit_note text,
  p_audit_payload text
) returns jsonb
language plpgsql
set search_path = pg_catalog, public
as $$
declare
  v_review public.pharmacies_prescriptionreview%rowtype;
begin
  if p_status not in ('approved', 'partially_approved', 'rejected', 'needs_clearer_photo') then
    raise exception using errcode = '22023', message = 'Choose a prescription review outcome.';
  end if;

  select * into v_review from public.pharmacies_prescriptionreview
    where id = p_review_id and pharmacy_id = p_pharmacy_id for update;
  if not found then
    raise exception using errcode = 'P0002', message = 'Prescription review not found.';
  end if;
  if v_review.version <> p_version or v_review.status <> 'pending' then
    raise exception using errcode = '40001', message = 'This prescription has changed or has already been reviewed.';
  end if;

  update public.pharmacies_prescriptionreview set
    status = p_status,
    approved = to_jsonb(p_approved),
    note = p_note,
    reviewer_id = p_actor_id,
    reviewed_at = p_updated_at,
    version = version + 1
    where id = p_review_id and version = p_version;

  update public.customer_data_customerprescription set
    data = to_jsonb(p_prescription_data),
    updated_at = p_updated_at
    where id = v_review.prescription_id;
  if not found then
    raise exception using errcode = 'P0002', message = 'Prescription not found.';
  end if;

  insert into public.pharmacies_pharmacyaudit (pharmacy_id, actor_id, action, target, note, payload)
    values (p_pharmacy_id, p_actor_id, 'Prescription ' || p_status, p_external_id, p_audit_note, to_jsonb(p_audit_payload));
  insert into public.customer_data_customernotification (owner_id, kind, reference, status, event_key)
    values (p_owner_id, 'prescription', p_external_id, p_status, 'prescription:' || p_external_id || ':' || p_status || ':' || p_event_marker)
    on conflict (owner_id, event_key) do nothing;

  return jsonb_build_object('id', p_review_id, 'status', p_status, 'version', p_version + 1);
end;
$$;

revoke all on function public.medifind_review_prescription(bigint, uuid, bigint, integer, text, text, text, text, timestamptz, bigint, text, text, text, text) from public, anon, authenticated;
grant execute on function public.medifind_review_prescription(bigint, uuid, bigint, integer, text, text, text, text, timestamptz, bigint, text, text, text, text) to service_role;
