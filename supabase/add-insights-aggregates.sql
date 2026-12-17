-- Public insights via aggregates only (demo-friendly, no retailer login).
--
-- Replaces the per-response get_survey_c_insights_rows() payload with one row
-- per (UTC day, selected_item, intent). Counts/sums are enough for the
-- dashboard and CSV export; individual responses never leave Postgres.
--
-- selected_item historically held survey slugs (e.g. nike-windbreaker). New
-- responses store catalog variation_ids. Legacy slugs are normalized to the
-- default variation so the expanded taxonomy still attributes them.
--
-- Run after survey_c_responses and catalog_variations exist. Safe to re-run.
-- Reapply on existing installs to update the fit scoring of historical data.

drop function if exists public.get_survey_c_insights_rows();

create or replace function public.get_survey_c_insights_rows()
returns table (
  created_at timestamptz,
  selected_item text,
  intent text,
  response_count bigint,
  sum_fabric bigint,
  sum_fit_health bigint,
  sum_colour bigint,
  sum_price bigint,
  unhappy_fabric bigint,
  unhappy_fit bigint,
  unhappy_colour bigint,
  unhappy_price bigint,
  happy_fabric bigint,
  happy_fit bigint,
  happy_colour bigint,
  happy_price bigint,
  sum_fit bigint,
  unit_price numeric
)
language sql
stable
security definer
set search_path = public
as $$
  with defaults as (
    -- Map legacy survey slugs once. Keep a single deterministic default even
    -- if a style has multiple default colourways, so counts cannot multiply.
    select cv.survey_item_id, min(cv.variation_id) as variation_id
    from public.catalog_variations cv
    where cv.survey_item_id is not null and cv.is_default
    group by cv.survey_item_id
  ), normalized as (
    select
      r.created_at,
      coalesce(d.variation_id, r.selected_item) as selected_item,
      r.intent,
      r.fabric,
      r.fit,
      r.colour,
      r.price
    from public.survey_c_responses r
    left join defaults d on d.survey_item_id = r.selected_item
  ), facts as (
    select
      date_trunc('day', n.created_at, 'UTC') as created_at,
      n.selected_item,
      n.intent,
      count(*)::bigint as response_count,
      sum(n.fabric)::bigint as sum_fabric,
      -- Score each response before aggregation. Opposite extremes must never
      -- average into a perfect fit. Just right = 5, slightly off = 3, extreme = 1.
      sum(5 - 2 * abs(n.fit - 3))::bigint as sum_fit_health,
      sum(n.colour)::bigint as sum_colour,
      sum(n.price)::bigint as sum_price,
      count(*) filter (where n.fabric <= 2)::bigint as unhappy_fabric,
      count(*) filter (where n.fit <> 3)::bigint as unhappy_fit,
      count(*) filter (where n.colour <= 2)::bigint as unhappy_colour,
      count(*) filter (where n.price <= 2)::bigint as unhappy_price,
      count(*) filter (where n.fabric >= 4)::bigint as happy_fabric,
      count(*) filter (where n.fit = 3)::bigint as happy_fit,
      count(*) filter (where n.colour >= 4)::bigint as happy_colour,
      count(*) filter (where n.price >= 4)::bigint as happy_price
    from normalized n
    group by 1, 2, 3
  )
  select
    f.*,
    -- Older dashboard builds read sum_fit as an attribute health score.
    f.sum_fit_health as sum_fit,
    cv.unit_price
  from facts f
  -- Keep feedback for retired variations even if a current price is unavailable.
  left join public.catalog_variations cv on cv.variation_id = f.selected_item
  order by 1 desc, 2, 3;
$$;

revoke all on function public.get_survey_c_insights_rows() from public;
grant execute on function public.get_survey_c_insights_rows() to anon;
grant execute on function public.get_survey_c_insights_rows() to authenticated;

comment on function public.get_survey_c_insights_rows() is
  'Retailer insights aggregates: one row per (day, item, intent). Legacy survey slugs map to default variation_ids. No individual responses or session tokens.';
