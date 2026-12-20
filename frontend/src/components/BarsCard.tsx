import { Group, Text } from '@mantine/core';
import type { ReactNode } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  type XAxisTickContentProps,
  YAxis,
} from 'recharts';

import { CATEGORICAL } from '@/lib/chartColors';

import classes from './Charts.module.css';
import { SectionCard } from './SectionCard';

export interface BarSeries {
  key: string;
  label: string;
  color?: string;
}

export interface BarsCardProps {
  title: string;
  description?: ReactNode;
  /** One row per bar group: `label` on the x axis, one number per series key. */
  data: ({ label: string; tip?: string } & Record<string, number | string | undefined>)[];
  series: BarSeries[];
  /** How a value is written in the tooltip. */
  format: (value: number) => string;
  /** How a value is written on the y axis (shorter). */
  tick?: (value: number) => string;
  /** Index of the bar to highlight (e.g. today), with a soft band behind it. */
  highlight?: number;
  height?: number;
  actions?: ReactNode;
  children?: ReactNode;
}

/** Hover box: the bar's name, then each series with its value. */
function Tip({
  active,
  payload,
  series,
  format,
}: {
  active?: boolean;
  payload?: { payload: Record<string, number | string> }[];
  series: BarSeries[];
  format: (v: number) => string;
}) {
  if (!active || !payload?.length) return null;
  const row = payload[0].payload;
  return (
    <div className={classes.tip}>
      <Text size="xs" fw={600} mb={2}>
        {String(row.tip ?? row.label)}
      </Text>
      {series.map((s, i) => (
        <Group key={s.key} gap={8} wrap="nowrap" justify="space-between">
          <Group gap={6} wrap="nowrap">
            {series.length > 1 && (
              <span className={classes.swatch} style={{ background: s.color ?? CATEGORICAL[i] }} />
            )}
            <Text size="xs" c="dimmed">
              {s.label}
            </Text>
          </Group>
          <Text size="xs" fw={600} className="num">
            {format(Number(row[s.key] ?? 0))}
          </Text>
        </Group>
      ))}
    </div>
  );
}

/** Legend for two or more series: a swatch and a name each. */
export function ChartLegend({ items }: { items: { label: string; color: string }[] }) {
  return (
    <Group gap="md" wrap="wrap">
      {items.map((i) => (
        <Group key={i.label} gap={6} wrap="nowrap">
          <span className={classes.swatch} style={{ background: i.color }} />
          <Text size="sm" c="slate.7">
            {i.label}
          </Text>
        </Group>
      ))}
    </Group>
  );
}

/**
 * A card with a bar chart: thin rounded bars on a quiet grid, one hover box,
 * a legend only when there are two or more series.
 */
export function BarsCard({
  title,
  description,
  data,
  series,
  format,
  tick = (v) => String(v),
  highlight,
  height = 200,
  actions,
  children,
}: BarsCardProps) {
  const colored = series.map((s, i) => ({ ...s, color: s.color ?? CATEGORICAL[i] }));
  return (
    <SectionCard
      title={title}
      description={description}
      actions={
        actions ??
        (colored.length > 1 ? (
          <ChartLegend items={colored.map((s) => ({ label: s.label, color: s.color }))} />
        ) : undefined)
      }
    >
      <div style={{ height }}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 6, right: 0, bottom: 0, left: 0 }} barGap={2}>
            <CartesianGrid vertical={false} stroke="#E7E5E4" />
            <XAxis
              dataKey="label"
              tickLine={false}
              axisLine={{ stroke: '#E7E5E4' }}
              interval="preserveStartEnd"
              minTickGap={4}
              tick={(props: XAxisTickContentProps) => (
                <text
                  x={Number(props.x)}
                  y={Number(props.y) + 12}
                  textAnchor="middle"
                  fontSize={12}
                  fill={props.payload.index === highlight ? '#1C1917' : '#78716C'}
                  fontWeight={props.payload.index === highlight ? 600 : 400}
                >
                  {props.payload.value}
                </text>
              )}
            />
            <YAxis
              tickFormatter={tick}
              tickLine={false}
              axisLine={false}
              tick={{ fill: '#78716C', fontSize: 12 }}
              width={44}
              allowDecimals={false}
            />
            <Tooltip
              content={<Tip series={colored} format={format} />}
              cursor={{ fill: 'rgba(234, 88, 12, 0.07)' }}
            />
            {colored.map((s) => (
              <Bar
                key={s.key}
                dataKey={s.key}
                name={s.label}
                fill={s.color}
                radius={[4, 4, 0, 0]}
                maxBarSize={colored.length > 1 ? 18 : 28}
                isAnimationActive={false}
              >
                {highlight !== undefined &&
                  colored.length === 1 &&
                  data.map((_, i) => (
                    <Cell key={i} fillOpacity={i === highlight || highlight < 0 ? 1 : 0.85} />
                  ))}
              </Bar>
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
      {children}
    </SectionCard>
  );
}
