/**
 * Design system (revamp, Dec 2026): warm stone neutrals (#FAFAF9 page, white
 * cards, #E7E5E4 borders, #1C1917 text) with one accent, orange, for the main
 * action on each screen, the active sidebar item, checkboxes, switches and the
 * keyboard focus ring. Filled buttons use orange 700 (#C2410C, 5.2:1 with white
 * text, passes WCAG AA). Links stay neutral.
 *
 * The neutral scale keeps the name `slate` so every existing `c="slate.6"`
 * picks up the new stone values; `stone` is the same scale under its real name.
 *
 * Contrast on white: #1C1917 17.5:1, #44403C 10.3:1, #57534E 7.6:1,
 * #78716C 4.8:1 (smallest allowed for text). #A8A29E is 2.5:1, so it is used
 * only for borders, icons, placeholders and disabled states, never body text.
 *
 * Chart colours live in `lib/chartColors.ts`.
 */
import {
  ActionIcon,
  Anchor,
  Badge,
  Button,
  Card,
  createTheme,
  Loader,
  type MantineColorsTuple,
  Modal,
  NumberInput,
  Paper,
  SegmentedControl,
  rem,
  Select,
  Table,
  Textarea,
  TextInput,
  Tooltip,
} from '@mantine/core';

export const palette = {
  bg: '#FAFAF9',
  surface: '#FFFFFF',
  border: '#E7E5E4',
  decor: '#A8A29E',
  textMuted: '#78716C',
  textStrong: '#44403C',
  text: '#1C1917',
  sidebar: '#FFFFFF',
} as const;

// Tailwind stone: warm greys that sit well with the orange accent.
const stone: MantineColorsTuple = [
  '#FAFAF9',
  '#F5F5F4',
  '#E7E5E4',
  '#D6D3D1',
  '#A8A29E',
  '#78716C',
  '#57534E',
  '#44403C',
  '#292524',
  '#1C1917',
];

// The accent (Tailwind orange). Shade 7 is the filled-button colour.
const orange: MantineColorsTuple = [
  '#FFF7ED',
  '#FFEDD5',
  '#FED7AA',
  '#FDBA74',
  '#FB923C',
  '#F97316',
  '#EA580C',
  '#C2410C',
  '#9A3412',
  '#7C2D12',
];

// Semantic palettes (Tailwind scales) for status only.
const green: MantineColorsTuple = [
  '#F0FDF4',
  '#DCFCE7',
  '#BBF7D0',
  '#86EFAC',
  '#4ADE80',
  '#22C55E',
  '#16A34A',
  '#15803D',
  '#166534',
  '#14532D',
];
const amber: MantineColorsTuple = [
  '#FFFBEB',
  '#FEF3C7',
  '#FDE68A',
  '#FCD34D',
  '#FBBF24',
  '#F59E0B',
  '#D97706',
  '#B45309',
  '#92400E',
  '#78350F',
];
const red: MantineColorsTuple = [
  '#FEF2F2',
  '#FEE2E2',
  '#FECACA',
  '#FCA5A5',
  '#F87171',
  '#EF4444',
  '#DC2626',
  '#B91C1C',
  '#991B1B',
  '#7F1D1D',
];
const blue: MantineColorsTuple = [
  '#EFF6FF',
  '#DBEAFE',
  '#BFDBFE',
  '#93C5FD',
  '#60A5FA',
  '#3B82F6',
  '#2563EB',
  '#1D4ED8',
  '#1E40AF',
  '#1E3A8A',
];
const violet: MantineColorsTuple = [
  '#F5F3FF',
  '#EDE9FE',
  '#DDD6FE',
  '#C4B5FD',
  '#A78BFA',
  '#8B5CF6',
  '#7C3AED',
  '#6D28D9',
  '#5B21B6',
  '#4C1D95',
];

const fontFamily =
  "'Geist Variable', Geist, 'Noto Sans Devanagari', system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";

