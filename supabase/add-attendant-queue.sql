-- Fitting-room attendant queue — room column, staff RPCs, Realtime.
-- Run after add-item-requests-table.sql and add-fitting-room-carts.sql.
-- A check-in issues a fresh session token per visit. It links the queue to
-- the active cart, not an authenticated identity. Safe to re-run.

-- ---------------------------------------------------------------------------
-- Columns
-- ---------------------------------------------------------------------------

alter table public.item_requests
  add column if not exists fitting_room smallint not null default 2;

alter table public.item_requests
  drop constraint if exists item_requests_fitting_room_check;

alter table public.item_requests
  add constraint item_requests_fitting_room_check
  check (fitting_room between 1 and 5);

alter table public.item_requests
  add column if not exists fulfilled_at timestamptz;

-- ---------------------------------------------------------------------------
-- Indexes
-- ---------------------------------------------------------------------------

create index if not exists item_requests_pending_room_idx
  on public.item_requests (fitting_room)
  where status = 'pending';

-- Enforce the same idle deadline as expire_idle_fitting_room_carts even
-- before the next cart read or retention sweep marks the cart cleared.
create or replace view public.active_request_carts
with (security_invoker = true) as
select id, store_id, fitting_room, session_token, created_at
from public.fitting_room_carts
where cleared_at is null and finished_at is null
  and last_activity_at > now() - interval '10 minutes';

grant select on public.active_request_carts to anon;

-- Kiosks use the source variation in the cart, including after it is rated.
-- Check current inventory when requesting. Staff can still mark a request
-- out of stock if the last unit sells after the request was accepted.
drop policy if exists "anon_insert_item_requests" on public.item_requests;
create policy "anon_insert_item_requests" on public.item_requests
  for insert to anon with check (
    status = 'pending' and fulfilled_at is null and created_at = now()
    and exists (
      select 1
      from public.active_request_carts c
      join public.fitting_room_cart_items ci on ci.cart_id = c.id
      join public.sku_variations src on src.variation_id = ci.variation_id
      join public.store_inventory i on i.store_id = c.store_id
      join public.sku_variations target on target.variation_id = i.variation_id
      where c.store_id = item_requests.store_id
        and c.fitting_room = item_requests.fitting_room
        and c.session_token = item_requests.session_token
        and src.variation_id = item_requests.source_survey_item_id
        and target.variation_id = item_requests.variation_id
        and target.variation_id <> src.variation_id
        and target.size = item_requests.size and i.quantity > 0
        and (item_requests.request_kind <> 'size_swap' or
          (target.style_id = src.style_id and target.color_id = src.color_id and target.size <> src.size))
    )
  );

-- ---------------------------------------------------------------------------
-- Staff-safe read: pending + recently handled, with catalog joins
-- ---------------------------------------------------------------------------

create or replace function public.get_room_requests(
  p_store_id text default 'kw-flagship'
)
returns table (
  id uuid,
  created_at timestamptz,
  fulfilled_at timestamptz,
  fitting_room smallint,
  status text,
  size text,
  request_kind text,
  variation_id text,
  title text,
  brand text,
  color_label text,
  image_path text,
  unit_price numeric,
  source_survey_item_id text,
  source_title text
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    ir.id,
    ir.created_at,
    ir.fulfilled_at,
    ir.fitting_room,
    ir.status,
    ir.size,
    ir.request_kind,
    ir.variation_id,
    cv.title,
    cv.brand,
    cv.color_label,
    cv.image_path,
    cv.unit_price,
    ir.source_survey_item_id,
    src.title as source_title
  from public.item_requests ir
  join public.active_request_carts c
    on c.store_id = ir.store_id and c.fitting_room = ir.fitting_room
   and c.session_token = ir.session_token and c.created_at <= ir.created_at
  join public.catalog_variations cv
    on cv.variation_id = ir.variation_id
  left join lateral (
    select cv2.title
    from public.catalog_variations cv2
    where cv2.variation_id = ir.source_survey_item_id
       or (cv2.survey_item_id = ir.source_survey_item_id and cv2.is_default)
    order by
      case when cv2.variation_id = ir.source_survey_item_id then 0 else 1 end
    limit 1
  ) src on true
  where ir.store_id = p_store_id
  order by
    case when ir.status = 'pending' then 0 else 1 end,
    ir.created_at asc;
$$;

grant execute on function public.get_room_requests(text)
  to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Status transition (Delivered / Out of stock / Undo)
-- ---------------------------------------------------------------------------

create or replace function public.set_request_status(
  p_request_id uuid,
  p_status text
)
returns public.item_requests
language plpgsql
security definer
set search_path = ''
as $$
declare
  updated public.item_requests;
begin
  if p_status is null or p_status not in ('pending', 'fulfilled', 'cancelled') then
    raise exception 'invalid status: %', p_status;
  end if;

  update public.item_requests ir
  set
    status = p_status,
    fulfilled_at = case
      when p_status = 'pending' then null
      when status = 'pending' then now()
      else coalesce(fulfilled_at, now())
    end
  where ir.id = p_request_id
    and exists (
      select 1 from public.active_request_carts c
      where c.store_id = ir.store_id and c.fitting_room = ir.fitting_room
        and c.session_token = ir.session_token and c.created_at <= ir.created_at
      -- Serialize this action with concurrent clears and reassignments.
      for share
    )
  returning * into updated;

  if updated.id is null then
    raise exception 'Request is no longer active.';
  end if;

  return updated;
end;
$$;

grant execute on function public.set_request_status(uuid, text)
  to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Realtime: anon SELECT (postgres_changes respects RLS) + publication
-- Session tokens are anonymous UUIDs; matches anon-readable catalog tables.
-- ---------------------------------------------------------------------------

grant select on table public.item_requests to anon;

drop policy if exists "anon_select_item_requests" on public.item_requests;
create policy "anon_select_item_requests"
  on public.item_requests
  as permissive
  for select
  to anon
  using (exists (
    select 1 from public.active_request_carts c
    where c.store_id = item_requests.store_id and c.fitting_room = item_requests.fitting_room
      and c.session_token = item_requests.session_token and c.created_at <= item_requests.created_at
  ));

do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'item_requests'
  ) then
    alter publication supabase_realtime add table public.item_requests;
  end if;
end;
$$;
