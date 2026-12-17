import { Link } from 'react-router-dom';
import { catalogHref } from '../../lib/catalogTaxonomy';
import { productReport } from '../../lib/storeInsights';
import { ReportSummary, ValueNote } from './Kpi';
import { useReport } from './InsightsLayout';
import { Meter, SkuPerformanceTable } from './SkuPerformanceTable';
import { TryOnVolumeChart } from './TryOnVolumeChart';

export function InsightsHome() {
  const { rows, period } = useReport();
  const report = productReport(rows);
  const { productCount, limited, categories, storeConversionRate } = report;
  const comparison = {
    benchmark: storeConversionRate,
    noIntent: !rows.some((row) => row.intent === 'YES'),
  };
  const hasRankings = report.top.length + report.worst.length > 0;

  return (
    <>
      <ReportSummary
        rows={rows}
        context={productCount === 1 ? '1 product rated' : productCount + ' products rated'}
      />
      <section className="report-products" aria-labelledby="performance-title">
        <div className="report-section-head">
          <h2 id="performance-title">Product performance</h2>
          {hasRankings && (
            <p>
              <span className="benchmark-key" aria-hidden="true" /> Store average{' '}
              <strong>{storeConversionRate}%</strong> purchase intent
            </p>
          )}
        </div>
        <div className="report-columns" key={period}>
          {(['top', 'worst'] as const).map((kind) => (
            <SkuPerformanceTable key={kind} kind={kind} rows={report[kind]} {...comparison} />
          ))}
          {limited.length > 0 && (
            <SkuPerformanceTable kind="limited" rows={limited} {...comparison} />
          )}
          {!productCount && (
            <p className="insights-panel">
              These responses have no matching products in the current catalog.
            </p>
          )}
        </div>
      </section>
      <CategoryAndVolume categories={categories} />
      <ValueNote rows={rows} />
    </>
  );
}

export function CategoryAndVolume({
  categories,
}: {
  categories: ReturnType<typeof productReport>['categories'];
}) {
  const { rows, period, search, asOf } = useReport();
  return (
    <div className="report-columns">
      <section className="insights-panel category-panel" aria-labelledby="categories-title">
        <h2 id="categories-title" className="insights-panel-title">
          Browse by category
        </h2>
        <div className="category-line category-labels">
          <span>Category</span>
          <span>Try-ons</span>
          <span>Purchase intent</span>
        </div>
        {categories.map(({ node, stats }) => (
          <Link key={node.id} to={catalogHref([node]) + search} className="category-line">
            <strong>{node.label}</strong>
            <span>
              {stats.responses}
              <span className="visually-hidden"> try-ons</span>
            </span>
            {stats.responses ? (
              <span className="category-rate">
                <Meter value={stats.purchaseRate} />
                {stats.purchaseRate}%<span className="visually-hidden"> purchase intent</span>
              </span>
            ) : (
              <span>—</span>
            )}
          </Link>
        ))}
      </section>
      <TryOnVolumeChart rows={rows} period={period} asOf={asOf} />
    </div>
  );
}
