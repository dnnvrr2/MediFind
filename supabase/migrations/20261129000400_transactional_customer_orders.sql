-- Canonicalize the customer intent used for safe idempotent order retries.
create function public.medifind_order_intent(p_data jsonb) returns jsonb
language sql immutable
set search_path = pg_catalog, public
as $$
  select jsonb_build_object(
    'pharmacy', p_data #>> '{pharmacy,id}',
    'method', p_data ->> 'method',
    'recipient', jsonb_build_object(
      'name', btrim(coalesce(p_data #>> '{recipient,name}', '')),
      'phone', btrim(coalesce(p_data #>> '{recipient,phone}', ''))
    ),
    'address', case when p_data ->> 'method' = 'delivery' then jsonb_build_object(
      'street', btrim(coalesce(p_data #>> '{address,street}', '')),
      'barangay', btrim(coalesce(p_data #>> '{address,barangay}', '')),
      'city', btrim(coalesce(p_data #>> '{address,city}', '')),
      'province', btrim(coalesce(p_data #>> '{address,province}', '')),
      'postalCode', btrim(coalesce(p_data #>> '{address,postalCode}', ''))
    ) else null end,
    'lines', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'medicine', line.value #>> '{medicine,id}',
          'quantity', line.value -> 'quantity',
          'approval', case when jsonb_typeof(line.value -> 'approval') = 'object' then jsonb_build_object(
            'prescriptionId', line.value #>> '{approval,prescriptionId}',
            'revision', line.value #> '{approval,revision}'
          ) else null end
        ) order by line.value #>> '{medicine,id}'
      )
      from jsonb_array_elements(coalesce(p_data -> 'lines', '[]'::jsonb)) as line(value)
    ), '[]'::jsonb)
  );
$$;
revoke all on function public.medifind_order_intent(jsonb) from public, anon, authenticated;
grant execute on function public.medifind_order_intent(jsonb) to service_role;

create function public.place_customer_order(
  p_customer_id bigint,
  p_external_id text,
  p_submission_key text,
  p_intent jsonb,
  p_method text,
  p_pharmacy_id uuid,
  p_recipient jsonb,
  p_address jsonb,
  p_lines jsonb,
  p_now_ms bigint,
  p_audit_note text,
  p_audit_payload text
) returns jsonb
language plpgsql
set search_path = pg_catalog, public
as $$
declare
  v_customer public.accounts_customer%rowtype;
  v_pharmacy public.administration_pharmacyapplication%rowtype;
  v_order public.customer_data_customerorder%rowtype;
  v_managed public.pharmacies_pharmacyorder%rowtype;
  v_inventory public.pharmacies_inventory%rowtype;
  v_medicine public.administration_medicinerequest%rowtype;
  v_review public.pharmacies_prescriptionreview%rowtype;
  v_prescription_external_id text;
  v_line jsonb;
  v_order_lines jsonb := '[]'::jsonb;
  v_line_data jsonb;
  v_pharmacy_data jsonb;
  v_allocations jsonb := '[]'::jsonb;
  v_address jsonb;
  v_fee numeric(10,2);
  v_subtotal numeric(12,2) := 0;
  v_total numeric(12,2);
  v_quantity integer;
  v_approved_quantity integer;
  v_consumed integer;
  v_now_ms bigint;
  v_created boolean := false;
begin
  if p_external_id is null or length(btrim(p_external_id)) not between 1 and 80 then
    raise exception using errcode = '22023', message = 'This order reference is not valid.';
  end if;
  if p_submission_key is null or length(p_submission_key) not between 1 and 120 then
    raise exception using errcode = '22023', message = 'A valid order submission key is required.';
  end if;
  if p_method not in ('pickup', 'delivery') then
    raise exception using errcode = '22023', message = 'Choose pickup or delivery.';
  end if;
  if jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) not between 1 and 100 then
    raise exception using errcode = '22023', message = 'Choose between 1 and 100 medicine lines.';
  end if;
  if jsonb_typeof(p_recipient) <> 'object'
     or btrim(coalesce(p_recipient ->> 'name', '')) = ''
     or btrim(coalesce(p_recipient ->> 'phone', '')) = '' then
    raise exception using errcode = '22023', message = 'Recipient name and phone are required.';
  end if;
  if p_method = 'delivery' and (
    jsonb_typeof(p_address) <> 'object'
    or btrim(coalesce(p_address ->> 'street', '')) = ''
    or btrim(coalesce(p_address ->> 'barangay', '')) = ''
    or btrim(coalesce(p_address ->> 'city', '')) = ''
  ) then
    raise exception using errcode = '22023', message = 'A complete delivery address is required.';
  end if;
  if (select count(*) from jsonb_array_elements(p_lines)) <>
     (select count(distinct value ->> 'medicine_id') from jsonb_array_elements(p_lines)) then
    raise exception using errcode = '22023', message = 'Each medicine can appear only once.';
  end if;

  select * into v_customer from public.accounts_customer where id = p_customer_id for update;
  if not found or not v_customer.is_active then
    raise exception using errcode = '42501', message = 'This account is not active.';
  end if;

  -- Retry by submission key first, then by the client order reference.
  select * into v_order from public.customer_data_customerorder
    where owner_id = p_customer_id and submission_key = p_submission_key
    limit 1 for update;
  if not found then
    select * into v_order from public.customer_data_customerorder
      where owner_id = p_customer_id and external_id = p_external_id
      limit 1 for update;
  end if;
  if found then
    if public.medifind_order_intent(v_order.data) <> p_intent then
      raise exception using errcode = '40001', message = 'This checkout reference was already used for different details. Start a new checkout.';
    end if;
    select * into v_managed from public.pharmacies_pharmacyorder where order_id = v_order.id for update;
    if not found then
      raise exception using errcode = '22023', message = 'This order reference is no longer available.';
    end if;
    return jsonb_build_object('created', false, 'order', jsonb_build_object(
      'id', v_order.id, 'external_id', v_order.external_id, 'data', v_order.data,
      'created_at', v_order.created_at, 'updated_at', v_order.updated_at
    ));
  end if;

  select * into v_pharmacy from public.administration_pharmacyapplication
    where id = p_pharmacy_id for update;
  if not found or v_pharmacy.status <> 'Approved' then
    raise exception using errcode = '22023', message = 'Choose an approved pharmacy.';
  end if;
  if not v_pharmacy.accepts_orders then
    raise exception using errcode = '22023', message = 'This pharmacy is currently closed to orders.';
  end if;

  v_fee := case when p_method = 'delivery' then 50.00 else 0.00 end;
  v_now_ms := coalesce(p_now_ms, floor(extract(epoch from clock_timestamp()) * 1000)::bigint);
  v_address := case when p_method = 'delivery' then p_address else null end;
  v_pharmacy_data := jsonb_build_object(
    'id', v_pharmacy.id,
    'name', v_pharmacy.name,
    'address', v_pharmacy.address,
    'phone', v_pharmacy.phone,
    'contactNumbers', case
      when jsonb_typeof(v_pharmacy.contact_numbers) = 'array' and jsonb_array_length(v_pharmacy.contact_numbers) > 0 then v_pharmacy.contact_numbers
      when coalesce(v_pharmacy.phone, '') <> '' then jsonb_build_array(v_pharmacy.phone)
      else '[]'::jsonb end,
    'hours', coalesce(nullif(v_pharmacy.hours, ''), 'Confirm hours with the pharmacy'),
    'live', true,
    'isOpen', v_pharmacy.is_open,
    'acceptsOrders', v_pharmacy.accepts_orders,
    'point', case when v_pharmacy.location_verified and v_pharmacy.latitude is not null and v_pharmacy.longitude is not null
      then jsonb_build_object('lat', v_pharmacy.latitude, 'lon', v_pharmacy.longitude) else null end
  );

  for v_line in select value from jsonb_array_elements(p_lines) order by value ->> 'medicine_id' loop
    begin
      v_quantity := (v_line ->> 'quantity')::integer;
    exception when others then
      raise exception using errcode = '22023', message = 'Quantity must be a positive whole number up to 100.';
    end;
    if v_quantity < 1 or v_quantity > 100 then
      raise exception using errcode = '22023', message = 'Quantity must be a positive whole number up to 100.';
    end if;

    select i.* into v_inventory
      from public.pharmacies_inventory i
      where i.medicine_id = (v_line ->> 'medicine_id')::uuid
      for update;
    if not found then
      raise exception using errcode = '22023', message = 'A medicine is unavailable or does not have enough stock.';
    end if;
    select m.* into v_medicine
      from public.administration_medicinerequest m
      where m.id = v_inventory.medicine_id
        and m.pharmacy_id = v_pharmacy.id
        and m.status = 'Approved';
    if not found or not v_inventory.available or v_quantity > v_inventory.stock - v_inventory.reserved then
      raise exception using errcode = '22023', message = 'A medicine is unavailable or does not have enough stock.';
    end if;
    if coalesce(v_medicine.generic, '') = '' or coalesce(v_medicine.strength, '') = '' or coalesce(v_medicine.form, '') = '' then
      raise exception using errcode = '22023', message = 'This medicine is not available for ordering.';
    end if;

    v_line_data := jsonb_build_object(
      'medicine', jsonb_build_object(
        'id', v_line ->> 'public_id', 'name', v_medicine.name, 'generic', v_medicine.generic,
        'strength', v_medicine.strength, 'form', v_medicine.form, 'unit', v_medicine.unit,
        'prescription', v_medicine.prescription, 'category', 'Pharmacy catalog',
        'description', 'Confirm suitability and directions with your pharmacist.', 'live', true
      ),
      'quantity', v_quantity,
      'unitPrice', v_inventory.price,
      'subtotal', v_inventory.price * v_quantity
    );

    if v_medicine.prescription or v_line ? 'review_id' then
      if not (v_line ? 'review_id') or (v_line ->> 'review_id') is null then
        raise exception using errcode = '22023', message = 'Pharmacist approval is required for this medicine.';
      end if;
      begin
        v_approved_quantity := (v_line ->> 'approved_quantity')::integer;
      exception when others then
        raise exception using errcode = '22023', message = 'Pharmacist approval is required for this medicine.';
      end;
      select r.* into v_review
        from public.pharmacies_prescriptionreview r
        join public.customer_data_customerprescription p on p.id = r.prescription_id
        where r.id = (v_line ->> 'review_id')::bigint
          and p.owner_id = p_customer_id
          and r.pharmacy_id = v_pharmacy.id
          and r.status in ('approved', 'partially_approved')
        for update of r;
      if not found or v_review.revision <> (v_line ->> 'revision')::integer then
        raise exception using errcode = '22023', message = 'This prescription approval is missing or outdated.';
      end if;
      select p.external_id into v_prescription_external_id
        from public.customer_data_customerprescription p
        where p.id = v_review.prescription_id and p.owner_id = p_customer_id;
      if not found then
        raise exception using errcode = '22023', message = 'This prescription approval is missing or outdated.';
      end if;
      select coalesce(sum(a.quantity), 0)::integer into v_consumed
        from public.pharmacies_orderallocation a
        where a.prescription_id = v_review.id
          and a.prescription_revision = v_review.revision
          and a.inventory_id = v_inventory.id;
      if v_quantity > v_approved_quantity - v_consumed then
        raise exception using errcode = '22023', message = 'This quantity exceeds the remaining pharmacist approval.';
      end if;
      v_line_data := v_line_data || jsonb_build_object('approval', jsonb_build_object(
        'prescriptionId', v_prescription_external_id,
        'revision', v_review.revision,
        'pharmacyId', v_pharmacy.id,
        'medicineId', v_line ->> 'public_id',
        'quantity', v_quantity,
        'reviewedAt', floor(extract(epoch from coalesce(v_review.reviewed_at, clock_timestamp())) * 1000)::bigint
      ));
    else
      v_review := null;
    end if;

    v_subtotal := v_subtotal + v_inventory.price * v_quantity;
    v_order_lines := v_order_lines || jsonb_build_array(v_line_data);
    v_allocations := v_allocations || jsonb_build_array(jsonb_build_object(
      'inventory_id', v_inventory.id,
      'quantity', v_quantity,
      'price', v_inventory.price,
      'review_id', nullif(v_line ->> 'review_id', '')::bigint,
      'revision', nullif(v_line ->> 'revision', '')::integer
    ));
  end loop;

  v_total := v_subtotal + v_fee;
  v_order.data := jsonb_build_object(
    'id', p_external_id, 'submissionKey', p_submission_key, 'managed', true,
    'createdAt', v_now_ms, 'updatedAt', v_now_ms, 'status', 'awaiting_confirmation',
    'method', p_method, 'pharmacy', v_pharmacy_data, 'lines', v_order_lines,
    'recipient', p_recipient, 'address', v_address,
    'subtotal', v_subtotal, 'deliveryFee', v_fee, 'total', v_total,
    'payment', case when p_method = 'delivery' then 'Cash on delivery' else 'Pay at pickup' end,
    'events', jsonb_build_array(jsonb_build_object('status', 'awaiting_confirmation', 'at', v_now_ms, 'note', 'Submitted to the pharmacy.'))
  );
  insert into public.customer_data_customerorder (owner_id, external_id, submission_key, data)
    values (p_customer_id, p_external_id, p_submission_key, v_order.data)
    returning * into v_order;
  insert into public.pharmacies_pharmacyorder (order_id, pharmacy_id, version, reservation)
    values (v_order.id, v_pharmacy.id, 1, 'none')
    returning * into v_managed;

  for v_line in select value from jsonb_array_elements(v_allocations) order by (value ->> 'inventory_id')::bigint loop
    insert into public.pharmacies_orderallocation (
      order_id, inventory_id, quantity, price, prescription_id, prescription_revision
    ) values (
      v_managed.id,
      (v_line ->> 'inventory_id')::bigint,
      (v_line ->> 'quantity')::integer,
      (v_line ->> 'price')::numeric,
      nullif(v_line ->> 'review_id', '')::bigint,
      nullif(v_line ->> 'revision', '')::integer
    );
  end loop;

  insert into public.pharmacies_pharmacyaudit (pharmacy_id, actor_id, action, target, note, payload)
    values (v_pharmacy.id, p_customer_id, 'Order submitted', p_external_id, p_audit_note, to_jsonb(p_audit_payload));
  insert into public.customer_data_customernotification (owner_id, kind, reference, status, event_key)
    values (p_customer_id, 'order', p_external_id, 'awaiting_confirmation', 'order:' || p_external_id || ':awaiting_confirmation:' || v_now_ms::text)
    on conflict (owner_id, event_key) do nothing;

  return jsonb_build_object('created', true, 'order', jsonb_build_object(
    'id', v_order.id, 'external_id', v_order.external_id, 'data', v_order.data,
    'created_at', v_order.created_at, 'updated_at', v_order.updated_at
  ));
end;
$$;
revoke all on function public.place_customer_order(bigint, text, text, jsonb, text, uuid, jsonb, jsonb, jsonb, bigint, text, text) from public, anon, authenticated;
grant execute on function public.place_customer_order(bigint, text, text, jsonb, text, uuid, jsonb, jsonb, jsonb, bigint, text, text) to service_role;

create function public.cancel_customer_order(
  p_customer_id bigint,
  p_external_id text,
  p_now_ms bigint,
  p_audit_note text,
  p_audit_payload text
) returns jsonb
language plpgsql
set search_path = pg_catalog, public
as $$
declare
  v_order public.customer_data_customerorder%rowtype;
  v_managed public.pharmacies_pharmacyorder%rowtype;
  v_line record;
  v_now_ms bigint := coalesce(p_now_ms, floor(extract(epoch from clock_timestamp()) * 1000)::bigint);
begin
  select * into v_order from public.customer_data_customerorder
    where owner_id = p_customer_id and external_id = p_external_id for update;
  if not found then raise exception using errcode = 'P0002', message = 'Not found.'; end if;
  select * into v_managed from public.pharmacies_pharmacyorder where order_id = v_order.id for update;
  if not found then raise exception using errcode = '22023', message = 'This order cannot be cancelled.'; end if;
  if v_order.data ->> 'status' = 'cancelled' then
    return jsonb_build_object('created', false, 'order', jsonb_build_object(
      'id', v_order.id, 'external_id', v_order.external_id, 'data', v_order.data,
      'created_at', v_order.created_at, 'updated_at', v_order.updated_at
    ));
  end if;
  if v_order.data ->> 'status' <> 'awaiting_confirmation' then
    raise exception using errcode = '40001', message = 'This order can no longer be cancelled.';
  end if;

  if v_managed.reservation = 'held' then
    for v_line in select inventory_id, quantity from public.pharmacies_orderallocation where order_id = v_managed.id order by inventory_id loop
      update public.pharmacies_inventory
        set reserved = reserved - v_line.quantity, version = version + 1, updated_at = clock_timestamp()
        where id = v_line.inventory_id and reserved >= v_line.quantity;
      if not found then raise exception using errcode = '40001', message = 'The stock reservation changed. Refresh and try again.'; end if;
    end loop;
    v_managed.reservation := 'released';
  end if;

  v_order.data := jsonb_set(v_order.data, '{status}', '"cancelled"'::jsonb, true);
  v_order.data := jsonb_set(v_order.data, '{updatedAt}', to_jsonb(v_now_ms), true);
  v_order.data := jsonb_set(v_order.data, '{events}',
    coalesce(v_order.data -> 'events', '[]'::jsonb) || jsonb_build_array(jsonb_build_object(
      'status', 'cancelled', 'at', v_now_ms, 'note', 'Cancelled by customer.'
    )), true);
  update public.customer_data_customerorder set data = v_order.data, updated_at = clock_timestamp() where id = v_order.id returning * into v_order;
  update public.pharmacies_pharmacyorder set version = version + 1, reservation = v_managed.reservation where id = v_managed.id;

  insert into public.pharmacies_pharmacyaudit (pharmacy_id, actor_id, action, target, note, payload)
    values (v_managed.pharmacy_id, p_customer_id, 'Order cancelled', p_external_id, p_audit_note, to_jsonb(p_audit_payload));
  insert into public.customer_data_customernotification (owner_id, kind, reference, status, event_key)
    values (p_customer_id, 'order', p_external_id, 'cancelled', 'order:' || p_external_id || ':cancelled:' || v_now_ms::text)
    on conflict (owner_id, event_key) do nothing;
  return jsonb_build_object('created', false, 'order', jsonb_build_object(
    'id', v_order.id, 'external_id', v_order.external_id, 'data', v_order.data,
    'created_at', v_order.created_at, 'updated_at', v_order.updated_at
  ));
end;
$$;
revoke all on function public.cancel_customer_order(bigint, text, bigint, text, text) from public, anon, authenticated;
grant execute on function public.cancel_customer_order(bigint, text, bigint, text, text) to service_role;
