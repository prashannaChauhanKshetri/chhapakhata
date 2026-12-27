import {
  ActionIcon,
  Badge,
  Button,
  Card,
  Group,
  Menu,
  SimpleGrid,
  Stack,
  Text,
  Tooltip,
} from '@mantine/core';
import {
  IconCalendarMonth,
  IconCash,
  IconChevronLeft,
  IconChevronRight,
  IconDots,
  IconPrinter,
  IconArrowBackUp,
  IconCheck,
  IconPlus,
  IconTrash,
} from '@tabler/icons-react';
import { useMediaQuery } from '@mantine/hooks';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';

import { api, unwrap } from '@/api/client';
import { openFile } from '@/api/files';
import { apiGet } from '@/api/http';
import type { MonthSheet, Payroll } from '@/api/types';
import { DataTable } from '@/components/DataTable';
import { Money } from '@/components/Money';
import { QueryError } from '@/components/QueryError';
import { openReasonModal } from '@/components/ReasonModal';
import { SectionCard } from '@/components/SectionCard';
import { StatCard } from '@/components/StatCard';
import { notifyError, notifySuccess } from '@/lib/forms';
import { BS_MONTHS, formatAmount, formatNPR, toNumber } from '@/lib/format';
import { PAYMENT_MODES } from '@/lib/status';

import { openAttendanceCalendar } from './AttendanceCalendar';
import { SalaryByMonthCard, SalaryMixCard, SalaryOutstandingCard } from './StaffCharts';
import {
  openAdvanceForm,
  openPayPreviousSalary,
  openPaySalary,
  openSettleSalary,
} from './StaffForms';
import classes from './SalaryTab.module.css';

/** "2083-08-07" → "7 Mangsir". */
const bsDayMonth = (bs: string | null) =>
  bs ? `${Number(bs.slice(8))} ${BS_MONTHS[Number(bs.slice(5, 7)) - 1] ?? ''}`.trim() : '';

const monthParam = (year: number, month: number) => `${year}-${String(month).padStart(2, '0')}`;

const unpaidBalanceOf = (payment: MonthSheet['payment']) =>
  toNumber((payment as { unpaid_balance?: string } | null)?.unpaid_balance ?? 0);

