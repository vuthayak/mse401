# Digital Fitting Room Companion

This MSE 401 capstone connects a fitting-room tablet, an attendant queue and a retailer dashboard. GitHub Pages serves the static React app. Supabase handles Postgres, database functions and Realtime updates. No additional server, model key, embedding job or vector extension is required.

**Demo use only.** Anyone with the app can use the attendant controls and read the dashboard. Use synthetic data. See [privacy and access](PRIVACY.md) before running a pilot.

## Using the demo

Use **Original** or **Studio** at the top of any screen to switch designs. The first visit uses Original. Each browser remembers its own choice when local storage is available. Switching leaves the current visit, requests and report filters in place. The **New view** switch inside Product insights changes the analytics comparison independently.

Open the following routes after the site's base URL (`/mse401/` on Pages).

| Route | How to use it |
| --- | --- |
| `#/attendant` | Assign catalog items and sizes to one of five rooms. Watch for requests, confirm delivery or mark an item unavailable. |
| `#/survey-c?room=2` | Open the matching room on a second device. Acknowledge the notice, then request another size or give optional feedback. Room-specific links omit the demo navigation. |
| `#/insights` | Inspect ratings and intent, drill into categories and variations, or export a CSV. Links under `#/insights/c/` can be shared. |
| `#/survey-a` and `#/survey-b` | Earlier survey designs retained for comparison. These have separate response tables. |

A new check-in starts a new visit. Finishing, clearing the room or reaching ten minutes of inactivity ends it. A room's kiosk listens for changes to its cart. If Realtime disconnects, visible screens poll every four seconds and refresh on reconnect.

## Database installation and upgrade

Use **one** of these commands from the repository root. It writes a single SQL transaction locally. Review and run the resulting file in the target project's Supabase SQL Editor. The commands do not connect to the database.

| Project | Command | Generated file |
| --- | --- | --- |
| Existing capstone with Survey A, B and C tables and the product catalog | `npm run db:upgrade` | `supabase/upgrade.generated.sql` |
| New empty project | `npm run db:setup` | `supabase/setup.generated.sql` |

**Use the upgrade for an existing store.** Setup seeds 21 styles, 23 colourways and 69 variations and can overwrite inventory. The upgrade preserves inventory and responses. [The bundle script](scripts/database.mjs) defines the installation order. Older standalone migrations can restore incompatible permissions or response formats.

### Switching from the old API

1. Apply the upgrade **before** releasing the new app. Verify the cleanup schedule described in [PRIVACY.md](PRIVACY.md).
2. Run this check in the SQL Editor against the original capstone catalog. Expect the tried item and an array of up to three matches.
   ```sql
   select public.recommend_items('nike-windrunner-black-m', 4, 4, 4, 4);
   ```
3. Deploy Pages, reload open kiosks, check in a room, decline a purchase, request a size and confirm it on the attendant screen. Check that the dashboard reflects the survey. Keep the old service available until that check passes.
4. Once old clients have stopped using it, turn off Render Auto-Deploy and Blueprint Auto Sync, then retire the service and its dedicated credentials. In GitHub, deactivate the old recommender deployments and remove their empty environment. Keep `github-pages` active.
5. The optional [legacy RPC cleanup](supabase/retire-recommender.sql) removes three old functions on upgraded vector installations. It leaves existing tables, data and extensions intact.

For a test project, [sample responses](supabase/seed-survey-c.sql) load 64 synthetic answers with recent dates. [Sample requests](supabase/seed-attendant-demo.sql) populate unoccupied demo rooms. Neither file runs during an upgrade.

## Development and deployment

Use Node.js 22 with npm. From the repository root run

```sh
npm ci
cp .env.example .env.local
```

Fill in `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` with the project URL and publishable or legacy anon key. Vite embeds these in public JavaScript. Never supply a service role or secret key. Run `npm run dev` and open the displayed URL. Without configuration, routes can be previewed but the kiosk cannot load live carts or save responses.

