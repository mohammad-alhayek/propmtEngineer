import type { Metrics } from '@promptforge/shared';
import { useI18n } from '../i18n';
import { Card } from './ui/Card';
import { h2 } from './ui/styles';

const na = (v: number | null) => (v === null ? 'N/A' : v.toLocaleString('en-US'));

function Row({ label, source, value }: { label: string; source: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3 border-b border-line py-2 last:border-0">
      <dt>
        <span className="text-sm text-fg">{label}</span>
        <span className="block text-xs text-subtle">{source}</span>
      </dt>
      <dd className={`text-end text-sm font-medium ${value === 'N/A' ? 'text-subtle' : 'text-strong'}`}>{value}</dd>
    </div>
  );
}

export function MetricsPanel({ metrics, title }: { metrics: Metrics; title?: string }) {
  const { t } = useI18n();
  const m = t.metrics;
  const cost = metrics.estimatedCostUsd;
  const heading = title ?? m.title;
  return (
    <Card aria-label={heading}>
      <h2 className={h2}>{heading}</h2>
      <dl>
        <Row label={m.latency} source={m.measured} value={m.ms(metrics.latencyMs.toLocaleString('en-US'))} />
        <Row label={m.promptTokens} source={m.reported} value={na(metrics.promptTokens)} />
        <Row label={m.outputTokens} source={m.reported} value={na(metrics.outputTokens)} />
        <Row label={m.thinkingTokens} source={m.reported} value={na(metrics.thinkingTokens)} />
        <Row label={m.cachedTokens} source={m.reported} value={na(metrics.cachedTokens)} />
        <Row label={m.totalTokens} source={m.reported} value={na(metrics.totalTokens)} />
        <Row label={m.cost} source={m.costSource} value={cost === null ? 'N/A' : t.settings.estimated(cost.toFixed(6))} />
      </dl>
      <p className="mt-3 text-xs leading-relaxed text-subtle">
        {m.naNote}
        {cost === null && ` ${m.naCost}`}
      </p>
    </Card>
  );
}
