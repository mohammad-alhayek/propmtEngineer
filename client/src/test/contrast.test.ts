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

const lightStart = css.indexOf(":root[data-theme='light']");
const BLOCKS = {
  dark: css.slice(css.indexOf('@theme'), css.indexOf('@layer')),
  light: css.slice(lightStart, css.indexOf('}', lightStart)),
};

const token = (theme: keyof typeof BLOCKS, name: string) => {
  const match = BLOCKS[theme].match(new RegExp(`--color-${name}:\\s*(#[0-9a-fA-F]{6})`));
  if (!match?.[1]) throw new Error(`${theme} theme token ${name} not found`);
  return match[1];
};

const TEXT = ['strong', 'fg', 'muted', 'subtle', 'accent-soft', 'success', 'warning', 'danger'];
const SURFACES = ['canvas', 'panel', 'panel-2'];

describe.each(['dark', 'light'] as const)('%s theme contrast', (theme) => {
  it.each(TEXT.flatMap((text) => SURFACES.map((surface) => [text, surface])))('%s text on %s is at least 4.5:1', (text, surface) => {
    expect(contrast(token(theme, text as string), token(theme, surface as string))).toBeGreaterThanOrEqual(4.5);
  });

  it('form field borders are at least 3:1 against panels and field backgrounds', () => {
    for (const surface of ['panel', 'field-bg']) expect(contrast(token(theme, 'field'), token(theme, surface))).toBeGreaterThanOrEqual(3);
  });

  it('white text on the primary button is at least 4.5:1', () => {
    expect(contrast('#ffffff', token(theme, 'accent-strong'))).toBeGreaterThanOrEqual(4.5);
  });
});

describe('design tokens and direction', () => {
  const sources = Object.entries(
    import.meta.glob(['../**/*.tsx', '!../test/**'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>,
  );
  const offenders = (pattern: RegExp) => sources.filter(([, src]) => pattern.test(src)).map(([file]) => file);

  it('no component hard-codes a palette color that would not follow the theme', () => {
    expect(offenders(/\b(text|bg|border)-(zinc|gray|slate|red|emerald|amber|green)-\d/)).toEqual([]);
  });

  it('no component uses physical left/right utilities that would not mirror in RTL', () => {
    expect(offenders(/(^|[\s"'`])(ml|mr|pl|pr)-\d|\btext-(left|right)\b|\bborder-[lr]\b/m)).toEqual([]);
  });
});
