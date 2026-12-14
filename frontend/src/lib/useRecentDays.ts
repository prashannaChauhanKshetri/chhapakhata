import { useQuery } from '@tanstack/react-query';
import dayjs from 'dayjs';
import { useTranslation } from 'react-i18next';

import { apiGet } from '@/api/http';
import type { components } from '@/api/schema';

import { BS_MONTHS } from './format';

type BsMonth = components['schemas']['BsMonth'];

export interface RecentDay {
  /** AD date, YYYY-MM-DD. */
  ad: string;
  /** Axis label: the BS day of the month. */
  label: string;
  /** Hover title: "Today, 28 Mangsir" or "Friday, 27 Mangsir". */
  tip: string;
}

/**
 * The last `count` days, oldest first, named by their BS day. The span can
 * start in last BS month, so both months are read for the day numbers.
 */
export function useRecentDays(count = 14): RecentDay[] {
  const { t } = useTranslation();
  const today = dayjs();
  const start = today.subtract(count - 1, 'day').format('YYYY-MM-DD');
  const { data: months } = useQuery({
    queryKey: ['bs-month-pair', start],
    queryFn: async () => {
      const [a, b] = await Promise.all([
        apiGet<BsMonth>('/api/v1/utils/bs-month/', { ad: start }),
        apiGet<BsMonth>('/api/v1/utils/bs-month/', { ad: today.format('YYYY-MM-DD') }),
      ]);
      return a.month === b.month ? [b] : [a, b];
    },
    staleTime: 60 * 60_000,
  });
  const bsDays = new Map<string, { day: number; month: number }>();
  for (const m of months ?? [])
    for (const d of m.days) bsDays.set(d.date, { day: d.bs_day, month: m.month });

  return Array.from({ length: count }, (_, i) => {
    const ad = today.subtract(count - 1 - i, 'day');
    const key = ad.format('YYYY-MM-DD');
    const bs = bsDays.get(key);
    const name = bs ? `${bs.day} ${BS_MONTHS[bs.month - 1] ?? ''}` : ad.format('D MMM');
    return {
      ad: key,
      label: bs ? String(bs.day) : ad.format('D'),
      tip:
        i === count - 1 ? t('Today, {{date}}', { date: name }) : `${t(ad.format('dddd'))}, ${name}`,
    };
  });
}
