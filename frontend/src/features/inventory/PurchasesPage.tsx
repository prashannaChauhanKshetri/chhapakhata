import {
  ActionIcon,
  Button,
  Card,
  Group,
  Stack,
  Text,
  TextInput,
  Tooltip,
} from '@mantine/core';
import { modals } from '@mantine/modals';
import {
  IconEdit,
  IconPhoto,
  IconSearch,
  IconTrash,
  IconTruckDelivery,
} from '@tabler/icons-react';
import { useMediaQuery } from '@mantine/hooks';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { DataTable } from '@/components/DataTable';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';

import { api, unwrap } from '@/api/client';
import { apiGet } from '@/api/http';
import { openFile } from '@/api/files';
import type { Paginated, Purchase } from '@/api/types';
import { DualDate } from '@/components/DualDate';
import { Money } from '@/components/Money';
import { PageHeader } from '@/components/PageHeader';
import { QueryError } from '@/components/QueryError';
import { notifyError, notifySuccess } from '@/lib/forms';
import { formatQty } from '@/lib/format';
import { PAGE_SIZE, useListState } from '@/lib/useListState';

import { PurchasesOverview } from './PurchasesOverview';

export default function PurchasesPage() {
  const { t } = useTranslation();
  const client = useQueryClient();
  // On phones the list comes first; the figures and charts are for a wider screen.
  const wide = useMediaQuery('(min-width: 48em)');
  const list = useListState([] as const, '-purchase_date');
  const { data, error, isFetching, refetch } = useQuery({
    queryKey: ['purchases', list.query],
    queryFn: () => apiGet<Paginated<Purchase>>('/api/v1/purchases/', list.query),
    placeholderData: (previous) => previous,
  });

  const confirmDelete = (purchase: Purchase) =>
    modals.openConfirmModal({
      title: t('Delete purchase {{no}}?', { no: purchase.purchase_no }),
      children: (
        <Text size="sm">
          {t(
            'The purchase and bill photo stay in the audit history. Stock is reversed only if the purchased quantities are still available; otherwise the purchase cannot be deleted.',
          )}
        </Text>
      ),
      labels: { confirm: t('Delete purchase'), cancel: t('Keep purchase') },
      confirmProps: { color: 'red' },
      onConfirm: async () => {
        try {
          await unwrap(
            api.DELETE('/api/v1/purchases/{id}/', { params: { path: { id: purchase.id } } }),
          );
          await Promise.all(
            ['purchases', 'stock-items', 'rolls', 'stock-movements', 'dashboard'].map((key) =>
              client.invalidateQueries({ queryKey: [key] }),
            ),
          );
          notifySuccess(t('Purchase cancelled; its audit record was kept'));
        } catch (error) {
          notifyError(error, t('Could not delete purchase'));
        }
      },
    });

  return (
    <>
      <PageHeader
        title={t('Purchases')}
        description={t(
          'Stock bought from suppliers. Each roll gets its own code for roll-wise tracking.',
        )}
        actions={
          <Button
            component={Link}
            to="/purchases/new"
            leftSection={<IconTruckDelivery size={16} />}
          >
            {t('Record purchase')}
          </Button>
        }
      />
      <Stack gap="md">
        {wide && <PurchasesOverview />}
        <Card padding={0}>
          <Group p="md">
            <TextInput
              placeholder={t('Purchase no., supplier or bill no.')}
              rightSection={<IconSearch size={16} />}
              value={list.search}
              onChange={(e) => list.setSearch(e.currentTarget.value)}
              style={{ flex: '1 1 260px' }}
              aria-label={t('Search purchases')}
            />
          </Group>
          {error ? (
            <Stack p="md">
              <QueryError error={error} onRetry={() => void refetch()} />
            </Stack>
          ) : (
            <DataTable<Purchase>
              minHeight={240}
              records={data?.results ?? []}
              fetching={isFetching && !data}
              totalRecords={data?.count ?? 0}
              recordsPerPage={PAGE_SIZE}
              page={list.page}
              onPageChange={list.setPage}
              noRecordsText={t('No purchases recorded yet')}
              rowExpansion={{
                content: ({ record }) => (
                  <Stack gap={8} px="var(--ck-card-pad)" py="sm" bg="slate.0">
                    {record.lines.map((line) => (
                      <Group
                        key={line.id}
                        justify="space-between"
                        align="baseline"
                        gap={0}
                        style={{ columnGap: 'var(--mantine-spacing-md)' }}
                      >
                        <Text size="sm" fw={500}>
                          {line.stock_item_name}
                          {line.roll_count
                            ? ` · ${line.roll_count} × ${formatQty(line.roll_width_ft)} × ${formatQty(line.roll_length_ft)} ft rolls`
                            : ''}
                        </Text>
                        <Text size="sm" c="dimmed" className="num">
                          {formatQty(line.quantity)} {line.unit} · Rs {formatQty(line.amount)}
                        </Text>
                      </Group>
                    ))}
                    {record.notes && (
                      <Text size="xs" c="dimmed">
                        {record.notes}
                      </Text>
                    )}
                  </Stack>
                ),
              }}
              columns={[
                {
                  accessor: 'purchase_no',
                  title: t('Purchase'),
                  render: (p) => {
                    const billImage = p.bill_image;
                    return (
                      <Group gap="xs" wrap="nowrap">
                        <Text size="sm" fw={500}>
                          {p.purchase_no}
                        </Text>
                        {p.status === 'pending' && (
                          <Text size="xs" c="orange" fw={600}>
                            {t('Needs item details')}
                          </Text>
                        )}
                        {p.status === 'cancelled' && (
                          <Text size="xs" c="red" fw={600}>
                            {t('Cancelled')}
                          </Text>
                        )}
                        {billImage && (
                          <Tooltip label={t('View supplier bill photo')}>
                            <ActionIcon
                              variant="subtle"
                              aria-label={t('View supplier bill photo')}
                              onClick={() =>
                                void openFile(billImage).catch((error) =>
                                  notifyError(error, t('Could not open the bill photo')),
                                )
                              }
                            >
                              <IconPhoto size={16} />
                            </ActionIcon>
                          </Tooltip>
                        )}
                        {p.status !== 'cancelled' && (
                          <>
                            <Tooltip label={t('Edit purchase')}>
                              <ActionIcon
                                component={Link}
                                to={`/purchases/${p.id}/edit`}
                                variant="subtle"
                                aria-label={t('Edit purchase')}
                              >
                                <IconEdit size={16} />
                              </ActionIcon>
                            </Tooltip>
                            <Tooltip label={t('Delete purchase')}>
                              <ActionIcon
                                variant="subtle"
                                color="red"
                                aria-label={t('Delete purchase')}
                                onClick={() => confirmDelete(p)}
                              >
                                <IconTrash size={16} />
                              </ActionIcon>
                            </Tooltip>
                          </>
                        )}
                      </Group>
                    );
                  },
                },
                {
                  accessor: 'purchase_date',
                  title: t('Date'),
                  render: (p) => <DualDate ad={p.purchase_date} bs={p.purchase_date_bs} />,
                },
                { accessor: 'supplier_name', title: t('Supplier') },
                {
                  accessor: 'bill_no',
                  title: t('Bill no.'),
                  visibleMediaQuery: '(min-width: 48em)',
                  render: (p) => p.bill_no || '—',
                },
                {
                  accessor: 'total_amount',
                  title: t('Amount'),
                  textAlign: 'right',
                  render: (p) => <Money value={p.total_amount} prefix={false} size="sm" />,
                },
              ]}
            />
          )}
        </Card>
      </Stack>
    </>
  );
}
