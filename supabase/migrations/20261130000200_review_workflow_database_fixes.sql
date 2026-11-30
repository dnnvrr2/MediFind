-- Raw SQL review RPCs bypass Django's auto_now_add behavior. Supply database
-- defaults so review history and customer notifications are written reliably.
alter table public.administration_reviewevent
  alter column created_at set default clock_timestamp();

alter table public.customer_data_customernotification
  alter column created_at set default clock_timestamp();

alter table public.pharmacies_pharmacyaudit
  alter column created_at set default clock_timestamp();

create or replace function public.medifind_admin_verify_pharmacist(
  p_member_id bigint,
  p_verified boolean,
  p_actor_id bigint,
  p_note text,
  p_payload text
) returns jsonb
language plpgsql
set search_path = pg_catalog, public
as $$
declare
  v_member public.pharmacies_pharmacymember%rowtype;
  v_pharmacy_status text;
begin
  if p_member_id is null or p_member_id < 1 or p_actor_id is null or p_actor_id < 1 then
    raise exception using errcode = '22023', message = 'A valid pharmacist and administrator are required.';
  end if;
  if p_verified is null then
    raise exception using errcode = '22023', message = 'Choose whether to verify or revoke this pharmacist.';
  end if;
  if length(coalesce(p_note, '')) > 2000 or length(coalesce(p_payload, '')) > 10000 then
    raise exception using errcode = '22023', message = 'Verification notes are too long.';
  end if;

  select m.* into v_member
    from public.pharmacies_pharmacymember m
    join public.administration_pharmacyapplication p on p.id = m.pharmacy_id
    where m.id = p_member_id
    for update of m;
  if not found then
    raise exception using errcode = 'P0002', message = 'Pharmacist membership not found.';
  end if;
  select p.status into v_pharmacy_status
    from public.administration_pharmacyapplication p
    where p.id = v_member.pharmacy_id;
  if v_member.role <> 'pharmacist' then
    raise exception using errcode = '22023', message = 'Only pharmacist memberships can be verified.';
  end if;
  if p_verified and (not v_member.active or v_pharmacy_status <> 'Approved') then
    raise exception using errcode = '22023', message = 'The pharmacist must be active at an approved pharmacy.';
  end if;
  if p_verified and btrim(coalesce(p_note, '')) = '' then
    raise exception using errcode = '22023', message = 'Record what credentials were checked before verifying this pharmacist.';
  end if;
  if v_member.verified_pharmacist = p_verified then
    return jsonb_build_object('id', v_member.id, 'pharmacy_id', v_member.pharmacy_id, 'verified_pharmacist', v_member.verified_pharmacist);
  end if;

  update public.pharmacies_pharmacymember
    set verified_pharmacist = p_verified
    where id = v_member.id;

  insert into public.pharmacies_pharmacyaudit
    (pharmacy_id, actor_id, action, target, note, payload)
  values (
    v_member.pharmacy_id,
    p_actor_id,
    case when p_verified then 'Pharmacist credentials verified' else 'Pharmacist verification revoked' end,
    v_member.user_id::text,
    coalesce(p_note, ''),
    to_jsonb(coalesce(p_payload, '{}'))
  );

  return jsonb_build_object('id', v_member.id, 'pharmacy_id', v_member.pharmacy_id, 'verified_pharmacist', p_verified);
end;
$$;
revoke all on function public.medifind_admin_verify_pharmacist(bigint, boolean, bigint, text, text) from public, anon, authenticated;
grant execute on function public.medifind_admin_verify_pharmacist(bigint, boolean, bigint, text, text) to service_role;
