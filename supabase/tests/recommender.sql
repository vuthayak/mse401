-- Run on a local database after recommender-schema.sql, recommender-seed.sql
-- and recommender-rpc.sql. Exercises the kiosk's actual privileges and RLS.
begin;
set local plpgsql.check_asserts = on;
set local role anon;

do $$
declare
  jacket constant text := 'nike-windrunner-black-m';
  tee constant text := 'chevrolet-graphic-jersey-maroon-m';
  result jsonb;
  choices jsonb;
begin
  assert public.recommend_items('unknown', 3, 3, 3, 3) is null;
  assert public.recommend_items(jacket, 3, 6, 3, 3) is null;
  assert public.recommend_items(jacket, null, null, null, null)
       = public.recommend_items(jacket, 3, 3, 3, 3);
  assert public.recommend_items(jacket, 3, 3, 3, 3, 3, 'missing-store')->'recommendations' = '[]';

  -- The original style and colour win for a pure sizing issue.
  result := public.recommend_items(jacket, 5, 2, 4, 4, 1);
  assert result->>'strategy' = 'heuristic' and not (result ? 'session_token');
  assert result->'current_item' @> '{"item_id":"nike-windrunner-black-m","size":"M","price":120}';
  choices := result->'recommendations';
  assert jsonb_array_length(choices) = 1;
  assert choices->0 @> '{"item_id":"nike-windrunner-black-s","matched_rules":["size_swap","size_adjusted"]}';
  assert public.recommend_items(jacket, 5, 4, 4, 4) #>> '{recommendations,0,item_id}'
       = 'nike-windrunner-black-l';

  -- Ideal fit and disliked colour. Keep the style, size and material.
  result := public.recommend_items('wide-straight-jeans-indigo-32', 5, 3, 1, 4);
  assert result #> '{recommendations,0}' @>
    '{"item_id":"wide-straight-jeans-black-32","matched_rules":["alt_colourway","colour_change"]}';

  -- Black 34 is sold out. At the top of the size range, a roomier cut is
  -- acceptable, but never claim a size change. No such cut exists for Nike.
  choices := public.recommend_items('wide-straight-jeans-black-32', 5, 5, 4, 4)->'recommendations';
  assert choices->0->>'item_id' = 'wide-straight-jeans-indigo-34';
  choices := public.recommend_items('wide-straight-jeans-indigo-34', 5, 5, 4, 4)->'recommendations';
  assert choices->0 @> '{"size":"34","matched_rules":["cut_adjusted"]}';
  assert not (choices->0->'matched_rules' ? 'size_adjusted');
  assert public.recommend_items('nike-windrunner-black-l', 5, 5, 4, 4)->'recommendations' = '[]';

  -- Price, fabric, colour and fit must all be addressed together.
  choices := public.recommend_items(tee, 1, 4, 2, 1)->'recommendations';
  assert jsonb_array_length(choices) = 2;
  assert choices @> '[{"size":"L","matched_rules":["budget","fabric_pivot","colour_change"]}]';
  choices := public.recommend_items('waterloo-zip-hoodie-heather-grey-m', 5, 3, 5, 2)->'recommendations';
  assert choices = public.recommend_items('waterloo-zip-hoodie-heather-grey-m', 5, 3, 5, 2)->'recommendations';
  assert choices->0 @> '{"price":55,"matched_rules":["lower_price"],"reasons":["$10.00 less."]}';
  assert public.recommend_items('hollister-crew-tee-light-blue-m', 5, 3, 3, 1)->'recommendations' = '[]';

  -- A perfect fit keeps the size. Liked fabric wins over a different material.
  result := public.recommend_items('hollister-crew-tee-light-blue-m', 5, 3, 3, 3, 100);
  assert result #>> '{recommendations,0,item_id}' = 'hollister-raglan-tee-cream-navy-m';
  assert jsonb_array_length(result->'recommendations') = 3;
end;
$$;

-- Check every seeded variation against representative combinations. A missing
-- or zero-quantity inventory row, repeated style or wrong-size result fails.
do $$
declare
  started timestamptz := clock_timestamp();
  sample_count integer := 5 * (select count(*) from public.catalog_variations);
begin
  assert sample_count > 0, 'Missing catalog fixtures';
  assert not exists (
    with samples as materialized (
      select c.*, r.*, public.recommend_items(c.variation_id, fabric, fit, colour, price)->'recommendations' as choices
      from public.catalog_variations c
      cross join (values (3,3,3,3), (5,1,4,4), (5,5,4,4), (2,3,1,1), (1,4,2,2)) r(fabric, fit, colour, price)
    )
    select 1
    from samples s
    left join lateral jsonb_array_elements(s.choices) as a(item) on true
    left join public.catalog_variations v on v.variation_id = item->>'item_id'
    left join public.store_inventory i on i.variation_id = v.variation_id and i.store_id = 'kw-flagship'
    where s.choices is null
      or jsonb_array_length(s.choices) > 3
      or jsonb_array_length(s.choices) <> (select count(distinct x->>'style_id') from jsonb_array_elements(s.choices) x)
      or (item is not null and (
        v.variation_id is null or v.variation_id = s.variation_id
        or v.category_group <> s.category_group
        or coalesce(i.quantity, 0) <= 0 or i.quantity is distinct from (item->>'in_stock')::integer
        or coalesce(jsonb_array_length(item->'reasons'), 0) = 0
        or (s.fabric <= 2 and v.material_id = s.material_id)
        or (s.colour <= 2 and v.color_id = s.color_id)
        or (s.price <= 2 and v.unit_price >= s.unit_price)
        or (s.fit = 3 and v.size <> s.size)
        or (s.fit < 3 and v.size_order > s.size_order)
        or (s.fit > 3 and v.size_order < s.size_order)
        or (s.fit <> 3 and v.size = s.size and not (item->'matched_rules' ? 'cut_adjusted'))
      ))
  ), 'A recommendation violated catalog, stock, fit or preference constraints';
  -- Informational only. Includes the assertions, excludes HTTP and rendering.
  raise info '% local recommendation checks in % ms', sample_count,
    round(1000 * extract(epoch from clock_timestamp() - started));
end;
$$;

rollback;
