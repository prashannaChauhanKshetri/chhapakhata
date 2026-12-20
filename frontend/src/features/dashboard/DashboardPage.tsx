import { Alert, Anchor, Button, Card, Group, Stack, Text } from '@mantine/core';
import {
  IconCash,
  IconDatabaseExclamation,
  IconFileInvoice,
  IconPackage,
  IconPlus,
  IconPrinter,
  IconReceipt2,
} from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import dayjs from 'dayjs';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router';

import { apiGet } from '@/api/http';
import type { Dashboard, DateConversion } from '@/api/types';
import { useAuth } from '@/auth/AuthContext';
import { DataTable } from '@/components/DataTable';
import { EmptyState } from '@/components/EmptyState';
import { Money } from '@/components/Money';
import { PageHeader } from '@/components/PageHeader';
import { QueryError } from '@/components/QueryError';
import { ReportSkeleton } from '@/components/Skeletons';
import { StageBadge } from '@/components/StatusBadge';
import { deadlineLabel, formatQty, formatRupees } from '@/lib/format';
import { Perm } from '@/lib/permissions';

import { useTracksProduction } from '../orders/useCatalog';
import { CardHead } from './CardHead';
import classes from './Dashboard.module.css';
import { DuesFollowUpCard, LowStockCard, RecentPaymentsCard } from './ListCards';
import { CollectedMonthCard, DuesCard, SalesMonthCard } from './MonthCards';
import { MonthMix } from './MonthMix';
import { SalesCollectionsCard } from './SalesCollectionsCard';
import { CalendarCard, StaffTodayCard } from './StaffCards';

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** One figure for today (front desk and operators; the owner sees the month). */
function Figure({
  label,
  value,
  sub,
  to,
  icon,
}: {
  label: string;
  value: ReactNode;
  sub?: ReactNode;
  to?: string;
  icon: ReactNode;
}) {
  const body = (
    <>
      <Group justify="space-between" align="flex-start" wrap="nowrap">
        <Text size="sm" fw={500} c="slate.7">
          {label}
        </Text>
        <span className={classes.figureIcon}>{icon}</span>
      </Group>
      <Text className={classes.bigValue}>{value}</Text>
      {sub && (
        <Text size="xs" c="dimmed" mt={4}>
          {sub}
        </Text>
      )}
    </>
  );
  return to ? (
    <Card component={Link} to={to} className={classes.todayCard}>
      {body}
    </Card>
  ) : (
    <Card className={classes.todayCard}>{body}</Card>
  );
}

