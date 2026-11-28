create or replace function public.submit_marketplace_enquiry_with_message(
  p_listing_id uuid,
  p_message text
)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_sender_id uuid := auth.uid();
  v_seller_id uuid;
  v_message text := btrim(p_message);
begin
  if v_sender_id is null then
    raise exception 'Sign in before messaging.';
  end if;

  if v_message is null or char_length(v_message) not between 1 and 2000 then
    raise exception 'Messages must be 1-2000 characters.';
  end if;

  select listing.seller_id
  into v_seller_id
  from public.marketplace_listings as listing
  where listing.id = p_listing_id
    and listing.status = 'active';

  if not found then
    raise exception 'This listing is no longer available.';
  end if;

  if v_seller_id = v_sender_id then
    raise exception 'You cannot contact yourself about your listing.';
  end if;

  insert into public.marketplace_enquiries (listing_id, sender_id, seller_id, message)
  values (p_listing_id, v_sender_id, v_seller_id, v_message);

  insert into public.direct_messages (sender_id, recipient_id, body)
  values (v_sender_id, v_seller_id, v_message);
end;
$$;

revoke all on function public.submit_marketplace_enquiry_with_message(uuid, text) from public, anon;
grant execute on function public.submit_marketplace_enquiry_with_message(uuid, text) to authenticated;

notify pgrst, 'reload schema';
