import { Link } from 'react-router-dom';
import { leafItemIds } from '../../lib/catalogTaxonomy';
import {
  compareIntent,
  comparisonProductGroups,
  MIN_INTENT_GAP,
  MIN_INTENT_RESPONSES,
  sharePercent,
  type AttributeComparison,
  type ComparisonProduct,
  type IntentComparison,
} from '../../lib/intentComparison';
import { productReport } from '../../lib/storeInsights';
import { ATTRIBUTE_DISPLAY } from '../../lib/surveyCInsights';
import { ProductBreakdown } from './CategoryPage';
import { CategoryAndVolume } from './InsightsHome';
import { useReport } from './InsightsLayout';
import { ValueNote } from './Kpi';
import { Meter, Thumbnail } from './SkuPerformanceTable';
import './comparison.css';

const number = new Intl.NumberFormat('en-CA', { maximumFractionDigits: 1 });
const labels = { yes: 'Yes', no: 'No' };
const sides = {
  strength: {
    title: 'Top strength',
    rating: 'positive',
    first: 'yes',
    second: 'no',
    gap: 'strengthGap',
    winners: 'strengths',
  },
  issue: {
    title: 'Top issue',
    rating: 'negative',
    first: 'no',
    second: 'yes',
    gap: 'issueGap',
    winners: 'issues',
  },
} as const;

type Side = keyof typeof sides;
type ComparisonProps = { result: IntentComparison; side: Side };

function percent(count: number, total: number) {
  const value = sharePercent(count, total);
  return value === null ? '—' : number.format(value) + '%';
}

function names(attributes: AttributeComparison[]) {
  return attributes.map((item) => ATTRIBUTE_DISPLAY[item.attribute]).join(' & ');
}

function ComparisonHighlight({ result, side }: ComparisonProps) {
  const { title, rating, winners, first, second, gap } = sides[side];
  const leaders = result[winners];
  const lead = leaders[0];
  return (
    <section className={'compare-highlight compare-' + side} aria-label={title}>
      <h3>
        {title}
        {leaders.length > 1 && 's'} · {rating} ratings
      </h3>
      {lead ? (
        <>
          <strong className="compare-lead">{names(leaders)}</strong>
          {leaders.length === 1 ? (
            [first, second].map((group) => {
              const count = lead[group][rating];
              return (
                <div className="compare-pair" key={group}>
                  <span>{labels[group]}</span>
                  <Meter value={sharePercent(count, result[group]) ?? 0} />
                  <b>{percent(count, result[group])}</b>
                  <small>
                    {number.format(count)} of {number.format(result[group])}
                  </small>
                </div>
              );
            })
          ) : (
            <p>These attributes have the same gap. See the individual ratings below.</p>
          )}
          <p className="compare-gap">
            <b>{number.format(lead[gap]!)} percentage points</b> higher for {labels[first]}
          </p>
        </>
      ) : (
        <>
          <strong className="compare-none">No clear {side}</strong>
          <p>
            We only highlight an attribute if its {rating} rating is at least {MIN_INTENT_GAP}{' '}
            percentage points higher for {labels[first]}.
          </p>
        </>
      )}
    </section>
  );
}

