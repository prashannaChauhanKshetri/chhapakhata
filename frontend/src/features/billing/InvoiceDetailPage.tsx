import {
  Alert,
  Anchor,
  Box,
  Button,
  Card,
  Grid,
  Group,
  Menu,
  Progress,
  Stack,
  Table,
  Text,
} from '@mantine/core';
import {
  IconBan,
  IconCheck,
  IconChevronDown,
  IconPrinter,
  IconReceipt2,
  IconTrash,
} from '@tabler/icons-react';
import { modals } from '@mantine/modals';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useParams } from 'react-router';

import { api, unwrap } from '@/api/client';
import { openFile } from '@/api/files';
import { apiGet } from '@/api/http';
import type { Customer, InvoiceDetail, ShopSettings } from '@/api/types';
import { useAuth } from '@/auth/AuthContext';
import { DualDate } from '@/components/DualDate';
import { KeyValue } from '@/components/KeyValue';
import { LogoMark } from '@/components/Logo';
import { Money } from '@/components/Money';
import { PageHeader } from '@/components/PageHeader';
import { DetailSkeleton } from '@/components/Skeletons';
import { QueryError } from '@/components/QueryError';
import { openReasonModal } from '@/components/ReasonModal';
import { StatusBadge } from '@/components/StatusBadge';
import { notifyError, notifySuccess } from '@/lib/forms';
import { formatAmount, formatDate, formatDateTime, formatQty, toNumber } from '@/lib/format';
import { Perm } from '@/lib/permissions';
import { INVOICE_STATUS } from '@/lib/status';

import { openReceivePayment } from './ReceivePaymentForm';

