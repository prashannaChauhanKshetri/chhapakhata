import { Group, Stack, Text } from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import dayjs from 'dayjs';
import { useTranslation } from 'react-i18next';

import { apiGet } from '@/api/http';
import type { CustomerRate, DateConversion, OrderList, Paginated } from '@/api/types';
import { BarsCard } from '@/components/BarsCard';
import { SectionCard } from '@/components/SectionCard';
import { CATEGORICAL } from '@/lib/chartColors';
import {
  BS_MONTHS,
  lastBsMonths,
  formatAmount,
  compactTick,
  formatRupees,
  toNumber,
} from '@/lib/format';

/** This customer's orders since `from` (AD), page by page. */
async function ordersSince(customer: number, from: string): Promise<OrderList[]> {
  const rows: OrderList[] = [];
  for (let page = 1; page <= 10; page += 1) {
    const data = await apiGet<Paginated<OrderList>>('/api/v1/orders/', {
      customer,
      date_from: from,
      page_size: 200,
      page,
    });
    rows.push(...data.results);
    if (!data.next) break;
  }
  return rows;
}

/** Work done for the customer in each of the last six BS months: confirmed orders' totals. */
export function WorkForThemCard({ customerId }: { customerId: number }) {
  const { t } = useTranslation();
  const { data: today } = useQuery({
    queryKey: ['today'],
    queryFn: () => apiGet<DateConversion>('/api/v1/utils/date/'),
    staleTime: 5 * 60_000,
  });
  // Six BS months always fit inside the last 200 days.
  const from = dayjs().subtract(200, 'day').format('YYYY-MM-DD');
  const { data: orders } = useQuery({
    queryKey: ['orders', { customer: customerId }, 'since', from],
    queryFn: () => ordersSince(customerId, from),
  });
  if (!today || !orders) return null;

  const months = lastBsMonths(today.bs);
  const data = months.map((m, i) => {
    const total = orders
      .filter(
        (o) => o.order_date_bs.startsWith(m) && !['quotation', 'cancelled'].includes(o.status),
      )
      .reduce((sum, o) => sum + toNumber(o.total), 0);
    const name = BS_MONTHS[Number(m.slice(5)) - 1] ?? m;
    return {
      label: name.slice(0, 4),
      tip: i === months.length - 1 ? t('{{month}} so far', { month: name }) : name,
      work: total,
    };
  });

  return (
    <BarsCard
      title={t('Work for them')}
      description={t('Confirmed orders each month, last 6 months')}
      data={data}
      series={[{ key: 'work', label: t('Orders'), color: CATEGORICAL[0] }]}
      format={formatRupees}
      tick={compactTick}
      highlight={months.length - 1}
      height={150}
    />
  );
}

/** The rate this customer was charged last time for each item. */
export function LastRatesCard({ customerId }: { customerId: number }) {
  const { t } = useTranslation();
  const { data: rates } = useQuery({
    queryKey: ['customer', customerId, 'rates'],
    queryFn: () => apiGet<CustomerRate[]>(`/api/v1/customers/${customerId}/rates/`),
    staleTime: 60_000,
  });
  if (!rates?.length) return null;
  return (
    <SectionCard title={t('Rates this customer got last time')}>
      <Stack gap={8}>
        {rates.slice(0, 8).map((r) => (
          <Group key={r.media_type} justify="space-between" wrap="nowrap" gap="sm">
            <Text size="sm" c="slate.7" lineClamp={1}>
              {r.media_name}
            </Text>
            <Text size="sm" fw={500} className="num" style={{ whiteSpace: 'nowrap' }}>
              Rs {formatAmount(r.last_rate)} /{' '}
              {r.pricing_unit === 'piece' ? t('piece') : t('sq ft')}
            </Text>
          </Group>
        ))}
      </Stack>
    </SectionCard>
  );
}
