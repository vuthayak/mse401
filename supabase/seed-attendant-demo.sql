-- Optional demo after the catalog seed, carts and attendant queue.
-- Only the literal tokens demo-room-{1,2,3,5} and the old demo-cart-room-2
-- at their respective flagship rooms are reserved for this demo. Normal
-- check-ins use UUIDs. Refresh these fixtures atomically, skipping occupied
-- rooms and unavailable SKUs without clearing or fulfilling other visits.
do $$
declare
  sample record;
  token text;
  cart uuid;
  requested_size text;
begin
  for sample in
    select * from (values
      (1, 'nike-windrunner-black-m', 'nike-windrunner-black-s', 'size_swap', 2),
      (2, 'essential-zip-hoodie-black-m', 'essential-zip-hoodie-black-s', 'size_swap', 1),
      (3, 'adidas-santiago-track-colourblock-navy-m', 'hollister-rbr-bomber-navy-m', 'recommendation', 4),
      (5, 'waterloo-zip-hoodie-heather-grey-m', 'waterloo-zip-hoodie-heather-grey-l', 'size_swap', 6)
    ) as fixtures(room, source_id, target_id, kind, age_minutes)
  loop
    token := 'demo-room-' || sample.room;
    delete from public.item_requests
    where store_id = 'kw-flagship' and fitting_room = sample.room
      and session_token = token;

    delete from public.fitting_room_carts
    where store_id = 'kw-flagship' and fitting_room = sample.room
      and (session_token = token or (sample.room = 2 and session_token = 'demo-cart-room-2'));

    select v.size into requested_size
    from public.sku_variations v
    join public.store_inventory i using (variation_id)
    where i.store_id = 'kw-flagship' and i.quantity > 0 and v.variation_id = sample.target_id;
    if not found then continue; end if;

    insert into public.fitting_room_carts (store_id, fitting_room, session_token, created_at)
    values ('kw-flagship', sample.room, token, now() - interval '7 minutes')
    on conflict (store_id, fitting_room) where cleared_at is null do nothing
    returning id into cart;
    if not found then continue; end if;

    insert into public.fitting_room_cart_items (cart_id, variation_id, position)
    values (cart, sample.source_id, 0);
    if sample.room = 2 then
      insert into public.fitting_room_cart_items (cart_id, variation_id, position)
      values (cart, 'nike-windrunner-black-m', 1), (cart, 'chevrolet-graphic-jersey-maroon-m', 2);
    end if;

    insert into public.item_requests (
      session_token, store_id, source_survey_item_id, variation_id,
      request_kind, size, fitting_room, created_at
    ) values (
      token, 'kw-flagship', sample.source_id, sample.target_id,
      sample.kind, requested_size, sample.room, now() - make_interval(mins => sample.age_minutes)
    );
  end loop;
end;
$$;
