import { SimpleGrid } from '@mantine/core';
import { IconAlertTriangle, IconCash, IconUsers } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';

import { apiGet } from '@/api/http';
import type { Customer, Dashboard, DateConversion, LedgerSummary, Paginated } from '@/api/types';
import { useAuth } from '@/auth/AuthContext';
import { BarsCard } from '@/components/BarsCard';
import chartClasses from '@/components/Charts.module.css';
import { DonutCard } from '@/components/DonutCard';
import { StatCard } from '@/components/StatCard';
import { CATEGORICAL, SEQUENTIAL } from '@/lib/chartColors';
import { BS_MONTHS, lastBsMonths, formatNPRCompact, formatRupees, toNumber } from '@/lib/format';
import { Perm } from '@/lib/permissions';

import { AGE_LABEL } from '../dashboard/MonthCards';

/** Customers added since `since` (a BS "YYYY-MM-01"), newest first, page by page. */
async function customersSince(since: string): Promise<Customer[]> {
  const rows: Customer[] = [];
  for (let page = 1; page <= 10; page += 1) {
    const data = await apiGet<Paginated<Customer>>('/api/v1/customers/', {
      ordering: '-created_at',
      page_size: 200,
      page,
    });
    rows.push(...data.results);
    const last = data.results[data.results.length - 1];
    if (!data.next || !last || last.created_at_bs < since) break;
  }
  return rows.filter((c) => c.created_at_bs >= since);
}

/**
 * Figures and charts above the customer list: how many customers, what they
 * owe and hold in advance, dues by age, and new customers in each BS month.
 * Each part shows only to someone allowed to see the numbers behind it.
 */
export function CustomersOverview() {
  const { t } = useTranslation();
  const { can } = useAuth();
  const ledger = can(Perm.LEDGER_VIEW);
  const reports = can(Perm.REPORTS_ALL);

  const { data: today } = useQuery({
    queryKey: ['today'],
    queryFn: () => apiGet<DateConversion>('/api/v1/utils/date/'),
    staleTime: 5 * 60_000,
  });
  const all = useQuery({
    queryKey: ['customers', 'count'],
    queryFn: () => apiGet<Paginated<Customer>>('/api/v1/customers/', { page_size: 1 }),
  });
  const owing = useQuery({
    queryKey: ['customers', 'count', 'due'],
    queryFn: () =>
      apiGet<Paginated<Customer>>('/api/v1/customers/', { has_due: 'true', page_size: 1 }),
  });
  const summary = useQuery({
    queryKey: ['ledger-summary', 'totals'],
    queryFn: () => apiGet<LedgerSummary>('/api/v1/ledger/summary/', { page_size: 1 }),
    enabled: ledger,
  });
  const dashboard = useQuery({
    queryKey: ['dashboard'],
    queryFn: () => apiGet<Dashboard>('/api/v1/dashboard/'),
    enabled: reports,
  });

  const months = today ? lastBsMonths(today.bs) : [];
  const recent = useQuery({
    queryKey: ['customers', 'recent', months[0]],
    queryFn: () => customersSince(`${months[0]}-01`),
    enabled: months.length > 0,
  });

  const perMonth = months.map((m, i) => {
    const count = recent.data?.filter((c) => c.created_at_bs.startsWith(m)).length ?? 0;
    const name = BS_MONTHS[Number(m.slice(5)) - 1] ?? m;
    return {
      label: name,
      tip: i === months.length - 1 ? t('{{month}} so far', { month: name }) : name,
      customers: count,
    };
  });
  const newThisMonth = perMonth[perMonth.length - 1]?.customers;

  const byAge = dashboard.data?.month?.dues_by_age ?? [];
  const owed = byAge.reduce((sum, a) => sum + toNumber(a.amount), 0);

  return (
    <>
      <SimpleGrid cols={{ base: 1, xs: ledger ? 3 : 1 }} spacing="md">
        <StatCard
          label={t('Customers')}
          value={all.data?.count ?? '—'}
          loading={all.isLoading}
          hint={
            newThisMonth !== undefined && recent.data
              ? t('{{count}} new this month', { count: newThisMonth })
              : undefined
          }
          icon={<IconUsers size={18} />}
          accent="orange"
        />
        {ledger && (
          <>
            <StatCard
              label={t('They owe you')}
              value={summary.data ? formatRupees(summary.data.totals.receivable) : '—'}
              loading={summary.isLoading}
              hint={
                owing.data
                  ? t('{{count}} customers with a balance', { count: owing.data.count })
                  : undefined
              }
              icon={<IconAlertTriangle size={18} />}
              accent="red"
            />
            <StatCard
              label={t('Advance held')}
              value={summary.data ? formatRupees(summary.data.totals.advances) : '—'}
              loading={summary.isLoading}
              hint={t('Paid ahead, used on their next bills')}
              icon={<IconCash size={18} />}
              accent="green"
            />
          </>
        )}
      </SimpleGrid>
      <div className={reports ? chartClasses.pair : undefined}>
        {reports && (
          <DonutCard
            title={t('What they owe, by age')}
            description={
              owing.data
                ? t('{{amount}} across {{count}} customers', {
                    amount: formatRupees(owed),
                    count: owing.data.count,
                  })
                : undefined
            }
            segments={byAge.map((a, i) => ({
              label: t(AGE_LABEL[a.label] ?? a.label),
              value: toNumber(a.amount),
              color: SEQUENTIAL[i] ?? SEQUENTIAL[SEQUENTIAL.length - 1],
            }))}
            centre={formatNPRCompact(owed).replace('Rs. ', '')}
            centreCaption={t('owed')}
            format={formatRupees}
            emptyTitle={t('Nobody owes you anything')}
          />
        )}
        <BarsCard
          title={t('New customers by month')}
          description={t('Last 6 months')}
          data={perMonth}
          series={[{ key: 'customers', label: t('New customers'), color: CATEGORICAL[0] }]}
          format={(v) => String(v)}
          highlight={months.length - 1}
          height={170}
        />
      </div>
    </>
  );
}
