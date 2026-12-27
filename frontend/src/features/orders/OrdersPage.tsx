import {
  Anchor,
  Badge,
  Button,
  Card,
  Group,
  SegmentedControl,
  ScrollArea,
  Stack,
  Text,
  TextInput,
} from '@mantine/core';
import { IconFileSpreadsheet, IconPlus, IconPrinter, IconSearch } from '@tabler/icons-react';
import { useMediaQuery } from '@mantine/hooks';
import { useQuery } from '@tanstack/react-query';
import { DataTable } from '@/components/DataTable';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router';

import { apiGet } from '@/api/http';
import type { OrderList, Paginated } from '@/api/types';
import { Can } from '@/auth/Can';
import { DualDate } from '@/components/DualDate';
import { Money } from '@/components/Money';
import { PageHeader } from '@/components/PageHeader';
import { QueryError } from '@/components/QueryError';
import { StatusBadge } from '@/components/StatusBadge';
import { WorkProgress } from '@/components/WorkProgress';
import { deadlineLabel } from '@/lib/format';
import { Perm } from '@/lib/permissions';
import { ORDER_STATUS } from '@/lib/status';
import { PAGE_SIZE, useListState } from '@/lib/useListState';

import { OrdersCharts } from './OrdersCharts';
import classes from './OrdersPage.module.css';
import { openPrintOrders } from './PrintOrdersForm';
import { useTracksProduction } from './useCatalog';

const VIEWS = [
  { value: 'all', label: 'All' },
  { value: 'open', label: 'Open' },
  { value: 'quotation', label: 'Quotations' },
  { value: 'ready', label: 'Ready' },
  { value: 'due', label: 'Unpaid' },
  { value: 'delivered', label: 'Delivered' },
  { value: 'cancelled', label: 'Cancelled' },
];

/** Where an order's money stands, read from its total, payments and status. */
const PAYMENT: Record<string, { label: string; color: string }> = {
  none: { label: 'Not billed', color: 'slate' },
  paid: { label: 'Paid', color: 'green' },
  part: { label: 'Part paid', color: 'yellow' },
  unpaid: { label: 'Unpaid', color: 'red' },
};

function paymentState(o: OrderList): keyof typeof PAYMENT {
  if (o.status === 'quotation' || o.status === 'cancelled') return 'none';
  if (Number(o.balance_due) <= 0) return 'paid';
  return Number(o.paid_amount) > 0 ? 'part' : 'unpaid';
}

function viewQuery(view: string): Record<string, string> {
  switch (view) {
    case 'open':
      return { status: 'confirmed,in_production,ready' };
    case 'due':
      return { has_balance: 'true' };
    case 'all':
    case '':
      return {};
    default:
      return { status: view };
  }
}

