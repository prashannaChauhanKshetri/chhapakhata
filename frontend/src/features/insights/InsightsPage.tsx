import { Group, SimpleGrid, Stack, Text } from '@mantine/core';
import {
  IconCash,
  IconClipboardList,
  IconDiscount,
  IconFileInvoice,
  IconReceipt,
  IconUserPlus,
} from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { apiGet } from '@/api/http';
import type { Insights } from '@/api/types';
import { BarList } from '@/components/BarList';
import chartClasses from '@/components/Charts.module.css';
import { PageHeader } from '@/components/PageHeader';
import {
  PeriodPicker,
  type PeriodValue,
  resolvePeriod,
  usePeriods,
} from '@/components/PeriodPicker';
import { QueryError } from '@/components/QueryError';
import { SectionCard } from '@/components/SectionCard';
import { StatCard } from '@/components/StatCard';
import { useTracksProduction } from '@/features/orders/useCatalog';
import { formatNPR, formatNPRCompact, formatQty, plural, toNumber } from '@/lib/format';

import {
  BusiestDaysCard,
  DuesCards,
  PaymentModesCard,
  TrendCard,
  YearOnYearCard,
} from './InsightsCharts';

/** Share as a percentage, never showing a real amount as "0%". */
function share(part: number, whole: number): string {
  if (whole <= 0 || part <= 0) return '0%';
  const pct = (part / whole) * 100;
  return pct < 0.1 ? 'under 0.1%' : `${formatQty(Math.round(pct * 10) / 10)}%`;
}

function hours(value: number | null): string {
  if (value === null) return '—';
  if (value < 24) return `${formatQty(value)} h`;
  return `${formatQty(Math.round((value / 24) * 10) / 10)} days`;
}

