import { SURVEY_A_AXES, type AttributeKey, type ScaleRating } from '../types/survey';

function compactLabel(label: string) {
  if (label === 'overpriced') return 'Too high';
  const short = label.replace(' the colour', ' it').replace('slightly', 'a bit');
  return short[0].toUpperCase() + short.slice(1);
}

interface ScaleOptionListProps {
  axisKey: AttributeKey;
  value?: ScaleRating;
  onSelect: (value: ScaleRating) => void;
  direction: 'horizontal' | 'vertical';
  labelMode?: 'all' | 'compact';
  disabled?: boolean;
  labelledBy?: string;
}

export function ScaleOptionList({
  axisKey,
  value,
  onSelect,
  direction,
  labelMode = 'all',
  labelledBy,
  disabled,
}: ScaleOptionListProps) {
  const axis = SURVEY_A_AXES.find((entry) => entry.key === axisKey);
  if (!axis) return null;

  return (
    <div
      role="group"
      aria-labelledby={labelledBy}
      className={`scale-options scale-options--${direction}`}
    >
      {axis.options.map((opt) => {
        const label = labelMode === 'compact' ? compactLabel(opt.label) : opt.label;
        const selected = value === opt.value;
        return (
          <button
            key={opt.value}
            type="button"
            className={`scale-option${selected ? ' selected' : ''}`}
            aria-pressed={selected}
            aria-label={`${axis.label}: ${label}`}
            disabled={disabled}
            onClick={() => onSelect(opt.value)}
          >
            {labelMode === 'all' && <span className="scale-option-indicator" aria-hidden="true" />}
            <span className="scale-option-label" aria-hidden="true">
              {label}
            </span>
          </button>
        );
      })}
    </div>
  );
}

interface ScaleAxisPanelProps {
  disabled: boolean;
  axisKey: AttributeKey;
  value?: ScaleRating;
  onSelect: (value: ScaleRating) => void;
}

export function ScaleAxisPanel({ disabled, axisKey, value, onSelect }: ScaleAxisPanelProps) {
  const axis = SURVEY_A_AXES.find((entry) => entry.key === axisKey);
  if (!axis) return null;

  const labelId = `scale-axis-${axis.key}-label`;

  return (
    <div className="scale-row">
      <h3 id={labelId} className="scale-row-label">
        {axis.label}
      </h3>
      <ScaleOptionList
        axisKey={axis.key}
        value={value}
        onSelect={onSelect}
        direction="horizontal"
        labelMode="compact"
        labelledBy={labelId}
        disabled={disabled}
      />
    </div>
  );
}
