import { Box, Button, Card, Group, SimpleGrid, Stack, Text, ThemeIcon } from '@mantine/core';
import {
  IconAlertTriangle,
  IconArrowUpRight,
  IconBuildingWarehouse,
  IconCalendarStats,
  IconCash,
  IconChartBar,
  IconClipboardList,
  IconFileAnalytics,
  IconPrinter,
  type Icon,
} from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';

import { apiGet } from '@/api/http';
import type { ReportInfo } from '@/api/types';
import { PageHeader } from '@/components/PageHeader';
import { PageSkeleton } from '@/components/Skeletons';
import { QueryError } from '@/components/QueryError';

const ORANGE = '#EA580C';
const TEAL = '#0D9488';

/** A small, decorative sketch of what the report shows (the real figures are inside). */
function Preview({ kind }: { kind: string }) {
  const bars = (heights: number[], colors: string[]) =>
    heights.map((h, i) => (
      <rect
        key={i}
        x={10 + i * 16}
        y={52 - h}
        width={11}
        height={h}
        rx={2}
        fill={colors[i % colors.length]}
      />
    ));
  let body: React.ReactNode;
  switch (kind) {
    case 'monthly-sales':
      body = (
        <>
          <polyline
            points="12,44 34,46 58,22 82,12 104,26 126,18"
            fill="none"
            stroke={ORANGE}
            strokeWidth={2}
            strokeLinejoin="round"
          />
          <circle cx={126} cy={18} r={3} fill={ORANGE} />
        </>
      );
      break;
    case 'pending-dues':
      body = (
        <g transform="translate(72 32)">
          <circle r={17} fill="none" stroke="#FDBA74" strokeWidth={7} />
          <circle
            r={17}
            fill="none"
            stroke={ORANGE}
            strokeWidth={7}
            strokeDasharray="24 107"
            transform="rotate(-90)"
          />
          <circle
            r={17}
            fill="none"
            stroke="#7C2D12"
            strokeWidth={7}
            strokeDasharray="8 107"
            strokeDashoffset={-24}
            transform="rotate(-90)"
          />
        </g>
      );
      break;
    case 'collections':
      body = bars([26, 18, 36, 14, 0, 22, 32], [TEAL]);
      break;
    case 'material-vs-sales':
    case 'operator-log':
      body = bars([30, 26, 20, 18, 34, 32, 26, 24], [ORANGE, TEAL]);
      break;
    case 'stock':
      body = (
        <>
          <rect x={10} y={26} width={48} height={11} rx={2} fill={ORANGE} />
          <rect x={60} y={26} width={26} height={11} rx={2} fill={TEAL} />
          <rect x={88} y={26} width={22} height={11} rx={2} fill="#6366F1" />
          <rect x={112} y={26} width={18} height={11} rx={2} fill="#A8A29E" />
        </>
      );
      break;
    default:
      body = bars([20, 28, 24, 0, 34, 24, 30], [ORANGE]);
  }
  return (
    <svg
      width={140}
      height={60}
      viewBox="0 0 140 60"
      aria-hidden="true"
      style={{
        flexShrink: 0,
        border: '1px solid var(--ck-border)',
        borderRadius: 'var(--mantine-radius-md)',
        background: 'var(--ck-bg)',
      }}
    >
      {body}
    </svg>
  );
}

const META: Record<string, { icon: Icon; color: string; description: string }> = {
  'daily-sales': {
    icon: IconCalendarStats,
    color: 'orange',
    description: 'Every order, bill and payment for one day, with the day’s cash total.',
  },
  'monthly-sales': {
    icon: IconChartBar,
    color: 'indigo',
    description: 'Totals by day and by item for a period (this BS month to start with).',
  },
  'pending-dues': {
    icon: IconAlertTriangle,
    color: 'amber',
    description: 'Who owes what, and for how long, with phone numbers to call.',
  },
  collections: {
    icon: IconCash,
    color: 'green',
    description: 'Money received in a period, by payment mode and by staff.',
  },
  'material-vs-sales': {
    icon: IconBuildingWarehouse,
    color: 'slate',
    description: 'Media used from rolls against what was billed, and wastage.',
  },
  'operator-log': {
    icon: IconPrinter,
    color: 'slate',
    description: 'Jobs and sq ft printed per operator.',
  },
  stock: {
    icon: IconClipboardList,
    color: 'orange',
    description: 'On hand, bought and used for each item, with stock value.',
  },
};

export default function ReportsPage() {
  const { t } = useTranslation();
  const { data, error, refetch } = useQuery({
    queryKey: ['reports'],
    queryFn: () => apiGet<ReportInfo[]>('/api/v1/reports/'),
  });
  if (error) return <QueryError error={error} onRetry={() => void refetch()} />;
  if (!data) return <PageSkeleton />;
  return (
    <>
      <PageHeader
        title={t('Reports')}
        description={t(
          'Print or download a report for any day or month. Every report shows the Miti, with AD beside it.',
        )}
      />
      <SimpleGrid cols={{ base: 1, md: 2 }} spacing="md">
        {data.map((report) => {
          const meta = META[report.slug] ?? {
            icon: IconFileAnalytics,
            color: 'slate',
            description: '',
          };
          return (
            <Card key={report.slug}>
              <Group justify="space-between" wrap="nowrap" align="flex-start" gap="md">
                <Group gap="md" wrap="nowrap" align="flex-start">
                  <ThemeIcon variant="light" color={meta.color} size={40} radius="md">
                    <meta.icon size={20} stroke={1.6} />
                  </ThemeIcon>
                  <Stack gap={4}>
                    <Text fw={600} size="lg">
                      {t(report.title)}
                    </Text>
                    <Text size="sm" c="dimmed">
                      {t(meta.description)}
                    </Text>
                  </Stack>
                </Group>
                <Box visibleFrom="sm">
                  <Preview kind={report.slug} />
                </Box>
              </Group>
              <Group justify="space-between" mt="md" gap="sm">
                <Text size="xs" c="dimmed">
                  {t('Print, PDF or Excel')}
                </Text>
                <Button
                  component={Link}
                  to={`/reports/${report.slug}`}
                  variant="default"
                  leftSection={<IconArrowUpRight size={16} />}
                >
                  {t('Open report')}
                </Button>
              </Group>
            </Card>
          );
        })}
      </SimpleGrid>
    </>
  );
}