export default function OrdersPage() {
  const { t } = useTranslation();
  const tracks = useTracksProduction();
  const wide = useMediaQuery('(min-width: 48em)');
  const navigate = useNavigate();
  const list = useListState(['view'] as const, '-created_at');
  const view = list.filters.view || 'all';
  const { view: _ignored, ...baseQuery } = list.query;
  const extra = viewQuery(view);
  const query = { ...baseQuery, ...extra };

  const { data, error, isFetching, refetch } = useQuery({
    queryKey: ['orders', query],
    queryFn: () => {
      // `status` accepts several values: repeat the parameter for django-filter.
      const params = new URLSearchParams();
      for (const [k, v] of Object.entries(query)) {
        if (k === 'status')
          String(v)
            .split(',')
            .forEach((s) => params.append('status', s));
        else params.set(k, String(v));
      }
      return apiGet<Paginated<OrderList>>(`/api/v1/orders/?${params.toString()}`);
    },
    placeholderData: (previous) => previous,
    refetchInterval: 60_000,
  });

  return (
    <>
      <PageHeader
        title={t('Orders')}
        description={t('Quotations, confirmed work and deliveries.')}
        actions={
          <>
            <Can perm={Perm.DOCUMENTS_ISSUE}>
              <Button
                variant="default"
                leftSection={<IconPrinter size={16} />}
                onClick={openPrintOrders}
              >
                {t('Print orders')}
              </Button>
            </Can>
            <Can perm={Perm.REPORTS_ALL}>
              <Button
                variant="default"
                component={Link}
                to="/settings/import-export"
                leftSection={<IconFileSpreadsheet size={16} />}
              >
                {t('Excel import / export')}
              </Button>
            </Can>
            <Can perm={Perm.ORDERS_MANAGE}>
              <Button component={Link} to="/orders/new" leftSection={<IconPlus size={16} />}>
                {t('New order')}
              </Button>
            </Can>
          </>
        }
      />
      <Stack gap="md">
        {/* On phones the list comes first; the charts are for a wider screen. */}
        {wide && <OrdersCharts />}
        <Card padding={0}>
          <div className={classes.filters}>
            <ScrollArea type="never" className={classes.views}>
              <SegmentedControl
                value={view}
                onChange={(v) => list.setFilter('view', v === 'all' ? null : v)}
                data={VIEWS.filter((v) => tracks || v.value !== 'ready').map((v) => ({
                  ...v,
                  label: t(v.label),
                }))}
              />
            </ScrollArea>
            <TextInput
              className={classes.search}
              placeholder={t('Search order no., customer, phone or description')}
              rightSection={<IconSearch size={16} />}
              value={list.search}
              onChange={(e) => list.setSearch(e.currentTarget.value)}
              aria-label={t('Search orders')}
            />
          </div>
          {error ? (
            <Stack p="md">
              <QueryError error={error} onRetry={() => void refetch()} />
            </Stack>
          ) : (
            <DataTable<OrderList>
              minHeight={260}
              highlightOnHover
              records={data?.results ?? []}
              fetching={isFetching && !data}
              totalRecords={data?.count ?? 0}
              recordsPerPage={PAGE_SIZE}
              page={list.page}
              onPageChange={list.setPage}
              sortStatus={list.sortStatus as never}
              onSortStatusChange={list.setSort as never}
              noRecordsText={
                view === 'quotation'
                  ? t('No quotations yet — use “Save as quotation” when creating a new order')
                  : t('No orders here')
              }
              onRowClick={({ record }) => navigate(`/orders/${record.id}`)}
              columns={[
                {
                  accessor: 'order_no',
                  title: t('Order'),
                  noWrap: true,
                  render: (o) => (
                    <div>
                      <Group gap={6} wrap="nowrap">
                        <Anchor
                          component={Link}
                          to={`/orders/${o.id}`}
                          size="sm"
                          fw={500}
                          onClick={(e) => e.stopPropagation()}
                        >
                          {o.order_no}
                        </Anchor>
                        {o.is_urgent && (
                          <Badge color="red" size="xs">
                            {t('Urgent')}
                          </Badge>
                        )}
                        {o.source === 'import' && (
                          <Badge color="slate" variant="outline" size="xs">
                            {t('Imported')}
                          </Badge>
                        )}
                      </Group>
                      <Text size="xs" c="dimmed">
                        {t('{{count}} items', { count: o.items_count })}
                        {o.invoice_no ? ` · ${o.invoice_no}` : ''}
                      </Text>
                    </div>
                  ),
                },
                {
                  accessor: 'created_at',
                  title: t('Date'),
                  noWrap: true,
                  sortable: true,
                  visibleMediaQuery: '(min-width: 48em)',
                  render: (o) => <DualDate ad={o.order_date} bs={o.order_date_bs} />,
                },
                {
                  accessor: 'customer',
                  title: t('Customer'),
                  render: (o) => (
                    <div>
                      <Text size="sm" lineClamp={1}>
                        {o.customer.name}
                      </Text>
                      <Text size="xs" c="dimmed">
                        {o.customer.phone}
                      </Text>
                    </div>
                  ),
                },
                {
                  accessor: 'status',
                  title: t('Status'),
                  noWrap: true,
                  render: (o) => <StatusBadge value={o.status} map={ORDER_STATUS} />,
                },
                {
                  accessor: 'progress',
                  title: t('Progress'),
                  hidden: !tracks,
                  visibleMediaQuery: '(min-width: 48em)',
                  render: (o) => <WorkProgress progress={o.progress} />,
                },
                {
                  accessor: 'payment',
                  title: t('Payment'),
                  noWrap: true,
                  hidden: tracks,
                  visibleMediaQuery: '(min-width: 48em)',
                  render: (o) => <StatusBadge value={paymentState(o)} map={PAYMENT} />,
                },
                {
                  accessor: 'deadline',
                  title: t('Deliver by'),
                  sortable: true,
                  visibleMediaQuery: '(min-width: 62em)',
                  render: (o) => {
                    if (o.status === 'delivered')
                      return (
                        <Text size="sm" c="dimmed">
                          {t('Delivered')}
                        </Text>
                      );
                    const open = ['confirmed', 'in_production'].includes(o.status);
                    const late = open && o.deadline && new Date(o.deadline) < new Date();
                    return (
                      <Text size="sm" c={late ? 'red.7' : undefined}>
                        {o.deadline
                          ? open
                            ? deadlineLabel(o.deadline)
                            : new Date(o.deadline).toLocaleDateString('en-GB', {
                                day: 'numeric',
                                month: 'short',
                              })
                          : '—'}
                      </Text>
                    );
                  },
                },
                {
                  accessor: 'total',
                  title: t('Total'),
                  sortable: true,
                  textAlign: 'right',
                  render: (o) => <Money value={o.total} prefix={false} size="sm" />,
                },
                {
                  accessor: 'balance_due',
                  title: t('Balance'),
                  textAlign: 'right',
                  visibleMediaQuery: '(min-width: 36em)',
                  render: (o) =>
                    paymentState(o) === 'none' ? (
                      <Text size="sm" c="dimmed">
                        —
                      </Text>
                    ) : (
                      <Money value={o.balance_due} prefix={false} tone="due" size="sm" />
                    ),
                },
              ]}
            />
          )}
        </Card>
      </Stack>
    </>
  );
}