function ComparisonSummary({ result, showAll }: { result: IntentComparison; showAll: boolean }) {
  const total = result.yes + result.no;
  const shared = result.strengths.filter((item) => result.issues.includes(item));
  return (
    <section className="insights-panel compare-overview" aria-label="Purchase intent comparison">
      <div className="compare-summary">
        <section className="compare-intent">
          <h3>Purchase intent</h3>
          <strong className="compare-lead">{percent(result.yes, total)}</strong>
          <p>“Do you plan to buy this item today?”</p>
          <p>
            <b>{number.format(result.yes)} Yes</b> · <b>{number.format(result.no)} No</b>
          </p>
          <small>
            {number.format(total)} rated {total === 1 ? 'try-on' : 'try-ons'}
          </small>
        </section>
        {result.eligible ? (
          <>
            <ComparisonHighlight result={result} side="strength" />
            <ComparisonHighlight result={result} side="issue" />
          </>
        ) : (
          <section className="compare-wait">
            <h3 className="insights-panel-title">Too early to compare</h3>
            <p>
              We need at least {MIN_INTENT_RESPONSES} Yes and {MIN_INTENT_RESPONSES} No answers to
              name a top strength or issue. You can still see the ratings below.
            </p>
          </section>
        )}
      </div>
      {shared.length > 0 && (
        <p className="compare-overlap">
          <strong>
            Why {shared.length === 1 ? 'does' : 'do'} {names(shared).toLowerCase()} appear twice?
          </strong>{' '}
          The Yes group gave positive ratings more often, and the No group gave negative ratings
          more often.
        </p>
      )}
      <details className="compare-guide">
        <summary>
          {showAll ? 'How to read these numbers' : 'See all store ratings and scoring rules'}
        </summary>
        {!showAll && <AllRatings result={result} />}
        <p>
          Each percentage uses the answers in its own group. If 8 of 10 Yes responses and 3 of 10 No
          responses rate fabric positively, the difference is 80% minus 30%, or 50 percentage
          points. We calculate gaps before rounding.
        </p>
        <p>
          For <b>top strength</b>, we look for the largest gap in positive ratings in favour of Yes.
          For <b>top issue</b>, we look for the largest gap in negative ratings in favour of No.
          Each needs at least {MIN_INTENT_RESPONSES} responses in each group and a gap of at least{' '}
          {MIN_INTENT_GAP} percentage points. Ties share the lead.
        </p>
        <p>
          <b>Fit</b> is positive for “just right” and negative for “too tight” or “too loose”.
          Slightly tight or loose is neutral. Other ratings are positive at 4–5, neutral at 3 and
          negative at 1–2. Neutral ratings count toward group totals.
        </p>
        <p>
          The same attribute can lead both lists when the groups disagree. These ratings can’t tell
          us what caused a decision or confirm a purchase.
        </p>
      </details>
    </section>
  );
}

