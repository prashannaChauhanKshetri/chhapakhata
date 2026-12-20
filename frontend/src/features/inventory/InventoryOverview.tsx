import { Group, Progress, SimpleGrid, Stack, Text } from '@mantine/core';
import { IconAlertTriangle, IconBuildingWarehouse, IconCash } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';

import { apiGet } from '@/api/http';
import type { Dashboard, StockItem } from '@/api/types';
import { useAuth } from '@/auth/AuthContext';
import chartClasses from '@/components/Charts.module.css';
import { DonutCard } from '@/components/DonutCard';
import { EmptyState } from '@/components/EmptyState';
import { SectionCard } from '@/components/SectionCard';
import { StatCard } from '@/components/StatCard';
import { OTHER, categoryColor, foldOther } from '@/lib/chartColors';
import { formatNPRCompact, formatQty, formatRupees, toNumber } from '@/lib/format';
import { Perm } from '@/lib/permissions';

import { KIND_LABEL } from '../dashboard/MonthMix';

/**
 * Figures and charts above the stock list: how many items, which are low,
 * what the stock is worth by group (owner), and the items closest to running out.
 */
export function InventoryOverview() {
  const { t } = useTranslation();
  const { can } = useAuth();
  const owner = can(Perm.REPORTS_ALL);

  const { data: items } = useQuery({
    queryKey: ['stock-items', { is_active: 'true' }],
    queryFn: () => apiGet<StockItem[]>('/api/v1/stock-items/', { is_active: 'true' }),
  });
  const dashboard = useQuery({
    queryKey: ['dashboard'],
    queryFn: () => apiGet<Dashboard>('/api/v1/dashboard/'),
    enabled: owner,
  });
  const stock = dashboard.data?.month?.stock_value;

  const all = items ?? [];
  const groups = new Set(all.map((i) => i.kind)).size;
  const low = all.filter((i) => i.is_low);
  // Nearest to running out: on hand as a share of the alert level.
  const nearest = all
    .filter((i) => toNumber(i.low_stock_level) > 0)
    .map((i) => ({ item: i, share: toNumber(i.on_hand) / toNumber(i.low_stock_level) }))
    .sort((a, b) => a.share - b.share)
    .slice(0, 5);

  const other = t('Other');
  const kinds = foldOther(
    (stock?.by_kind ?? []).map((k) => ({
      label: t(KIND_LABEL[k.kind] ?? k.label),
      value: toNumber(k.value),
    })),
    other,
  ).map((k, i) => ({ ...k, color: k.label === other ? OTHER : categoryColor(i) }));

  return (
    <>
      <SimpleGrid cols={{ base: 1, xs: owner ? 3 : 2 }} spacing="md">
        <StatCard
          label={t('Items')}
          value={items ? all.length : '—'}
          loading={!items}
          hint={items ? t('In {{count}} groups', { count: groups }) : undefined}
          icon={<IconBuildingWarehouse size={18} />}
          accent="orange"
        />
        <StatCard
          label={t('Low or out')}
          value={items ? low.length : '—'}
          loading={!items}
          tone={low.length > 0 ? 'warning' : 'default'}
          hint={low.length > 0 ? t('Order these next') : t('Nothing to order')}
          icon={<IconAlertTriangle size={18} />}
          accent="amber"
        />
        {owner && (
          <StatCard
            label={t('Stock value')}
            value={stock ? formatRupees(stock.total) : '—'}
            loading={dashboard.isLoading}
            hint={
              stock?.unpriced_items
                ? t('At buying price; {{count}} items have no price yet', {
                    count: stock.unpriced_items,
                  })
                : t('At buying price')
            }
            icon={<IconCash size={18} />}
            accent="green"
          />
        )}
      </SimpleGrid>
      <div className={owner ? chartClasses.pair : undefined}>
        {owner && (
          <DonutCard
            title={t('Stock value by group')}
            description={
              stock
                ? t('{{amount}} at buying price', { amount: formatRupees(stock.total) })
                : undefined
            }
            segments={kinds}
            centre={formatNPRCompact(stock?.total).replace('Rs. ', '')}
            centreCaption={t('in stock')}
            format={formatRupees}
            emptyTitle={t('No priced stock yet')}
          />
        )}
        <SectionCard
          title={t('Closest to running out')}
          description={t('Stock on hand against each item’s alert level')}
        >
          {nearest.length === 0 ? (
            <EmptyState compact title={t('Set alert levels on items to see this')} />
          ) : (
            <Stack gap="sm">
              {nearest.map(({ item, share }) => (
                <div key={item.id}>
                  <Group justify="space-between" gap="sm" wrap="nowrap" mb={4}>
                    <Text
                      size="sm"
                      fw={500}
                      component={Link}
                      to={`/inventory/${item.id}`}
                      lineClamp={1}
                      style={{ color: 'inherit', textDecoration: 'none' }}
                    >
                      {item.name}
                    </Text>
                    <Text
                      size="sm"
                      className="num"
                      c={item.is_low ? 'red.7' : 'slate.7'}
                      style={{ whiteSpace: 'nowrap' }}
                    >
                      {toNumber(item.on_hand) <= 0
                        ? t('Out of stock')
                        : t('{{qty}} {{unit}} of {{level}}', {
                            qty: formatQty(item.on_hand),
                            unit: item.unit_label,
                            level: formatQty(item.low_stock_level),
                          })}
                    </Text>
                  </Group>
                  <Progress
                    value={Math.min(100, share * 100)}
                    color={item.is_low ? 'red.6' : 'orange.6'}
                    size={6}
                    radius="xl"
                    aria-hidden
                  />
                </div>
              ))}
            </Stack>
          )}
        </SectionCard>
      </div>
    </>
  );
}
