begin;
set local plpgsql.check_asserts = on;
set local role anon;

do $$
declare
  items constant text[] := array['nike-windrunner-black-m','nike-windrunner-black-l'];
  first_visit uuid;
  next_visit uuid;
  first_item uuid;
  request_id uuid;
begin
  first_visit := public.assign_cart(2::smallint, 'kw-flagship', 'visit-a', items);
  assert first_visit = public.assign_cart(2::smallint, 'kw-flagship', 'visit-a', items);
  assert (select count(*) from public.get_active_cart(2::smallint)) = 2;
  select item_id into first_item from public.get_active_cart(2::smallint) where position = 0;
  assert public.set_cart_item_status(first_item, 'rated');
  assert (select status from public.get_room_carts() where item_id = first_item) = 'rated';
  assert exists (select from public.get_size_options_for_variation(items[1])
                 where variation_id = items[2] and quantity > 0 and not is_tried_on);

  insert into public.item_requests
    (session_token, source_survey_item_id, variation_id, request_kind, size, fitting_room)
    values ('visit-a', items[1], items[2], 'size_swap', 'L', 2);
  select id into request_id from public.get_room_requests() where fitting_room = 2;
  assert (public.set_request_status(request_id, 'fulfilled')).status = 'fulfilled';
  assert public.finish_cart(first_visit);
  assert not exists (select from public.get_active_cart(2::smallint));
  assert not exists (select from public.get_room_carts());
  assert not public.set_cart_item_status(first_item, 'skipped');

  next_visit := public.assign_cart(2::smallint, 'kw-flagship', 'visit-b', items);
  assert public.finish_cart(first_visit);
  assert public.clear_cart(first_visit);
  assert first_visit = public.assign_cart(2::smallint, 'kw-flagship', 'visit-a', items);
  assert (select count(*) from public.get_active_cart(2::smallint) where cart_id = next_visit) = 2;

  insert into public.survey_c_responses (session_token, selected_item, fabric, fit, colour, price, intent)
    select 'visit-a', items[1], 5, score, 4, 3, 'NO' from generate_series(1, 5) score;
  assert (select response_count = 5 and unhappy_fit = 4 and happy_fit = 1 and sum_fit_health = 13
          from public.get_survey_c_insights_rows() where selected_item = items[1]);
end;
$$;

reset role;
update public.fitting_room_carts set created_at = now() - interval '15 minutes',
  last_activity_at = now() - interval '11 minutes' where session_token = 'visit-b';
set local role anon;
do $$
begin
  assert not exists (select from public.get_active_cart(2::smallint));
  assert (select total_seconds = 840 from public.get_dwell_time_stats()
          where scope = 'room' and scope_key = '2');
end;
$$;
reset role;
update public.survey_c_responses set created_at = now() - interval '25 hours';
update public.item_requests set created_at = now() - interval '25 hours';
update public.fitting_room_carts set cleared_at = now() - interval '25 hours';
select public.purge_expired_session_tokens();
do $$
begin
  assert (select count(*) from public.survey_c_responses where session_token is null) = 5;
  assert not exists (select from public.item_requests);
  assert not exists (select from public.fitting_room_carts);
  assert not exists (select from public.fitting_room_cart_items);
end;
$$;
rollback;
