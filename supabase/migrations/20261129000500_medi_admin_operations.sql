create or replace function public.medifind_admin_review(
  p_kind text,
  p_entity_id text,
  p_status text,
  p_notes text,
  p_version integer,
  p_actor_id bigint,
  p_actor_email text
) returns jsonb
language plpgsql
set search_path = pg_catalog, public, storage
as $$
declare
  v_pharmacy public.administration_pharmacyapplication%rowtype;
  v_medicine public.administration_medicinerequest%rowtype;
  v_previous text;
  v_count integer;
begin
  if p_version is null or p_version < 1 then
    raise exception using errcode = '22023', message = 'A valid record version is required.';
  end if;
  if length(coalesce(p_notes, '')) > 1000 then
    raise exception using errcode = '22023', message = 'Review notes must be 1000 characters or fewer.';
  end if;
  if p_status <> 'Approved' and btrim(coalesce(p_notes, '')) = '' then
    raise exception using errcode = '22023', message = 'A reason is required for rejection or requests for information.';
  end if;

  if p_kind = 'pharmacy' then
    if p_status not in ('Approved', 'Rejected', 'Needs Info') then
      raise exception using errcode = '22023', message = 'Choose a valid pharmacy decision.';
    end if;
    select * into v_pharmacy
      from public.administration_pharmacyapplication
      where id = p_entity_id::uuid and status <> 'Archived'
      for update;
    if not found then raise exception using errcode = 'P0002', message = 'Pharmacy not found.'; end if;
    if v_pharmacy.version <> p_version then
      raise exception using errcode = '40001', message = 'This record changed. Refresh before reviewing it again.';
    end if;
    if v_pharmacy.status not in ('Pending', 'Needs Info') then
      raise exception using errcode = '40001', message = 'This record has already received a final decision.';
    end if;
    if p_status = 'Approved' then
      select count(distinct d.kind)::integer into v_count
        from public.administration_pharmacydocument d
        join storage.objects o on o.bucket_id = 'medifind-private' and o.name = d.file
        where d.application_id = v_pharmacy.id and d.kind in ('FDA', 'Business', 'Pharmacist');
      if v_count <> 3 then
        raise exception using errcode = '22023', message = 'Attach the FDA license, business permit, and pharmacist credentials before approval.';
      end if;
    end if;
    v_previous := v_pharmacy.status;
    update public.administration_pharmacyapplication
      set status = p_status, notes = coalesce(p_notes, ''), version = version + 1, updated_at = clock_timestamp()
      where id = v_pharmacy.id;
    insert into public.administration_reviewevent
      (pharmacy_id, actor_id, actor_email, previous_status, status, notes)
      values (v_pharmacy.id, p_actor_id, p_actor_email, v_previous, p_status, coalesce(p_notes, ''));
    return jsonb_build_object('kind', p_kind, 'id', v_pharmacy.id, 'version', v_pharmacy.version + 1);
  elsif p_kind = 'medicine' then
    if p_status not in ('Approved', 'Rejected') then
      raise exception using errcode = '22023', message = 'Medicine requests can be approved or rejected.';
    end if;
    select * into v_medicine
      from public.administration_medicinerequest
      where id = p_entity_id::uuid and status <> 'Archived'
      for update;
    if not found then raise exception using errcode = 'P0002', message = 'Medicine request not found.'; end if;
    if v_medicine.version <> p_version then
      raise exception using errcode = '40001', message = 'This record changed. Refresh before reviewing it again.';
    end if;
    if v_medicine.status not in ('Pending', 'Needs Info') then
      raise exception using errcode = '40001', message = 'This record has already received a final decision.';
    end if;
    if p_status = 'Approved' then
      if btrim(coalesce(v_medicine.generic, '')) = '' or btrim(coalesce(v_medicine.strength, '')) = ''
        or btrim(coalesce(v_medicine.form, '')) = '' or btrim(coalesce(v_medicine.unit, '')) = '' then
        raise exception using errcode = '22023', message = 'Generic name, strength, form, and unit are required before approval.';
      end if;
      if not exists (select 1 from public.administration_pharmacyapplication p where p.id = v_medicine.pharmacy_id and p.status = 'Approved') then
        raise exception using errcode = '22023', message = 'The pharmacy must be approved before its medicine requests.';
      end if;
    end if;
    v_previous := v_medicine.status;
    update public.administration_medicinerequest
      set status = p_status, notes = coalesce(p_notes, ''), version = version + 1, updated_at = clock_timestamp()
      where id = v_medicine.id;
    insert into public.administration_reviewevent
      (medicine_id, actor_id, actor_email, previous_status, status, notes)
      values (v_medicine.id, p_actor_id, p_actor_email, v_previous, p_status, coalesce(p_notes, ''));
    return jsonb_build_object('kind', p_kind, 'id', v_medicine.id, 'version', v_medicine.version + 1);
  end if;
  raise exception using errcode = '22023', message = 'Invalid review target.';
end;
$$;
revoke all on function public.medifind_admin_review(text, text, text, text, integer, bigint, text) from public, anon, authenticated;
grant execute on function public.medifind_admin_review(text, text, text, text, integer, bigint, text) to service_role;

create or replace function public.medifind_admin_remove_pharmacy(
  p_id uuid,
  p_version integer,
  p_actor_id bigint,
  p_actor_email text
) returns void
language plpgsql
set search_path = pg_catalog, public
as $$
declare
  v_pharmacy public.administration_pharmacyapplication%rowtype;
