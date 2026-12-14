import { Card, Group, SegmentedControl, Skeleton, Text } from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

import { apiGet } from '@/api/http';
import type { DashboardTrend } from '@/api/types';
import { CATEGORICAL } from '@/lib/chartColors';
import { formatRupees } from '@/lib/format';

import { CardHead } from './CardHead';
import classes from './Dashboard.module.css';

type Period = DashboardTrend['period'];

const BILLED = CATEGORICAL[0];
// Collected is the same family as billed, told apart by its dashes (and the legend).
const COLLECTED = '#FB923C';

/** Axis ticks: 0, 50 K, 1.5 L. */
function compact(value: number): string {
  if (value >= 1e5) return `${(value / 1e5).toFixed(1).replace(/\.0$/, '')} L`;
  if (value >= 1e3) return `${Math.round(value / 1e3)} K`;
  return String(value);
}

function LegendKey({ dashed, label }: { dashed?: boolean; label: string }) {
  return (
    <Group gap={6} wrap="nowrap">
      <svg width="18" height="4" aria-hidden="true">
        <line
          x1="1"
          y1="2"
          x2="17"
          y2="2"
          stroke={dashed ? COLLECTED : BILLED}
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeDasharray={dashed ? '3 3' : undefined}
        />
      </svg>
      <Text size="sm" c="slate.7">
        {label}
      </Text>
    </Group>
  );
}

function TrendTip({
  active,
  payload,
  t,
}: {
  active?: boolean;
  payload?: { payload: DashboardTrend['points'][number] }[];
  t: TFunction;
}) {
  if (!active || !payload?.length) return null;
  const p = payload[0].payload;
  return (
    <div className={classes.tip}>
      <Text size="xs" fw={600} mb={4}>
        {p.label}
      </Text>
      <Group gap={8} wrap="nowrap" justify="space-between">
        <Text size="xs" c="dimmed">
          {t('Billed')}
        </Text>
        <Text size="xs" fw={600} className="num">
          {formatRupees(p.billed)}
        </Text>
      </Group>
      <Group gap={8} wrap="nowrap" justify="space-between">
        <Text size="xs" c="dimmed">
          {t('Collected')}
        </Text>
        <Text size="xs" fw={600} className="num">
          {formatRupees(p.collected)}
        </Text>
      </Group>
    </div>
  );
}

/** Billed against collected, week by week or month by month (owner). */
export function SalesCollectionsCard() {
  const { t } = useTranslation();
  const [period, setPeriod] = useState<Period>('weeks');
  const { data } = useQuery({
    queryKey: ['dashboard', 'trend', period],
    queryFn: () => apiGet<DashboardTrend>('/api/v1/dashboard/trend/', { period }),
    placeholderData: (previous) => previous,
  });

  const points = data?.points ?? [];
  const last = points[points.length - 1];
  const unit = period === 'weeks' ? t('week') : t('month');
  const best =
    last && points.length > 1 && last.billed > 0 && points.every((p) => p.billed <= last.billed);
  // A tick at each month change (weeks) or every month (months, year).
  const ticks =
    period === 'weeks'
      ? points
          .filter((p, i) => i === 0 || p.label.split(' ')[0] !== points[i - 1].label.split(' ')[0])
          .map((p) => p.label)
      : points.map((p) => p.label);

  return (
    <Card className={classes.trendCard}>
      <CardHead
        title={t('Sales and collections')}
        description={
          period === 'weeks'
            ? t('Week by week, last 12 weeks')
            : period === 'months'
              ? t('Month by month, last 6 months')
              : t('Month by month, this fiscal year')
        }
        right={
          <Group gap="md" wrap="wrap" justify="flex-end">
            <Group gap="md" visibleFrom="sm">
              <LegendKey label={t('Billed')} />
              <LegendKey dashed label={t('Collected')} />
            </Group>
            <SegmentedControl
              size="xs"
              value={period}
              onChange={(v) => setPeriod(v as Period)}
              data={[
                { value: 'weeks', label: t('12 weeks') },
                { value: 'months', label: t('6 months') },
                { value: 'year', label: t('This year') },
              ]}
              aria-label={t('Period')}
            />
          </Group>
        }
      />
      {last ? (
        <Group gap="xl" mb="sm" wrap="wrap">
          <div>
            <Text size="xs" c="dimmed">
              {t('Billed this {{unit}}', { unit })}
            </Text>
            <Group gap={8} align="baseline">
              <Text className={classes.midValue}>{formatRupees(last.billed)}</Text>
              {best && (
                <Text size="xs" c="green.7" fw={500}>
                  {t('best {{unit}} in this view', { unit })}
                </Text>
              )}
            </Group>
          </div>
          <div>
            <Text size="xs" c="dimmed">
              {t('Collected this {{unit}}', { unit })}
            </Text>
            <Group gap={8} align="baseline">
              <Text className={classes.midValue}>{formatRupees(last.collected)}</Text>
              {last.billed > 0 && (
                <Text size="xs" c="dimmed">
                  {t('{{percent}}% of billed', {
                    percent: Math.round((last.collected / last.billed) * 100),
                  })}
                </Text>
              )}
            </Group>
          </div>
        </Group>
      ) : (
        <Skeleton h={48} mb="sm" />
      )}
      <Group gap="md" hiddenFrom="sm" mb="xs">
        <LegendKey label={t('Billed')} />
        <LegendKey dashed label={t('Collected')} />
      </Group>
      <div className={classes.trendChart}>
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={points} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
            <defs>
              <linearGradient id="ck-billed" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={BILLED} stopOpacity={0.2} />
                <stop offset="100%" stopColor={BILLED} stopOpacity={0.03} />
              </linearGradient>
            </defs>
            <CartesianGrid vertical={false} stroke="#E7E5E4" strokeDasharray="4 4" />
            <XAxis
              dataKey="label"
              ticks={ticks}
              tickFormatter={(v: string) => (period === 'weeks' ? v.split(' ')[0] : v)}
              tickLine={false}
              axisLine={{ stroke: '#E7E5E4' }}
              tick={{ fill: '#78716C', fontSize: 12 }}
              interval={0}
              minTickGap={8}
            />
            <YAxis
              tickFormatter={compact}
              tickLine={false}
              axisLine={false}
              tick={{ fill: '#78716C', fontSize: 12 }}
              width={48}
            />
            <Tooltip
              content={<TrendTip t={t} />}
              cursor={{ stroke: '#D6D3D1', strokeDasharray: '3 3' }}
            />
            <Area
              type="monotone"
              dataKey="billed"
              stroke={BILLED}
              strokeWidth={2}
              fill="url(#ck-billed)"
              dot={{ r: 3.5, fill: '#fff', stroke: BILLED, strokeWidth: 2 }}
              activeDot={{ r: 5 }}
              isAnimationActive={false}
            />
            <Line
              type="monotone"
              dataKey="collected"
              stroke={COLLECTED}
              strokeWidth={2}
              strokeDasharray="5 4"
              dot={false}
              activeDot={{ r: 4 }}
              isAnimationActive={false}
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </Card>
  );
}