| Command | Check |
| --- | --- |
| `npm test` | UI, retries, data mapping, calculations and session behaviour |
| `npm run test:db` | Disposable, socket-only PostgreSQL cluster. Exercises setup, repeated upgrades, stock preservation, matching, room handoffs, requests, insights and demo seeds. Requires local PostgreSQL 15+ server tools with `pg_config` on PATH. Run as a regular user. |
| `npm run build` | Type-check and build static assets in `dist/` |
| `npm run preview` | Serve the production build locally under `/mse401/` |

For Pages, choose GitHub Actions as the publishing source and configure both public values as GitHub Actions secrets with the same names. The [deployment workflow](.github/workflows/deploy.yml) runs on pushes to main or manual dispatch. It tests, builds and publishes the site. Database migrations remain a separate operator step.

## Shopper flow

On the room iPad, **Another size** opens live stock for the garment. **Request L** sends a size request without a rating or a purchase-intent answer. The item list shows staff updates for this visit. Finishing with pending requests requires confirmation. A prompt offers to extend the visit during the final minute of the ten-minute idle window.

**Give feedback** shows four labelled scales and purchase intent on one screen. Choosing Yes or No submits the ratings. Returning to the list before answering discards the draft. Compare intent rates across this release with care because requesting help previously required a No answer.

## Recommendations

On a “No” answer, the tablet saves feedback, fetches size options and calls [recommend_items](supabase/recommender-rpc.sql) concurrently. “Yes” returns to **Your items**. After either answer, **View recommendations** on the rated item checks current stock again without resubmitting feedback. Previously requested options remain disabled.

Matching uses the tried variation and four ratings held in memory for the active visit. After a page reload, the tablet can still suggest similar items using the garment and size alone. The database returns up to three distinct, in-stock styles from the same category group with short reasons.

- A fit of 3 keeps the size. Ratings 1–2 seek a smaller size and 4–5 seek a larger size. If the size step is unavailable, a different cut in the right direction can qualify.
- A fabric or colour rating of 1–2 requires that attribute to change. A low price rating requires a lower price. Savings of at least 25% are preferred, with smaller savings allowed if the preferred tier is empty.
- A match must satisfy all applicable constraints. An empty list is valid. Stock is checked again when an item is requested. The app does not reserve stock.

Each lookup gets two attempts of up to two seconds with a short delay between them. This targets a five-second interaction. Verify end-to-end latency on the store network. A save can be retried separately with the same response ID if the first acknowledgement was lost.

## Interpreting insights

Product insights opens on **All time**. Choose **7 days**, **30 days** or **90 days** to change the whole report, including product details and the CSV. The period travels with links and uses UTC calendar days through the most recent refresh.

The original view is the default. Turn on **New view** beside the title to see how positive and negative ratings differ between the two purchase-intent groups. The switch keeps the chosen product, period and feedback snapshot. Open the [comparison view](https://vuthayak.github.io/mse401/#/insights?view=compare) or read the [team guide to both dashboards](docs/product-insights-comparison.md) for worked examples, fit scoring and CSV details.

### Original view

Products with five or more rated try-ons are grouped by purchase intent relative to the store average. Within each group the largest differences appear first. Ties favour higher response counts. **Limited feedback** lists products with fewer than five responses separately. The five-response rule only controls grouping. It does not establish statistical significance. The store average includes every response in the period. When every answer is No, the ranked products appear under **No purchase intent**.

Open a product to compare positive ratings among Yes responses with issues among No responses, then check individual colours and sizes. The CSV includes products hidden by the initial three-row display limit.

### Shared data

The dashboard pages through [aggregates](supabase/add-insights-aggregates.sql) by UTC day, variation and purchase intent. A try-on here means a submitted Survey C item. Intent is self-reported. Dollar amounts estimate value at **current catalog list prices**, including for older responses. There is no point-of-sale feed.

Fit health scores each answer before aggregation. The centre scores 5, either adjacent rating scores 3 and either extreme scores 1. Opposite fit problems therefore cannot average into a perfect fit. The category tree in [catalogTaxonomy.ts](src/lib/catalogTaxonomy.ts) corresponds to the demo assortment. Update it when extending the catalog.
