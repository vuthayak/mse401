import { useId } from 'react';
import { PERIOD_OPTIONS, type InsightsPeriod } from '../../lib/storeInsights';

export function PeriodSelector({
  value,
  onChange,
}: {
  value: InsightsPeriod;
  onChange: (period: InsightsPeriod) => void;
}) {
  const name = useId();
  return (
    <div className="report-period" role="radiogroup" aria-label="Reporting period">
      {PERIOD_OPTIONS.map((option) => (
        <label key={option.id}>
          <input
            type="radio"
            name={name}
            value={option.id}
            checked={value === option.id}
            onChange={() => onChange(option.id)}
          />
          <span>{option.label}</span>
        </label>
      ))}
    </div>
  );
}
