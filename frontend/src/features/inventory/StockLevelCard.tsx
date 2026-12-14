import { Group, Text } from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

import { apiGet } from '@/api/http';
import type { Paginated, StockItem, StockMovement } from '@/api/types';
import chartClasses from '@/components/Charts.module.css';
import { SectionCard } from '@/components/SectionCard';
import { CATEGORICAL } from '@/lib/chartColors';
import { formatQty, toNumber } from '@/lib/format';
import { useRecentDays } from '@/lib/useRecentDays';

export const LEVEL_DAYS = 30;

/** The item's stock movements over the last 30 days, oldest first. */
export function useRecentMovements(itemId: number, from: string) {
  return useQuery({
    queryKey: ['stock-movements', { stock_item: itemId, date_from: from }],
    queryFn: async () => {
      const rows: StockMovement[] = [];
      for (let page = 1; page <= 10; page += 1) {
        const data = await apiGet<Paginated<StockMovement>>('/api/v1/stock-movements/', {
          stock_item: itemId,
          date_from: from,
          page_size: 200,
          page,
        });
        rows.push(...data.results);
        if (!data.next) break;
      }
      return rows.sort((a, b) => a.created_at.localeCompare(b.created_at));
    },
  });
}

function Tip({
  active,
  payload,
  unit,
}: {
  active?: boolean;
  payload?: { payload: { tip: string; value: number } }[];
  unit: string;
}) {
  if (!active || !payload?.length) return null;
  const row = payload[0].payload;
  return (
    <div className={chartClasses.tip}>
      <Group gap={12} justify="space-between" wrap="nowrap">
        <Text size="xs" c="dimmed">
          {row.tip}
        </Text>
        <Text size="xs" fw={600} className="num">
          {formatQty(row.value)} {unit}
        </Text>
      </Group>
    </div>
  );
}

/** Stock on hand at the end of each of the last 30 days, with the alert level. */
export function StockLevelCard({ item }: { item: StockItem }) {
  const { t } = useTranslation();
  const days = useRecentDays(LEVEL_DAYS);
  const { data: moves } = useRecentMovements(item.id, days[0].ad);
  if (!moves) return null;

  // Before the first movement in the window the balance was that movement's
  // balance less its own change; with no movements it is simply on hand.
  const data: { label: string; tip: string; value: number }[] = [];
  let balance = moves.length
    ? toNumber(moves[0].balance_after) - toNumber(moves[0].quantity)
    : toNumber(item.on_hand);
  let next = 0;
  for (const d of days) {
    while (next < moves.length && moves[next].created_at.slice(0, 10) <= d.ad) {
      balance = toNumber(moves[next].balance_after);
      next += 1;
    }
    data.push({ label: d.label, tip: d.tip, value: balance });
  }
  const level = toNumber(item.low_stock_level);

  return (
    <SectionCard
      title={t('Stock level, last 30 days')}
      description={t('{{unit}} on hand at the end of each day', { unit: item.unit_label })}
    >
      <div style={{ height: 200 }}>
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={data} margin={{ top: 10, right: 12, bottom: 0, left: 0 }}>
            <CartesianGrid vertical={false} stroke="#E7E5E4" />
            <XAxis
              dataKey="label"
              tickLine={false}
              axisLine={{ stroke: '#E7E5E4' }}
              tick={{ fill: '#78716C', fontSize: 12 }}
              interval="preserveStartEnd"
              minTickGap={12}
            />
            <YAxis
              tickFormatter={(v: number) => formatQty(v)}
              tickLine={false}
              axisLine={false}
              tick={{ fill: '#78716C', fontSize: 12 }}
              width={52}
            />
            <Tooltip content={<Tip unit={item.unit_label} />} cursor={{ stroke: '#E7E5E4' }} />
            {level > 0 && (
              <ReferenceLine
                y={level}
                stroke="#B45309"
                strokeDasharray="4 4"
                label={{
                  value: t('Alert at {{level}}', { level: formatQty(level) }),
                  position: 'insideTopLeft',
                  fill: '#78716C',
                  fontSize: 12,
                }}
              />
            )}
            <Area
              type="stepAfter"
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
      </div>
    </SectionCard>
  );
}
