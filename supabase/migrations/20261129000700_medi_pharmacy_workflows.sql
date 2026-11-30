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
  if not found then raise exception using errcode = 'P0002', message = 'Prescription review not found.'; end if;
  if v_review.version <> p_version or v_review.status <> 'pending' then
    raise exception using errcode = '40001', message = 'This prescription has changed or has already been reviewed.';
  end if;
  update public.pharmacies_prescriptionreview set
    status = p_status, approved = p_approved, note = p_note, reviewer_id = p_actor_id,
    reviewed_at = p_updated_at, version = version + 1
    where id = p_review_id and version = p_version;
  update public.customer_data_customerprescription set data = p_prescription_data, updated_at = p_updated_at
    where id = v_review.prescription_id;
  if not found then raise exception using errcode = 'P0002', message = 'Prescription not found.'; end if;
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

create or replace function public.medifind_pharmacy_order_action(
  p_pharmacy_order_id bigint,
  p_pharmacy_id uuid,
  p_actor_id bigint,
  p_version integer,
  p_status text,
  p_note text,
  p_now_ms bigint,
  p_audit_note text,
  p_audit_payload text
) returns jsonb
language plpgsql
set search_path = pg_catalog, public
as $$
declare
  v_managed public.pharmacies_pharmacyorder%rowtype;
  v_order public.customer_data_customerorder%rowtype;
  v_data jsonb;
  v_previous text;
  v_line record;
  v_reservation text;
  v_at bigint := coalesce(p_now_ms, floor(extract(epoch from clock_timestamp()) * 1000)::bigint);
begin
  select * into v_managed from public.pharmacies_pharmacyorder
    where id = p_pharmacy_order_id and pharmacy_id = p_pharmacy_id for update;
  if not found then raise exception using errcode = 'P0002', message = 'Order not found.'; end if;
  if v_managed.version <> p_version then raise exception using errcode = '40001', message = 'This record changed. Refresh before updating it again.'; end if;
  select * into v_order from public.customer_data_customerorder where id = v_managed.order_id for update;
  if not found then raise exception using errcode = 'P0002', message = 'Order not found.'; end if;
  v_data := v_order.data;
  v_previous := v_data ->> 'status';
  if not (
    (v_previous = 'awaiting_confirmation' and p_status in ('confirmed', 'rejected'))
    or (v_previous = 'confirmed' and p_status = 'preparing')
    or (v_previous = 'preparing' and p_status = case when v_data ->> 'method' = 'pickup' then 'ready_for_pickup' else 'ready_for_collection' end)
    or (v_previous = 'ready_for_pickup' and p_status = 'collected')
  ) then raise exception using errcode = '40001', message = 'This action is not available for the current order status.'; end if;
  if p_status = 'rejected' and btrim(coalesce(p_note, '')) = '' then
    raise exception using errcode = '22023', message = 'Enter a reason.';
  end if;

  v_reservation := v_managed.reservation;
  if p_status = 'confirmed' then
    for v_line in select a.inventory_id, a.quantity from public.pharmacies_orderallocation a
      where a.order_id = v_managed.id order by a.inventory_id loop
      perform 1 from public.pharmacies_inventory i where i.id = v_line.inventory_id for update;
      if not found then raise exception using errcode = '40001', message = 'Inventory changed. Refresh and try again.'; end if;
      update public.pharmacies_inventory i set reserved = i.reserved + v_line.quantity, version = i.version + 1, updated_at = clock_timestamp()
        where i.id = v_line.inventory_id and i.available = true and i.stock - i.reserved >= v_line.quantity;
      if not found then raise exception using errcode = '22023', message = 'Insufficient available stock. Update inventory or reject the order.'; end if;
    end loop;
    v_reservation := 'held';
  elsif p_status = 'rejected' or p_status = 'collected' then
    if v_reservation = 'held' then
      for v_line in select a.inventory_id, a.quantity from public.pharmacies_orderallocation a
        where a.order_id = v_managed.id order by a.inventory_id loop
        update public.pharmacies_inventory i
          set reserved = i.reserved - v_line.quantity,
              stock = case when p_status = 'collected' then i.stock - v_line.quantity else i.stock end,
              version = i.version + 1, updated_at = clock_timestamp()
          where i.id = v_line.inventory_id and i.reserved >= v_line.quantity
            and (p_status <> 'collected' or i.stock >= v_line.quantity);
        if not found then raise exception using errcode = '40001', message = 'The stock reservation changed. Refresh and try again.'; end if;
      end loop;
      v_reservation := case when p_status = 'collected' then 'consumed' else 'released' end;
    end if;
  end if;
  v_data := jsonb_set(v_data, '{status}', to_jsonb(p_status), true);
  v_data := jsonb_set(v_data, '{updatedAt}', to_jsonb(v_at), true);
  v_data := jsonb_set(v_data, '{events}', coalesce(v_data -> 'events', '[]'::jsonb) || jsonb_build_array(jsonb_build_object(
    'status', p_status, 'at', v_at, 'note', coalesce(nullif(btrim(p_note), ''), 'Pharmacy updated the order.')
  )), true);
  update public.customer_data_customerorder set data = v_data, updated_at = clock_timestamp() where id = v_order.id;
  update public.pharmacies_pharmacyorder set version = version + 1, reservation = v_reservation where id = v_managed.id;
  insert into public.pharmacies_pharmacyaudit (pharmacy_id, actor_id, action, target, note, payload)
    values (p_pharmacy_id, p_actor_id, 'Order ' || p_status, v_order.external_id, p_audit_note, to_jsonb(p_audit_payload));
  insert into public.customer_data_customernotification (owner_id, kind, reference, status, event_key)
    values (v_order.owner_id, 'order', v_order.external_id, p_status, 'order:' || v_order.external_id || ':' || p_status || ':' || v_at::text)
    on conflict (owner_id, event_key) do nothing;
  return jsonb_build_object('id', v_managed.id, 'version', v_managed.version + 1, 'reservation', v_reservation, 'data', v_data);
