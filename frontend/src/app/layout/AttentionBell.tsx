import { ActionIcon, Indicator, Menu, Text } from '@mantine/core';
import { IconBell, IconDatabaseExclamation, IconPackage } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';

import type { NavCounts } from '@/api/types';

/**
 * The bell in the top bar: things that need someone's attention, each a link to
 * where it is fixed. A dot shows when there is anything; nothing here is sent
 * from outside the shop, it is worked out from the shop's own records.
 */
export function AttentionBell({ counts }: { counts?: NavCounts }) {
  const { t } = useTranslation();
  const low = counts?.low_stock ?? 0;
  const backup = (counts?.backup_stale ?? 0) > 0;
  const any = low > 0 || backup;

  return (
    <Menu position="bottom-end" width={280} shadow="md">
      <Menu.Target>
        <Indicator color="orange.6" size={8} offset={7} disabled={!any} processing={false}>
          <ActionIcon
            variant="default"
            size={40}
            radius="md"
            aria-label={any ? t('Things that need attention') : t('Nothing needs attention')}
          >
            <IconBell size={18} stroke={1.7} />
          </ActionIcon>
        </Indicator>
      </Menu.Target>
      <Menu.Dropdown>
        <Menu.Label>{t('Needs attention')}</Menu.Label>
        {!any && (
          <Text size="sm" c="dimmed" px="sm" pb="xs">
            {t('All clear. Nothing needs attention right now.')}
          </Text>
        )}
        {backup && (
          <Menu.Item
            component={Link}
            to="/settings/backups"
            leftSection={<IconDatabaseExclamation size={16} />}
          >
            {t('Backup needs attention')}
          </Menu.Item>
        )}
        {low > 0 && (
          <Menu.Item
            component={Link}
            to="/inventory?low=true"
            leftSection={<IconPackage size={16} />}
          >
            {t('{{count}} items below their stock level', { count: low })}
          </Menu.Item>
        )}
      </Menu.Dropdown>
    </Menu>
  );
}
