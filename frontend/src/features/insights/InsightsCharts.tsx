import { Anchor, Box, Group, SegmentedControl, Table, Text } from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';

import { apiGet } from '@/api/http';
import type { Insights } from '@/api/types';
import { BarsCard, ChartLegend } from '@/components/BarsCard';
import { DonutCard } from '@/components/DonutCard';
import { type PeriodValue, resolvePeriod, usePeriods } from '@/components/PeriodPicker';
import { SectionCard } from '@/components/SectionCard';
import {
  CATEGORICAL,
  LAST_YEAR,
  OTHER,
  SEQUENTIAL,
  categoryColor,
  foldOther,
} from '@/lib/chartColors';
import {
  BS_MONTHS,
  compactTick,
  formatAmount,
  formatNPRCompact,
  formatRupees,
  todayISO,
  toNumber,
} from '@/lib/format';

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** Work done and money collected per day (or per BS month), as bars or a table. */
export function TrendCard({ data }: { data: Insights }) {
  const { t } = useTranslation();
  const [view, setView] = useState<'chart' | 'table'>('chart');
  const daily = data.granularity === 'day';
  const today = todayISO();
  const series = [
    { key: 'work_done', label: t('Work done'), color: CATEGORICAL[0] },
    { key: 'collected', label: t('Collected'), color: CATEGORICAL[1] },
  ];
  const toggle = (
    <SegmentedControl
      size="xs"
      value={view}
      onChange={(v) => setView(v as 'chart' | 'table')}
      data={[
        { value: 'chart', label: t('Chart') },
        { value: 'table', label: t('Table') },
      ]}
      aria-label={t('Show as chart or table')}
    />
  );
  const description = daily ? t('Per day. Saturdays are off.') : t('Per BS month');
  if (view === 'table') {
    return (
      <SectionCard
        title={t('Work done and money collected')}
        description={description}
        actions={toggle}
      >
        <Box mah={280} style={{ overflowY: 'auto' }}>
          <Table highlightOnHover stickyHeader>
            <Table.Thead>
              <Table.Tr>
                <Table.Th>{t('Period')}</Table.Th>
                <Table.Th ta="right">{t('Work done')}</Table.Th>
                <Table.Th ta="right">{t('Collected')}</Table.Th>
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {data.trend.map((p) => (
                <Table.Tr key={p.date_from}>
                  <Table.Td>{p.label}</Table.Td>
                  <Table.Td ta="right" className="num">
                    {formatAmount(p.work_done)}
                  </Table.Td>
                  <Table.Td ta="right" className="num">
                    {formatAmount(p.collected)}
                  </Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        </Box>
      </SectionCard>
    );
  }
  const rows = data.trend.map((p) => {
    const weekday = new Date(`${p.date_from}T00:00:00`).getDay();
    return {
      // Day bars carry just the BS day number; the hover box names the day in full.
      label: daily ? (p.label.split(' ').pop() ?? p.label) : p.label,
      tip: daily
        ? `${p.date_from === today ? t('Today') : t(WEEKDAYS[weekday])}, ${p.label}`
        : p.label,
      work_done: p.work_done,
      collected: p.collected,
    };
  });
  const highlight = data.trend.findIndex((p) => p.date_from <= today && today <= p.date_to);
  return (
    <BarsCard
      title={t('Work done and money collected')}
      description={description}
      data={rows}
      series={series}
      format={formatRupees}
      tick={compactTick}
      highlight={highlight >= 0 ? highlight : undefined}
      height={260}
      actions={
        <Group gap="md">
          <ChartLegend items={series} />
          {toggle}
        </Group>
      }
    />
  );
}

/** Money in, split by how it was paid. */
export function PaymentModesCard({ data }: { data: Insights }) {
  const { t } = useTranslation();
  const other = t('Other');
  const total = data.payment_modes.reduce((s, m) => s + toNumber(m.amount), 0);
  const count = data.payment_modes.reduce((s, m) => s + m.count, 0);
  const segments = foldOther(
    data.payment_modes.map((m) => ({ label: m.mode, value: toNumber(m.amount) })),
    other,
  ).map((s, i) => ({ ...s, color: s.label === other ? OTHER : categoryColor(i) }));
  return (
    <DonutCard
      title={t('Money in by payment mode')}
      description={t('{{amount}} from {{count}} payments', {
        amount: formatRupees(total),
        count,
      })}
      segments={segments}
      centre={formatNPRCompact(total).replace('Rs. ', '')}
      centreCaption={t('collected')}
      format={formatRupees}
      emptyTitle={t('No payments in this period')}
    />
  );
}

/** Which day of the week brings the most work: the average per weekday. */
export function BusiestDaysCard({ data }: { data: Insights }) {
  const { t } = useTranslation();
  const today = todayISO();
  const sums = Array.from({ length: 7 }, () => ({ total: 0, days: 0 }));
  for (const p of data.trend) {
    if (p.date_from > today) continue;
    const w = new Date(`${p.date_from}T00:00:00`).getDay();
    sums[w].total += p.work_done;
    sums[w].days += 1;
  }
  const rows = sums.map((s, i) => ({
    label: t(WEEKDAYS[i]).slice(0, 3),
    tip: t(WEEKDAYS[i]),
    average: s.days ? s.total / s.days : 0,
  }));
  const best = rows.reduce((b, r, i) => (r.average > rows[b].average ? i : b), 0);
  return (
    <BarsCard
      title={t('Busiest days')}
      description={t('Average work done per day. Saturday is the day off.')}
      data={rows}
      series={[{ key: 'average', label: t('Average'), color: CATEGORICAL[0] }]}
      format={formatRupees}
      tick={compactTick}
      highlight={rows[best].average > 0 ? best : undefined}
      height={200}
    />
  );
}

/** This fiscal year against the last, month by month (Shrawan to Asar). */
export function YearOnYearCard() {
  const { t } = useTranslation();
  const { data: periods } = usePeriods();
  const range = (key: string) =>
    resolvePeriod({ key, from: null, to: null } as PeriodValue, periods);
  const thisFy = range('this_fy');
  const lastFy = range('last_fy');
  const fetchFy = (r: PeriodValue) => () =>
    apiGet<Insights>('/api/v1/insights/', { from: r.from ?? undefined, to: r.to ?? undefined });
  const { data: now } = useQuery({
    queryKey: ['insights', { from: thisFy.from, to: thisFy.to }],
    queryFn: fetchFy(thisFy),
    enabled: !!thisFy.to,
    staleTime: 5 * 60_000,
  });
  const { data: before } = useQuery({
    queryKey: ['insights', { from: lastFy.from, to: lastFy.to }],
    queryFn: fetchFy(lastFy),
    enabled: !!lastFy.to,
    staleTime: 30 * 60_000,
  });
  const fy = (key: string) =>
    periods?.find((p) => p.key === key)?.label.match(/\(([^)]+)\)/)?.[1] ?? '';
  // The fiscal year runs Shrawan (4th BS month) to Asar.
  const order = [...BS_MONTHS.slice(3), ...BS_MONTHS.slice(0, 3)];
  const rows = order.map((name, i) => ({
    label: name.slice(0, 4),
    tip: name,
    last: before?.trend[i]?.work_done ?? 0,
    this: now?.trend[i]?.work_done,
  }));
  const series = [
    { key: 'last', label: fy('last_fy') || t('Last year'), color: LAST_YEAR },
    { key: 'this', label: fy('this_fy') || t('This year'), color: CATEGORICAL[0] },
  ];
  return (
    <BarsCard
      title={t('This year and last year')}
      description={t('Work done by BS month')}
      data={rows}
      series={series}
      format={formatRupees}
      tick={compactTick}
      highlight={now ? now.trend.length - 1 : undefined}
      height={200}
    />
  );
}

/** Dues by how long they have been owed, with who owes the most beside it. */
export function DuesCards({ data }: { data: Insights }) {
  const { t } = useTranslation();
  const total = toNumber(data.dues_total);
  const segments = data.aging.map((a, i) => ({
    label: t('{{label}} days', { label: a.label }),
    value: toNumber(a.amount),
    color: SEQUENTIAL[Math.min(i, SEQUENTIAL.length - 1)],
  }));
  return (
    <>
      <DonutCard
        title={t('Dues by age')}
        description={t('{{amount}} owed on {{date}} BS', {
          amount: formatRupees(total),
          date: data.date_to_bs,
        })}
        segments={segments.filter((s) => s.value > 0)}
        centre={formatNPRCompact(total).replace('Rs. ', '')}
        centreCaption={t('owed')}
        format={formatRupees}
        emptyTitle={t('Nobody owes the shop money')}
      />
      <SectionCard
        title={t('Owes the most')}
        description={t('Customers with the biggest balance')}
        actions={
          <Anchor component={Link} to="/ledger/balances" size="sm">
            {t('Customer balances')}
          </Anchor>
        }
      >
        {data.top_dues.length === 0 ? (
          <Text size="sm" c="dimmed" ta="center" py="md">
            {t('Nobody owes the shop money')}
          </Text>
        ) : (
          <Table verticalSpacing={6} fz="sm">
            <Table.Thead>
              <Table.Tr>
                <Table.Th>{t('Customer')}</Table.Th>
                <Table.Th>{t('Oldest due (BS)')}</Table.Th>
                <Table.Th ta="right">{t('Balance')}</Table.Th>
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {data.top_dues.map((d) => (
                <Table.Tr key={d.customer_id}>
                  <Table.Td>
                    <Anchor
                      component={Link}
                      to={`/customers/${d.customer_id}`}
                      size="sm"
                      c="inherit"
                    >
                      {d.name}
                    </Anchor>
                  </Table.Td>
                  <Table.Td c="dimmed" style={{ whiteSpace: 'nowrap' }}>
                    {d.oldest_due_date_bs ?? '—'}
                  </Table.Td>
                  <Table.Td ta="right" className="num" c="red.7">
                    {formatAmount(d.balance)}
                  </Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        )}
      </SectionCard>
    </>
  );
}
