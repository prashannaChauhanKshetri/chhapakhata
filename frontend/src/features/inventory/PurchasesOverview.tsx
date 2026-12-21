import { SimpleGrid } from '@mantine/core';
import { IconCalendarStats, IconTruckDelivery, IconUsers } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';

import { apiGet } from '@/api/http';
import type { DateConversion, Paginated, Purchase } from '@/api/types';
import { BarsCard } from '@/components/BarsCard';
import chartClasses from '@/components/Charts.module.css';
import { DonutCard } from '@/components/DonutCard';
import { StatCard } from '@/components/StatCard';
import { CATEGORICAL, OTHER, categoryColor, foldOther } from '@/lib/chartColors';
import {
  BS_MONTHS,
  compactTick,
  formatNPRCompact,
  formatRupees,
  lastBsMonths,
  toNumber,
} from '@/lib/format';

/** Purchases dated in or after the BS month `since` ("YYYY-MM"), newest first. */
async function purchasesSince(since: string): Promise<Purchase[]> {
  const rows: Purchase[] = [];
  for (let page = 1; page <= 10; page += 1) {
    const data = await apiGet<Paginated<Purchase>>('/api/v1/purchases/', {
      ordering: '-purchase_date',
      page_size: 200,
      page,
    });
    rows.push(...data.results);
    const last = data.results[data.results.length - 1];
    if (!data.next || !last || last.purchase_date_bs < since) break;
  }
  return rows.filter((p) => p.status !== 'cancelled' && p.purchase_date_bs >= since);
}

/**
 * Figures and charts above the purchase list: bought this BS month, from
 * whom, and month by month for the last six months.
 */
export function PurchasesOverview() {
  const { t } = useTranslation();
  const { data: today } = useQuery({
    queryKey: ['today'],
    queryFn: () => apiGet<DateConversion>('/api/v1/utils/date/'),
    staleTime: 5 * 60_000,
  });
  const months = today ? lastBsMonths(today.bs) : [];
  const { data: purchases, isLoading } = useQuery({
    queryKey: ['purchases', 'overview', months[0]],
    queryFn: () => purchasesSince(months[0]),
    enabled: months.length > 0,
  });

  const all = purchases ?? [];
  const current = months[months.length - 1];
  const month = all.filter((p) => current && p.purchase_date_bs.startsWith(current));
  const monthTotal = month.reduce((sum, p) => sum + toNumber(p.total_amount), 0);
  const sixTotal = all.reduce((sum, p) => sum + toNumber(p.total_amount), 0);
  const suppliersMonth = new Set(month.map((p) => p.supplier)).size;
  const suppliersSix = new Set(all.map((p) => p.supplier)).size;

  const bySupplier = new Map<string, number>();
  for (const p of month)
    bySupplier.set(
      p.supplier_name,
      (bySupplier.get(p.supplier_name) ?? 0) + toNumber(p.total_amount),
    );
  const other = t('Other');
  const segments = foldOther(
    [...bySupplier].map(([label, value]) => ({ label, value })),
    other,
  ).map((s, i) => ({ ...s, color: s.label === other ? OTHER : categoryColor(i) }));

  const perMonth = months.map((m, i) => {
    const name = BS_MONTHS[Number(m.slice(5)) - 1] ?? m;
    return {
      label: name,
      tip: i === months.length - 1 ? t('{{month}} so far', { month: name }) : name,
      bought: all
        .filter((p) => p.purchase_date_bs.startsWith(m))
        .reduce((sum, p) => sum + toNumber(p.total_amount), 0),
    };
  });

  return (
    <>
      <SimpleGrid cols={{ base: 1, xs: 3 }} spacing="md">
        <StatCard
          label={t('Bought this month')}
          value={purchases ? formatRupees(monthTotal) : '—'}
          loading={isLoading}
          hint={purchases ? t('{{count}} bills', { count: month.length }) : undefined}
          icon={<IconTruckDelivery size={18} />}
          accent="orange"
        />
        <StatCard
          label={t('Last 6 months')}
          value={purchases ? formatRupees(sixTotal) : '—'}
          loading={isLoading}
          hint={
            purchases
              ? t('About {{amount}} a month', { amount: formatRupees(sixTotal / 6) })
              : undefined
          }
          icon={<IconCalendarStats size={18} />}
          accent="slate"
        />
        <StatCard
          label={t('Suppliers')}
          value={purchases ? suppliersSix : '—'}
          loading={isLoading}
          hint={purchases ? t('{{count}} used this month', { count: suppliersMonth }) : undefined}
          icon={<IconUsers size={18} />}
          accent="slate"
        />
      </SimpleGrid>
      <div className={chartClasses.pair}>
        <DonutCard
          title={t('Bought by supplier')}
          description={
            purchases ? t('{{amount}} this month', { amount: formatRupees(monthTotal) }) : undefined
          }
          segments={segments}
          centre={formatNPRCompact(monthTotal).replace('Rs. ', '')}
          centreCaption={t('bought')}
          format={formatRupees}
          emptyTitle={t('Nothing bought yet this month')}
        />
        <BarsCard
          title={t('Bought per month')}
          description={t('Last 6 months')}
          data={perMonth}
          series={[{ key: 'bought', label: t('Bought'), color: CATEGORICAL[0] }]}
          format={formatRupees}
          tick={compactTick}
          highlight={months.length - 1}
          height={170}
        />
      </div>
    </>
  );
}
