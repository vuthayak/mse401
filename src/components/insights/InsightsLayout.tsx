import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Link,
  Outlet,
  useLocation,
  useMatch,
  useOutletContext,
  useSearchParams,
} from 'react-router-dom';
import { Hanger } from '../Hanger';
import { catalogHref, resolveCatalogPath, type CatalogNode } from '../../lib/catalogTaxonomy';
import {
  DEFAULT_PERIOD,
  PERIOD_OPTIONS,
  periodCutoff,
  rowsInPeriod,
  type InsightsPeriod,
} from '../../lib/storeInsights';
import { fetchSurveyCInsights, type SurveyCInsightRow } from '../../lib/fetchSurveyCInsights';
import { buildComparisonSheets } from '../../lib/exportComparison';
import {
  buildCategoryExportSheets,
  buildHomeExportSheets,
  categoryExportFilename,
  downloadInsightsWorkbook,
  homeExportFilename,
} from '../../lib/exportInsights';
import { PeriodSelector } from './PeriodSelector';
import './insights.css';
import '../../studio/reports.css';

interface Report {
  asOf: Date;
  rows: SurveyCInsightRow[];
  path: CatalogNode[];
  period: InsightsPeriod;
  search: string;
}

export function useReport() {
  return useOutletContext<Report>();
}

const dates = new Intl.DateTimeFormat('en-US', {
  year: 'numeric',
  month: 'short',
  day: 'numeric',
  timeZone: 'UTC',
});

export function InsightsLayout({ comparison }: { comparison: boolean }) {
  const [data, setData] = useState<{ rows: SurveyCInsightRow[]; asOf: Date; earliest: Date }>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);
  const [params, setParams] = useSearchParams();
  const { pathname, search } = useLocation();
  const catalog = useMatch('/insights/c/*')?.params['*'] ?? '';
  const path = useMemo(() => resolveCatalogPath(catalog.split('/').filter(Boolean)), [catalog]);
  const current = path?.at(-1);
  const title = path ? (current?.label ?? 'Store overview') : 'Product not found';
  const period =
    PERIOD_OPTIONS.find((option) => option.id === params.get('period'))?.id ?? DEFAULT_PERIOD;
  const rows = useMemo(
    () => (data ? rowsInPeriod(data.rows, period, data.asOf) : []),
    [data, period],
  );
  const heading = useRef<HTMLHeadingElement>(null);
  const page = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    document.title =
      (current ? title + ' — ' : '') +
      'Product insights' +
      (comparison ? ' · New view' : '');
  }, [title, current, comparison]);

  useLayoutEffect(() => {
    page.current?.scrollIntoView?.({ block: 'start' });
    heading.current?.focus({ preventScroll: true });
  }, [pathname]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');
    void fetchSurveyCInsights(controller.signal).then((result) => {
      if (controller.signal.aborted) return;
      setLoading(false);
      if (result.status === 'ok') {
        const asOf = new Date();
        const rows = rowsInPeriod(result.rows, 'all', asOf);
        const earliest = new Date(
          rows.reduce((first, row) => Math.min(first, Date.parse(row.created_at)), asOf.getTime()),
        );
        setData({ rows, asOf, earliest });
      } else {
        setError(
          result.status === 'skipped'
            ? 'This dashboard has no store connection configured.'
            : 'Could not load insights. Check your connection and try Refresh.',
        );
      }
    });
    return () => controller.abort();
  }, [refreshKey]);

  function changePeriod(next: InsightsPeriod) {
    const nextParams = new URLSearchParams(params);
    if (next === DEFAULT_PERIOD) nextParams.delete('period');
    else nextParams.set('period', next);
    setParams(nextParams, { replace: true });
  }

  function toggleComparison() {
    const next = new URLSearchParams(params);
    if (comparison) next.delete('view');
    else next.set('view', 'compare');
    setParams(next, { replace: true });
  }

  function exportReport() {
    if (!data || !path) return;
    if (comparison) {
      const filename = path.length ? categoryExportFilename(path) : homeExportFilename();
      downloadInsightsWorkbook(
        buildComparisonSheets(data.rows, path, period, data.asOf),
        filename.replace('.csv', '-comparison.csv'),
      );
    } else if (path.length) {
      downloadInsightsWorkbook(
        buildCategoryExportSheets(data.rows, path, period, data.asOf),
        categoryExportFilename(path),
      );
    } else {
      downloadInsightsWorkbook(
        buildHomeExportSheets(data.rows, period, data.asOf),
        homeExportFilename(),
      );
    }
  }

  const hasHistory = !!data?.rows.length;
  const start = data && hasHistory && (periodCutoff(period, data.asOf) ?? data.earliest);

  return (
    <div className="app-shell insights-shell" ref={page}>
      <header className="insights-header">
        <div className="insights-frame insights-header-inner">
          <div className="report-brand">
            <h1>
              <Link to={'/insights' + search}>
                <Hanger />
                Product insights
              </Link>
            </h1>
            <button
              type="button"
              role="switch"
              aria-checked={comparison}
              onClick={toggleComparison}
              className="report-switch"
            >
              <span aria-hidden="true" />
              New view
            </button>
          </div>
          <Link to="/" className="report-link">
            All views
          </Link>
          <div className="report-actions">
            <button
              type="button"
              className="report-button"
              disabled={loading}
              onClick={() => setRefreshKey((k) => k + 1)}
            >
              <svg aria-hidden="true" viewBox="0 0 24 24">
                <path d="M20 10a8 8 0 1 0-1 6M20 4v6h-6" />
              </svg>
              {loading && data ? 'Refreshing…' : 'Refresh'}
            </button>
            <button
              type="button"
              className="report-button report-export"
              onClick={exportReport}
              disabled={!path || !rows.length || loading}
            >
              <svg aria-hidden="true" viewBox="0 0 24 24">
                <path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5" />
              </svg>
              Export CSV
            </button>
          </div>
        </div>
      </header>
      <main className="insights-frame insights-main" aria-busy={loading}>
        {current && path && (
          <nav className="report-crumbs" aria-label="Catalog navigation">
            <Link to={'/insights' + search}>Overview</Link>
            {path.slice(0, -1).map((crumb, i) => (
              <Link key={crumb.id} to={catalogHref(path.slice(0, i + 1)) + search}>
                {crumb.label}
              </Link>
            ))}
          </nav>
        )}
        <div className="report-toolbar">
          <div>
            <h2 tabIndex={-1} ref={heading}>
              {title}
            </h2>
            {data && start && <p>{dates.formatRange(start, data.asOf)} · UTC</p>}
          </div>
          {hasHistory && path && <PeriodSelector value={period} onChange={changePeriod} />}
        </div>
        {!data && loading && <p role="status">Loading fitting-room feedback…</p>}
        {error && (
          <p role="alert" className="report-warning">
            {error} {data && 'Showing the last successful report.'}
          </p>
        )}
        {!path ? (
          <Link className="report-link" to={'/insights' + search}>
            Back to overview
          </Link>
        ) : data && !hasHistory ? (
          <p className="insights-panel" role="status">
            No feedback yet. The first item rating will appear here after you refresh.
          </p>
        ) : data && !rows.length ? (
          <div className="insights-panel report-empty" role="status">
            <p>No feedback in this period.</p>
            <button type="button" className="report-button" onClick={() => changePeriod('all')}>
              Show all time
            </button>
          </div>
        ) : (
          data && (
            <Outlet context={{ rows, period, path, search, asOf: data.asOf } satisfies Report} />
          )
        )}
      </main>
    </div>
  );
}
