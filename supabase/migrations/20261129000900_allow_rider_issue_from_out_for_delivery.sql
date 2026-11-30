-- Allow riders to report an issue while a delivery is out for delivery.
create or replace function public.medifind_transition_rider_delivery(
  p_delivery_id uuid,
  p_rider_id bigint,
  p_actor_id bigint,
  p_status text,
  p_note text,
  p_confirmation_verified boolean,
  p_proof_path text,
  p_cash_collected boolean,
  p_issue_report boolean,
  p_now timestamptz,
  p_audit_note text,
  p_audit_payload text
) returns jsonb
language plpgsql
set search_path = pg_catalog, public
as $$
declare
  v_delivery public.riders_riderdelivery%rowtype;
  v_managed public.pharmacies_pharmacyorder%rowtype;
  v_order public.customer_data_customerorder%rowtype;
  v_data jsonb;
  v_previous text;
  v_state text;
  v_label text;
  v_note text := left(coalesce(p_note, ''), 500);
  v_now timestamptz := coalesce(p_now, clock_timestamp());
  v_now_ms bigint;
  v_line record;
begin
  select * into v_delivery from public.riders_riderdelivery
    where id = p_delivery_id and rider_id = p_rider_id for update;
  if not found then raise exception using errcode = 'P0002', message = 'Delivery not found.'; end if;
  if v_delivery.status = 'unsuccessful' and p_status in ('accepted', 'returning') then
    raise exception using errcode = '42501', message = 'Dispatch must approve retries or returns.';
  end if;
  if not (
    (v_delivery.status = 'offered' and p_status in ('accepted', 'declined'))
    or (v_delivery.status = 'accepted' and p_status = 'at_pharmacy')
    or (v_delivery.status = 'at_pharmacy' and p_status = 'picked_up')
    or (v_delivery.status = 'picked_up' and p_status = 'out_for_delivery')
    or (v_delivery.status = 'out_for_delivery' and p_status in ('delivered', 'unsuccessful'))
    or (v_delivery.status = 'returning' and p_status = 'returned')
    or (p_issue_report and p_status = 'unsuccessful' and v_delivery.status in ('accepted', 'at_pharmacy', 'picked_up', 'out_for_delivery'))
  ) then
    raise exception using errcode = '22023', message = 'This action is not available for the delivery''s current status.';
  end if;
  if p_status = 'unsuccessful' and btrim(v_note) = '' then
    raise exception using errcode = '22023', message = 'Enter the delivery issue.';
  end if;
  if p_status = 'delivered' then
    if not p_confirmation_verified or coalesce(p_proof_path, '') = '' then
      raise exception using errcode = '22023', message = 'Customer confirmation and delivery proof are required.';
    end if;
    if lower(v_delivery.payment_method) in ('cod', 'cash_on_delivery') and not coalesce(p_cash_collected, false) then
      raise exception using errcode = '22023', message = 'Confirm that the cash due was collected before completing delivery.';
    end if;
    update public.riders_riderdelivery set status = p_status, notes = coalesce(nullif(btrim(v_note), ''), notes),
      proof = p_proof_path, cash_collected = (lower(v_delivery.payment_method) not in ('cod', 'cash_on_delivery') or p_cash_collected),
      confirmation_attempts = 0, confirmation_locked_until = null, completed_at = v_now, updated_at = v_now
      where id = p_delivery_id returning * into v_delivery;
  else
    update public.riders_riderdelivery set status = p_status, notes = coalesce(nullif(btrim(v_note), ''), notes),
      completed_at = case when p_status in ('returned', 'cancelled') then v_now else completed_at end, updated_at = v_now
      where id = p_delivery_id returning * into v_delivery;
  end if;
  insert into public.riders_deliveryevent (delivery_id, actor_id, status, note)
    values (p_delivery_id, p_actor_id, p_status, left(v_note, 500));

  select * into v_managed from public.pharmacies_pharmacyorder where order_id = v_delivery.order_id for update;
  if found then
    select * into v_order from public.customer_data_customerorder where id = v_delivery.order_id for update;
    if v_order.data ->> 'status' in ('cancelled', 'rejected', 'collected', 'delivered', 'returned') then
      raise exception using errcode = '40001', message = 'This order has already closed. Its delivery cannot be advanced.';
    end if;
    v_data := v_order.data;
    v_previous := v_data ->> 'status';
    v_state := case p_status
      when 'offered' then 'ready_for_collection'
      when 'declined' then 'ready_for_collection'
      when 'cancelled' then 'ready_for_collection'
      when 'accepted' then 'ready_for_collection'
      when 'at_pharmacy' then 'ready_for_collection'
      when 'picked_up' then 'rider_collected'
      when 'out_for_delivery' then 'out_for_delivery'
      when 'delivered' then 'delivered'
      when 'unsuccessful' then 'delivery_issue'
      when 'returning' then 'returning'
      when 'returned' then 'returned'
      else null end;
    if p_status in ('accepted', 'at_pharmacy') and v_previous in ('delivery_issue', 'delivery_retry') then v_state := 'delivery_retry'; end if;
    v_label := case p_status
      when 'offered' then 'Offered'
      when 'accepted' then 'Accepted'
      when 'at_pharmacy' then 'At pharmacy'
      when 'picked_up' then 'Picked up'
      when 'out_for_delivery' then 'Out for delivery'
      when 'delivered' then 'Delivered'
      when 'unsuccessful' then 'Unsuccessful'
      when 'returning' then 'Returning to pharmacy'
      when 'returned' then 'Returned'
      when 'declined' then 'Declined'
      when 'cancelled' then 'Cancelled'
      else p_status end;
    if v_state is not null then
      v_now_ms := floor(extract(epoch from v_now) * 1000)::bigint;
      v_data := jsonb_set(v_data, '{status}', to_jsonb(v_state), true);
      v_data := jsonb_set(v_data, '{updatedAt}', to_jsonb(v_now_ms), true);
      v_data := jsonb_set(v_data, '{events}', coalesce(v_data -> 'events', '[]'::jsonb) || jsonb_build_array(jsonb_build_object(
        'status', v_state, 'at', v_now_ms, 'note', 'Rider status: ' || v_label
      )), true);
      update public.customer_data_customerorder set data = v_data, updated_at = v_now where id = v_order.id;
      if v_state <> v_previous then
        insert into public.customer_data_customernotification (owner_id, kind, reference, status, event_key)
          values (v_order.owner_id, 'order', v_order.external_id, v_state, 'order:' || v_order.external_id || ':' || v_state || ':' || v_now_ms::text)
          on conflict (owner_id, event_key) do nothing;
      end if;
    end if;
    if p_status in ('delivered', 'returned') and v_managed.reservation = 'held' then
      for v_line in select a.inventory_id, a.quantity from public.pharmacies_orderallocation a
        where a.order_id = v_managed.id order by a.inventory_id loop
        update public.pharmacies_inventory set reserved = reserved - v_line.quantity, stock = stock - v_line.quantity,
          version = version + 1, updated_at = v_now where id = v_line.inventory_id and reserved >= v_line.quantity and stock >= v_line.quantity;
        if not found then raise exception using errcode = '40001', message = 'The stock reservation changed. Contact dispatch before closing this delivery.'; end if;
      end loop;
      update public.pharmacies_pharmacyorder set version = version + 1, reservation = 'consumed' where id = v_managed.id;
    else
      update public.pharmacies_pharmacyorder set version = version + 1 where id = v_managed.id;
    end if;
    insert into public.pharmacies_pharmacyaudit (pharmacy_id, actor_id, action, target, note, payload)
      values (v_managed.pharmacy_id, p_actor_id, 'Rider ' || p_status, v_order.external_id, p_audit_note, to_jsonb(p_audit_payload));
  end if;
  return to_jsonb(v_delivery);
end;
$$;
revoke all on function public.medifind_transition_rider_delivery(uuid, bigint, bigint, text, text, boolean, text, boolean, boolean, timestamptz, text, text) from public, anon, authenticated;
grant execute on function public.medifind_transition_rider_delivery(uuid, bigint, bigint, text, text, boolean, text, boolean, boolean, timestamptz, text, text) to service_role;