export const theme = createTheme({
  primaryColor: 'orange',
  primaryShade: 7,
  colors: {
    slate: stone,
    stone,
    gray: stone,
    orange,
    green,
    amber,
    yellow: amber,
    red,
    blue,
    violet,
  },
  white: '#FFFFFF',
  black: palette.text,
  fontFamily,
  fontFamilyMonospace: "ui-monospace, 'SF Mono', Menlo, Consolas, monospace",
  fontSizes: {
    xs: rem(12),
    sm: rem(14),
    md: rem(16),
    lg: rem(18),
    xl: rem(20),
  },
  lineHeights: { xs: '1.4', sm: '1.5', md: '1.5', lg: '1.45', xl: '1.4' },
  fontWeights: { regular: '400', medium: '500', bold: '600' },
  headings: {
    fontFamily,
    fontWeight: '600',
    sizes: {
      h1: { fontSize: rem(26), lineHeight: '1.25' },
      h2: { fontSize: rem(20), lineHeight: '1.3' },
      h3: { fontSize: rem(18), lineHeight: '1.35' },
      h4: { fontSize: rem(16), lineHeight: '1.4' },
      h5: { fontSize: rem(14), lineHeight: '1.4' },
    },
  },
  spacing: { xs: rem(8), sm: rem(12), md: rem(16), lg: rem(24), xl: rem(32) },
  radius: { xs: rem(4), sm: rem(6), md: rem(10), lg: rem(16), xl: rem(20) },
  defaultRadius: 'md',
  shadows: {
    xs: '0 1px 2px rgba(28, 25, 23, 0.04)',
    sm: '0 1px 2px rgba(28, 25, 23, 0.04), 0 2px 6px rgba(28, 25, 23, 0.04)',
    md: '0 4px 12px rgba(28, 25, 23, 0.08)',
    lg: '0 8px 24px rgba(28, 25, 23, 0.10)',
    xl: '0 16px 40px rgba(28, 25, 23, 0.12)',
  },
  breakpoints: { xs: '36em', sm: '48em', md: '62em', lg: '75em', xl: '88em' },
  cursorType: 'pointer',
  focusRing: 'auto',
  components: {
    Button: Button.extend({ defaultProps: { size: 'sm', fw: 500 } }),
    ActionIcon: ActionIcon.extend({ defaultProps: { variant: 'subtle', color: 'slate' } }),
    // Links stay neutral: orange is for actions, not for every piece of text.
    Anchor: Anchor.extend({ defaultProps: { c: 'slate.8', underline: 'hover', fw: 500 } }),
    Loader: Loader.extend({ defaultProps: { color: 'slate.5' } }),
    TextInput: TextInput.extend({ defaultProps: { size: 'sm' } }),
    NumberInput: NumberInput.extend({ defaultProps: { size: 'sm', hideControls: true } }),
    Select: Select.extend({
      defaultProps: { size: 'sm', allowDeselect: false, checkIconPosition: 'right' },
    }),
    Textarea: Textarea.extend({ defaultProps: { size: 'sm', autosize: true, minRows: 2 } }),
    Card: Card.extend({
      defaultProps: {
        withBorder: true,
        radius: 'lg',
        padding: 'var(--ck-card-pad)',
        shadow: 'sm',
      },
    }),
    Paper: Paper.extend({ defaultProps: { radius: 'lg' } }),
    Badge: Badge.extend({
      defaultProps: { radius: 'xl', variant: 'light', size: 'md', fw: 500 },
      styles: { root: { textTransform: 'none', letterSpacing: 0 } },
    }),
    SegmentedControl: SegmentedControl.extend({
      defaultProps: { radius: 'md', withItemsBorders: false },
    }),
    Modal: Modal.extend({
      defaultProps: {
        radius: 'lg',
        centered: true,
        overlayProps: { backgroundOpacity: 0.4, blur: 1 },
      },
    }),
    Table: Table.extend({ defaultProps: { verticalSpacing: 'sm', horizontalSpacing: 'md' } }),
    Tooltip: Tooltip.extend({
      defaultProps: { withArrow: true, openDelay: 300, color: 'slate.9' },
    }),
  },
});
