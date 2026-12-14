import { ActionIcon, Card, Group, Progress, Text, UnstyledButton } from '@mantine/core';
import { IconPhone } from '@tabler/icons-react';
import dayjs from 'dayjs';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';

import type { Dashboard } from '@/api/types';
import { EmptyState } from '@/components/EmptyState';
import { bsDayMonth, formatDate, formatQty, formatRupees, toNumber } from '@/lib/format';

import { CardHead } from './CardHead';
import classes from './Dashboard.module.css';

/** "4 months", "3 weeks", "5 days": how long a bill has been due. */
function sinceText(t: TFunction, date: string, today: string): string {
  const days = dayjs(today).diff(dayjs(date), 'day');
  if (days >= 60) return t('{{count}} months', { count: Math.floor(days / 30) });
  if (days >= 14) return t('{{count}} weeks', { count: Math.floor(days / 7) });
  return t('{{count}} days', { count: Math.max(days, 0) });
}

/** Oldest unpaid first, with a button to ring the customer. */
export function DuesFollowUpCard({
  rows,
  today,
}: {
  rows: NonNullable<Dashboard['dues_follow_up']>;
  today: string;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  return (
    <Card className={classes.listCard}>
      <CardHead
        title={t('Dues to follow up')}
        description={t('Oldest unpaid first. Call before they grow.')}
        link={{ to: '/ledger/balances', label: t('All balances') }}
      />
      {rows.length === 0 ? (
        <EmptyState compact title={t('Nobody owes anything')} />
      ) : (
        <div className={classes.rows}>
          {rows.map((d) => (
            <Group key={d.customer_id} gap="sm" wrap="nowrap" className={classes.row}>
              <UnstyledButton
                className={classes.rowMain}
                onClick={() => void navigate(`/customers/${d.customer_id}`)}
              >
                <Text size="sm" fw={500} lineClamp={1}>
                  {d.name}
                </Text>
                <Text size="xs" c="dimmed">
                  {t('Due since {{date}}, {{since}}', {
                    date: bsDayMonth(d.oldest_due_date_bs),
                    since: sinceText(t, d.oldest_due_date, today),
                  })}
                </Text>
              </UnstyledButton>
              <Text size="sm" fw={600} c="red.7" className="num">
                {formatRupees(d.balance)}
              </Text>
              {d.phone ? (
                <ActionIcon
                  component="a"
                  href={`tel:${d.phone}`}
                  variant="default"
                  size={32}
                  radius="md"
                  aria-label={t('Call {{name}}', { name: d.name })}
                >
                  <IconPhone size={16} />
                </ActionIcon>
              ) : (
                <span style={{ width: 32 }} />
              )}
            </Group>
          ))}
        </div>
      )}
    </Card>
  );
}

/** Items under their set level, with how far down they are. */
export function LowStockCard({ items }: { items: NonNullable<Dashboard['low_stock']> }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  return (
    <Card className={classes.listCard}>
      <CardHead
        title={t('Low stock')}
        description={
          items.length ? t('{{count}} items below their level', { count: items.length }) : undefined
        }
        link={{ to: '/inventory', label: t('Inventory') }}
      />
      {items.length === 0 ? (
        <EmptyState compact title={t('Stock levels are fine')} />
      ) : (
        <div className={classes.stockRows}>
          {items.slice(0, 6).map((i) => {
            const share = Math.min(100, (toNumber(i.on_hand) / toNumber(i.low_stock_level)) * 100);
            return (
              <UnstyledButton
                key={i.id}
                className={classes.stockRow}
                onClick={() => void navigate(`/inventory/${i.id}`)}
              >
                <Group justify="space-between" gap="xs" wrap="nowrap" mb={6}>
                  <Text size="sm" fw={500} lineClamp={1}>
                    {i.name}
                  </Text>
                  <Text size="xs" c="dimmed" className="num" style={{ whiteSpace: 'nowrap' }}>
                    {formatQty(i.on_hand)} / {formatQty(i.low_stock_level)} {i.unit}
                  </Text>
                </Group>
                <Progress
                  value={share}
                  size={6}
                  radius="xl"
                  color={share < 25 ? 'red.7' : 'orange.7'}
                  aria-label={t('{{percent}}% of its level', { percent: Math.round(share) })}
                />
              </UnstyledButton>
            );
          })}
        </div>
      )}
    </Card>
  );
}

/** The latest payments, with how much came in over the last two days. */
export function RecentPaymentsCard({
  rows,
  lastTwoDays,
  today,
}: {
  rows: NonNullable<Dashboard['recent_payments']>;
  lastTwoDays?: string;
  today: string;
}) {
  const { t } = useTranslation();
  const when = (date: string) => {
    const days = dayjs(today).diff(dayjs(date), 'day');
    return days === 0 ? t('today') : days === 1 ? t('yesterday') : formatDate(date);
  };
  return (
    <Card className={classes.listCard}>
      <CardHead
        title={t('Recent payments')}
        description={
          lastTwoDays !== undefined
            ? t('{{amount}} in the last 2 days', { amount: formatRupees(lastTwoDays) })
            : undefined
        }
        link={{ to: '/payments', label: t('All') }}
      />
      {rows.length === 0 ? (
        <EmptyState compact title={t('No payments yet')} />
      ) : (
        <div className={classes.rows}>
          {rows.slice(0, 5).map((p) => (
            <Group key={p.id} gap="sm" wrap="nowrap" className={classes.row}>
              <div className={classes.rowMain}>
                <Text size="sm" fw={500} lineClamp={1}>
                  {p.customer}
                </Text>
                <Text size="xs" c="dimmed">
                  {p.mode}, {when(p.payment_date)}
                </Text>
              </div>
              <Text size="sm" fw={600} c="green.8" className="num">
                {formatRupees(p.amount)}
              </Text>
            </Group>
          ))}
        </div>
      )}
    </Card>
  );
}
