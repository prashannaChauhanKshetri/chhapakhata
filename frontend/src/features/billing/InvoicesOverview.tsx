import { SimpleGrid } from '@mantine/core';
import { IconAlertTriangle, IconCash, IconFileInvoice } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';

import { apiGet } from '@/api/http';
import type {
  Dashboard,
  DashboardTrend,
  DateConversion,
  InvoiceList,
  Paginated,
} from '@/api/types';
import { BarsCard } from '@/components/BarsCard';
import chartClasses from '@/components/Charts.module.css';
import { DonutCard } from '@/components/DonutCard';
import { StatCard } from '@/components/StatCard';
import { CATEGORICAL, OTHER, categoryColor, foldOther } from '@/lib/chartColors';
import { compactTick, formatNPRCompact, formatRupees, toNumber } from '@/lib/format';

/** Issued invoices dated from `from`, page by page. */
async function issuedSince(from: string): Promise<InvoiceList[]> {
  const rows: InvoiceList[] = [];
  for (let page = 1; page <= 10; page += 1) {
    const data = await apiGet<Paginated<InvoiceList>>('/api/v1/invoices/', {
      date_from: from,
      status: 'issued',
      page_size: 200,
      page,
    });
    rows.push(...data.results);
    if (!data.next) break;
  }
  return rows;
}

const short = (value: number) => formatNPRCompact(value).replace('Rs. ', '');

/**
 * Figures and charts above the invoice list (owner): billed and received this
 * BS month, what is still owed, who was billed, and six months side by side.
 */
export function InvoicesOverview() {
  const { t } = useTranslation();
  const { data: today } = useQuery({
    queryKey: ['today'],
    queryFn: () => apiGet<DateConversion>('/api/v1/utils/date/'),
    staleTime: 5 * 60_000,
  });
  const invoices = useQuery({
    queryKey: ['invoices', 'month', today?.bs_month_start],
    queryFn: () => issuedSince(today!.bs_month_start),
    enabled: !!today,
  });
  const dashboard = useQuery({
    queryKey: ['dashboard'],
    queryFn: () => apiGet<Dashboard>('/api/v1/dashboard/'),
  });
  const trend = useQuery({
    queryKey: ['dashboard', 'trend', 'months'],
    queryFn: () => apiGet<DashboardTrend>('/api/v1/dashboard/trend/', { period: 'months' }),
  });

  const month = invoices.data ?? [];
  const billed = month.reduce((sum, i) => sum + toNumber(i.total), 0);
  const collected = toNumber(dashboard.data?.month?.collected);
  const dues = dashboard.data?.dues;

  const byCustomer = new Map<string, number>();
  for (const i of month)
    byCustomer.set(i.customer_name, (byCustomer.get(i.customer_name) ?? 0) + toNumber(i.total));
  const other = t('Everyone else');
  const segments = foldOther(
    [...byCustomer].map(([label, value]) => ({ label, value })),
    other,
  ).map((s, i) => ({ ...s, color: s.label === other ? OTHER : categoryColor(i) }));

  const points = trend.data?.points ?? [];

  return (
    <>
      <SimpleGrid cols={{ base: 1, xs: 3 }} spacing="md">
        <StatCard
          label={t('Billed this month')}
          value={invoices.data ? formatRupees(billed) : '—'}
          loading={invoices.isLoading}
          hint={invoices.data ? t('{{count}} invoices', { count: month.length }) : undefined}
          icon={<IconFileInvoice size={18} />}
          accent="orange"
        />
        <StatCard
          label={t('Received this month')}
          value={dashboard.data ? formatRupees(collected) : '—'}
          loading={dashboard.isLoading}
          hint={
            billed > 0 && dashboard.data
              ? t('{{pct}}% of what was billed', { pct: Math.round((collected / billed) * 100) })
              : t('Payments from customers')
          }
          icon={<IconCash size={18} />}
          accent="green"
        />
        <StatCard
          label={t('Still owed')}
          value={dues ? formatRupees(dues.total) : '—'}
          loading={dashboard.isLoading}
          hint={dues ? t('{{count}} customers owe you', { count: dues.customers }) : undefined}
          icon={<IconAlertTriangle size={18} />}
          accent="red"
          to="/reports/pending-dues"
        />
      </SimpleGrid>
      <div className={chartClasses.pair}>
        <DonutCard
          title={t('Billed this month, by customer')}
          description={
            invoices.data
              ? t('{{amount}} across {{count}} invoices', {
                  amount: formatRupees(billed),
                  count: month.length,
                })
              : undefined
          }
          segments={segments}
          centre={short(billed)}
          centreCaption={t('billed')}
          format={formatRupees}
          emptyTitle={t('No bills yet this month')}
        />
        <BarsCard
          title={t('Billed and received')}
          description={t('Last 6 months')}
          data={points.map((p, i) => ({
            label: p.label,
            tip: i === points.length - 1 ? t('{{month}} so far', { month: p.label }) : p.label,
            billed: p.billed,
            received: p.collected,
          }))}
          series={[
            { key: 'billed', label: t('Billed'), color: CATEGORICAL[0] },
            { key: 'received', label: t('Received'), color: CATEGORICAL[1] },
          ]}
          format={formatRupees}
          tick={compactTick}
          highlight={points.length - 1}
          height={170}
        />
      </div>
    </>
  );
}