begin
  select * into v_pharmacy from public.administration_pharmacyapplication
    where id = p_id and status <> 'Archived' for update;
  if not found then raise exception using errcode = 'P0002', message = 'Pharmacy not found.'; end if;
  if v_pharmacy.version <> p_version then
    raise exception using errcode = '40001', message = 'This record changed. Refresh before removing it.';
  end if;
  update public.administration_pharmacyapplication
    set status = 'Archived', version = version + 1, updated_at = clock_timestamp()
    where id = p_id;
  update public.administration_medicinerequest
    set status = 'Archived', version = version + 1, updated_at = clock_timestamp()
    where pharmacy_id = p_id and status <> 'Archived';
  insert into public.administration_reviewevent
    (pharmacy_id, actor_id, actor_email, previous_status, status, notes)
    values (p_id, p_actor_id, p_actor_email, v_pharmacy.status, 'Archived', 'Pharmacy removed by staff.');
end;
$$;
revoke all on function public.medifind_admin_remove_pharmacy(uuid, integer, bigint, text) from public, anon, authenticated;
grant execute on function public.medifind_admin_remove_pharmacy(uuid, integer, bigint, text) to service_role;

create or replace function public.medifind_admin_set_location(
  p_id uuid,
  p_latitude numeric,
  p_longitude numeric,
  p_actor_id bigint,
  p_actor_email text
) returns integer
language plpgsql
set search_path = pg_catalog, public
as $$
declare
  v_pharmacy public.administration_pharmacyapplication%rowtype;
begin
  if p_latitude not between -90 and 90 or p_longitude not between -180 and 180 then
    raise exception using errcode = '22023', message = 'Enter valid map coordinates.';
  end if;
  select * into v_pharmacy from public.administration_pharmacyapplication
    where id = p_id and status <> 'Archived' for update;
  if not found then raise exception using errcode = 'P0002', message = 'Pharmacy not found.'; end if;
  update public.administration_pharmacyapplication
    set latitude = round(p_latitude, 6), longitude = round(p_longitude, 6), location_verified = true,
        version = version + 1, updated_at = clock_timestamp()
    where id = p_id returning version into v_pharmacy.version;
  insert into public.administration_reviewevent
    (pharmacy_id, actor_id, actor_email, previous_status, status, notes)
    values (p_id, p_actor_id, p_actor_email, v_pharmacy.status, v_pharmacy.status, 'Branch map coordinates verified by staff.');
  return v_pharmacy.version;
end;
$$;
revoke all on function public.medifind_admin_set_location(uuid, numeric, numeric, bigint, text) from public, anon, authenticated;
grant execute on function public.medifind_admin_set_location(uuid, numeric, numeric, bigint, text) to service_role;

create or replace function public.medifind_admin_review_rider(
  p_application_id bigint,
  p_status text,
  p_notes text,
  p_version integer,
  p_actor_id bigint
) returns jsonb
language plpgsql
set search_path = pg_catalog, public
as $$
declare
  v_application public.riders_riderapplication%rowtype;
  v_user public.accounts_customer%rowtype;
begin
  if p_status not in ('Approved', 'Rejected') then
    raise exception using errcode = '22023', message = 'Choose Approved or Rejected.';
  end if;
  if p_status = 'Rejected' and btrim(coalesce(p_notes, '')) = '' then
    raise exception using errcode = '22023', message = 'Explain why the application was rejected.';
  end if;
  if length(coalesce(p_notes, '')) > 1000 or p_version < 1 then
    raise exception using errcode = '22023', message = 'The review details are invalid.';
  end if;
  select * into v_application from public.riders_riderapplication where id = p_application_id for update;
  if not found then raise exception using errcode = 'P0002', message = 'Rider application not found.'; end if;
  select * into v_user from public.accounts_customer where id = v_application.user_id for update;
  if not found then raise exception using errcode = 'P0002', message = 'Applicant not found.'; end if;
  if v_application.status <> 'Pending' or v_application.version <> p_version then
    raise exception using errcode = '40001', message = 'This application changed. Refresh before reviewing it again.';
  end if;
  if p_status = 'Approved' then
    if not v_user.is_active then raise exception using errcode = '22023', message = 'An inactive account cannot be approved.'; end if;
    insert into public.riders_riderprofile (user_id, approved, vehicle, available)
      values (v_user.id, true, v_application.vehicle, false)
      on conflict (user_id) do update set approved = true, vehicle = excluded.vehicle, available = false;
  end if;
  update public.riders_riderapplication
    set status = p_status, notes = coalesce(p_notes, ''), reviewed_by_id = p_actor_id,
        reviewed_at = clock_timestamp(), version = version + 1
    where id = p_application_id;
  insert into public.riders_riderapplicationevent (application_id, actor_id, status, notes)
    values (p_application_id, p_actor_id, p_status, coalesce(p_notes, ''));
  return jsonb_build_object('id', p_application_id, 'status', p_status, 'version', p_version + 1);
end;
$$;
revoke all on function public.medifind_admin_review_rider(bigint, text, text, integer, bigint) from public, anon, authenticated;
grant execute on function public.medifind_admin_review_rider(bigint, text, text, integer, bigint) to service_role;
