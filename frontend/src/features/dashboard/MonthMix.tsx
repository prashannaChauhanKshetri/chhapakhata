import { useTranslation } from 'react-i18next';

import type { Dashboard } from '@/api/types';
import { DonutCard } from '@/components/DonutCard';
import { CATEGORICAL, categoryColor, foldOther, OTHER, STATUS } from '@/lib/chartColors';
import { formatNPRCompact, formatRupees, plural, toNumber } from '@/lib/format';

import classes from './Dashboard.module.css';

type Month = NonNullable<Dashboard['month']>;

/**
 * Order status → colour. Done and cancelled wear their status colours; the
 * stages in between take distinct chart hues so neighbours never look alike.
 */
const STATUS_COLOR: Record<string, string> = {
  quotation: STATUS.neutral,
  confirmed: STATUS.info,
  in_production: CATEGORICAL[3],
  ready: CATEGORICAL[0],
  delivered: STATUS.good,
  cancelled: STATUS.danger,
};

/** Short names for kinds of stock, to fit beside a donut. */
export const KIND_LABEL: Record<string, string> = {
  roll_media: 'Flex and vinyl',
  ink: 'Ink',
  eyelets: 'Eyelets',
  frame: 'Frame material',
  standee: 'Standees',
  other: 'Other stock',
};

const short = (value: number) => formatNPRCompact(value).replace('Rs. ', '');

/** Biggest first, past the fourth folded into "Other", coloured in fixed order. */
function categories(rows: { label: string; value: number }[], other: string) {
  return foldOther(rows, other).map((r, i) => ({
    ...r,
    color: r.label === other ? OTHER : categoryColor(i),
  }));
}

/**
 * This BS month at a glance (owner): money in by payment mode, orders by
 * status, and what the stock on hand is worth.
 */
export function MonthMix({ month, tracksProduction }: { month: Month; tracksProduction: boolean }) {
  const { t } = useTranslation();

  const modes = categories(
    month.payment_modes.map((m) => ({ label: m.mode, value: toNumber(m.amount) })),
    t('Other'),
  );
  const collected = modes.reduce((sum, m) => sum + m.value, 0);
  const payments = month.payment_modes.reduce((sum, m) => sum + m.count, 0);

  const orders = month.orders_by_status
    // Without production tracking, orders go straight from confirmed to delivered.
    .filter((s) => tracksProduction || (s.status !== 'in_production' && s.status !== 'ready'))
    .map((s) => ({ label: t(s.label), value: s.count, color: STATUS_COLOR[s.status] ?? OTHER }))
    .sort((a, b) => b.value - a.value);
  const orderCount = orders.reduce((sum, s) => sum + s.value, 0);

  const stock = month.stock_value;
  const kinds = categories(
    stock.by_kind.map((k) => ({
      label: t(KIND_LABEL[k.kind] ?? k.label),
      value: toNumber(k.value),
    })),
    t('Other'),
  );

  return (
    <div className={classes.rowThree}>
      <DonutCard
        title={t('Money in this month')}
        description={t('{{count}} payments, by how they paid', { count: payments })}
        segments={modes}
        centre={short(collected)}
        centreCaption={t('collected')}
        format={formatRupees}
        emptyTitle={t('No payments yet this month')}
      />
      <DonutCard
        title={t('Orders this month')}
        description={t('Where the {{count}} orders are now', { count: orderCount })}
        segments={orders}
        centre={String(orderCount)}
        centreCaption={t('orders')}
        format={(v) => plural(v, t('order'), t('orders'))}
        emptyTitle={t('No orders yet this month')}
      />
      <DonutCard
        title={t('Stock value')}
        description={
          stock.unpriced_items > 0
            ? t('{{count}} items at buying price; {{unpriced}} never bought here', {
                count: stock.items - stock.unpriced_items,
                unpriced: stock.unpriced_items,
              })
            : t('{{count}} items, at buying price', { count: stock.items })
        }
        segments={kinds}
        centre={short(toNumber(stock.total))}
        centreCaption={t('in stock')}
        format={formatRupees}
        emptyTitle={t('No purchases recorded yet')}
      />
    </div>
  );
}