function RatingsTable({ result, side }: ComparisonProps) {
  const { rating, first, second, gap, winners } = sides[side];
  const title = side === 'strength' ? 'Positive ratings' : 'Negative ratings';
  const groups = [first, second];
  return (
    <section className={'insights-panel compare-ratings compare-' + side}>
      <h3 className="insights-panel-title">{title}</h3>
      <table aria-label={title}>
        <thead>
          <tr>
            <th scope="col">Attribute</th>
            {groups.map((group) => (
              <th scope="col" key={group}>
                {labels[group]}
              </th>
            ))}
            {result.eligible && (
              <th scope="col">
                {labels[first]} − {labels[second]}
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {result.attributes.map((item) => {
            const difference = item[gap];
            return (
              <tr
                key={item.attribute}
                className={result[winners].includes(item) ? 'compare-best' : ''}
              >
                <th scope="row">{ATTRIBUTE_DISPLAY[item.attribute]}</th>
                {groups.map((group) => {
                  const count = item[group][rating];
                  const total = result[group];
                  return (
                    <td key={group}>
                      {percent(count, total)}
                      <small>
                        {total ? number.format(count) + ' of ' + number.format(total) : 'No data'}
                      </small>
                    </td>
                  );
                })}
                {result.eligible && difference !== null && (
                  <td>
                    {difference > 0 ? '+' : ''}
                    {number.format(difference)} pts
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}

function AllRatings({ result }: { result: IntentComparison }) {
  return (
    <section aria-label="All attribute ratings">
      {result.eligible && (
        <p className="panel-description compare-difference">
          Gaps are in percentage points. Positive ratings compare Yes to No. Negative ratings
          compare No to Yes.
        </p>
      )}
      <div className="report-columns">
        <RatingsTable result={result} side="strength" />
        <RatingsTable result={result} side="issue" />
      </div>
    </section>
  );
}

function ProductSignal({ result, side }: ComparisonProps) {
  const { title, first, second, rating, winners } = sides[side];
  const leaders = result[winners];
  return (
    <td className={'product-signal compare-' + side}>
      <span className="compare-mobile-label">
        {title} · {rating} ratings
      </span>
      {!leaders.length ? (
        <span className="compare-quiet">No clear {side}</span>
      ) : (
        leaders.map((item) => (
          <div key={item.attribute}>
            <strong>{ATTRIBUTE_DISPLAY[item.attribute]}</strong>
            <small>
              <span>
                {percent(item[first][rating], result[first])} of {labels[first]}
              </span>{' '}
              <span>
                vs {percent(item[second][rating], result[second])} of {labels[second]}
              </span>
            </small>
          </div>
        ))
      )}
    </td>
  );
}

function ProductTable({
  products,
  benchmark,
  limited = false,
}: {
  products: ComparisonProduct[];
  benchmark: number;
  limited?: boolean;
}) {
  const { search } = useReport();
  const title = limited ? 'Limited feedback' : 'Product performance';
  if (!products.length) return null;
  return (
    <section className="insights-panel compare-list">
      <div className="report-section-head">
        <h2>{title}</h2>
        {limited ? (
          <p>
            Each product needs {MIN_INTENT_RESPONSES} Yes and {MIN_INTENT_RESPONSES} No answers to
            compare ratings.
          </p>
        ) : (
          <p>
            <span aria-hidden="true" className="benchmark-key" /> Store average{' '}
            <strong>{benchmark}%</strong> purchase intent
          </p>
        )}
      </div>
      <table className={limited ? 'compare-limited' : 'compare-products'} aria-label={title}>
        <thead>
          <tr>
            <th scope="col">Product</th>
            <th scope="col">Purchase intent</th>
            {limited ? (
              <th scope="col">Try-ons</th>
            ) : (
              <>
                <th scope="col">
                  Top strength <small>Positive ratings</small>
                </th>
                <th scope="col">
                  Top issue <small>Negative ratings</small>
                </th>
              </>
            )}
          </tr>
        </thead>
        <tbody>
          {products.map(({ node, href, comparison, conversionRate, tryOns }) => (
            <tr key={node.id}>
              <th scope="row">
                <Link to={href + search} className="report-item">
                  <Thumbnail path={node.children[0]?.imagePath} />
                  <span>
                    {node.label}
                    <small>
                      {number.format(comparison.yes)} Yes · {number.format(comparison.no)} No
                    </small>
                  </span>
                </Link>
              </th>
              <td className="compare-rate">
                <span className="compare-mobile-label">Purchase intent</span>
                <strong>{conversionRate}%</strong>
                {!limited && <Meter value={conversionRate} benchmark={benchmark} />}
              </td>
              {limited ? (
                <td>{number.format(tryOns)}</td>
              ) : (
                <>
                  <ProductSignal result={comparison} side="strength" />
                  <ProductSignal result={comparison} side="issue" />
                </>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function ComparisonProducts() {
  const { rows } = useReport();
  const report = productReport(rows);
  const { ranked, limited } = comparisonProductGroups(rows, report);
  return (
    <>
      <ProductTable products={ranked} benchmark={report.storeConversionRate} />
      <ProductTable products={limited} benchmark={report.storeConversionRate} limited />
      {!report.productCount && (
        <p className="insights-panel">
          These responses have no matching products in the current catalog.
        </p>
      )}
      <CategoryAndVolume categories={report.categories} />
    </>
  );
}

export function ComparisonDashboard() {
  const { rows, path } = useReport();
  const node = path.at(-1);
  const ids = node && new Set(leafItemIds(node));
  const scope = ids ? rows.filter((row) => ids.has(row.selected_item)) : rows;
  const result = compareIntent(scope);
  const showAll =
    !!node || !result.eligible || result.strengths.length > 1 || result.issues.length > 1;
  return (
    <>
      {scope.length ? (
        <>
          <ComparisonSummary result={result} showAll={showAll} />
          {showAll && <AllRatings result={result} />}
        </>
      ) : (
        <p className="insights-panel" role="status">
          No feedback for {node?.label} in this period.
        </p>
      )}
      {node ? (
        node.children.length > 0 && <ProductBreakdown node={node} rows={scope} />
      ) : (
        <ComparisonProducts />
      )}
      {scope.length > 0 && <ValueNote rows={scope} comparison />}
    </>
  );
}
