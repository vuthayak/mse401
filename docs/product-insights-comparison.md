# Reviewing the two Product Insights views

Open the [original dashboard](https://vuthayak.github.io/mse401/#/insights) or the [Yes and No comparison](https://vuthayak.github.io/mse401/#/insights?view=compare). Use **Compare Yes & No** beside the title to switch back and forth on the same product and date range. Switching uses the same snapshot of the feedback. Select **Refresh** when you want a new snapshot.

**The main decision for the team is which question a retailer should see first.** The original report shows which qualities come up most often in each group. The comparison highlights which ratings differ most between the groups. A quality can be widely liked and still do little to distinguish the groups. An issue can deserve attention even when both groups report it equally often.

## A five-minute walkthrough

1. Open the original report on **All time**. Note the purchase intent and the store’s top issue. Switch on **Compare Yes & No**. The number of try-ons and the purchase intent should stay the same. The issue may change.
2. Read the two bars for a highlighted attribute. Explain out loud which group each percentage uses. Check the count beside each bar. Expand **See all store ratings and scoring rules** for the other attributes, even when none gets a headline. When there is a tie or too little feedback, the tables already appear on the page.
3. Open one product. Each table shows ratings for both groups and, when there are enough answers, the difference in percentage points. Switch back to see the original report for the same product. Check the fit figures in particular.
4. Change to a quieter period, or select one size. Look for **Too early to compare**. Each existing group still has its own observed ratings. An empty group has a dash and **No data**.
5. Export each version. Compare the filenames, reporting period, group sizes and fit counts. The new file ends in `-comparison.csv`.

## What changed on screen

| Area | Original | Compare Yes & No |
| --- | --- | --- |
| First thing to scan | Try-on count, purchase intent, most frequent strength and issue | Purchase intent and the Yes and No counts, then paired bars showing where the groups differ most |
| Strength | Most positive ratings among Yes answers | Largest positive rating advantage for Yes over No |
| Issue | Most negative ratings among No answers | Largest negative rating excess for No over Yes |
| Fit issue | Any departure from “just right” | Only “too loose” or “too tight” |
| Product list | Above or at the store average and below it, with one headline per product | One list from highest to lowest intent, with the store marker and both strength and issue shown on each row |
| Limited feedback | Under five rated try-ons | Under five Yes answers **or** under five No answers. Group counts and intent remain visible. These products appear separately, most responses first. |
| Close results and ties | Frequency, then average score as a tie-breaker | A minimum difference protects against tiny leads. All exact leaders are named together. |
| Product details | Mean score, issue rates and a suggested action | Both groups’ positive and negative rates side by side, with counts and signed differences. The old suggested action is omitted because it uses the original ranking. |
| CSV | Original format and scoring | Separate comparison file with counts, rates, gaps and scoring rules |

The store benchmark, date filters, catalog navigation, try-on volume chart, estimated list value and underlying responses are shared. The existing mean scores out of five in the size and colour breakdown use the same scoring as before. Neither view changes the shopper survey, stock, attendant requests, or size and item recommendations.

## How to read a percentage

Each observation is **one completed Survey C item rating**. A person can rate several items. The groups come from “Do you plan to buy this item today?” A Yes expresses intent. The system has no checkout records to verify a sale.

- **Purchase intent** divides the number of Yes answers by all Yes and No answers for the selection.
- **Positive among Yes** divides positive ratings of one attribute in the Yes group by all Yes answers. Use the same approach for the other three combinations of group and rating.
- **Neutral ratings stay in the denominator**. For each attribute, positive, neutral and negative counts add up to the size of that group. The same response rates all four attributes, so adding the percentages for different attributes has no useful interpretation.

### Worked example from the comparison test

This example uses 20 Yes answers and 20 No answers. It is fixed test data. The live dashboard changes when new surveys arrive.

| Attribute and rating | Yes group | No group | Calculation |
| --- | --- | --- | --- |
| Positive colour | 19 of 20 = 95% | 18 of 20 = 90% | 95 − 90 = 5 points |
| Positive fabric | 17 of 20 = 85% | 8 of 20 = 40% | 85 − 40 = **45 points** |
| Negative fit, excluding mild mismatches | 8 of 20 = 40% | 12 of 20 = 60% | 60 − 40 = 20 points |
| Negative price | 2 of 20 = 10% | 11 of 20 = 55% | 55 − 10 = **45 points** |

The original report highlights **colour** and **fit**. Colour receives the most positive Yes ratings. All 20 No answers indicate some degree of fit mismatch, including eight mild ones. The comparison highlights **fabric** and **price**. Both have a wider gap in the relevant direction.

The 45-point price gap means that 55% of No answers and 10% of Yes answers rated price negatively. We cannot conclude that price caused 45% of shoppers to decline or that a discount would increase sales by 45%.

### Why an attribute can appear on both sides

The dashboard explains this directly under the bars whenever a strength and issue share a name. Each direction answers a separate question.

In the repository’s [sample data](../supabase/seed-survey-c.sql), the University of Waterloo Zip Hoodie has eight Yes and five No answers. Five of the eight Yes answers rate colour positively, compared with zero of the five No answers. That gives colour a **62.5-point strength gap**. Three of the five No answers rate colour negatively, compared with one of the eight Yes answers. That also gives colour a **47.5-point issue gap**.

Both are useful. The people who like the colour and those who dislike it are concentrated in different groups. Check the colourways and sizes before changing the assortment. A product-level comparison alone cannot identify which variation is responsible.

### What changed in the live demo

The all-time snapshot on December 17, 2026 had 111 rated items, with 42 Yes and 69 No answers. Both boards reported **37.8% purchase intent**. The following figures illustrate the release and will change as feedback comes in.

| Measure | Yes group | No group | Interpretation |
| --- | --- | --- | --- |
| Positive colour | 35 of 42, 83.3% | 29 of 69, 42% | Colour leads strengths by a 41.3-point gap between groups |
| Negative colour | 2 of 42, 4.8% | 24 of 69, 34.8% | Colour also leads issues, with a 30-point gap |
| Too tight or too loose | 13 of 42, 31% | 22 of 69, 31.9% | Only a 0.9-point difference. Fit problems are common in both groups. |

The original report highlighted fit because 54 of the 69 No answers reported some mismatch. Of those 54, 32 were slight and 22 were extreme. The comparison counts only those 22 as negative and checks the rate against the Yes group.

On the [Relaxed Crew Neck Sweatshirt](https://vuthayak.github.io/mse401/#/insights/c/hoodies/sweatshirts/relaxed-crew-sweatshirt?view=compare), all five answers were No. The original fit issue rate was 100%. Two mild mismatches became neutral, leaving three negative ratings out of five, or 60%. Since nobody answered Yes, there is no second group to compare. This product belongs in **Limited feedback**.

## Scoring and safeguards

| Survey attribute | Positive | Neutral | Negative |
| --- | --- | --- | --- |
| Fabric and colour | 4 or 5 | 3 | 1 or 2 |
| Price | Good or great value, 4 or 5 | Fair, 3 | Overpriced or poor value, 1 or 2 |
| Fit | Just right, 3 | Slightly loose or slightly tight, 2 or 4 | Too loose or too tight, 1 or 5 |

Fit describes direction. Moving from slightly tight to too tight means the fit is getting worse. Treating slight differences as neutral keeps a small preference from automatically counting as a complaint. It does hide some mild discomfort from the headline. The original view and comparison CSV retain ways to examine it.

For each attribute, calculate the following two differences independently.

- **Strength gap** = positive percentage among Yes − positive percentage among No.
- **Issue gap** = negative percentage among No − negative percentage among Yes.

A positive gap points in the direction named by the column. A negative gap points the other way. The board selects the highest qualifying gap in each column. It never takes the absolute value.

| Situation | Result |
| --- | --- |
| No answers in the selected period | No feedback message |
| One group is missing | Show the other group’s ratings. A dash means missing data, while 0% means the group exists and nobody gave that rating. |
| Either group has fewer than 5 responses | Keep observed rates and counts, withhold gaps and headlines |
| Both groups have at least 5 responses, but no strength or issue gap reaches 10 percentage points | Show “No clear strength” or “No clear issue” for that side. The full table still shows the differences. |
| Two or more attributes tie for the highest qualifying gap | Show all of them, with each rate available in the tables |
| A gap is very close to 10 points | Compare the exact values before rounding. Displayed numbers round independently to one decimal place, so they may differ by 0.1 points when subtracted. |

**Five answers per group and a ten-point gap are adjustable display rules.** The five-answer minimum avoids comparing a single response against a large group. Ten points corresponds to one extra rating in ten at equal group sizes. Neither rule establishes statistical significance. In a group of five, one changed rating moves the share by 20 points. Check counts and see whether the pattern persists across time, similar products and sizes.

An issue common to both groups can disappear from the headlines. For instance, if 70% of both groups report a poor fit, the issue gap is zero. The full negative ratings table is the right place to catch this. Store-wide patterns may also reflect which products each group tried. Earlier versions of the survey made a No answer part of requesting help. Keep this in mind when comparing periods across that change.

## Implementation notes for developers

- [InsightsRoutes](../src/components/insights/InsightsRoutes.tsx) selects the comparison only for `view=compare` in the hash route. [InsightsLayout](../src/components/insights/InsightsLayout.tsx) keeps the report date, UTC period, navigation and data fetch shared. The switch updates the URL without adding a history step. A shared link carries the selection. A fresh visit through the ordinary Insights link opens the original view.
- [ComparisonDashboard](../src/components/insights/ComparisonDashboard.tsx) uses the filtered store rows or the selected catalog node’s variations. It reuses the category list, volume chart, list value estimates and product breakdown. The original view still uses its own summary, rankings, help text and export.
- [intentComparison.ts](../src/lib/intentComparison.ts) contains `MIN_INTENT_RESPONSES`, `MIN_INTENT_GAP`, the classification rules and the product grouping. For each group, sum the underlying response counts, since one database row may represent many answers. The code compares cross-products over the shared denominator, preserving ties and avoiding intermediate rounding.
- The [Supabase aggregate](../supabase/add-insights-aggregates.sql) already stores the count of “just right” answers and the sum of fit health scores. If **P** is just right, **M** is mild, **E** is extreme and **N** is total, then **H = 5P + 3M + E** and **N = P + M + E**. Substitution gives **E = (3N + 2P − H) / 2**. We recover mild responses as **N − P − E**. This is exact for the existing scoring scheme and works on historical data. These totals cannot distinguish loose from tight. No migration, new collection, or individual-level query is needed.
- [exportComparison.ts](../src/lib/exportComparison.ts) writes one CSV with sections for intent, attribute ratings and, on the overview, try-on volume. The summary includes estimated CAD list values. The rating rows include neutral counts. Blank rates mean a missing group. Gaps are blank when a comparison is withheld. Store, product and category totals overlap. Adding across those levels will double-count responses.
- The [calculation tests](../src/lib/intentComparison.test.ts), [export tests](../src/lib/exportComparison.test.ts) and [dashboard tests](../src/components/insights/InsightsDashboard.test.tsx) cover the examples, uneven group sizes, exact ties, threshold boundaries, historical fit reconstruction, switching, links and export isolation. Run `npm test` and `npm run build` after changing either threshold.

## Questions for the team

1. Can someone read the two bars and explain the denominator without help?
2. When choosing a product to investigate, does the team want the most frequent complaint, the largest difference between the groups, or both?
3. Looking at the actual sample sizes, should the team raise the minimum before acting on the comparison?