export default function InsightsPage() {
  const { t } = useTranslation();
  const { data: periods } = usePeriods();
  const [period, setPeriod] = useState<PeriodValue>({ key: 'this_month', from: null, to: null });
  const resolved = resolvePeriod(period, periods);
  const ready = resolved.key === 'custom' ? !!(resolved.from && resolved.to) : !!resolved.to;
  const query = { from: resolved.from ?? undefined, to: resolved.to ?? undefined };
  const { data, error, refetch, isFetching } = useQuery({
    queryKey: ['insights', query],
    queryFn: () => apiGet<Insights>('/api/v1/insights/', query),
    enabled: ready,
    placeholderData: (previous) => previous,
  });
  const s = data?.summary;
  const p = data?.production;
  const loading = !data;
  const tracks = useTracksProduction();

  return (
    <>
      <PageHeader
        title={t('Insights')}
        description={
          tracks
            ? t('How the shop did over a period: sales, money in, customers, dues and production.')
            : t('How the shop did over a period: sales, money in, customers and dues.')
        }
        actions={<PeriodPicker value={period} onChange={setPeriod} allowAll={false} />}
      />
      {error ? (
        <QueryError error={error} onRetry={() => void refetch()} />
      ) : (
        <Stack gap="lg" style={{ opacity: isFetching && data ? 0.7 : 1 }}>
          <SimpleGrid cols={{ base: 2, md: 3 }} spacing="md">
            <StatCard
              label={t('Work done')}
              loading={loading}
              value={formatNPRCompact(s?.work_done)}
              hint={plural(s?.orders ?? 0, t('order'))}
              icon={<IconClipboardList size={18} />}
              accent="orange"
            />
            <StatCard
              label={t('Collected')}
              loading={loading}
              value={formatNPRCompact(s?.collected)}
              icon={<IconCash size={18} />}
              accent="green"
            />
            <StatCard
              label={t('Invoiced')}
              loading={loading}
              value={formatNPRCompact(s?.invoiced)}
              hint={t('Tax invoices only')}
              icon={<IconFileInvoice size={18} />}
              accent="slate"
            />
            <StatCard
              label={t('Average order')}
              loading={loading}
              value={formatNPRCompact(s?.average_order)}
              icon={<IconReceipt size={18} />}
              accent="violet"
            />
            <StatCard
              label={t('Discounts given')}
              loading={loading}
              value={formatNPRCompact(s?.discounts)}
              hint={
                s && toNumber(s.work_done) > 0
                  ? t('{{p}} of work done', {
                      p: share(toNumber(s.discounts), toNumber(s.work_done)),
                    })
                  : undefined
              }
              icon={<IconDiscount size={18} />}
              accent="amber"
            />
            <StatCard
              label={t('New customers')}
              loading={loading}
              value={s?.new_customers ?? 0}
              hint={t('{{q}} open', { q: plural(s?.quotations_open ?? 0, t('quotation')) })}
              icon={<IconUserPlus size={18} />}
              accent="orange"
            />
          </SimpleGrid>

          {data && <TrendCard data={data} />}

          {data && (
            <div className={chartClasses.pair}>
              <PaymentModesCard data={data} />
              {data.granularity === 'day' ? <BusiestDaysCard data={data} /> : <YearOnYearCard />}
            </div>
          )}
          {data?.granularity === 'day' && <YearOnYearCard />}

          <div className={chartClasses.pair}>
            <SectionCard
              title={t('Best-selling items')}
              description={t('By money, in this period')}
            >
              <BarList
                empty={t('No orders in this period')}
                rows={(data?.top_items ?? []).map((i) => ({
                  key: i.name,
                  label: i.name,
                  value: toNumber(i.amount),
                  display: formatNPR(i.amount),
                  hint:
                    toNumber(i.sqft) > 0
                      ? `${formatQty(i.sqft)} sq ft, ${plural(i.orders, t('order'))}`
                      : `${plural(i.pieces, t('piece'))}, ${plural(i.orders, t('order'))}`,
                }))}
              />
            </SectionCard>
            <SectionCard
              title={t('Top customers')}
              description={t('Work done for them in this period')}
            >
              <BarList
                empty={t('No orders in this period')}
                rows={(data?.top_customers ?? []).map((c) => ({
                  key: c.customer_id,
                  label: c.name,
                  value: toNumber(c.amount),
                  display: formatNPR(c.amount),
                  hint: plural(c.orders, t('order')),
                  to: `/customers/${c.customer_id}`,
                }))}
              />
            </SectionCard>
          </div>

          {data && (
            <div className={chartClasses.pair}>
              <DuesCards data={data} />
            </div>
          )}

          {tracks && (
            <SectionCard title={t('Production')}>
              <SimpleGrid cols={{ base: 2, sm: 3, lg: 6 }} spacing="md">
                <Figure label={t('Jobs finished')} value={p?.jobs_finished ?? '—'} />
                <Figure
                  label={t('On time')}
                  value={p?.on_time_percent != null ? `${formatQty(p.on_time_percent)}%` : '—'}
                  tone={p?.on_time_percent != null && p.on_time_percent < 80 ? 'warn' : undefined}
                />
                <Figure
                  label={t('Order to ready')}
                  value={hours(p?.average_turnaround_hours ?? null)}
                />
                <Figure label={t('Open jobs')} value={p?.open_jobs ?? '—'} />
                <Figure
                  label={t('Material used')}
                  value={p ? `${formatQty(p.material_used)} sq ft` : '—'}
                />
                <Figure
                  label={t('Wastage')}
                  value={p?.wastage_percent != null ? `${formatQty(p.wastage_percent)}%` : '—'}
                  hint={p ? `${formatQty(p.material_wasted)} sq ft` : undefined}
                  tone={p?.wastage_percent != null && p.wastage_percent > 10 ? 'warn' : undefined}
                />
              </SimpleGrid>
            </SectionCard>
          )}
        </Stack>
      )}
    </>
  );
}

function Figure({
  label,
  value,
  hint,
  tone,
}: {
  label: string;
  value: React.ReactNode;
  hint?: string;
  tone?: 'warn';
}) {
  return (
    <div>
      <Text size="xs" c="dimmed" fw={500}>
        {label}
      </Text>
      <Group gap={6} align="baseline">
        <Text fz={20} fw={600} className="num" c={tone === 'warn' ? 'amber.8' : undefined}>
          {value}
        </Text>
        {tone === 'warn' && (
          <Text size="xs" c="amber.8">
            needs attention
          </Text>
        )}
      </Group>
      {hint && (
        <Text size="xs" c="dimmed">
          {hint}
        </Text>
      )}
    </div>
  );
}
