import { Group, Text } from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

import { apiGet } from '@/api/http';
import type { DashboardTrend, LedgerSummary } from '@/api/types';
import { ChartLegend } from '@/components/BarsCard';
import chartClasses from '@/components/Charts.module.css';
import { SectionCard } from '@/components/SectionCard';
import { CATEGORICAL, OTHER } from '@/lib/chartColors';
import { compactTick, formatRupees, toNumber } from '@/lib/format';

const GRID = '#E7E5E4';
const AXIS = { fill: '#78716C', fontSize: 12 };
const CLOSING = '#57534E';

/** Hover box with one titled value. */
function Tip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: { payload: { name: string; value: number; tip?: string } }[];
}) {
  if (!active || !payload?.length) return null;
  const row = payload[0].payload;
  return (
    <div className={chartClasses.tip}>
      <Group gap={12} justify="space-between" wrap="nowrap">
        <Text size="xs" c="dimmed">
          {row.tip ?? row.name}
        </Text>
        <Text size="xs" fw={600} className="num">
          {formatRupees(row.value)}
        </Text>
      </Group>
    </div>
  );
}

/**
 * Where the balance started, what was billed and received, and where it
 * ended: floating bars, each starting where the one before it stopped.
 */
export function BalanceMoveCard({ totals }: { totals: LedgerSummary['totals'] }) {
  const { t } = useTranslation();
  const opening = toNumber(totals.opening_balance);
  const billed = toNumber(totals.debit);
  const received = toNumber(totals.credit);
  const closing = toNumber(totals.closing_balance);
  const data = [
    { name: t('Opening'), base: 0, value: opening, label: compactTick(opening), color: OTHER },
    {
      name: t('Billed'),
      base: opening,
      value: billed,
      label: `+ ${compactTick(billed)}`,
      color: CATEGORICAL[0],
    },
    {
      name: t('Received'),
      base: opening + billed - received,
      value: received,
      label: `− ${compactTick(received)}`,
      color: CATEGORICAL[1],
    },
    { name: t('Closing'), base: 0, value: closing, label: compactTick(closing), color: CLOSING },
  ];
  return (
    <SectionCard
      title={t('How the balance moved')}
      description={t('What customers owe: start, plus bills, minus payments')}
      actions={
        <ChartLegend
          items={[
            { label: t('Billed'), color: CATEGORICAL[0] },
            { label: t('Received'), color: CATEGORICAL[1] },
          ]}
        />
      }
    >
      <div style={{ height: 190 }}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 22, right: 0, bottom: 0, left: 0 }}>
            <CartesianGrid vertical={false} stroke={GRID} />
            <XAxis dataKey="name" tickLine={false} axisLine={{ stroke: GRID }} tick={AXIS} />
            <YAxis
              tickFormatter={compactTick}
              tickLine={false}
              axisLine={false}
              tick={AXIS}
              width={44}
            />
            <Tooltip content={<Tip />} cursor={{ fill: 'rgba(234, 88, 12, 0.07)' }} />
            <Bar dataKey="base" stackId="w" fill="transparent" isAnimationActive={false} />
            <Bar
              dataKey="value"
              stackId="w"
              radius={[4, 4, 4, 4]}
              maxBarSize={56}
              isAnimationActive={false}
            >
              {data.map((d) => (
                <Cell key={d.name} fill={d.color} />
              ))}
              <LabelList
                dataKey="label"
                position="top"
                style={{ fill: '#1C1917', fontSize: 12, fontWeight: 600 }}
              />
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
    </SectionCard>
  );
}

/** What customers owed at the end of each of the last six BS months (owner). */
export function OwedTrendCard() {
  const { t } = useTranslation();
  const trend = useQuery({
    queryKey: ['dashboard', 'trend', 'months'],
    queryFn: () => apiGet<DashboardTrend>('/api/v1/dashboard/trend/', { period: 'months' }),
  });
  const points = trend.data?.points ?? [];
  const owed = useQuery({
    queryKey: ['ledger', 'owed-at', points.map((p) => p.date_to)],
    queryFn: () =>
      Promise.all(
        points.map((p) =>
          apiGet<LedgerSummary>('/api/v1/ledger/summary/', { to: p.date_to, page_size: 1 }),
        ),
      ),
    enabled: points.length > 0,
  });
  const data = points.map((p, i) => ({
    name: p.label,
    tip: i === points.length - 1 ? t('{{month}} so far', { month: p.label }) : p.label,
    value: toNumber(owed.data?.[i]?.totals.receivable),
  }));

  return (
    <SectionCard title={t('Owed to you at month end')} description={t('Last 6 months')}>
      <div style={{ height: 190 }}>
        {owed.data && (
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={data} margin={{ top: 22, right: 12, bottom: 0, left: 0 }}>
              <CartesianGrid vertical={false} stroke={GRID} />
              <XAxis dataKey="name" tickLine={false} axisLine={{ stroke: GRID }} tick={AXIS} />
              <YAxis
                tickFormatter={compactTick}
                tickLine={false}
                axisLine={false}
                tick={AXIS}
                width={44}
              />
              <Tooltip content={<Tip />} cursor={{ stroke: GRID }} />
              <Area
                type="linear"
                dataKey="value"
                stroke={CATEGORICAL[0]}
                strokeWidth={2}
                fill={CATEGORICAL[0]}
                fillOpacity={0.12}
                dot={false}
                activeDot={{ r: 4, stroke: '#fff', strokeWidth: 2 }}
                isAnimationActive={false}
              />
            </AreaChart>
          </ResponsiveContainer>
        )}
      </div>
    </SectionCard>
  );
}
