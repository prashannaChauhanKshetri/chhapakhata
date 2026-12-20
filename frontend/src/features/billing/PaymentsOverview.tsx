import { SimpleGrid } from '@mantine/core';
import { IconCalendarStats, IconCash, IconCoins } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';

import { apiGet } from '@/api/http';
import type { DateConversion, Paginated, Payment } from '@/api/types';
import { BarsCard } from '@/components/BarsCard';
import chartClasses from '@/components/Charts.module.css';
import { DonutCard } from '@/components/DonutCard';
import { StatCard } from '@/components/StatCard';
import { CATEGORICAL, OTHER, categoryColor, foldOther } from '@/lib/chartColors';
import { compactTick, formatNPRCompact, formatRupees, toNumber } from '@/lib/format';
import { useRecentDays } from '@/lib/useRecentDays';

const DAYS = 14;

/** Valid payments dated from `from`, page by page. */
async function paymentsSince(from: string): Promise<Payment[]> {
  const rows: Payment[] = [];
  for (let page = 1; page <= 10; page += 1) {
    const data = await apiGet<Paginated<Payment>>('/api/v1/payments/', {
      date_from: from,
      status: 'valid',
      page_size: 200,
      page,
    });
    rows.push(...data.results);
    if (!data.next) break;
  }
  return rows;
}

const sum = (rows: Payment[]) => rows.reduce((total, p) => total + toNumber(p.amount), 0);

/**
 * Figures and charts above the payment list: money in today and this BS
 * month, cash today, money in per day, and this month by payment mode.
 */
export function PaymentsOverview() {
  const { t } = useTranslation();
  const days = useRecentDays(DAYS);
  const start = days[0].ad;
  const todayAd = days[days.length - 1].ad;

  const { data: date } = useQuery({
    queryKey: ['today'],
    queryFn: () => apiGet<DateConversion>('/api/v1/utils/date/'),
    staleTime: 5 * 60_000,
  });
  const from = date && date.bs_month_start < start ? date.bs_month_start : start;
  const { data: payments, isLoading } = useQuery({
    queryKey: ['payments', 'overview', from],
    queryFn: () => paymentsSince(from),
    enabled: !!date,
    refetchInterval: 60_000,
  });

  const all = payments ?? [];
  const today = all.filter((p) => p.payment_date === todayAd);
  const month = date ? all.filter((p) => p.payment_date >= date.bs_month_start) : [];
  const cashToday = sum(today.filter((p) => p.mode === 'cash'));
  const monthTotal = sum(month);

  const perDay = new Map<string, number>();
  for (const p of all)
    perDay.set(p.payment_date, (perDay.get(p.payment_date) ?? 0) + toNumber(p.amount));

  const byMode = new Map<string, number>();
  for (const p of month)
    byMode.set(p.mode_label, (byMode.get(p.mode_label) ?? 0) + toNumber(p.amount));
  const other = t('Other');
  const modes = foldOther(
    [...byMode].map(([label, value]) => ({ label, value })),
    other,
  ).map((m, i) => ({ ...m, color: m.label === other ? OTHER : categoryColor(i) }));

  return (
    <>
      <SimpleGrid cols={{ base: 1, xs: 3 }} spacing="md">
        <StatCard
          label={t('Today')}
          value={payments ? formatRupees(sum(today)) : '—'}
          loading={isLoading}
          hint={payments ? t('{{count}} payments', { count: today.length }) : undefined}
          icon={<IconCash size={18} />}
          accent="green"
        />
        <StatCard
          label={t('This month')}
          value={payments ? formatRupees(monthTotal) : '—'}
          loading={isLoading}
          hint={payments ? t('{{count}} payments', { count: month.length }) : undefined}
          icon={<IconCalendarStats size={18} />}
          accent="orange"
        />
        <StatCard
          label={t('Cash in today')}
          value={payments ? formatRupees(cashToday) : '—'}
          loading={isLoading}
          hint={t('Count this against the cash drawer')}
          icon={<IconCoins size={18} />}
          accent="slate"
        />
      </SimpleGrid>
      <div className={chartClasses.pair}>
        <BarsCard
          title={t('Collected per day')}
          description={t('Last 14 days, today in bold.')}
          data={days.map((d) => ({ label: d.label, tip: d.tip, collected: perDay.get(d.ad) ?? 0 }))}
          series={[{ key: 'collected', label: t('Collected'), color: CATEGORICAL[1] }]}
          format={formatRupees}
          tick={compactTick}
          highlight={DAYS - 1}
          height={170}
        />
        <DonutCard
          title={t('This month, by payment mode')}
          description={
            payments
              ? t('{{amount}} from {{count}} payments', {
                  amount: formatRupees(monthTotal),
                  count: month.length,
                })
              : undefined
          }
          segments={modes}
          centre={formatNPRCompact(monthTotal).replace('Rs. ', '')}
          centreCaption={t('collected')}
          format={formatRupees}
          emptyTitle={t('No payments yet this month')}
        />
      </div>
    </>
  );
}
