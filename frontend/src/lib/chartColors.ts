/**
 * Chart colours. Checked with the dataviz palette validator (Dec 2026) against
 * the white card surface: lightness band, chroma floor, colour-blind separation
 * between neighbours and the normal-vision floor all pass. Gold is below 3:1
 * contrast on white and teal/orange sit close for tritanopes, so every chart
 * that uses them also names each series (legend with values, or labels), and
 * segments are separated by a 2px white gap.
 *
 * Rules:
 * - Categories take the colours in this order, never cycled; a fifth and later
 *   group folds into "Other" (grey).
 * - Amounts that grow (age of dues) use the one-hue orange ramp, light to dark.
 * - Status colours (paid, overdue) come from the theme's status palettes, only
 *   for real states.
 * - Text never wears a series colour.
 */
export const CATEGORICAL = ['#EA580C', '#0D9488', '#6366F1', '#CA8A04'] as const;
export const OTHER = '#A8A29E';
export const LAST_YEAR = '#D6D3D1';
/** Light to dark: younger dues to older dues. */
export const SEQUENTIAL = ['#FDBA74', '#F97316', '#C2410C', '#7C2D12'] as const;

export const STATUS = {
  good: '#15803D',
  warn: '#D97706',
  danger: '#DC2626',
  info: '#2563EB',
  neutral: OTHER,
} as const;

/** Colour for the i-th category (0-based); past the fourth, "Other" grey. */
export function categoryColor(index: number): string {
  return CATEGORICAL[index] ?? OTHER;
}

/**
 * Keep the biggest `max - 1` groups and fold the rest into one "Other" group,
 * so a donut never needs a fifth hue.
 */
export function foldOther<T extends { label: string; value: number }>(
  rows: T[],
  otherLabel: string,
  max = 4,
): { label: string; value: number }[] {
  const sorted = [...rows].filter((r) => r.value > 0).sort((a, b) => b.value - a.value);
  if (sorted.length <= max) return sorted;
  const head = sorted.slice(0, max - 1);
  const rest = sorted.slice(max - 1).reduce((sum, r) => sum + r.value, 0);
  return [...head, { label: otherLabel, value: rest }];
}
