import { Group, Stack, Text } from '@mantine/core';
import dayjs from 'dayjs';
import { useTranslation } from 'react-i18next';

import type { OrderDetail } from '@/api/types';
import { SectionCard } from '@/components/SectionCard';
import { formatAmount } from '@/lib/format';

const rupees = (v: string) => `Rs ${formatAmount(v)}`;

interface Event {
  at: string;
  /** Order of events within one day: taken, confirmed, billed, paid, delivered. */
  rank: number;
  /** Payment and invoice dates have no time of day. */
  dateOnly?: boolean;
  text: string;
}

/**
 * What happened to the order, newest first, put together from what the order
 * already carries: when it was taken, confirmed, billed, paid and delivered.
 */
export function OrderHistory({ order }: { order: OrderDetail }) {
  const { t } = useTranslation();
  const who = order.created_by.full_name || order.created_by.username;

  const events: Event[] = [
    {
      at: order.created_at,
      rank: 0,
      text: t('Order taken by {{name}} for {{amount}}', {
        name: who,
        amount: rupees(order.total),
      }),
    },
  ];
  // An order saved straight as confirmed needs no second line.
  if (
    order.confirmed_at &&
    Math.abs(dayjs(order.confirmed_at).diff(order.created_at, 'minute')) >= 1
  )
    events.push({ at: order.confirmed_at, rank: 1, text: t('Order confirmed') });
  for (const inv of order.invoices)
    events.push({
      at: inv.invoice_date,
      rank: 2,
      dateOnly: true,
      text:
        inv.status === 'cancelled'
          ? t('Invoice {{no}} issued, later cancelled', { no: inv.invoice_no })
          : t('Invoice {{no}} issued', { no: inv.invoice_no }),
    });
  for (const p of order.payments)
    events.push({
      at: p.payment_date,
      rank: 3,
      dateOnly: true,
      text:
        (p.status === 'void'
          ? t('{{amount}} received in {{mode}}, receipt {{no}} (void)', {
              amount: rupees(p.amount),
              mode: p.mode_label.toLowerCase(),
              no: p.receipt_no,
            })
          : t('{{amount}} received in {{mode}}, receipt {{no}}', {
              amount: rupees(p.amount),
              mode: p.mode_label.toLowerCase(),
              no: p.receipt_no,
            })) + (p.is_advance ? ` · ${t('advance')}` : ''),
    });
  if (order.delivered_at) events.push({ at: order.delivered_at, rank: 4, text: t('Delivered') });
  if (order.cancelled_at)
    events.push({
      at: order.cancelled_at,
      rank: 5,
      text: order.cancel_reason
        ? t('Cancelled: {{reason}}', { reason: order.cancel_reason })
        : t('Cancelled'),
    });

  // Newest day first; within a day, by what happens later in an order's life.
  const day = (e: Event) => dayjs(e.at).format('YYYY-MM-DD');
  events.sort(
    (a, b) =>
      day(b).localeCompare(day(a)) ||
      b.rank - a.rank ||
      dayjs(b.at).valueOf() - dayjs(a.at).valueOf(),
  );

  return (
    <SectionCard title={t('History')}>
      <Stack gap={10}>
        {events.map((e, i) => (
          <Group key={i} justify="space-between" align="flex-start" wrap="nowrap" gap="md">
            <Group gap={10} wrap="nowrap" align="flex-start" miw={0}>
              <span
                aria-hidden
                style={{
                  width: 8,
                  height: 8,
                  marginTop: 6,
                  borderRadius: 999,
                  flex: 'none',
                  background: 'var(--mantine-color-orange-6)',
                }}
              />
              <Text size="sm">{e.text}</Text>
            </Group>
            <Text size="xs" c="dimmed" style={{ whiteSpace: 'nowrap' }} mt={2}>
              {dayjs(e.at).format(e.dateOnly ? 'D MMM YYYY' : 'D MMM, h:mm A')}
            </Text>
          </Group>
        ))}
      </Stack>
    </SectionCard>
  );
}
