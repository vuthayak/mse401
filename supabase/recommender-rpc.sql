-- Run after recommender-schema.sql. On an existing installation with the
-- catalog and anon read policies already in place, only this file is needed.
-- Rerunning the seed would overwrite current inventory.
-- Keep the old RPCs available until the frontend has switched over.

create or replace function public.recommend_items(
  p_variation_id text,
  p_fabric integer,
  p_fit integer,
  p_colour integer,
  p_price integer,
  p_limit integer default 3,
  p_store_id text default 'kw-flagship'
)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  -- Keep catalog reads subject to the caller's RLS policies. Use an explicit
  -- list of public fields so future catalog columns cannot leak into the API.
  with catalog as not materialized (
    select v.*,
      array_position(array['slim', 'regular', 'relaxed', 'baggy'], v.fit_profile) as cut,
      jsonb_build_object(
        'item_id', v.variation_id, 'style_id', v.style_id,
        'title', v.title, 'brand', v.brand, 'size', v.size,
        'color_label', v.color_label, 'material_label', v.material_label,
        'apparel_type', v.apparel_type, 'price', v.unit_price, 'image_path', v.image_path
      ) as item
    from public.catalog_variations v
  ),
  tried as (
    select c.*,
      coalesce(p_fabric, 3) <= 2 as change_fabric,
      coalesce(p_colour, 3) <= 2 as change_colour,
      coalesce(p_price, 3) <= 2 as lower_price,
      case when p_fit <= 2 then -1 when p_fit >= 4 then 1 else 0 end as step
    from catalog c
    where c.variation_id = p_variation_id
      and coalesce(p_fabric, 3) between 1 and 5
      and coalesce(p_fit, 3) between 1 and 5
      and coalesce(p_colour, 3) between 1 and 5
      and coalesce(p_price, 3) between 1 and 5
  ),
  ranked as (
    select v.*, i.quantity,
      -- Use a different cut in the same size only if the requested size step
      -- is unavailable. Prefer savings of at least 25% when price is a concern.
      -- If the best tier has a matching garment type, don't pad the list
      -- with other types (e.g. jackets when looking for another hoodie).
      dense_rank() over (order by
        (v.size_order = t.size_order + t.step) desc,
        (not t.lower_price or v.unit_price <= 0.75 * t.unit_price) desc,
        (v.apparel_type = t.apparel_type) desc
      ) as tier,
      -- Resolve ties deterministically, including when one style has several
      -- colours. Give explicit likes more weight than neutral attributes.
      row_number() over (order by
        (v.style_id = t.style_id) desc,
        (v.style_id = t.style_id and v.color_id = t.color_id) desc,
        ((coalesce(p_fabric, 3) >= 4 and v.material_id = t.material_id)::int
          + (coalesce(p_colour, 3) >= 4 and v.color_id = t.color_id)::int
          + (coalesce(p_price, 3) >= 4 and v.unit_price <= t.unit_price)::int) desc,
        (v.design_type = t.design_type) desc,
        (v.fit_profile = t.fit_profile) desc,
        ((v.material_family <> t.material_family) = t.change_fabric) desc,
        ((v.color_family <> t.color_family) = t.change_colour) desc,
        (v.material_id = t.material_id) desc,
        (v.color_id = t.color_id) desc,
        case when t.lower_price then v.unit_price else abs(v.unit_price - t.unit_price) end,
        v.variation_id
      ) as priority
    from tried t
    join catalog v on v.category_group = t.category_group
    join public.store_inventory i on i.variation_id = v.variation_id
    where i.store_id = p_store_id and i.quantity > 0
      and v.variation_id <> t.variation_id
      and (not t.change_fabric or v.material_id <> t.material_id)
      and (not t.change_colour or v.color_id <> t.color_id)
      and (not t.lower_price or v.unit_price < t.unit_price)
      and (
        (t.step <> 0 and v.size_order = t.size_order + t.step)
        or (v.size = t.size and v.size_order = t.size_order
            and (t.step = 0 or (v.cut - t.cut) * t.step > 0))
      )
  ),
  styles as (
    select distinct on (style_id) *
    from ranked where tier = 1
    order by style_id, priority
  ),
  picks as (
    select * from styles order by priority
    limit greatest(1, least(coalesce(p_limit, 3), 3))
  )
  -- No tried row means SQL NULL. A known item without a suitable alternative
  -- still has a summary and an empty array.
  select jsonb_build_object(
    'current_item', t.item,
    'strategy', 'heuristic',
    'recommendations', coalesce((
      select jsonb_agg(v.item || jsonb_build_object(
        'in_stock', v.quantity,
        'matched_rules', array_remove(array[
          'same_category',
          case when v.style_id = t.style_id and v.color_id = t.color_id then 'size_swap'
               when v.style_id = t.style_id then 'alt_colourway' end,
          case when v.size_order <> t.size_order then 'size_adjusted'
               when t.step <> 0 then 'cut_adjusted' end,
          case when t.change_fabric and v.material_family <> t.material_family then 'fabric_pivot'
               when t.change_fabric then 'fabric_change' end,
          case when t.change_colour then 'colour_change' end,
          case when t.lower_price and v.unit_price <= 0.75 * t.unit_price then 'budget'
               when t.lower_price then 'lower_price' end
        ], null),
        'reasons', array_remove(array[
          case when v.size_order < t.size_order then 'One size down from ' || t.size || '.'
               when v.size_order > t.size_order then 'One size up from ' || t.size || '.'
               when t.step < 0 then 'A slimmer cut in the same size.'
               when t.step > 0 then 'A roomier cut in the same size.' end,
          case when t.lower_price then '$' || (t.unit_price - v.unit_price) || ' less.' end,
          case when t.change_fabric then v.material_label || ' instead of ' || lower(t.material_label) || '.' end,
          case when v.style_id = t.style_id and v.color_id <> t.color_id
                 then 'Same style in ' || lower(v.color_label) || '.'
               when t.change_colour then v.color_label || ' instead of ' || lower(t.color_label) || '.'
               when not t.change_fabric and not t.lower_price and t.step = 0
                 then v.material_label || ' with a ' || v.fit_profile || ' fit.' end
        ], null)
      ) order by v.priority)
      from picks v
    ), '[]'::jsonb)
  )
  from tried t;
$$;

revoke execute on function public.recommend_items(text, integer, integer, integer, integer, integer, text)
  from public, authenticated;
grant execute on function public.recommend_items(text, integer, integer, integer, integer, integer, text)
  to anon;
