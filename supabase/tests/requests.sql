-- Run with psql via npm run test:db. All fixtures roll back.
begin;
set local plpgsql.check_asserts = on;
set local role anon;

do $$
declare
  source_id constant text := 'nike-windrunner-black-m';
  target_id constant text := 'nike-windrunner-black-s';
  cart uuid;
  request_id uuid;
  invalid record;
begin
  cart := public.assign_cart(2::smallint, 'kw-flagship', 'queue-a', array[source_id]);
  for invalid in
    select * from (values
      ('queue-b', 2, source_id, target_id, 'S', 'pending'),
      ('queue-a', 1, source_id, target_id, 'S', 'pending'),
      ('queue-a', 2, source_id, target_id, 'L', 'pending'),
      ('queue-a', 2, source_id, target_id, 'S', 'fulfilled'),
      ('queue-a', 2, 'nike-windrunner-black-l', target_id, 'S', 'pending'),
      ('queue-a', 2, source_id, 'wide-straight-jeans-black-34', '34', 'pending')
    ) as cases(token, room, src, target, size, status)
  loop
    begin
      insert into public.item_requests
        (session_token, fitting_room, source_survey_item_id, variation_id, request_kind, size, status)
      values (invalid.token, invalid.room, invalid.src, invalid.target, 'recommendation', invalid.size, invalid.status);
      raise exception 'Invalid request accepted %', invalid;
    exception when insufficient_privilege then null;
    end;
  end loop;

  insert into public.item_requests
    (session_token, fitting_room, source_survey_item_id, variation_id, request_kind, size)
  values ('queue-a', 2, source_id, target_id, 'size_swap', 'S') returning id into request_id;
  assert exists (select from public.get_room_requests() where id = request_id);
  assert (public.set_request_status(request_id, 'fulfilled')).status = 'fulfilled';
  assert (public.set_request_status(request_id, 'pending')).fulfilled_at is null;

  perform public.assign_cart(2::smallint, 'kw-flagship', 'queue-b', array[source_id]);
  assert not exists (select from public.get_room_requests() where id = request_id);
  assert not exists (select from public.item_requests where id = request_id);
  begin
    perform public.set_request_status(request_id, 'fulfilled');
    assert false, 'Stale update accepted';
  exception when raise_exception then
    assert sqlerrm = 'Request is no longer active.';
  end;
  begin
    insert into public.item_requests
      (session_token, fitting_room, source_survey_item_id, variation_id, request_kind, size)
    values ('queue-a', 2, source_id, 'nike-windrunner-black-l', 'size_swap', 'L');
    assert false, 'Stale visit created a request';
  exception when insufficient_privilege then null;
  end;

  insert into public.item_requests
    (session_token, fitting_room, source_survey_item_id, variation_id, request_kind, size)
  values ('queue-b', 2, source_id, target_id, 'size_swap', 'S');
end;
$$;

-- Two demo runs must leave the real visit and request untouched.
reset role;
\ir ../seed-attendant-demo.sql
\ir ../seed-attendant-demo.sql
set local role anon;
do $$
begin
  assert (select count(*) from public.get_room_requests() where status = 'pending') = 4;
  assert (select session_token from public.get_active_cart(2::smallint)) = 'queue-b';
  assert (select status from public.item_requests where session_token = 'queue-b') = 'pending';
  assert public.clear_room_cart(2::smallint);
  assert not exists (select from public.get_room_requests() where fitting_room = 2);
  assert public.finish_cart((select cart_id from public.get_active_cart(1::smallint)));
  assert not exists (select from public.get_room_requests() where fitting_room = 1);
end;
$$;
reset role;
update public.fitting_room_carts set last_activity_at = now() - interval '10 minutes'
where session_token = 'demo-room-3';
set local role anon;
do $$
begin
  assert not exists (select from public.get_room_requests() where fitting_room = 3);
  assert exists (select from public.get_room_requests() where fitting_room = 5);
end;
$$;
rollback;