/** What makes up one worker's pay for the month, line by line, as on the slip. */
function Breakdown({
  sheet,
  month,
  onChanged,
}: {
  sheet: MonthSheet;
  month: string;
  onChanged: () => void;
}) {
  const { t } = useTranslation();
  const paid = !!sheet.payment;
  const removeAdvance = async (id: number) => {
    try {
      await unwrap(api.DELETE('/api/v1/staff-advances/{id}/', { params: { path: { id } } }));
      notifySuccess(t('Advance removed'));
      onChanged();
    } catch (e) {
      notifyError(e, t('Could not remove the advance'));
    }
  };
  const line = (label: React.ReactNode, amount: React.ReactNode, detail?: React.ReactNode) => (
    <Group justify="space-between" align="flex-start" wrap="nowrap" gap="md">
      <div style={{ minWidth: 0 }}>
        <Text size="sm">{label}</Text>
        {detail && (
          <Text size="xs" c="dimmed">
            {detail}
          </Text>
        )}
      </div>
      <Text size="sm" className="num" style={{ whiteSpace: 'nowrap' }}>
        {amount}
      </Text>
    </Group>
  );
  return (
    <Stack gap={8} px="var(--ck-card-pad)" py="sm" bg="slate.0">
      {sheet.prior_unpaid_months.length > 0 && (
        <Stack gap={6} pb="xs">
          <Text size="sm" fw={600}>
            {t('Salary arrears from earlier months')}
          </Text>
          {sheet.prior_unpaid_months.map((month) => (
            <Group key={`${month.year}-${month.month}`} justify="space-between">
              <Text size="sm">{month.label}</Text>
              <Money value={month.amount} />
            </Group>
          ))}
          <Group
            justify="space-between"
            pt={6}
            style={{ borderTop: '1px solid var(--mantine-color-slate-3)' }}
          >
            <Text size="sm" fw={600}>
              {t('Salary arrears total')}
            </Text>
            <Money value={sheet.previous_unpaid_total} fw={600} />
          </Group>
        </Stack>
      )}
      {line(
        sheet.days_ahead > 0 && !sheet.payment
          ? t('Salary to date ({{n}} of {{days}} days)', {
              n: sheet.days_employed,
              days: sheet.days_in_month,
            })
          : t('Salary ({{n}} of {{days}} days)', {
              n: sheet.days_employed,
              days: sheet.days_in_month,
            }),
        formatAmount(sheet.base_pay),
        t('One day = {{rate}}', { rate: formatNPR(sheet.day_rate) }),
      )}
      {sheet.absent_dates.length > 0 &&
        line(
          t('Days absent: {{n}}', { n: sheet.absent_dates.length }),
          `− ${formatAmount(sheet.absent_deduction)}`,
          sheet.absent_dates.map((d) => d.bs).join(', '),
        )}
      {sheet.worked_dates.length > 0 &&
        line(
          t('Saturdays worked: {{n}}', { n: sheet.worked_dates.length }),
          `+ ${formatAmount(sheet.holiday_pay)}`,
          `${sheet.worked_dates.map((d) => d.bs).join(', ')} · ${t('{{rate}} each', { rate: formatNPR(sheet.holiday_rate) })}`,
        )}
      {line(t('Salary earned'), formatAmount(sheet.earned))}
      {toNumber(sheet.opening_balance) !== 0 &&
        line(
          t('Balance up to {{month}}', { month: sheet.opening_label }),
          toNumber(sheet.opening_balance) > 0
            ? `+ ${formatAmount(sheet.opening_balance)}`
            : `− ${formatAmount(Math.abs(toNumber(sheet.opening_balance)))}`,
          toNumber(sheet.opening_balance) > 0
            ? t('Owed to the worker from before')
            : t('Owed by the worker from before (old advance)'),
        )}
      {sheet.advances.map((a) => (
        <Group key={a.id} justify="space-between" wrap="nowrap" gap="md">
          <div style={{ minWidth: 0 }}>
            <Text size="sm">
              {a.carried
                ? t('Advance balance carried forward')
                : t('Salary advance paid on {{date}}', { date: a.date_bs })}
            </Text>
            {!a.carried && (
              <Text size="xs" c="dimmed">
                {a.mode
                  ? t('Paid by {{mode}}', {
                      mode: t(PAYMENT_MODES.find((mode) => mode.value === a.mode)?.label ?? a.mode),
                    })
                  : t('Payment method not recorded')}
              </Text>
            )}
            {a.given_by_name && (
              <Text size="xs" c="dimmed">
                {t('Recorded by {{name}}', { name: a.given_by_name })}
              </Text>
            )}
            {a.note && (
              <Text size="xs" c="dimmed">
                {a.note}
              </Text>
            )}
          </div>
          <Group gap={4} wrap="nowrap">
            <Text size="sm" className="num">
              − {formatAmount(a.amount)}
            </Text>
            {!paid && !a.carried && (
              <Tooltip label={t('Remove this advance')}>
                <ActionIcon
                  size="sm"
                  color="red"
                  onClick={() => void removeAdvance(a.id)}
                  aria-label={t('Remove this advance')}
                >
                  <IconTrash size={14} />
                </ActionIcon>
              </Tooltip>
            )}
          </Group>
        </Group>
      ))}
      <Group
        justify="space-between"
        pt={6}
        style={{ borderTop: '1px solid var(--mantine-color-slate-3)' }}
      >
        <Text fw={600}>{t('Net salary payable')}</Text>
        <Money value={sheet.net} fw={600} />
      </Group>
      {sheet.payment && (
        <>
          <Group justify="space-between">
            <Text size="sm">{t('Salary paid so far')}</Text>
            <Money value={sheet.payment.net_paid} />
          </Group>
          {unpaidBalanceOf(sheet.payment) > 0 && (
            <Group justify="space-between">
              <Text size="sm">{t('Salary balance unpaid')}</Text>
              <Money value={unpaidBalanceOf(sheet.payment)} />
            </Group>
          )}
          <Text size="xs" c="dimmed">
            {t('Last payment on {{date}} BS · {{mode}} · by {{who}}', {
              date: sheet.payment.paid_on_bs,
              mode: sheet.payment.mode_label,
              who: sheet.payment.paid_by_name,
            })}
          </Text>
        </>
      )}
      {toNumber(sheet.total_outstanding) > 0 && (
        <Group
          justify="space-between"
          pt={6}
          style={{ borderTop: '1px solid var(--mantine-color-slate-3)' }}
        >
          <div>
            <Text fw={600}>
              {sheet.days_ahead > 0 && !paid ? t('Total accrued to date') : t('Total outstanding')}
            </Text>
            {sheet.days_ahead > 0 && !paid && (
              <Text size="xs" c="dimmed">
                {t('Includes this month’s pay so far')}
              </Text>
            )}
          </div>
          <Money value={sheet.total_outstanding} fw={700} />
        </Group>
      )}
      {!paid && sheet.days_ahead > 0 && (
        <Text size="xs" c="dimmed">
          {t('{{n}} more days are added as they pass. Pay after the month ends.', {
            n: sheet.days_ahead,
          })}
        </Text>
      )}
      {sheet.notes.map((note) => (
        <Text key={note} size="xs" c="blue.8">
          {note}
        </Text>
      ))}
      <Button
        variant="default"
        size="xs"
        w="fit-content"
        leftSection={<IconCalendarMonth size={14} />}
        onClick={() => openAttendanceCalendar(sheet.staff, month)}
      >
        {t('Days of {{name}}', { name: sheet.staff.name })}
      </Button>
    </Stack>
  );
}

