-- Optional cleanup for upgrades only. Run after deploying the frontend that
-- calls recommend_items and verifying no clients still need the old backend.
-- Remove only the three legacy RPCs. Keep all tables, data and extensions.
drop function if exists public.get_try_on_variation(text);
drop function if exists public.stage1_candidates(text, text, smallint, smallint, smallint, smallint, integer, integer);
drop function if exists public.search_similar_variations(extensions.vector, text[], integer);
