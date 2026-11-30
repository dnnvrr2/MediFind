create or replace function public.medifind_confirm_stock_import(
  p_batch_id uuid,
  p_pharmacy_id uuid,
  p_actor_id bigint,
  p_version integer,
  p_now timestamptz,
  p_audit_note text,
  p_audit_payload text
) returns jsonb
language plpgsql
set search_path = pg_catalog, public
as $$
declare
  v_batch public.pharmacies_stockimport%rowtype;
  v_item jsonb;
  v_medicine public.administration_medicinerequest%rowtype;
  v_inventory public.pharmacies_inventory%rowtype;
  v_current_version integer;
  v_imported integer;
begin
  select * into v_batch from public.pharmacies_stockimport
    where id = p_batch_id and pharmacy_id = p_pharmacy_id and actor_id = p_actor_id
    for update;
  if not found then raise exception using errcode = '22023', message = 'This import is not available to this account.'; end if;
  if v_batch.state = 'applied' then
    return jsonb_build_object('imported', v_batch.row_count, 'already_applied', true);
  end if;
  if v_batch.expires_at <= coalesce(p_now, clock_timestamp()) then
    raise exception using errcode = '40001', message = 'This import expired. Upload the file again.';
  end if;
  if v_batch.version <> p_version or v_batch.state <> 'previewed' or v_batch.error_count <> 0
    or jsonb_typeof(v_batch.plan) <> 'array' or jsonb_array_length(v_batch.plan) = 0 then
    raise exception using errcode = '40001', message = 'Preview this file and fix every row before confirming.';
  end if;
  v_imported := v_batch.row_count;
  for v_item in select value from jsonb_array_elements(v_batch.plan) order by value ->> 'medicine_id' loop
    select * into v_medicine from public.administration_medicinerequest
      where id = (v_item ->> 'medicine_id')::uuid and pharmacy_id = p_pharmacy_id and status = 'Approved'
      for update;
    if not found then raise exception using errcode = '40001', message = 'A medicine''s approval changed. Generate a fresh preview.'; end if;
    select * into v_inventory from public.pharmacies_inventory where medicine_id = v_medicine.id for update;
    if found then v_current_version := v_inventory.version; else v_current_version := 0; end if;
    if v_current_version <> (v_item ->> 'version')::integer then
      raise exception using errcode = '40001', message = 'Stock or reservations changed since preview. Generate a fresh preview; nothing was imported.';
    end if;
    if found and (v_item ->> 'stock')::integer < v_inventory.reserved then
      raise exception using errcode = '40001', message = 'New reservations exceed this stock count. Generate a fresh preview.';
    end if;
    if v_current_version = 0 then
      insert into public.pharmacies_inventory (medicine_id, price, stock, low_stock, available, version)
        values (v_medicine.id, (v_item ->> 'price')::numeric, (v_item ->> 'stock')::integer,
          (v_item ->> 'low_stock')::integer, (v_item ->> 'available')::boolean, 1);
    else
      update public.pharmacies_inventory set
        price = (v_item ->> 'price')::numeric,
        stock = (v_item ->> 'stock')::integer,
        low_stock = (v_item ->> 'low_stock')::integer,
        available = (v_item ->> 'available')::boolean,
        version = version + 1,
        updated_at = clock_timestamp()
      where id = v_inventory.id and version = v_current_version;
      if not found then raise exception using errcode = '40001', message = 'Inventory changed during import. Generate a fresh preview.'; end if;
    end if;
  end loop;
  update public.pharmacies_stockimport set state = 'applied', applied_at = coalesce(p_now, clock_timestamp()), records = '[]'::jsonb, plan = '[]'::jsonb
    where id = p_batch_id and state = 'previewed' and version = p_version;
  if not found then raise exception using errcode = '40001', message = 'This preview changed. Refresh before confirming.'; end if;
  insert into public.pharmacies_pharmacyaudit (pharmacy_id, actor_id, action, target, note, payload)
    values (p_pharmacy_id, p_actor_id, 'CSV stock imported', p_batch_id::text, p_audit_note, to_jsonb(p_audit_payload));
  return jsonb_build_object('imported', v_imported, 'already_applied', false);
end;
$$;
revoke all on function public.medifind_confirm_stock_import(uuid, uuid, bigint, integer, timestamptz, text, text) from public, anon, authenticated;
grant execute on function public.medifind_confirm_stock_import(uuid, uuid, bigint, integer, timestamptz, text, text) to service_role;
