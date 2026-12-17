import { Link } from 'react-router-dom';
import { catalogHref, leafItemIds, type CatalogNode } from '../../lib/catalogTaxonomy';
import {
  INSIGHT_ATTRIBUTES,
  happyForAttribute,
  totalResponses,
  unhappyForAttribute,
  type SurveyCInsightRow,
} from '../../lib/fetchSurveyCInsights';
import {
  LOW_SAMPLE_TRY_ONS,
  attributeHealthOrder,
  formatCurrency,
  primaryStrength,
  rankedRejections,
  storeExecutiveMetrics,
  suggestedAction,
} from '../../lib/storeInsights';
import {
  ATTRIBUTE_DISPLAY,
  summarizeItemSubset,
  type SubsetStats,
} from '../../lib/surveyCInsights';
import { useReport } from './InsightsLayout';
import { ReportSummary, ValueNote } from './Kpi';
import { Meter, Thumbnail } from './SkuPerformanceTable';

function AttributeShare({ count, total }: { count: number; total: number }) {
  if (!total) return <>—</>;
  const value = Math.round((1000 * count) / total) / 10;
  return (
    <span className="attribute-share">
      <Meter value={value} />
      {value}%
    </span>
  );
}

function AttributeRatings({ rows, stats }: { rows: SurveyCInsightRow[]; stats: SubsetStats }) {
  const yes = rows.filter((r) => r.intent === 'YES');
  const no = rows.filter((r) => r.intent === 'NO');
  const rejections = rankedRejections(rows);
  const totalYes = totalResponses(yes);
  const totalNo = totalResponses(no);
  const issue = totalNo >= LOW_SAMPLE_TRY_ONS && rejections[0];
  const strength = totalYes >= LOW_SAMPLE_TRY_ONS && primaryStrength(rows);
  return (
    <section className="insights-panel">
      <h3 className="insights-panel-title">Attribute ratings</h3>
      <p className="panel-description">
        Based on {totalYes} “Yes” and {totalNo} “No” responses. A try-on can flag more than one
        issue.
      </p>
      <table className="attribute-table" aria-label="Attribute ratings">
        <thead>
          <tr>
            <th scope="col">Attribute</th>
            <th scope="col">Positive among Yes</th>
            <th scope="col">Issues among No</th>
            <th scope="col">Issues overall</th>
            <th scope="col">Score / 5</th>
          </tr>
        </thead>
        <tbody>
          {attributeHealthOrder(rejections).map((key) => (
            <tr key={key}>
              <th scope="row">{ATTRIBUTE_DISPLAY[key]}</th>
              <td>
                <AttributeShare count={happyForAttribute(yes, key)} total={totalYes} />
              </td>
              <td>
                <AttributeShare count={unhappyForAttribute(no, key)} total={totalNo} />
              </td>
              <td>{stats.attributes[key].unhappyRate}%</td>
              <td>{stats.attributes[key].mean.toFixed(1)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {(issue || strength) && (
        <p className="report-action">
          <strong>Suggested next step</strong>{' '}
          {issue
            ? suggestedAction(issue, 'worst', totalNo)
            : strength && suggestedAction(strength, 'top', totalYes)}
        </p>
      )}
    </section>
  );
}

export function ProductBreakdown({ node, rows }: { node: CatalogNode; rows: SurveyCInsightRow[] }) {
  const { path, search } = useReport();
  const variations = node.level === 'sku';
  const heading = variations
    ? 'Colours and sizes'
    : node.level === 'design'
      ? 'Products'
      : 'Designs';
  const children = node.children.map((child) => ({
    child,
    stats: summarizeItemSubset(rows, leafItemIds(child)),
  }));
  if (!variations) children.sort((a, b) => b.stats.responses - a.stats.responses);

  return (
    <section className="insights-panel">
      <h3 className="insights-panel-title">{heading}</h3>
      <p className="panel-description">
        Scores are out of 5. A dash means there’s no feedback for that item.
      </p>
      <table className="breakdown-table" aria-label={heading}>
        <thead>
          <tr>
            <th scope="col">
              {variations ? 'Variation' : node.level === 'design' ? 'Product' : 'Design'}
            </th>
            <th scope="col">Try-ons</th>
            <th scope="col">Purchase intent</th>
            {INSIGHT_ATTRIBUTES.map((key) => (
              <th key={key} scope="col">
                {ATTRIBUTE_DISPLAY[key]}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {children.map(({ child, stats }) => (
            <tr key={child.id}>
              <th scope="row">
                <Link to={catalogHref([...path, child]) + search} className="report-item">
                  <Thumbnail path={child.imagePath ?? child.children[0]?.imagePath} />
                  <span>
                    {child.label}
                    {stats.unitPrice !== null && <small>{formatCurrency(stats.unitPrice)}</small>}
                  </span>
                </Link>
              </th>
              <td>{stats.responses}</td>
              <td>{stats.responses ? stats.purchaseRate + '%' : '—'}</td>
              {INSIGHT_ATTRIBUTES.map((key) => (
                <td key={key}>
                  <span>{ATTRIBUTE_DISPLAY[key]} </span>
                  {stats.responses ? stats.attributes[key].mean.toFixed(1) : '—'}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

export function CategoryPage() {
  const { rows, path, search } = useReport();
  const node = path.at(-1);
  if (!node)
    return (
      <Link className="report-link" to={'/insights' + search}>
        Back to overview
      </Link>
    );
  const ids = new Set(leafItemIds(node));
  const scoped = rows.filter((row) => ids.has(row.selected_item));
  const stats = summarizeItemSubset(scoped, [...ids]);
  const store = storeExecutiveMetrics(rows);
  return (
    <>
      {stats.responses ? (
        <>
          <ReportSummary
            rows={scoped}
            context={
              Math.round((1000 * stats.responses) / store.tryOns) / 10 + '% of store try-ons'
            }
          />
          {stats.responses < LOW_SAMPLE_TRY_ONS && (
            <p className="report-warning">
              Limited feedback. Collect more try-ons before making changes.
            </p>
          )}
          <AttributeRatings rows={scoped} stats={stats} />
        </>
      ) : (
        <p className="insights-panel" role="status">
          No feedback for {node.label} in this period.
        </p>
      )}
      {node.children.length > 0 && <ProductBreakdown node={node} rows={scoped} />}
      {stats.responses > 0 && <ValueNote rows={scoped} />}
    </>
  );
}
