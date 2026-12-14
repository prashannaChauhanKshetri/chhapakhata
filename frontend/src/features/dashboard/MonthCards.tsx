import { Card, Group, Text } from '@mantine/core';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { Bar, BarChart, Line, LineChart, ResponsiveContainer, Tooltip, YAxis } from 'recharts';

import type { Dashboard } from '@/api/types';
import { CATEGORICAL, SEQUENTIAL } from '@/lib/chartColors';
import { formatRupees, toNumber } from '@/lib/format';

import classes from './Dashboard.module.css';

type Month = NonNullable<Dashboard['month']>;
type Daily = Month['daily'];

/**
 * Days grouped into at most `max` runs, so a small chart has a few clear marks
 * instead of thirty specks. Each run is named by its first and last BS day.
 */
function groupDays(daily: Daily, key: 'sales' | 'collected', max = 8) {
  const size = Math.max(1, Math.ceil(daily.length / max));
  const out: { label: string; value: number }[] = [];
  for (let i = 0; i < daily.length; i += size) {
    const run = daily.slice(i, i + size);
    const first = Number(run[0].date_bs.slice(8));
    const last = Number(run[run.length - 1].date_bs.slice(8));
    out.push({
      label: first === last ? String(first) : `${first}–${last}`,
      value: run.reduce((sum, d) => sum + d[key], 0),
    });
  }
  return out;
}

function SmallTip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: { payload: { label: string; value: number } }[];
}) {
  if (!active || !payload?.length) return null;
  const p = payload[0].payload;
  return (
    <div className={classes.tip}>
      <Text size="xs" c="dimmed">
        {p.label}
      </Text>
      <Text size="sm" fw={600} className="num">
        {formatRupees(p.value)}
      </Text>
    </div>
  );
}

function FigureCard({
  label,
  value,
  sub,
  to,
  children,
}: {
  label: string;
  value: ReactNode;
  sub?: ReactNode;
  to?: string;
  children?: ReactNode;
}) {
  return (
    <Card className={classes.figureCard}>
      {to ? (
        <Link to={to} className={classes.figureLink}>
          {label}
        </Link>
      ) : (
        <Text size="sm" c="slate.7" fw={500}>
          {label}
        </Text>
      )}
      <Text className={classes.bigValue}>{value}</Text>
      {sub && (
        <Text size="xs" c="dimmed" mt={4}>
          {sub}
        </Text>
      )}
      <div className={classes.figureChart}>{children}</div>
    </Card>
  );
}

/** Invoiced this month, against the same days of last month, with its shape. */
export function SalesMonthCard({ month }: { month: Month }) {
  const { t } = useTranslation();
  const sales = toNumber(month.sales);
  const before = toNumber(month.sales_previous);
  const change = before > 0 ? Math.round(((sales - before) / before) * 100) : null;
  const points = groupDays(month.daily, 'sales');
  return (
    <FigureCard
      label={t('Sales this month')}
      value={formatRupees(sales)}
      to="/invoices"
      sub={
        change === null ? (
          t('Invoiced since the 1st')
        ) : (
          <>
            <Text span size="xs" fw={600} c={change >= 0 ? 'green.7' : 'red.7'}>
              {change >= 0 ? '+' : '−'}
              {Math.abs(change)}%
            </Text>{' '}
            {t('on {{month}}, same days', { month: t(month.previous_month) })}
          </>
        )
      }
    >
      <ResponsiveContainer width="100%" height={96}>
        <LineChart data={points} margin={{ top: 8, right: 6, bottom: 4, left: 6 }}>
          <YAxis hide domain={[0, 'dataMax']} />
          <Tooltip content={<SmallTip />} cursor={false} />
          <Line
            dataKey="value"
            stroke={CATEGORICAL[0]}
            strokeWidth={2}
            dot={{ r: 4, fill: '#fff', stroke: CATEGORICAL[0], strokeWidth: 2 }}
            activeDot={{ r: 5 }}
            isAnimationActive={false}
          />
        </LineChart>
      </ResponsiveContainer>
    </FigureCard>
  );
}

/** Money received this month, as a share of what was billed, with its shape. */
export function CollectedMonthCard({ month }: { month: Month }) {
  const { t } = useTranslation();
  const collected = toNumber(month.collected);
  const sales = toNumber(month.sales);
  const points = groupDays(month.daily, 'collected');
  return (
    <FigureCard
      label={t('Collected this month')}
      value={formatRupees(collected)}
      to="/payments"
      sub={
        sales > 0 ? (
          <>
            <Text span size="xs" fw={600} c="slate.9">
              {Math.round((collected / sales) * 100)}%
            </Text>{' '}
            {t("of this month's bills")}
          </>
        ) : (
          t('Received since the 1st')
        )
      }
    >
      <ResponsiveContainer width="100%" height={96}>
        <BarChart
          data={points}
          margin={{ top: 8, right: 0, bottom: 0, left: 0 }}
          barCategoryGap={6}
        >
          <YAxis hide domain={[0, 'dataMax']} />
          <Tooltip content={<SmallTip />} cursor={{ fill: 'rgba(234, 88, 12, 0.08)' }} />
          <Bar
            dataKey="value"
            fill={CATEGORICAL[0]}
            radius={[4, 4, 0, 0]}
            minPointSize={2}
            isAnimationActive={false}
          />
        </BarChart>
      </ResponsiveContainer>
    </FigureCard>
  );
}

export const AGE_LABEL: Record<string, string> = {
  '0-30': '0–30 days',
  '31-60': '31–60 days',
  '61-90': '61–90 days',
  '90+': 'Over 90 days',
};

/** What customers owe today, split by how long it has been owed. */
export function DuesCard({
  dues,
  byAge,
}: {
  dues: NonNullable<Dashboard['dues']>;
  byAge: Month['dues_by_age'];
}) {
  const { t } = useTranslation();
  const total = byAge.reduce((sum, a) => sum + toNumber(a.amount), 0);
  return (
    <FigureCard
      label={t('Dues to collect')}
      value={formatRupees(dues.total)}
      to="/reports/pending-dues"
      sub={t('{{count}} customers owe you', { count: dues.customers })}
    >
      {total > 0 && (
        <div className={classes.ageBar} role="img" aria-label={t('Dues by age')}>
          {byAge.map((a, i) =>
            toNumber(a.amount) > 0 ? (
              <span
                key={a.label}
                style={{
                  flexGrow: toNumber(a.amount),
                  background: i === byAge.length - 1 ? '#B91C1C' : SEQUENTIAL[i],
                }}
              />
            ) : null,
          )}
        </div>
      )}
      <div className={classes.ageRows}>
        {byAge.map((a, i) => (
          <Group key={a.label} justify="space-between" gap="xs" wrap="nowrap">
            <Group gap={8} wrap="nowrap">
              <span
                className={classes.swatch}
                style={{ background: i === byAge.length - 1 ? '#B91C1C' : SEQUENTIAL[i] }}
              />
              <Text size="xs" c="slate.7">
                {t(AGE_LABEL[a.label] ?? a.label)}
              </Text>
            </Group>
            <Text
              size="xs"
              fw={500}
              className="num"
              c={i === byAge.length - 1 && toNumber(a.amount) > 0 ? 'red.7' : undefined}
            >
              {formatRupees(a.amount)}
            </Text>
          </Group>
        ))}
      </div>
    </FigureCard>
  );
}