end;
$$;
revoke all on function public.medifind_pharmacy_order_action(bigint, uuid, bigint, integer, text, text, bigint, text, text) from public, anon, authenticated;
grant execute on function public.medifind_pharmacy_order_action(bigint, uuid, bigint, integer, text, text, bigint, text, text) to service_role;

create or replace function public.medifind_pharmacy_order_undo(
  p_pharmacy_order_id bigint,
  p_pharmacy_id uuid,
  p_actor_id bigint,
  p_version integer,
  p_expected_status text,
  p_now_ms bigint,
  p_audit_note text,
  p_audit_payload text
) returns jsonb
language plpgsql
set search_path = pg_catalog, public
as $$
declare
  v_managed public.pharmacies_pharmacyorder%rowtype;
  v_order public.customer_data_customerorder%rowtype;
  v_data jsonb;
  v_events jsonb;
  v_count integer;
  v_previous text;
  v_line record;
  v_reservation text;
  v_at bigint := coalesce(p_now_ms, floor(extract(epoch from clock_timestamp()) * 1000)::bigint);
begin
  select * into v_managed from public.pharmacies_pharmacyorder
    where id = p_pharmacy_order_id and pharmacy_id = p_pharmacy_id for update;
  if not found then raise exception using errcode = 'P0002', message = 'Order not found.'; end if;
  if v_managed.version <> p_version then raise exception using errcode = '40001', message = 'This order changed after that update, so it cannot be undone.'; end if;
  select * into v_order from public.customer_data_customerorder where id = v_managed.order_id for update;
  v_data := v_order.data;
  v_events := coalesce(v_data -> 'events', '[]'::jsonb);
  v_count := jsonb_array_length(v_events);
  v_previous := case when v_count >= 2 then v_events -> (v_count - 2) ->> 'status' else null end;
  if v_data ->> 'status' <> p_expected_status or v_count = 0 or v_events -> (v_count - 1) ->> 'status' <> p_expected_status then
    raise exception using errcode = '40001', message = 'This order changed after that update, so it cannot be undone.';
  end if;
  if not (
    (p_expected_status = 'confirmed' and v_previous = 'awaiting_confirmation')
    or (p_expected_status = 'preparing' and v_previous = 'confirmed')
    or (p_expected_status = 'ready_for_pickup' and v_previous = 'preparing')
    or (p_expected_status = 'ready_for_collection' and v_previous = 'preparing')
  ) then raise exception using errcode = '40001', message = 'Only the latest reversible pharmacy progress update can be undone.'; end if;
  if p_expected_status = 'ready_for_collection' and exists (
    select 1 from public.riders_riderdelivery d where d.order_id = v_order.id and d.status not in ('declined', 'cancelled')
  ) then raise exception using errcode = '40001', message = 'A rider has already been assigned. This update cannot be undone.'; end if;

  v_reservation := v_managed.reservation;
  if p_expected_status = 'confirmed' then
    if v_reservation <> 'held' then raise exception using errcode = '40001', message = 'The stock reservation has changed. This update cannot be undone.'; end if;
    for v_line in select a.inventory_id, a.quantity from public.pharmacies_orderallocation a
      where a.order_id = v_managed.id order by a.inventory_id loop
      update public.pharmacies_inventory set reserved = reserved - v_line.quantity, version = version + 1, updated_at = clock_timestamp()
        where id = v_line.inventory_id and reserved >= v_line.quantity;
      if not found then raise exception using errcode = '40001', message = 'The stock reservation has changed. This update cannot be undone.'; end if;
    end loop;
    v_reservation := 'released';
  end if;
  v_events := v_events - (v_count - 1);
  v_data := jsonb_set(v_data, '{status}', to_jsonb(v_previous), true);
  v_data := jsonb_set(v_data, '{updatedAt}', to_jsonb(v_at), true);
  v_data := jsonb_set(v_data, '{events}', v_events, true);
  update public.customer_data_customerorder set data = v_data, updated_at = clock_timestamp() where id = v_order.id;
  update public.pharmacies_pharmacyorder set version = version + 1, reservation = v_reservation where id = v_managed.id;
  insert into public.pharmacies_pharmacyaudit (pharmacy_id, actor_id, action, target, note, payload)
    values (p_pharmacy_id, p_actor_id, 'Order progress undone', v_order.external_id, p_audit_note, to_jsonb(p_audit_payload));
  insert into public.customer_data_customernotification (owner_id, kind, reference, status, event_key)
    values (v_order.owner_id, 'order', v_order.external_id, v_previous, 'order:' || v_order.external_id || ':' || v_previous || ':' || v_at::text)
    on conflict (owner_id, event_key) do nothing;
  return jsonb_build_object('id', v_managed.id, 'version', v_managed.version + 1, 'reservation', v_reservation, 'data', v_data);
