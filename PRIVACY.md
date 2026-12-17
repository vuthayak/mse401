# Fitting-room demo privacy and access

This capstone is a public prototype for synthetic data. It collects product feedback and uses room assignments to let staff deliver requested items. The app does not ask shoppers for names, contact information, demographics, body measurements, photos or free text.

## Data flow

- GitHub Pages serves the application and product images. Supabase stores carts, responses, requests, catalog and stock in the configured project. The hosting providers may keep their own network and operational logs.
- Check-in creates a random visit ID. The room, visit ID, garment and size selections, item status and timestamps support room handoff and dwell-time estimates. Requests also record their source garment, target size and fulfilment status.
- Survey C stores a response ID, visit ID, timestamp, variation, four ratings and stated purchase intent. Archived survey versions have separate tables. There is no purchase history or payment data.
- Matching sends the variation and four ratings to a Supabase database function. It does not send the visit ID to the matcher or call an external AI service.
- The browser keeps answers and retries in memory. Closing or reloading the page can discard unsaved answers. An active room assignment can be loaded again from Supabase. Reloading does not clear the room.
- Choosing Original or Studio saves only that display preference in browser local storage under `mse401.visualStyle`. It stays on the device until changed or cleared and is never sent to Supabase.

## Access boundaries

The demo uses the public Supabase key. The survey tables allow anonymous inserts. Dashboard and CSV data come from counts and sums grouped by UTC day, garment and intent. These aggregates omit visit IDs, although small groups can reveal individual ratings.

The attendant controls have **no staff sign-in**. Public clients can read cart and cart-item data, including visit IDs, see active requests and operate room and request controls. A visit ID links records and cannot prove who is using a device. A room number and time could identify a shopper to someone with other information. Do not treat this deployment as private.

Before involving real shoppers, restrict staff and kiosk permissions at the database, isolate rooms, review small-group reporting, verify cleanup and agree on data handling with the research or retail partner.

## Retention

The [cleanup function](supabase/add-retention-policy.sql) implements these rules on each run.

| Record | Action |
| --- | --- |
| Survey responses older than 24 hours | Clear the visit ID. Retain the ratings, intent, item, response ID and timestamp for analysis. |
| Requests older than one day | Delete the request. |
| Active carts idle for ten minutes | Mark the cart cleared. Cart reads also check this deadline. |
| Carts cleared more than 24 hours ago | Delete the cart and its items. |

The database bundles schedule hourly cleanup when `pg_cron` is installed. Check for an active job named `purge-expired-session-tokens` in `cron.job` and verify successful runs. Without that extension, cleanup requires an operator or scheduler to run the following as a privileged role.

```sql
select public.purge_expired_session_tokens();
```

These thresholds apply at the next successful cleanup. The function does not manage backups or provider logs. For questions about a specific deployment, contact its operator.