export default function InvoiceDetailPage() {
  const { t } = useTranslation();
  const { id } = useParams();
  const navigate = useNavigate();
  const { can } = useAuth();
  const client = useQueryClient();
  const {
    data: invoice,
    error,
    refetch,
  } = useQuery({
    queryKey: ['invoices', Number(id)],
    queryFn: () => apiGet<InvoiceDetail>(`/api/v1/invoices/${id}/`),
  });
  // The letterhead: the same shop details the printed invoice carries.
  const { data: shop } = useQuery({
    queryKey: ['settings', 'shop'],
    queryFn: () => apiGet<ShopSettings>('/api/v1/settings/shop/'),
  });

  if (error) return <QueryError error={error} onRetry={() => void refetch()} />;
  if (!invoice) return <DetailSkeleton />;
  const draft = (invoice.status as string) === 'draft';
  const cancelled = invoice.status === 'cancelled';

  const issueDraft = () =>
    modals.openConfirmModal({
      title: t('Issue invoice from {{no}}?', { no: invoice.invoice_no }),
      children: (
        <Text size="sm">
          {t(
            'This assigns an official fiscal-year invoice number and posts the amount to the customer ledger. Once issued, it cannot be deleted.',
          )}
        </Text>
      ),
      labels: { confirm: t('Issue invoice'), cancel: t('Not yet') },
      onConfirm: async () => {
        try {
          const issued = await unwrap(
            api.POST('/api/v1/invoices/{id}/issue/' as never, {
              params: { path: { id: invoice.id } },
            } as never),
          );
          await Promise.all(
            ['invoices', 'order', 'orders', 'customer', 'customers', 'dashboard'].map((k) =>
              client.invalidateQueries({ queryKey: [k] }),
            ),
          );
          notifySuccess(t('Invoice {{no}} issued', { no: (issued as InvoiceDetail).invoice_no }));
        } catch (err) {
          notifyError(err, t('Could not issue invoice'));
        }
      },
    });

  const deleteDraft = () =>
    modals.openConfirmModal({
      title: t('Delete draft {{no}}?', { no: invoice.invoice_no }),
      children: (
        <Text size="sm">
          {t('The draft is removed. Its orders remain open and unbilled.')}
        </Text>
      ),
      labels: { confirm: t('Delete draft'), cancel: t('Keep') },
      confirmProps: { color: 'red' },
      onConfirm: async () => {
        try {
          await unwrap(
            api.DELETE('/api/v1/invoices/{id}/' as never, {
              params: { path: { id: invoice.id } },
            } as never),
          );
          await client.invalidateQueries({ queryKey: ['invoices'] });
          notifySuccess(t('Draft deleted'));
          navigate('/invoices', { replace: true });
        } catch (err) {
          notifyError(err, t('Could not delete draft'));
        }
      },
    });

  const print = async (size: 'a4' | 'a5' | '80mm') => {
    try {
      await openFile(`/api/v1/invoices/${invoice.id}/print/?size=${size}`, { method: 'POST' });
      await client.invalidateQueries({ queryKey: ['invoices'] });
    } catch (err) {
      notifyError(err, t('Could not print'));
    }
  };

  const cancel = () =>
    openReasonModal({
      title: t('Cancel invoice {{no}}', { no: invoice.invoice_no }),
      message: t(
        'The invoice stays on record with its number and is marked CANCELLED. The amount is reversed in the customer ledger. Its orders can then be edited and billed again.',
      ),
      confirmLabel: t('Cancel invoice'),
      onConfirm: async (reason) => {
        await unwrap(
          api.POST('/api/v1/invoices/{id}/cancel/', {
            params: { path: { id: invoice.id } },
            body: { reason },
          }),
        );
        await Promise.all(
          ['invoices', 'order', 'orders', 'customer', 'dashboard'].map((k) =>
            client.invalidateQueries({ queryKey: [k] }),
          ),
        );
        notifySuccess(t('Invoice cancelled'));
      },
    });

  const receive = async () => {
    const customer = await apiGet<Customer>(`/api/v1/customers/${invoice.customer}/`);
    openReceivePayment({
      customer,
      orderId: invoice.orders.length > 1 ? undefined : invoice.order.id,
      suggestedAmount: invoice.order_balance,
    });
  };

  return (
    <>
      <PageHeader
        back={{ to: '/invoices', label: t('Invoices') }}
        title={invoice.invoice_no}
        badge={<StatusBadge value={invoice.status} map={INVOICE_STATUS} />}
        description={`${invoice.is_vat_invoice ? t('Tax invoice') : t('Invoice · VAT not added')}${invoice.vat_note ? ` (${invoice.vat_note})` : ''} · ${t('Fiscal year')} ${invoice.fiscal_year}`}
        actions={
          <>
            {draft && can(Perm.DOCUMENTS_ISSUE) && (
              <Button leftSection={<IconCheck size={16} />} onClick={issueDraft}>
                {t('Issue invoice')}
              </Button>
            )}
            {!cancelled && !draft && can(Perm.PAYMENTS_RECEIVE) && toNumber(invoice.order_balance) > 0 && (
              <Button
                variant="default"
                leftSection={<IconReceipt2 size={16} />}
                onClick={() => void receive()}
              >
                {t('Receive payment')}
              </Button>
            )}
            {can(Perm.DOCUMENTS_ISSUE) && (
              <Menu position="bottom-end">
                <Menu.Target>
                  <Button
                    variant={draft ? 'default' : 'filled'}
                    leftSection={<IconPrinter size={16} />}
                    rightSection={<IconChevronDown size={14} />}
                  >
                    {draft
                      ? t('Print draft')
                      : invoice.print_count > 0
                        ? t('Print copy')
                        : t('Print')}
                  </Button>
                </Menu.Target>
                <Menu.Dropdown>
                  <Menu.Item onClick={() => void print('a4')}>{t('A4 invoice')}</Menu.Item>
                  <Menu.Item onClick={() => void print('a5')}>{t('A5 invoice')}</Menu.Item>
                  <Menu.Item onClick={() => void print('80mm')}>{t('3-inch thermal')}</Menu.Item>
                </Menu.Dropdown>
              </Menu>
            )}
            {draft && can(Perm.DOCUMENTS_ISSUE) && (
              <Button
                variant="default"
                color="red"
                leftSection={<IconTrash size={16} />}
                onClick={deleteDraft}
              >
                {t('Delete draft')}
              </Button>
            )}
            {!cancelled && !draft && can(Perm.INVOICES_CANCEL) && (
              <Button
                variant="default"
                color="red"
                leftSection={<IconBan size={16} />}
                onClick={cancel}
              >
                {t('Cancel invoice')}
              </Button>
            )}
          </>
        }
      />

      {draft && (
        <Alert color="amber" mb="lg" title={t('Draft invoice')}>
          {t(
            'Saved for review only. No official invoice number has been assigned and nothing is posted to the customer ledger yet.',
          )}
        </Alert>
      )}
      {cancelled && (
        <Alert color="red" mb="lg" title={t('Cancelled')}>
          {invoice.cancel_reason} · {formatDateTime(invoice.cancelled_at)} ·{' '}
          {invoice.cancelled_by?.full_name || invoice.cancelled_by?.username}
        </Alert>
      )}
      {invoice.print_count > 0 && (
        <Text size="sm" c="dimmed" mb="md">
          {t('Printed {{n}} time(s). Every print after the first is marked "Copy of original".', {
            n: invoice.print_count,
          })}
        </Text>
      )}

      <Grid gap="lg">
        <Grid.Col span={{ base: 12, lg: 8 }}>
          <Card padding={0}>
            {/* Laid out like the printed invoice: letterhead, buyer, lines, totals. */}
            <Group
              justify="space-between"
              align="flex-start"
              gap="md"
              p="var(--ck-card-pad)"
              wrap="wrap"
            >
              <Group gap="sm" align="flex-start" wrap="nowrap" miw={0}>
                <LogoMark size={44} />
                <div>
                  <Text fw={600} size="lg" lh={1.3}>
                    {shop?.name}
                  </Text>
                  {shop?.tagline && (
                    <Text size="xs" c="dimmed">
                      {shop.tagline}
                    </Text>
                  )}
                  <Text size="xs" c="dimmed">
                    {[shop?.address, shop?.pan_vat_number && `PAN ${shop.pan_vat_number}`]
                      .filter(Boolean)
                      .join('. ')}
                  </Text>
                </div>
              </Group>
              <Stack gap={0} align="flex-end">
                <Text fw={600} size="xl" c="orange.8">
                  {invoice.is_vat_invoice ? t('Tax invoice') : t('Invoice')}
                </Text>
                <Text size="sm" fw={500}>
                  {invoice.invoice_no}
                </Text>
                <Text size="xs" c="dimmed">
                  {invoice.invoice_date_bs} BS, {formatDate(invoice.invoice_date)}
                </Text>
              </Stack>
            </Group>
            <Group
              justify="space-between"
              align="flex-start"
              gap="md"
              mx="var(--ck-card-pad)"
              py="md"
              wrap="wrap"
              style={{ borderTop: '1px solid var(--ck-border)' }}
            >
              <div>
                <Text size="xs" c="dimmed">
                  {t('Bill to')}
                </Text>
                <Text fw={600}>{invoice.customer_name}</Text>
                {invoice.customer_address && (
                  <Text size="sm" c="slate.7">
                    {invoice.customer_address}
                  </Text>
                )}
                {invoice.customer_pan && (
                  <Text size="sm" c="slate.7">
                    PAN {invoice.customer_pan}
                  </Text>
                )}
              </div>
              <Stack gap={0} align="flex-end">
                <Text size="xs" c="dimmed">
                  {invoice.orders.length > 1 ? t('Orders') : t('Order')}
                </Text>
                <Text fw={600}>
                  {(invoice.orders.length ? invoice.orders : [invoice.order])
                    .map((o) => o.order_no)
                    .join(', ')}
                </Text>
              </Stack>
            </Group>
            <Box hiddenFrom="sm" className="ck-rows">
              {invoice.lines.map((line) => (
                <div key={line.line_no} className="ck-row">
                  <Group justify="space-between" align="flex-start" wrap="nowrap" gap="sm">
                    <Text size="sm" fw={500} miw={0}>
                      {line.line_no}. {line.description}
                    </Text>
                    <Text size="sm" fw={600} className="num">
                      {formatAmount(line.amount)}
                    </Text>
                  </Group>
                  <Text size="xs" c="dimmed" className="num">
                    {formatQty(line.quantity)} {line.unit} × {formatAmount(line.rate)}
                  </Text>
                  {line.details && (
                    <Text size="xs" c="dimmed">
                      {line.details}
                    </Text>
                  )}
                </div>
              ))}
            </Box>
            <Table.ScrollContainer minWidth={560} visibleFrom="sm">
              <Table verticalSpacing="sm">
                <Table.Thead>
                  <Table.Tr>
                    <Table.Th w={50}>{t('S.N.')}</Table.Th>
                    <Table.Th>{t('Particulars')}</Table.Th>
                    <Table.Th ta="right">{t('Qty')}</Table.Th>
                    <Table.Th>{t('Unit')}</Table.Th>
                    <Table.Th ta="right">{t('Rate')}</Table.Th>
                    <Table.Th ta="right">{t('Amount')}</Table.Th>
                  </Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                  {invoice.lines.map((line) => (
                    <Table.Tr key={line.line_no}>
                      <Table.Td c="dimmed">{line.line_no}</Table.Td>
                      <Table.Td>
                        <Text size="sm">{line.description}</Text>
                        {line.details && (
                          <Text size="xs" c="dimmed">
                            {line.details}
                          </Text>
                        )}
                      </Table.Td>
                      <Table.Td ta="right" className="num">
                        {formatQty(line.quantity)}
                      </Table.Td>
                      <Table.Td>{line.unit}</Table.Td>
                      <Table.Td ta="right" className="num">
                        {formatAmount(line.rate)}
                      </Table.Td>
                      <Table.Td ta="right" className="num">
                        {formatAmount(line.amount)}
                      </Table.Td>
                    </Table.Tr>
                  ))}
                </Table.Tbody>
              </Table>
            </Table.ScrollContainer>
            <Stack gap={4} p="var(--ck-card-pad)" pt="sm" align="flex-end">
              {(
                [
                  [t('Sub-total'), invoice.subtotal, true],
                  [
                    t('Discount'),
                    `-${invoice.discount_amount}`,
                    toNumber(invoice.discount_amount) > 0,
                  ],
                  [t('Taxable amount'), invoice.taxable_amount, invoice.is_vat_invoice],
                  [
                    t('VAT {{rate}}%', { rate: formatQty(invoice.vat_rate) }),
                    invoice.vat_amount,
                    invoice.is_vat_invoice,
                  ],
                  [t('Round off'), invoice.round_off, toNumber(invoice.round_off) !== 0],
                ] as [string, string, boolean][]
              )
                .filter(([, , show]) => show)
                .map(([label, value]) => (
                  <Group key={String(label)} gap="xl">
                    <Text size="sm" c="dimmed">
                      {label}
                    </Text>
                    <Text size="sm" className="num" miw={110} ta="right">
                      {formatAmount(value as string)}
                    </Text>
                  </Group>
                ))}
              <Group gap="xl" pt={6} style={{ borderTop: '1px solid var(--ck-border)' }}>
                <Text fw={600}>{t('Total')}</Text>
                <Money
                  value={invoice.total}
                  fw={600}
                  miw={110}
                  ta="right"
                  td={cancelled ? 'line-through' : undefined}
                />
              </Group>
            </Stack>
            <Group
              justify="space-between"
              align="flex-end"
              gap="md"
              mx="var(--ck-card-pad)"
              py="md"
              wrap="wrap"
              style={{ borderTop: '1px solid var(--ck-border)' }}
            >
              <div>
                <Text size="xs" c="dimmed">
                  {t('In words')}
                </Text>
                <Text size="sm">{invoice.amount_in_words}</Text>
              </div>
              <Text
                size="xs"
                c="dimmed"
                ta="center"
                w={180}
                pt={28}
                style={{ borderTop: '1px solid var(--ck-decor)' }}
              >
                {t('Authorised signature')}
              </Text>
            </Group>
          </Card>
        </Grid.Col>
        <Grid.Col span={{ base: 12, lg: 4 }}>
          <Stack gap="lg">
            {!cancelled && (
              <Card>
                <Text size="sm" c="dimmed" fw={500}>
                  {t('Order balance')}
                </Text>
                <Money
                  value={invoice.order_balance}
                  fz={26}
                  fw={600}
                  c={toNumber(invoice.order_balance) > 0 ? 'red.7' : 'slate.9'}
                  style={{ fontVariantNumeric: 'normal' }}
                />
                <Progress
                  mt="sm"
                  size={6}
                  color="green"
                  value={
                    toNumber(invoice.order_paid) + toNumber(invoice.order_balance) > 0
                      ? (toNumber(invoice.order_paid) /
                          (toNumber(invoice.order_paid) + toNumber(invoice.order_balance))) *
                        100
                      : 0
                  }
                  aria-label={t('Paid so far')}
                />
                <Text size="xs" c="dimmed" mt={6}>
                  {t('Rs {{paid}} paid of Rs {{total}}', {
                    paid: formatAmount(invoice.order_paid),
                    total: formatAmount(
                      toNumber(invoice.order_paid) + toNumber(invoice.order_balance),
                    ),
                  })}
                </Text>
              </Card>
            )}
            <Card>
              <KeyValue
                labelWidth={100}
                items={[
                  {
                    label: t('Date'),
                    value: <DualDate ad={invoice.invoice_date} bs={invoice.invoice_date_bs} />,
                  },
                  {
                    label: t('Bill to'),
                    value: (
                      <Stack gap={0}>
                        <Anchor component={Link} to={`/customers/${invoice.customer}`} size="sm">
                          {invoice.customer_name}
                        </Anchor>
                        <Text size="xs" c="dimmed">
                          {[invoice.customer_address, invoice.customer_phone]
                            .filter(Boolean)
                            .join(' · ')}
                        </Text>
                      </Stack>
                    ),
                  },
                  { label: t("Buyer's PAN"), value: invoice.customer_pan || '—' },
                  {
                    label: invoice.orders.length > 1 ? t('Orders') : t('Order'),
                    value: (
                      <Group gap={6}>
                        {(invoice.orders.length ? invoice.orders : [invoice.order]).map((o) => (
                          <Anchor key={o.id} component={Link} to={`/orders/${o.id}`} size="sm">
                            {o.order_no}
                          </Anchor>
                        ))}
                      </Group>
                    ),
                  },
                  {
                    label: t('Issued by'),
                    value: invoice.issued_by.full_name || invoice.issued_by.username,
                  },
                  {
                    label: t('Last printed'),
                    value: formatDateTime(invoice.last_printed_at),
                    hidden: !invoice.last_printed_at,
                  },
                ]}
              />
            </Card>
          </Stack>
        </Grid.Col>
      </Grid>
    </>
  );
}