end;
$$;
revoke all on function public.medifind_pharmacy_order_undo(bigint, uuid, bigint, integer, text, bigint, text, text) from public, anon, authenticated;
grant execute on function public.medifind_pharmacy_order_undo(bigint, uuid, bigint, integer, text, bigint, text, text) to service_role;

create or replace function public.medifind_assign_rider(
  p_pharmacy_order_id bigint,
  p_pharmacy_id uuid,
  p_actor_id bigint,
  p_version integer,
  p_rider_id bigint,
  p_now timestamptz,
  p_audit_note text,
  p_audit_payload text
) returns jsonb
language plpgsql
set search_path = pg_catalog, public
as $$
declare
  v_managed public.pharmacies_pharmacyorder%rowtype;
  v_order public.customer_data_customerorder%rowtype;
  v_pharmacy public.administration_pharmacyapplication%rowtype;
  v_rider public.riders_riderprofile%rowtype;
  v_user public.accounts_customer%rowtype;
  v_delivery public.riders_riderdelivery%rowtype;
begin
  select * into v_managed from public.pharmacies_pharmacyorder
    where id = p_pharmacy_order_id and pharmacy_id = p_pharmacy_id for update;
  if not found then raise exception using errcode = 'P0002', message = 'Order not found.'; end if;
  if v_managed.version <> p_version then raise exception using errcode = '40001', message = 'This record changed. Refresh before dispatching it again.'; end if;
  select * into v_order from public.customer_data_customerorder where id = v_managed.order_id for update;
  select * into v_pharmacy from public.administration_pharmacyapplication where id = v_managed.pharmacy_id;
  if v_pharmacy.status <> 'Approved' or v_order.data ->> 'method' <> 'delivery'
    or v_order.data ->> 'status' <> 'ready_for_collection' or v_managed.reservation <> 'held' then
    raise exception using errcode = '40001', message = 'The pharmacy must accept, reserve, prepare, and mark this order ready before dispatch.';
  end if;
  if exists (select 1 from public.riders_riderdelivery d where d.order_id = v_order.id and d.status not in ('declined', 'cancelled')) then
    raise exception using errcode = '40001', message = 'This order already has an active or completed rider assignment.';
  end if;
  select * into v_rider from public.riders_riderprofile where id = p_rider_id for update;
  if not found or not v_rider.approved or not v_rider.available then
    raise exception using errcode = '22023', message = 'Choose an available approved rider.';
  end if;
  select * into v_user from public.accounts_customer where id = v_rider.user_id;
  if not found or not v_user.is_active then raise exception using errcode = '22023', message = 'Choose an available approved rider.'; end if;
  insert into public.riders_riderdelivery (
    rider_id, order_id, status, customer_name, customer_phone, delivery_address, pharmacy_name, pharmacy_address,
    payment_method, amount_due, cash_collected, confirmation_attempts, notes, created_at, updated_at
  ) values (
    v_rider.id, v_order.id, 'offered', v_order.data #>> '{recipient,name}', v_order.data #>> '{recipient,phone}',
    coalesce(v_order.data -> 'address', '{}'::jsonb), v_pharmacy.name, v_pharmacy.address,
    'cod', (v_order.data ->> 'total')::numeric, false, 0, '', coalesce(p_now, clock_timestamp()), coalesce(p_now, clock_timestamp())
  ) returning * into v_delivery;
  insert into public.riders_deliveryevent (delivery_id, actor_id, status, note)
    values (v_delivery.id, p_actor_id, 'offered', 'Assigned for sealed package collection.');
  update public.pharmacies_pharmacyorder set version = version + 1 where id = v_managed.id;
  insert into public.pharmacies_pharmacyaudit (pharmacy_id, actor_id, action, target, note, payload)
    values (p_pharmacy_id, p_actor_id, 'Rider assigned', v_order.external_id, p_audit_note, to_jsonb(p_audit_payload));
  return jsonb_build_object('id', v_managed.id, 'version', v_managed.version + 1, 'delivery_id', v_delivery.id);
end;
$$;
revoke all on function public.medifind_assign_rider(bigint, uuid, bigint, integer, bigint, timestamptz, text, text) from public, anon, authenticated;
grant execute on function public.medifind_assign_rider(bigint, uuid, bigint, integer, bigint, timestamptz, text, text) to service_role;
