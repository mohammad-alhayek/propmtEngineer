import { useI18n } from '../../i18n';
import { diffLines } from '../../lib/diff';
import { fmtNum, fmtPct, pctDiff, textStats } from '../../lib/compare';
import { Badge } from '../ui/Badge';
import { Card } from '../ui/Card';
import { h2 } from '../ui/styles';

export function LocalComparison({ a, b }: { a: string; b: string }) {
  const { t } = useI18n();
  const x = t.comparison.local;
  const sa = textStats(a);
  const sb = textStats(b);
  const rows = [
    [x.characters, sa.chars, sb.chars, false],
    [x.lines, sa.lines, sb.lines, false],
    [x.words, sa.words, sb.words, false],
    [x.tokens, sa.tokens, sb.tokens, true],
  ] as const;
  const diff = diffLines(a, b);
  const identical = a === b;
  return (
    <div className="space-y-4" aria-label={t.comparison.modeLocal}>
      <Card>
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <h2 className="text-base font-semibold text-strong">{t.comparison.modeLocal}</h2>
          <Badge tone="good">{x.noRequest}</Badge>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="text-start text-subtle"><th className="py-1 text-start font-medium" scope="col">{x.measure}</th><th className="text-start" scope="col">A</th><th className="text-start" scope="col">B</th><th className="text-start" scope="col">{x.diffColumn}</th></tr></thead>
            <tbody>
              {rows.map(([name, va, vb, approx]) => (
                <tr key={name} className="border-t border-line text-fg">
                  <th scope="row" className="py-1.5 text-start font-normal text-fg">{name}{approx ? ` ${x.approx}` : ''}</th>
                  <td>{approx ? '≈ ' : ''}{fmtNum(va)}</td>
                  <td>{approx ? '≈ ' : ''}{fmtNum(vb)}</td>
                  <td><bdi dir="ltr">{vb - va > 0 ? '+' : ''}{fmtNum(vb - va)} ({fmtPct(pctDiff(va, vb))})</bdi></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-xs leading-relaxed text-subtle">{x.note}</p>
      </Card>
      <Card>
        <h2 className={h2}>{x.textDiff}</h2>
        {identical ? (
          <p className="text-sm text-muted">{x.identical}</p>
        ) : (
          <div aria-label={x.lineDiff} className="max-h-96 overflow-auto rounded-lg border border-line bg-canvas p-2 font-mono text-xs">
            {diff.map((l, i) => (
              <div key={i} dir="auto" className={l.kind === 'add' ? 'bg-success/10 text-success' : l.kind === 'del' ? 'bg-danger/10 text-danger' : 'text-subtle'}>
                {l.kind === 'add' ? '+ ' : l.kind === 'del' ? '- ' : '  '}{l.text}
              </div>
            ))}
          </div>
        )}
        <p className="mt-2 text-xs text-subtle">{x.legend}</p>
      </Card>
    </div>
  );
}
