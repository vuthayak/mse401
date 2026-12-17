import { useId, useMemo, useState } from 'react';
import {
  volumeOverTime,
  type InsightsPeriod,
  type VolumeBucket,
  type VolumeGranularity,
  type VolumeSeries,
} from '../../lib/storeInsights';
import type { SurveyCInsightRow } from '../../lib/fetchSurveyCInsights';
import './Trend.css';

const count = new Intl.NumberFormat('en-CA');
const month = new Intl.DateTimeFormat('en-CA', {
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});

function dateLabel(bucket: VolumeBucket, unit: VolumeGranularity) {
  if (unit === 'month') return month.format(new Date(bucket.key));
  return unit === 'week' ? `Week of ${bucket.label}` : bucket.label;
}

function summary({ tryOns, conversions, conversionRate }: VolumeBucket) {
  if (!tryOns) return 'No try-ons';
  const total = tryOns === 1 ? '1 try-on' : `${count.format(tryOns)} try-ons`;
  const yes = count.format(conversions);
  const no = count.format(tryOns - conversions);
  return `${total} · ${yes} yes · ${no} no · ${conversionRate}% intent`;
}

function Trend({ series }: { series: VolumeSeries }) {
  const { buckets, granularity, maxTryOns } = series;
  const group = useId();
  const [selection, setSelection] = useState<string>();
  const latest = buckets.filter((bucket) => bucket.tryOns > 0).at(-1);

  if (!latest) return <p className="trend-empty">No try-ons in this period.</p>;

  const selected = buckets.find((bucket) => bucket.key === selection) ?? latest;
  const index = buckets.indexOf(selected);
  const labels = Math.min(buckets.length, 5);

  return (
    <>
      <div className="trend-legend">
        <span>Intended to buy</span>
        <span>Didn’t intend to buy</span>
      </div>

      <div className="trend-plot">
        <div className="trend-scale" aria-hidden="true">
          {[4, 3, 2, 1, 0].map((tick) => (
            <span key={tick}>{count.format((maxTryOns * tick) / 4)}</span>
          ))}
        </div>
        <div className="trend-bars" role="radiogroup" aria-label={`Select a ${granularity}`}>
          {buckets.map((bucket) => (
            <label key={bucket.key} className="trend-slot">
              <input
                type="radio"
                name={group}
                checked={bucket === selected}
                onChange={() => setSelection(bucket.key)}
                aria-label={`${dateLabel(bucket, granularity)}, ${summary(bucket)}`}
              />
              <span
                className="trend-stack"
                style={{ height: `${(bucket.tryOns / maxTryOns) * 100}%` }}
              >
                <span style={{ height: `${bucket.conversionRate}%` }} />
              </span>
            </label>
          ))}
        </div>
        <div className="trend-dates" aria-hidden="true">
          {Array.from({ length: labels }, (_, i) => {
            const position = Math.round((i * (buckets.length - 1)) / Math.max(1, labels - 1));
            const bucket = buckets[position];
            const left = ((position + 0.5) / buckets.length) * 100;
            return (
              <span key={position} style={{ left: `clamp(28px, ${left}%, 100% - 28px)` }}>
                {granularity === 'month' ? dateLabel(bucket, granularity) : bucket.label}
              </span>
            );
          })}
        </div>
      </div>

      <div className="trend-detail">
        <div className="trend-controls">
          <button
            type="button"
            aria-label={`Previous ${granularity}`}
            disabled={index === 0}
            onClick={() => setSelection(buckets[index - 1].key)}
          >
            <svg aria-hidden="true" viewBox="0 0 20 20">
              <path d="M12 5l-5 5 5 5" />
            </svg>
          </button>
          <strong>{dateLabel(selected, granularity)}</strong>
          <button
            type="button"
            aria-label={`Next ${granularity}`}
            disabled={index === buckets.length - 1}
            onClick={() => setSelection(buckets[index + 1].key)}
          >
            <svg aria-hidden="true" viewBox="0 0 20 20">
              <path d="M8 5l5 5-5 5" />
            </svg>
          </button>
        </div>
        <output>
          <span className="visually-hidden">{dateLabel(selected, granularity)}, </span>
          {summary(selected)}
        </output>
      </div>
    </>
  );
}

export function TryOnVolumeChart({
  rows,
  period,
  asOf,
}: {
  rows: SurveyCInsightRow[];
  period: InsightsPeriod;
  asOf?: Date;
}) {
  const series = useMemo(() => volumeOverTime(rows, period, asOf), [rows, period, asOf]);
  const heading = useId();

  return (
    <section className="insights-panel insights-trend" aria-labelledby={heading}>
      <h2 id={heading} className="insights-panel-title">
        Try-ons by {series.granularity}
      </h2>
      <Trend key={period} series={series} />
    </section>
  );
}
