import { DonutChart } from '@mantine/charts';
import { Box, Group, Stack, Text } from '@mantine/core';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { EmptyState } from './EmptyState';
import { SectionCard } from './SectionCard';
import classes from './DonutCard.module.css';

export interface DonutSegment {
  label: string;
  value: number;
  color: string;
}

interface DonutCardProps {
  title: string;
  description?: ReactNode;
  segments: DonutSegment[];
  /** Big figure in the hole (e.g. "6.73 L"), with a small caption under it. */
  centre: string;
  centreCaption?: string;
  /** How a segment's value is written in the legend and tooltip. */
  format: (value: number) => string;
  actions?: ReactNode;
  emptyTitle?: string;
  size?: number;
}

/**
 * A part-to-whole donut with a legend that names every segment with its value
 * and share, so nothing is told by colour alone (the legend is the table view).
 */
export function DonutCard({
  title,
  description,
  segments,
  centre,
  centreCaption,
  format,
  actions,
  emptyTitle,
  size = 120,
}: DonutCardProps) {
  const { t } = useTranslation();
  const shown = segments.filter((s) => s.value > 0);
  const total = shown.reduce((sum, s) => sum + s.value, 0);

  return (
    <SectionCard title={title} description={description} actions={actions}>
      {total === 0 ? (
        <EmptyState compact title={emptyTitle ?? t('Nothing yet this month')} />
      ) : (
        <Group gap="md" wrap="nowrap" align="center" className={classes.body}>
          <Box pos="relative" w={size} h={size} className={classes.chart}>
            <DonutChart
              data={shown.map((s) => ({ name: s.label, value: s.value, color: s.color }))}
              size={size}
              thickness={Math.round(size * 0.17)}
              strokeWidth={2}
              paddingAngle={0}
              withTooltip
              tooltipDataSource="segment"
              valueFormatter={format}
              tooltipAnimationDuration={120}
              tooltipProps={{ wrapperStyle: { zIndex: 10 } }}
              classNames={{
                tooltip: classes.tooltip,
                tooltipItem: classes.tooltipItem,
                tooltipItemBody: classes.tooltipItemBody,
                tooltipItemName: classes.tooltipItemName,
                tooltipItemData: classes.tooltipItemData,
              }}
            />
            <Stack gap={0} align="center" justify="center" className={classes.centre}>
              <Text fw={600} fz={Math.round(size / 7.5)} lh={1.15} className="num">
                {centre}
              </Text>
              {centreCaption && (
                <Text size="xs" c="dimmed" lh={1.3}>
                  {centreCaption}
                </Text>
              )}
            </Stack>
          </Box>
          <Stack gap={10} className={classes.legend} role="list">
            {shown.map((s) => (
              <Group key={s.label} gap={10} wrap="nowrap" align="center" role="listitem">
                <span className={classes.swatch} style={{ background: s.color }} />
                <Box miw={0} style={{ flex: 1 }}>
                  <Text size="sm" fw={500} lineClamp={1}>
                    {s.label}
                  </Text>
                  <Text size="xs" c="dimmed" className="num">
                    {format(s.value)}
                  </Text>
                </Box>
                <Text size="sm" fw={600} c="slate.7" className="num">
                  {Math.round((s.value / total) * 100)}%
                </Text>
              </Group>
            ))}
          </Stack>
        </Group>
      )}
    </SectionCard>
  );
}
