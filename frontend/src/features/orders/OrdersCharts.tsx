import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';

import { apiGet } from '@/api/http';
import type { DateConversion, OrderList, Paginated } from '@/api/types';
import { BarsCard } from '@/components/BarsCard';
import chartClasses from '@/components/Charts.module.css';
import { DonutCard } from '@/components/DonutCard';
import { CATEGORICAL, STATUS } from '@/lib/chartColors';
import { ORDER_STATUS } from '@/lib/status';
import { useRecentDays } from '@/lib/useRecentDays';

const DAYS = 14;

/** Status order in the donut and its colour: real states, so status colours. */
const STATUS_COLOR: Record<string, string> = {
  delivered: STATUS.good,
  ready: CATEGORICAL[1],
  in_production: STATUS.warn,
  confirmed: STATUS.info,
  quotation: STATUS.neutral,
  cancelled: STATUS.danger,
};

/** Every order dated from `from` to today, read page by page from the list. */
async function ordersSince(from: string): Promise<OrderList[]> {
  const rows: OrderList[] = [];
  for (let page = 1; page <= 10; page += 1) {
    const data = await apiGet<Paginated<OrderList>>('/api/v1/orders/', {
      date_from: from,
      page_size: 200,
      page,
    });
    rows.push(...data.results);
    if (!data.next) break;
  }
  return rows;
}

/**
 * Two charts above the order list: where this month's orders are now, and how
 * many came in each of the last 14 days. Read from the order list itself.
 */
export function OrdersCharts() {
  const { t } = useTranslation();
  const days = useRecentDays(DAYS);
  const start = days[0].ad;

  const { data: date } = useQuery({
    queryKey: ['today'],
    queryFn: () => apiGet<DateConversion>('/api/v1/utils/date/'),
    staleTime: 5 * 60_000,
  });

  const from = date && date.bs_month_start < start ? date.bs_month_start : start;
  const orders = useQuery({
    queryKey: ['orders', 'charts', from],
    queryFn: () => ordersSince(from),
    enabled: !!date,
    refetchInterval: 60_000,
  });

  if (!date || !orders.data) return null;

  // Orders this month, by where they are now.
  const month = orders.data.filter((o) => o.order_date >= date.bs_month_start);
  const byStatus = new Map<string, number>();
  for (const o of month) byStatus.set(o.status, (byStatus.get(o.status) ?? 0) + 1);
  const segments = Object.keys(STATUS_COLOR)
    .map((s) => ({
      label: t(ORDER_STATUS[s]?.label ?? s),
      value: byStatus.get(s) ?? 0,
      color: STATUS_COLOR[s],
    }))
    .filter((s) => s.value > 0);

  // Orders per day, last 14 days, labelled with the BS day number.
  const perDay = new Map<string, number>();
  for (const o of orders.data)
    if (o.order_date >= start) perDay.set(o.order_date, (perDay.get(o.order_date) ?? 0) + 1);
  const bars = days.map((d) => ({ label: d.label, tip: d.tip, orders: perDay.get(d.ad) ?? 0 }));

  return (
    <div className={chartClasses.pair}>
      <DonutCard
        title={t('Orders this month')}
        description={t('Where the {{count}} orders are now', { count: month.length })}
        segments={segments}
        centre={String(month.length)}
        centreCaption={t('orders')}
        format={(v) => t('{{count}} orders', { count: v })}
        emptyTitle={t('No orders yet this month')}
      />
      <BarsCard
        title={t('Orders per day')}
        description={t('Last 14 days, today in bold.')}
        data={bars}
        series={[{ key: 'orders', label: t('Orders'), color: CATEGORICAL[0] }]}
        format={(v) => String(v)}
        highlight={DAYS - 1}
        height={170}
      />
    </div>
  );
}
