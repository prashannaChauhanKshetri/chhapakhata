import { Group, Progress, RingProgress, Stack, Text } from '@mantine/core';
import { useQueries, useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';

import { apiGet } from '@/api/http';
import type { components } from '@/api/schema';
import type { DateConversion, Payroll } from '@/api/types';
import { BarsCard } from '@/components/BarsCard';
import { DonutCard } from '@/components/DonutCard';
import { SectionCard } from '@/components/SectionCard';
import { CATEGORICAL, STATUS } from '@/lib/chartColors';
import {
  BS_MONTHS,
  compactTick,
  formatNPRCompact,
  formatRupees,
  lastBsMonths,
  toNumber,
} from '@/lib/format';

export type MonthRegister = components['schemas']['MonthRegister'];
type RegisterRow = components['schemas']['RegisterRow'];

/** This month's register: the same query the register card uses, so it loads once. */
export function useThisMonthRegister() {
  return useQuery({
    queryKey: ['staff', 'register', null],
    queryFn: () => apiGet<MonthRegister>('/api/v1/attendance/month/'),
  });
}

/** The last six BS months as "YYYY-MM", oldest first; empty until today is known. */
function useSixMonths(): string[] {
  const { data: today } = useQuery({
    queryKey: ['today'],
    queryFn: () => apiGet<DateConversion>('/api/v1/utils/date/'),
    staleTime: 5 * 60_000,
  });
  return today ? lastBsMonths(today.bs) : [];
}

const monthName = (m: string) => BS_MONTHS[Number(m.slice(5)) - 1] ?? m;

/** Days worked so far this month for one row: present and absent days up to today. */
function soFar(row: RegisterRow, register: MonthRegister) {
  let present = 0;
  let absent = 0;
  row.cells.forEach((c, i) => {
    if (register.days[i].date > register.today) return;
    if (c.status === 'present') present += 1;
    if (c.status === 'absent') absent += 1;
  });
  return { present, absent, days: present + absent };
}

/** How much of the month so far each worker came in, and the team as a whole. */
export function TeamAttendanceCard({ register }: { register: MonthRegister }) {
  const { t } = useTranslation();
  const rows = register.rows.map((row) => ({ row, ...soFar(row, register) }));
  const present = rows.reduce((s, r) => s + r.present, 0);
  const days = rows.reduce((s, r) => s + r.days, 0);
  const share = days ? Math.round((present / days) * 100) : 0;
  const working = Math.max(0, ...rows.map((r) => r.days));
  const name = register.label.split(' ')[0];
  return (
    <SectionCard
      title={t('Team attendance')}
      description={t('{{month}} so far: {{count}} working days', { month: name, count: working })}
    >
      <Group gap="xl" wrap="nowrap" align="center">
        <RingProgress
          size={132}
          thickness={12}
          roundCaps
          sections={[{ value: share, color: CATEGORICAL[1] }]}
          rootColor="var(--ck-subtle)"
          label={
            <Stack gap={0} align="center">
              <Text fw={700} size="xl" className="num">
                {days ? `${share}%` : '—'}
              </Text>
              <Text size="xs" c="dimmed">
                {t('present')}
              </Text>
            </Stack>
          }
        />
        <Stack gap="sm" style={{ flex: 1, minWidth: 0 }}>
          {rows.map(({ row, present: p, absent: a, days: d }) => {
            const notes = [
              a ? t('{{count}} absent', { count: a }) : null,
              row.worked ? t('{{count}} Saturdays worked', { count: row.worked }) : null,
            ].filter(Boolean);
            return (
              <div key={row.staff.id}>
                <Group justify="space-between" wrap="nowrap" gap="sm" align="flex-end">
                  <div style={{ minWidth: 0 }}>
                    <Text size="sm" fw={500} truncate>
                      {row.staff.name}
                    </Text>
                    <Text size="xs" c="dimmed" truncate>
                      {notes.length ? notes.join(', ') : t('No days missed')}
                    </Text>
                  </div>
                  <Text size="sm" className="num" style={{ whiteSpace: 'nowrap' }}>
                    {t('{{a}} of {{b}}', { a: p, b: d })}
                  </Text>
                </Group>
                <Progress
                  mt={6}
                  size="sm"
                  value={d ? (p / d) * 100 : 0}
                  color={CATEGORICAL[1]}
                  bg="var(--ck-subtle)"
                  aria-label={t('{{name}}: {{a}} of {{b}} days', {
                    name: row.staff.name,
                    a: p,
                    b: d,
                  })}
                />
              </div>
            );
          })}
        </Stack>
      </Group>
    </SectionCard>
  );
}

/**
 * Days absent across the team for the last six BS months. Past months are
 * read once and kept a while; this month comes from the live register.
 */
export function AbsentByMonthCard({ register }: { register: MonthRegister }) {
  const { t } = useTranslation();
  const months = useSixMonths();
  const past = months.slice(0, -1);
  const results = useQueries({
    queries: past.map((m) => ({
      queryKey: ['staff-history', 'register', m],
      queryFn: () => apiGet<MonthRegister>('/api/v1/attendance/month/', { month: m }),
      staleTime: 10 * 60_000,
    })),
  });
  const absentIn = (r?: MonthRegister) => r?.rows.reduce((s, row) => s + row.absent, 0) ?? 0;
  const data = months.map((m, i) => {
    const last = i === months.length - 1;
    return {
      label: monthName(m),
      tip: last ? t('{{month}} so far', { month: monthName(m) }) : monthName(m),
      absent: last ? absentIn(register) : absentIn(results[i]?.data),
    };
  });
  return (
    <BarsCard
      title={t('Days absent by month')}
      description={t('Whole team, last 6 months')}
      data={data}
      series={[{ key: 'absent', label: t('Days absent'), color: CATEGORICAL[0] }]}
      format={(v) => t('{{count}} days', { count: v })}
      highlight={months.length - 1}
      height={170}
    />
  );
}

/** Where this month's salary goes: paid, still payable, and advances deducted. */
export function SalaryMixCard({ payroll }: { payroll: Payroll }) {
  const { t } = useTranslation();
  const paid = toNumber(payroll.total_paid);
  const toPay = Math.max(0, toNumber(payroll.total_net) - paid);
  const advances = payroll.rows.reduce((s, r) => s + toNumber(r.advances_total), 0);
  const total = paid + toPay + advances;
  const name = payroll.label.split(' ')[0];
  return (
    <DonutCard
      title={t('{{month}} salary', { month: name })}
      description={t('{{amount}} in all, after absences and Saturdays', {
        amount: formatRupees(total),
      })}
      segments={[
        { label: t('Paid'), value: paid, color: CATEGORICAL[1] },
        { label: t('Still to pay'), value: toPay, color: CATEGORICAL[0] },
        { label: t('Advances deducted'), value: advances, color: CATEGORICAL[2] },
      ].filter((s) => s.value > 0)}
      centre={formatNPRCompact(total).replace('Rs. ', '')}
      centreCaption={t('this month')}
      format={formatRupees}
      emptyTitle={t('No salary for this month yet')}
    />
  );
}

/** Splits the team's unpaid salary into earlier arrears and this month's pay. */
export function SalaryOutstandingCard({ payroll }: { payroll: Payroll }) {
  const { t } = useTranslation();
  const previous = toNumber(payroll.total_previous_unpaid);
  const total = toNumber(payroll.total_outstanding);
  const current = Math.max(0, total - previous);
  return (
    <DonutCard
      title={t('Total outstanding')}
      description={t('Salary arrears plus this month’s unpaid net salary')}
      segments={[
        { label: t('Salary arrears'), value: previous, color: STATUS.danger },
        { label: t('To pay this month'), value: current, color: CATEGORICAL[0] },
      ]}
      centre={formatNPRCompact(total).replace('Rs. ', '')}
      centreCaption={t('Still to pay')}
      format={formatRupees}
      emptyTitle={t('No salary currently unpaid')}
    />
  );
}

/** Net salary payable to the whole team for the last six BS months. */
export function SalaryByMonthCard({ payroll }: { payroll: Payroll }) {
  const { t } = useTranslation();
  const months = useSixMonths();
  const current = `${payroll.year}-${String(payroll.month).padStart(2, '0')}`;
  const results = useQueries({
    queries: months
      .filter((m) => m !== current)
      .map((m) => ({
        queryKey: ['staff-history', 'salary', m],
        queryFn: () => apiGet<Payroll>('/api/v1/salary/', { month: m }),
        staleTime: 10 * 60_000,
      })),
  });
  const byMonth = new Map(
    results.map((r) => [
      r.data && `${r.data.year}-${String(r.data.month).padStart(2, '0')}`,
      r.data,
    ]),
  );
  byMonth.set(current, payroll);
  const data = months.map((m, i) => ({
    label: monthName(m),
    tip: i === months.length - 1 ? t('{{month}} so far', { month: monthName(m) }) : monthName(m),
    net: toNumber(byMonth.get(m)?.total_net),
  }));
  return (
    <BarsCard
      title={t('Salary by month')}
      description={t('Net salary payable for the whole team, last 6 months')}
      data={data}
      series={[{ key: 'net', label: t('Net salary payable'), color: CATEGORICAL[0] }]}
      format={formatRupees}
      tick={compactTick}
      highlight={months.indexOf(current)}
      height={170}
    />
  );
}
