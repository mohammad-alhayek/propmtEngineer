import { diffLines } from '../../lib/diff';
import { fmtNum, fmtPct, pctDiff, textStats } from '../../lib/compare';
import { Badge } from '../ui/Badge';
import { Card } from '../ui/Card';

export function LocalComparison({ a, b }: { a: string; b: string }) {
  const sa = textStats(a);
  const sb = textStats(b);
  const rows = [
    ['Characters', sa.chars, sb.chars, false],
    ['Lines', sa.lines, sb.lines, false],
    ['Words', sa.words, sb.words, false],
    ['Tokens', sa.tokens, sb.tokens, true],
  ] as const;
  const diff = diffLines(a, b);
  const identical = a === b;
  const h2 = 'mb-2 text-sm font-semibold uppercase tracking-wide text-zinc-400';
  return (
    <div className="space-y-4" aria-label="Local comparison">
      <Card>
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <h2 className={h2.replace('mb-2', '')}>Local comparison</h2>
          <Badge tone="good">No request sent</Badge>
        </div>
        <table className="w-full text-sm">
          <thead><tr className="text-left text-zinc-400"><th className="py-1 font-medium" scope="col">Measure</th><th scope="col">A</th><th scope="col">B</th><th scope="col">Difference (B vs A)</th></tr></thead>
          <tbody>
            {rows.map(([label, x, y, approx]) => (
              <tr key={label} className="border-t border-line/60 text-zinc-100">
                <th scope="row" className="py-1.5 text-left font-normal text-zinc-200">{label}{approx ? ' ≈ approx.' : ''}</th>
                <td>{approx ? '≈ ' : ''}{fmtNum(x)}</td>
                <td>{approx ? '≈ ' : ''}{fmtNum(y)}</td>
                <td>{y - x > 0 ? '+' : ''}{fmtNum(y - x)} ({fmtPct(pctDiff(x, y))})</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-2 text-xs leading-relaxed text-zinc-400">Token figures are local estimates (about 4 characters per token), not provider counts. Percentages are relative to A and shown as N/A when A is empty. A shorter prompt is not a better prompt: length says nothing about clarity, completeness or fit for the task.</p>
      </Card>
      <Card>
        <h2 className={h2}>Text differences</h2>
        {identical ? (
          <p className="text-sm text-zinc-300">The two prompts are identical.</p>
        ) : (
          <div aria-label="Line differences" className="max-h-96 overflow-auto rounded-lg border border-line bg-canvas p-2 font-mono text-xs">
            {diff.map((l, i) => (
              <div key={i} className={l.kind === 'add' ? 'bg-emerald-400/10 text-emerald-200' : l.kind === 'del' ? 'bg-red-400/10 text-red-200' : 'text-zinc-400'}>
                {l.kind === 'add' ? '+ ' : l.kind === 'del' ? '- ' : '  '}{l.text}
              </div>
            ))}
          </div>
        )}
        <p className="mt-2 text-xs text-zinc-400">“-” lines appear only in A, “+” lines only in B.</p>
      </Card>
    </div>
  );
}
