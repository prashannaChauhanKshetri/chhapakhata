import { ActionIcon, Avatar, Badge, Button, Card, Group, Stack, Text } from '@mantine/core';
import { IconChevronLeft, IconChevronRight, IconUserCheck } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';

import { apiGet } from '@/api/http';
import type { components } from '@/api/schema';

import classes from './Dashboard.module.css';
import { CardHead } from './CardHead';

type MonthRegister = components['schemas']['MonthRegister'];

const monthParam = (m: { year: number; month: number }) =>
  `${m.year}-${String(m.month).padStart(2, '0')}`;

/** The attendance register for a BS month (this month when `month` is null). */
function useRegister(month: string | null) {
  return useQuery({
    // Same key as the Staff page's register, so marking there refreshes this.
    queryKey: ['staff', 'register', month],
    queryFn: () =>
      apiGet<MonthRegister>('/api/v1/attendance/month/', month ? { month } : undefined),
    placeholderData: (previous) => previous,
  });
}

const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

/**
 * The BS month as a calendar: today ringed in orange, Saturdays (the weekly
 * holiday) in red, and a dot under any day someone was absent.
 */
export function CalendarCard() {
  const { t } = useTranslation();
  const [month, setMonth] = useState<string | null>(null);
  const { data } = useRegister(month);
  if (!data) return <Card className={classes.calendar} />;

  const blanks = data.days[0]?.weekday ?? 0;
  const absentOn = new Set(
    data.days
      .filter((_, i) => data.rows.some((r) => r.cells[i]?.status === 'absent'))
      .map((d) => d.date),
  );

  return (
    <Card className={classes.calendar}>
      <Group justify="space-between" wrap="nowrap" mb="sm">
        <ActionIcon
          variant="default"
          size={28}
          radius="md"
          onClick={() => setMonth(monthParam(data.previous))}
          aria-label={t('Previous month')}
        >
          <IconChevronLeft size={16} />
        </ActionIcon>
        <Text fw={600} size="sm">
          {data.label}
        </Text>
        <ActionIcon
          variant="default"
          size={28}
          radius="md"
          onClick={() => data.next && setMonth(monthParam(data.next))}
          disabled={!data.next}
          aria-label={t('Next month')}
        >
          <IconChevronRight size={16} />
        </ActionIcon>
      </Group>
      <div className={classes.calGrid} role="grid" aria-label={data.label}>
        {WEEKDAYS.map((d, i) => (
          <span key={d} className={clsx(classes.calHead, i === 6 && classes.calHoliday)}>
            {t(d)}
          </span>
        ))}
        {Array.from({ length: blanks }, (_, i) => (
          <span key={`b${i}`} />
        ))}
        {data.days.map((d) => (
          <span
            key={d.date}
            role="gridcell"
            className={clsx(
              classes.calDay,
              (d.weekday === 6 || d.is_holiday) && classes.calHoliday,
              d.date === data.today && classes.calToday,
            )}
            aria-current={d.date === data.today ? 'date' : undefined}
            aria-label={
              absentOn.has(d.date) ? t('{{day}}, someone absent', { day: d.bs_day }) : undefined
            }
          >
            {d.bs_day}
            {absentOn.has(d.date) && <i className={classes.calDot} />}
          </span>
        ))}
      </div>
      <Group gap={6} mt="sm">
        <i className={classes.calDot} style={{ position: 'static' }} />
        <Text size="xs" c="dimmed">
          {t('Someone was absent')}
        </Text>
      </Group>
    </Card>
  );
}

const STATE: Record<string, { label: string; color: string }> = {
  present: { label: 'Present', color: 'green' },
  worked: { label: 'Worked', color: 'blue' },
  absent: { label: 'Absent', color: 'red' },
  off: { label: 'Off', color: 'slate' },
};

/** Who is in today, from the register (present unless marked absent). */
export function StaffTodayCard() {
  const { t } = useTranslation();
  const { data } = useRegister(null);
  const index = data ? data.days.findIndex((d) => d.date === data.today) : -1;
  const rows =
    data && index >= 0
      ? data.rows
          .map((r) => ({ staff: r.staff, status: r.cells[index]?.status ?? 'present' }))
          .filter((r) => STATE[r.status])
      : [];
  const present = rows.filter((r) => r.status === 'present' || r.status === 'worked').length;
  const absent = rows.filter((r) => r.status === 'absent').length;

  return (
    <Card className={classes.staffCard}>
      <CardHead
        title={t('Staff today')}
        description={
          rows.length ? t('{{present}} present, {{absent}} absent', { present, absent }) : undefined
        }
        link={{ to: '/staff/attendance', label: t('Register') }}
      />
      <Stack gap={14} style={{ flex: 1 }}>
        {rows.length === 0 && (
          <Text size="sm" c="dimmed">
            {t('No staff added yet.')}
          </Text>
        )}
        {rows.map(({ staff, status }) => (
          <Group key={staff.id} gap="sm" wrap="nowrap">
            <Avatar size={36} radius="xl" color="slate" variant="light">
              {staff.name
                .split(' ')
                .map((p) => p[0])
                .join('')
                .slice(0, 2)
                .toUpperCase()}
            </Avatar>
            <div style={{ flex: 1, minWidth: 0 }}>
              <Text size="sm" fw={500} lineClamp={1}>
                {staff.name}
              </Text>
              {staff.job_title && (
                <Text size="xs" c="dimmed" lineClamp={1}>
                  {staff.job_title}
                </Text>
              )}
            </div>
            <Badge color={STATE[status].color} radius="xl">
              {t(STATE[status].label)}
            </Badge>
          </Group>
        ))}
      </Stack>
      <Button
        component={Link}
        to="/staff/attendance"
        variant="default"
        fullWidth
        mt="md"
        leftSection={<IconUserCheck size={16} />}
      >
        {t('Mark attendance')}
      </Button>
    </Card>
  );
}