export default function DashboardPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { can } = useAuth();
  // Off (Settings → Shop): no jobs, stages or delivery on the dashboard.
  const tracks = useTracksProduction();
  const { data, error, refetch } = useQuery({
    queryKey: ['dashboard'],
    queryFn: () => apiGet<Dashboard>('/api/v1/dashboard/'),
    refetchInterval: 60_000,
    placeholderData: (previous) => previous,
  });
  const { data: today } = useQuery({
    queryKey: ['utils', 'today'],
    queryFn: () => apiGet<DateConversion>('/api/v1/utils/date/'),
    staleTime: 10 * 60_000,
  });

  if (error) return <QueryError error={error} onRetry={() => void refetch()} />;

  const jobs = data?.jobs;
  const late = (deadline: string | null) => deadline !== null && new Date(deadline) < new Date();
  const weekday = data ? t(WEEKDAYS[new Date(`${data.date}T00:00:00`).getDay()]) : '';
  const staff = can(Perm.STAFF_MANAGE);
  const owner = Boolean(data?.month);

  return (
    <>
      <PageHeader
        title={today && data ? `${weekday}, ${today.bs_long}` : t('Today')}
        description={
          data
            ? `${dayjs(data.date).format('D MMMM YYYY')}. ${
                owner ? t('Here is how the shop is doing this month.') : t('Here is today so far.')
              }`
            : undefined
        }
        actions={
          <>
            {can(Perm.PAYMENTS_RECEIVE) && (
              <Button
                component={Link}
                to="/payments?receive=1"
                variant="default"
                leftSection={<IconReceipt2 size={16} />}
              >
                {t('Receive payment')}
              </Button>
            )}
            {can(Perm.ORDERS_MANAGE) && (
              <Button component={Link} to="/orders/new" leftSection={<IconPlus size={16} />}>
                {t('New order')}
              </Button>
            )}
          </>
        }
      />

      <Stack gap="md">
        {data?.backup?.is_stale && (
          <Alert color="amber" icon={<IconDatabaseExclamation size={18} />} p="sm">
            <Group justify="space-between" gap="sm">
              <Text size="sm">
                <strong>{t('Backup needs attention.')}</strong>{' '}
                {data.backup.last_success_at
                  ? t('The last good backup was on {{date}}.', {
                      date: dayjs(data.backup.last_success_at).format('D MMM YYYY'),
                    })
                  : t('No backup has been taken yet.')}
              </Text>
              <Button component={Link} to="/settings/backups" size="xs" variant="default">
                {t('Open backups')}
              </Button>
            </Group>
          </Alert>
        )}

        {/* -- The month in figures (owner) ------------------------------------------- */}
        {data?.month && (
          <>
            <div className={classes.rowFour}>
              <SalesMonthCard month={data.month} />
              <CollectedMonthCard month={data.month} />
              {data.dues && <DuesCard dues={data.dues} byAge={data.month.dues_by_age} />}
              {staff && <CalendarCard />}
            </div>
            <div className={staff ? classes.rowTrend : undefined}>
              <SalesCollectionsCard />
              {staff && <StaffTodayCard />}
            </div>
          </>
        )}

        {/* -- Today in figures (front desk, operators) ------------------------------ */}
        {data && !owner && (
          <div className={classes.rowFour}>
            {data.today && (
              <>
                <Figure
                  label={t('Sales today')}
                  value={formatRupees(data.today.sales)}
                  sub={t('{{count}} invoices', { count: data.today.invoices })}
                  to={can(Perm.INVOICES_VIEW) ? '/invoices' : undefined}
                  icon={<IconFileInvoice size={18} />}
                />
                <Figure
                  label={t('Collected today')}
                  value={formatRupees(data.today.collections)}
                  sub={t('{{count}} payments', { count: data.today.payments })}
                  to={can(Perm.PAYMENTS_VIEW) ? '/payments' : undefined}
                  icon={<IconCash size={18} />}
                />
              </>
            )}
            {data.my_production && (
              <Figure
                label={t('My printing this month')}
                value={`${formatQty(data.my_production.sqft)} sq ft`}
                sub={t('{{count}} jobs', { count: data.my_production.jobs })}
                to="/reports/operator-log"
                icon={<IconPrinter size={18} />}
              />
            )}
            {data.low_stock && (
              <Figure
                label={t('Low stock')}
                value={data.low_stock.length}
                sub={t('items below their set level')}
                to="/inventory?low=true"
                icon={<IconPackage size={18} />}
              />
            )}
          </div>
        )}

        {/* -- Production (only for shops that track it) ------------------------------- */}
        {tracks && (data?.overdue_jobs || data?.ready_orders) && (
          <div className={classes.rowTrend}>
            {data?.overdue_jobs ? (
              <Card className={classes.listCard} p={0}>
                <div className={classes.flushHead}>
                  <CardHead
                    title={t('Jobs to deliver')}
                    description={
                      jobs
                        ? t('{{due}} due today, {{late}} late, {{open}} open', {
                            due: jobs.due_today,
                            late: jobs.overdue,
                            open: jobs.open,
                          })
                        : t('Due today and late, oldest first')
                    }
                    link={{ to: '/production', label: t('Production board') }}
                  />
                </div>
                {data.overdue_jobs.length === 0 ? (
                  <EmptyState compact title={t('Nothing is late')} />
                ) : (
                  <DataTable
                    records={data.overdue_jobs}
                    verticalSpacing={8}
                    highlightOnHover
                    onRowClick={() => void navigate('/production')}
                    columns={[
                      { accessor: 'job_no', title: t('Job'), noWrap: true },
                      { accessor: 'customer', title: t('Customer') },
                      {
                        accessor: 'stage_label',
                        title: t('Stage'),
                        visibleMediaQuery: '(min-width: 48em)',
                      },
                      {
                        accessor: 'deadline',
                        title: t('Due'),
                        textAlign: 'right',
                        noWrap: true,
                        render: (j) => (
                          <Text size="sm" fw={600} c={late(j.deadline) ? 'red.7' : 'amber.8'}>
                            {deadlineLabel(j.deadline)}
                          </Text>
                        ),
                      },
                    ]}
                  />
                )}
              </Card>
            ) : (
              <span />
            )}
            <Stack gap="md">
              {jobs && (
                <Card className={classes.listCard} p={0}>
                  <div className={classes.flushHead}>
                    <CardHead
                      title={t('In production')}
                      link={{ to: '/production', label: t('Open board') }}
                    />
                  </div>
                  {jobs.by_stage.map((s) => (
                    <Link key={s.stage} to="/production" className={classes.stage}>
                      <StageBadge stage={s.stage} full />
                      <strong>{s.count}</strong>
                    </Link>
                  ))}
                </Card>
              )}
              {data?.ready_orders && (
                <Card className={classes.listCard}>
                  <CardHead title={t('Ready for collection')} />
                  {data.ready_orders.length === 0 ? (
                    <EmptyState compact title={t('No orders waiting')} />
                  ) : (
                    <div className={classes.rows}>
                      {data.ready_orders.map((o) => (
                        <Group
                          key={o.id}
                          className={classes.row}
                          justify="space-between"
                          wrap="nowrap"
                        >
                          <div style={{ minWidth: 0 }}>
                            <Anchor component={Link} to={`/orders/${o.id}`} size="sm" fw={500}>
                              {o.order_no}
                            </Anchor>
                            <Text size="xs" c="dimmed" lineClamp={1}>
                              {o.customer}
                            </Text>
                          </div>
                          <Money value={o.total} size="sm" />
                        </Group>
                      ))}
                    </div>
                  )}
                </Card>
              )}
            </Stack>
          </div>
        )}

        {/* -- Who to call, what to order, what came in --------------------------------- */}
        {data && (data.dues_follow_up || data.low_stock || data.recent_payments) && (
          <div className={classes.rowList}>
            {data.dues_follow_up && (
              <DuesFollowUpCard rows={data.dues_follow_up} today={data.date} />
            )}
            {data.low_stock && <LowStockCard items={data.low_stock} />}
            {data.recent_payments && (
              <RecentPaymentsCard
                rows={data.recent_payments}
                lastTwoDays={data.payments_last_2_days}
                today={data.date}
              />
            )}
          </div>
        )}

        {/* -- This month at a glance (owner) ------------------------------------------ */}
        {data?.month && <MonthMix month={data.month} tracksProduction={tracks} />}

        {!data && <ReportSkeleton />}
      </Stack>
    </>
  );
}
