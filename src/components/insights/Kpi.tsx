import {
  HEALTH_NOTE,
  VALUE_NOTE,
  driverLabel,
  formatCurrency,
  primaryStrength,
  revenueFor,
  storeExecutiveMetrics,
} from '../../lib/storeInsights';
import {
  happyForAttribute,
  unhappyForAttribute,
  type SurveyCInsightRow,
} from '../../lib/fetchSurveyCInsights';

const count = new Intl.NumberFormat('en-CA');

function Kpi({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <div className="insights-kpi">
      <dt>{label}</dt>
      <dd>{value}</dd>
      <dd>{hint}</dd>
    </div>
  );
}

export function ReportSummary({ rows, context }: { rows: SurveyCInsightRow[]; context: string }) {
  const {
    tryOns,
    conversions,
    conversionRate,
    primaryRejection: issue,
  } = storeExecutiveMetrics(rows);
  const strength = primaryStrength(rows);
  const declines = tryOns - conversions;
  const positive =
    strength &&
    happyForAttribute(
      rows.filter((r) => r.intent === 'YES'),
      strength.attribute,
    );
  const negative =
    issue &&
    unhappyForAttribute(
      rows.filter((r) => r.intent === 'NO'),
      issue.attribute,
    );

  return (
    <dl className="report-summary" aria-label="Feedback summary">
      <Kpi label="Try-ons" value={tryOns.toLocaleString('en-CA')} hint={context} />
      <Kpi
        label="Purchase intent"
        value={conversionRate + '%'}
        hint={count.format(conversions) + ' of ' + count.format(tryOns) + ' intended to buy'}
      />
      <Kpi
        label="Top strength"
        value={driverLabel(strength)}
        hint={
          positive
            ? count.format(positive) + ' of ' + count.format(conversions) + ' who said Yes liked it'
            : conversions
              ? 'No positive ratings'
              : 'Nobody said Yes'
        }
      />
      <Kpi
        label="Top issue"
        value={driverLabel(issue)}
        hint={
          negative
            ? count.format(negative) + ' of ' + count.format(declines) + ' who said No flagged it'
            : declines
              ? 'No issues flagged'
              : 'Everyone said Yes'
        }
      />
    </dl>
  );
}

export function ValueNote({
  rows,
  comparison = false,
}: {
  rows: SurveyCInsightRow[];
  comparison?: boolean;
}) {
  const { realized, unrealized } = revenueFor(rows);
  return (
    <footer className="report-notes">
      <p>
        <strong>Estimated list value</strong>
        <span>{formatCurrency(realized)} for “Yes”</span>
        <span>{formatCurrency(unrealized)} for “No”</span>
      </p>
      <p>{VALUE_NOTE}</p>
      {!comparison && (
        <details>
          <summary>How ratings are counted</summary>
          <p>
            “Yes” and “No” refer to plans to buy the item today. A positive rating is 4 or 5, or
            “Just right” for fit. {HEALTH_NOTE}
          </p>
          <p>
            One response can flag several issues. The most frequent issue appears first, with lower
            scores breaking ties.
          </p>
        </details>
      )}
    </footer>
  );
}
