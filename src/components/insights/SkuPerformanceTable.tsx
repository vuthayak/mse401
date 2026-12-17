import { useState } from 'react';
import { Link } from 'react-router-dom';
import { catalogImageUrl } from '../../lib/catalogImage';
import { driverLabel, LOW_SAMPLE_TRY_ONS, type SkuPerformance } from '../../lib/storeInsights';
import { useReport } from './InsightsLayout';

export function Meter({ value, benchmark }: { value: number; benchmark?: number }) {
  return (
    <span className="report-meter" aria-hidden="true">
      <span style={{ width: value + '%' }} />
      {benchmark !== undefined && <i style={{ left: benchmark + '%' }} />}
    </span>
  );
}

export function Thumbnail({ path }: { path?: string }) {
  return path ? (
    <img className="report-thumb" src={catalogImageUrl(path)} loading="lazy" alt="" />
  ) : null;
}

export function SkuPerformanceTable({
  kind,
  rows,
  benchmark,
  noIntent,
}: {
  kind: 'top' | 'worst' | 'limited';
  rows: SkuPerformance[];
  benchmark: number;
  noIntent: boolean;
}) {
  const { search } = useReport();
  const [expanded, setExpanded] = useState(false);
  if (!rows.length) return null;
  const limited = kind === 'limited';
  const heading = limited
    ? 'Limited feedback'
    : kind === 'top'
      ? 'At or above average'
      : noIntent
        ? 'No purchase intent'
        : 'Below average';
  const headingId = 'performance-' + kind;
  const visible = expanded ? rows : rows.slice(0, 3);

  return (
    <section
      className={'insights-panel performance performance-' + kind}
      aria-labelledby={headingId}
    >
      <h3 className="insights-panel-title" id={headingId}>
        {heading}
      </h3>
      {limited && (
        <p className="panel-description">
          Fewer than {LOW_SAMPLE_TRY_ONS} try-ons per product. These results are too early to rank.
        </p>
      )}
      <table className="product-table" aria-labelledby={headingId}>
        <thead>
          <tr>
            <th scope="col">Product</th>
            <th scope="col">Purchase intent</th>
            <th scope="col">{kind === 'top' ? 'Top strength' : 'Top issue'}</th>
          </tr>
        </thead>
        <tbody>
          {visible.map((product) => {
            const driver = kind === 'top' ? product.strengthDriver : product.rejectionReason;
            const responses =
              kind === 'top' ? product.conversions : product.tryOns - product.conversions;
            const group = kind === 'top' ? '“Yes”' : '“No”';
            return (
              <tr key={product.node.id}>
                <th scope="row">
                  <Link to={product.href + search} className="report-item">
                    <Thumbnail path={product.node.children[0]?.imagePath} />
                    <span>
                      {product.node.label}
                      <small>
                        {product.tryOns} {product.tryOns === 1 ? 'try-on' : 'try-ons'}
                      </small>
                    </span>
                  </Link>
                </th>
                <td>
                  <strong>{product.conversionRate}%</strong>
                  <Meter
                    value={product.conversionRate}
                    benchmark={limited ? undefined : benchmark}
                  />
                </td>
                <td>
                  {driverLabel(driver)}
                  <small>
                    {driver
                      ? driver.share + '% of ' + group
                      : !responses
                        ? 'All said Yes'
                        : 'None flagged'}
                  </small>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {rows.length > 3 && (
        <button
          className="report-link"
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? 'Show fewer' : 'Show all ' + rows.length + ' products'}
        </button>
      )}
    </section>
  );
}