export function SalaryTab() {
  const { t } = useTranslation();
  const client = useQueryClient();
  const wide = useMediaQuery('(min-width: 48em)');
  const [month, setMonth] = useState<string | null>(null); // null: this month
  const { data, error, refetch, isFetching } = useQuery({
    queryKey: ['staff', 'salary', month],
    queryFn: () => apiGet<Payroll>('/api/v1/salary/', month ? { month } : undefined),
  });
  const refresh = () => void client.invalidateQueries({ queryKey: ['staff'] });

  const undo = (sheet: MonthSheet) =>
    openReasonModal({
      title: t('Undo salary payment'),
      message: t(
        'The payment of {{amount}} to {{name}} is removed and the month opens again for changes.',
        { amount: formatNPR(sheet.net), name: sheet.staff.name },
      ),
      confirmLabel: t('Undo payment'),
      onConfirm: async (reason) => {
        await unwrap(
          api.POST('/api/v1/salary-payments/{id}/undo/', {
            params: { path: { id: sheet.payment!.id } },
            body: { reason },
          }),
        );
        refresh();
        notifySuccess(t('Payment undone'));
      },
    });

  if (error) return <QueryError error={error} onRetry={() => void refetch()} />;

  const rows = data?.rows ?? [];
  const unpaid = rows.filter(
    (r) =>
      !r.payment && (r.days_employed > 0 || r.days_ahead > 0 || toNumber(r.opening_balance) !== 0),
  );
  const paidCount = rows.filter((r) => r.payment).length;
  const advances = rows.reduce((sum, r) => sum + toNumber(r.advances_total), 0);
  const monthDays = rows[0]?.days_in_month ?? 0;
  let saturdays = 0;
  if (data) {
    for (
      let d = new Date(`${data.start}T00:00:00`);
      d <= new Date(`${data.end}T00:00:00`);
      d.setDate(d.getDate() + 1)
    ) {
      if (d.getDay() === 6) saturdays += 1;
    }
  }
  const payable = (r: MonthSheet) =>
    !r.payment && (r.days_employed > 0 || r.days_ahead > 0 || toNumber(r.opening_balance) !== 0);
  return (
    <Stack gap="md">
      <Group gap="sm" wrap="nowrap">
        <Tooltip label={data?.previous.label}>
          <ActionIcon
            variant="default"
            size={36}
            disabled={!data}
            onClick={() => data && setMonth(monthParam(data.previous.year, data.previous.month))}
            aria-label={t('Previous month')}
          >
            <IconChevronLeft size={18} />
          </ActionIcon>
        </Tooltip>
        <Text fw={600} fz={22} miw={150} ta="center" className="num">
          {data?.label ?? '…'}
        </Text>
        <Tooltip label={data?.next?.label ?? t('Not started yet')}>
          <ActionIcon
            variant="default"
            size={36}
            disabled={!data?.next}
            onClick={() => data?.next && setMonth(monthParam(data.next.year, data.next.month))}
            aria-label={t('Next month')}
          >
            <IconChevronRight size={18} />
          </ActionIcon>
        </Tooltip>
        {data && (
          <Text size="sm" c="dimmed" visibleFrom="xs">
            {t('{{count}} days', { count: monthDays })},{' '}
            {t('{{count}} Saturdays off', { count: saturdays })}
          </Text>
        )}
      </Group>

      <SimpleGrid cols={{ base: 1, xs: 2, xl: 4 }} spacing="md">
        <StatCard
          label={t('Unpaid this month')}
          value={formatNPR(toNumber(data?.total_net) - toNumber(data?.total_paid))}
          hint={t('{{n}} not paid yet', { n: unpaid.length })}
          loading={!data}
          icon={<IconCash size={18} />}
          accent="orange"
        />
        <StatCard
          label={t('Salary arrears')}
          value={formatNPR(data?.total_previous_unpaid)}
          hint={t('Unpaid salary from earlier months')}
          loading={!data}
          icon={<IconArrowBackUp size={18} />}
          accent="red"
        />
        <StatCard
          label={t('Total outstanding')}
          value={formatNPR(data?.total_outstanding)}
          hint={
            rows.some((r) => !r.payment && r.days_ahead > 0)
              ? t('Includes this month’s pay so far')
              : unpaid.length > 0
                ? t('Salary arrears plus this month’s unpaid net salary')
                : t('Earlier unpaid salary only')
          }
          loading={!data}
          icon={<IconCash size={18} />}
          accent="orange"
        />
        <StatCard
          label={t('Salary paid this month')}
          value={formatNPR(data?.total_paid)}
          hint={t('{{n}} paid', { n: paidCount })}
          loading={!data}
          icon={<IconCheck size={18} />}
          accent="green"
        />
      </SimpleGrid>
      {data && (
        <Group justify="space-between" wrap="wrap" px="sm" py="xs" bg="slate.0" bdrs="sm">
          <Text size="sm" c="dimmed">
            {t('Salary advances deducted in {{month}}', { month: data.label })}
          </Text>
          <Text size="sm" fw={600} className="num">
            {formatNPR(advances)}
          </Text>
          {rows.some((r) => r.advances.some((a) => a.carried)) && (
            <Text size="xs" c="dimmed" w="100%">
              {t('Includes advance balances carried forward from prior months.')}
            </Text>
          )}
        </Group>
      )}

      {wide && data && rows.length > 0 && (
        <Stack gap="md">
          <div className={classes.charts}>
            <SalaryOutstandingCard payroll={data} />
            <SalaryMixCard payroll={data} />
          </div>
          <SalaryByMonthCard payroll={data} />
        </Stack>
      )}

      {rows.some((r) => !r.payment && r.days_ahead > 0) && (
        <Text size="sm" c="dimmed">
          {t(
            '{{month}} is still in progress. Salary earned grows each day; money paid before payroll is recorded as a salary advance.',
            { month: data?.label },
          )}
        </Text>
      )}
      <Card padding={0}>
        <DataTable<MonthSheet>
          minHeight={160}
          records={rows}
          fetching={isFetching && !data}
          idAccessor={(r) => r.staff.id}
          phoneAside="total_outstanding"
          noRecordsText={t('No staff worked in this month')}
          rowExpansion={{
            content: ({ record }) => (
              <Breakdown
                sheet={record}
                month={monthParam(data!.year, data!.month)}
                onChanged={refresh}
              />
            ),
          }}
          columns={[
            {
              accessor: 'staff',
              title: t('Staff'),
              footer: rows.length > 0 && (
                <Text size="sm" fw={600}>
                  {t('Total')}
                </Text>
              ),
              render: (r) => (
                <div>
                  <Text size="sm" fw={500}>
                    {r.staff.name}
                  </Text>
                  {r.staff.job_title && (
                    <Text size="xs" c="dimmed">
                      {r.staff.job_title}
                    </Text>
                  )}
                </div>
              ),
            },
            {
              accessor: 'status',
              title: t('Status'),
              render: (r) =>
                r.payment ? (
                  unpaidBalanceOf(r.payment) > 0 ? (
                    <Badge color="yellow">{t('Part paid')}</Badge>
                  ) : (
                    <Badge color="green">{t('Paid')}</Badge>
                  )
                ) : r.prior_unpaid_months.length > 0 && r.days_employed === 0 ? (
                  <Badge color="orange">{t('Prior balance')}</Badge>
                ) : (
                  <Badge color="amber">{t('Not paid')}</Badge>
                ),
            },
            {
              accessor: 'previous_unpaid_total',
              title: t('Salary arrears'),
              textAlign: 'right',
              render: (r) =>
                toNumber(r.previous_unpaid_total) ? (
                  <Money value={r.previous_unpaid_total} prefix={false} size="sm" />
                ) : (
                  '—'
                ),
              footer: rows.length > 0 && (
                <Text size="sm" fw={600} className="num">
                  {formatAmount(data?.total_previous_unpaid ?? 0)}
                </Text>
              ),
            },
            {
              accessor: 'earned',
              title: t('Salary earned'),
              textAlign: 'right',
              render: (r) => <Money value={r.earned} prefix={false} size="sm" />,
              footer: rows.length > 0 && (
                <Text size="sm" fw={600} className="num">
                  {formatAmount(rows.reduce((sum, r) => sum + toNumber(r.earned), 0))}
                </Text>
              ),
            },
            {
              accessor: 'advances_total',
              title: t('Advances deducted'),
              textAlign: 'right',
              render: (r) =>
                toNumber(r.advances_total) ? (
                  <Money value={r.advances_total} prefix={false} size="sm" />
                ) : (
                  '—'
                ),
              footer: rows.length > 0 && (
                <Text size="sm" fw={600} className="num">
                  {formatAmount(advances)}
                </Text>
              ),
            },
            {
              accessor: 'net',
              title: t('Net salary payable'),
              textAlign: 'right',
              render: (r) => <Money value={r.net} prefix={false} size="sm" fw={600} />,
              footer: rows.length > 0 && (
                <Text size="sm" fw={700} className="num">
                  {formatAmount(data?.total_net ?? 0)}
                </Text>
              ),
            },
            {
              accessor: 'total_outstanding',
              title: t('Total salary outstanding'),
              textAlign: 'right',
              render: (r) => (
                <Money value={r.total_outstanding} prefix={false} size="sm" fw={600} />
              ),
              footer: rows.length > 0 && (
                <Text size="sm" fw={700} className="num">
                  {formatAmount(data?.total_outstanding ?? 0)}
                </Text>
              ),
            },
            {
              accessor: 'pay',
              title: '',
              textAlign: 'right',
              render: (r) =>
                r.payment ? (
                  unpaidBalanceOf(r.payment) > 0 && data ? (
                    <Button
                      size="xs"
                      variant="light"
                      leftSection={<IconCash size={14} />}
                      onClick={(e) => {
                        e.stopPropagation();
                        openSettleSalary(r, data.label);
                      }}
                    >
                      {t('Pay remaining')}
                    </Button>
                  ) : (
                    <Text size="xs" c="dimmed" style={{ whiteSpace: 'nowrap' }}>
                      {t('Paid {{date}}', { date: bsDayMonth(r.payment.paid_on_bs) })}
                    </Text>
                  )
                ) : payable(r) && r.days_ahead === 0 && data ? (
                  <Button
                    size="xs"
                    leftSection={<IconCash size={14} />}
                    onClick={(e) => {
                      e.stopPropagation();
                      openPaySalary(r, data.year, data.month, data.label);
                    }}
                  >
                    {t('Pay')}
                  </Button>
                ) : toNumber(r.previous_unpaid_total) > 0 && data ? (
                  <Button
                    size="xs"
                    variant="light"
                    leftSection={<IconCash size={14} />}
                    onClick={(e) => {
                      e.stopPropagation();
                      openPayPreviousSalary(r, data.year, data.month);
                    }}
                  >
                    {t('Pay previous')}
                  </Button>
                ) : null,
            },
            {
              accessor: 'actions',
              title: '',
              textAlign: 'right',
              render: (r) => (
                <Menu position="bottom-end" withinPortal>
                  <Menu.Target>
                    <ActionIcon
                      onClick={(e) => e.stopPropagation()}
                      aria-label={t('Actions for {{name}}', { name: r.staff.name })}
                    >
                      <IconDots size={18} />
                    </ActionIcon>
                  </Menu.Target>
                  <Menu.Dropdown onClick={(e) => e.stopPropagation()}>
                    {payable(r) && data && (
                      <Menu.Item
                        leftSection={<IconCash size={16} />}
                        disabled={r.days_ahead > 0}
                        onClick={() => openPaySalary(r, data.year, data.month, data.label)}
                      >
                        {r.days_ahead > 0 ? t('Pay salary (after month end)') : t('Pay salary')}
                      </Menu.Item>
                    )}
                    {toNumber(r.previous_unpaid_total) > 0 && data && (
                      <Menu.Item
                        leftSection={<IconCash size={16} />}
                        onClick={() => openPayPreviousSalary(r, data.year, data.month)}
                      >
                        {t('Pay previous unpaid')}
                      </Menu.Item>
                    )}
                    <Menu.Item
                      leftSection={<IconCalendarMonth size={16} />}
                      onClick={() =>
                        data && openAttendanceCalendar(r.staff, monthParam(data.year, data.month))
                      }
                    >
                      {t('Attendance days')}
                    </Menu.Item>
                    {!r.payment && (
                      <Menu.Item
                        leftSection={<IconPlus size={16} />}
                        onClick={() => openAdvanceForm(r.staff)}
                      >
                        {t('Record salary advance')}
                      </Menu.Item>
                    )}
                    {r.payment && (
                      <>
                        {unpaidBalanceOf(r.payment) > 0 && data && (
                          <Menu.Item
                            leftSection={<IconCash size={16} />}
                            onClick={() => openSettleSalary(r, data.label)}
                          >
                            {t('Pay remaining balance')}
                          </Menu.Item>
                        )}
                        <Menu.Item
                          leftSection={<IconPrinter size={16} />}
                          onClick={() =>
                            void openFile(`/api/v1/salary-payments/${r.payment!.id}/slip/`).catch(
                              (e) => notifyError(e, t('Could not open the salary slip')),
                            )
                          }
                        >
                          {t('Salary slip')}
                        </Menu.Item>
                        <Menu.Item
                          color="red"
                          leftSection={<IconArrowBackUp size={16} />}
                          onClick={() => undo(r)}
                        >
                          {t('Undo payment')}
                        </Menu.Item>
                      </>
                    )}
                  </Menu.Dropdown>
                </Menu>
              ),
            },
          ]}
        />
      </Card>
      {data && rows.length === 0 && (
        <Button component={Link} to="/staff/list" variant="default" w="fit-content">
          {t('Add staff')}
        </Button>
      )}
      <SectionCard title={t('How net pay is worked out')}>
        <ul className={classes.rules}>
          <li>
            {t('One day of pay is the monthly salary divided by the days in that Nepali month.')}
          </li>
          <li>{t('Each absent day takes off one day of pay. Each Saturday worked adds one.')}</li>
          <li>
            {t(
              'Advances given during the month come off the net pay. Once paid, that month’s attendance is locked.',
            )}
          </li>
          <li>{t('Tap a name to see the days and advances.')}</li>
        </ul>
      </SectionCard>
    </Stack>
  );
}
