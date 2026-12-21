/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// Read from disk: vitest runs with `css: false`, which blanks CSS imports (even `?raw`).
const css = readFileSync(join(import.meta.dirname, '..', 'index.css'), 'utf8');

function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

const token = (name: string) => {
  const match = css.match(new RegExp(`--color-${name}:\\s*(#[0-9a-fA-F]{6})`));
  if (!match?.[1]) throw new Error(`theme token ${name} not found`);
  return match[1];
};

// Tailwind zinc-300 / zinc-400, the secondary text colors used by the app.
const SECONDARY_TEXT = { 'zinc-300': '#d4d4d8', 'zinc-400': '#a1a1aa' };
const SURFACES = ['canvas', 'panel', 'panel-2'] as const;

describe('secondary text contrast (WCAG AA, 4.5:1)', () => {
  for (const [name, color] of Object.entries(SECONDARY_TEXT)) {
    for (const surface of SURFACES) {
      it(`${name} on ${surface}`, () => {
        expect(contrast(color, token(surface))).toBeGreaterThanOrEqual(4.5);
      });
    }
  }

  it('accent-soft text on the surfaces', () => {
    for (const surface of SURFACES) {
      expect(contrast(token('accent-soft'), token(surface))).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('no component uses the low-contrast zinc-500 or zinc-600 text colors', () => {
    const sources = import.meta.glob(['../**/*.tsx', '!../test/**'], {
      query: '?raw',
      import: 'default',
      eager: true,
    }) as Record<string, string>;
    const offenders = Object.entries(sources)
      .filter(([, src]) => /text-zinc-(500|600|700)\b/.test(src))
      .map(([file]) => file);
    expect(offenders).toEqual([]);
  });
});
