import type { Metrics } from '@promptforge/shared';
import { Card } from './ui/Card';

const na = (v: number | null) => (v === null ? 'N/A' : v.toLocaleString('en-US'));

function Row({ label, source, value }: { label: string; source: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3 border-b border-line/60 py-2 last:border-0">
      <dt>
        <span className="text-sm text-zinc-200">{label}</span>
        <span className="block text-xs text-zinc-400">{source}</span>
      </dt>
      <dd className={`text-right text-sm font-medium ${value === 'N/A' ? 'text-zinc-400' : 'text-white'}`}>{value}</dd>
    </div>
  );
}

export function MetricsPanel({ metrics, title = 'Metrics' }: { metrics: Metrics; title?: string }) {
  const cost = metrics.estimatedCostUsd;
  return (
    <Card aria-label={title}>
      <h2 className="mb-1 text-sm font-semibold uppercase tracking-wide text-zinc-400">{title}</h2>
      <dl>
        <Row label="Latency" source="Measured by the backend" value={`${metrics.latencyMs.toLocaleString('en-US')} ms`} />
        <Row label="Prompt tokens" source="Provider-reported" value={na(metrics.promptTokens)} />
        <Row label="Output tokens" source="Provider-reported" value={na(metrics.outputTokens)} />
        <Row label="Thinking tokens" source="Provider-reported" value={na(metrics.thinkingTokens)} />
        <Row label="Cached tokens" source="Provider-reported" value={na(metrics.cachedTokens)} />
        <Row label="Total tokens" source="Provider-reported" value={na(metrics.totalTokens)} />
        <Row
          label="Cost"
          source="Estimated from list prices, not a bill"
          value={cost === null ? 'N/A' : `≈ $${cost.toFixed(6)} (Estimated)`}
        />
      </dl>
      <p className="mt-3 text-xs leading-relaxed text-zinc-400">
        N/A means the provider did not report the value, so none is invented.
        {cost === null && ' The cost estimate needs prompt, output, thinking and cached token counts and a known price; at least one was missing.'}
      </p>
    </Card>
  );
}
