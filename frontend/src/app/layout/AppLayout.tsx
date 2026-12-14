import {
  ActionIcon,
  AppShell,
  Avatar,
  Box,
  Burger,
  CloseButton,
  Group,
  Menu,
  ScrollArea,
  Stack,
  Text,
  UnstyledButton,
} from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import { modals, ModalsProvider } from '@mantine/modals';
import {
  IconChevronDown,
  IconDeviceMobileDown,
  IconKey,
  IconKeyboard,
  IconLogout,
  IconPlus,
  IconWifiOff,
} from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { Suspense } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, NavLink, Outlet, useLocation } from 'react-router';

import { apiGet } from '@/api/http';
import type { DateConversion, NavCounts, ShopSettings } from '@/api/types';
import { useAuth } from '@/auth/AuthContext';
import { ChangePasswordForm } from '@/auth/ChangePasswordForm';
import { Logo } from '@/components/Logo';
import { TextSizeControl } from '@/components/TextSizeControl';
import { PageSkeleton } from '@/components/Skeletons';
import { formatDate, formatDateTime } from '@/lib/format';
import { Perm } from '@/lib/permissions';

import { useConnection } from '../offline';
import { useInstall } from '../pwa';
import classes from './AppLayout.module.css';
import { AttentionBell } from './AttentionBell';
import { GlobalSearch } from './GlobalSearch';
import { openShortcuts, useAppShortcuts } from './Shortcuts';
import { NAV, NAV_FOOTER, type NavItem } from './nav';

export function AppLayout() {
  const { t } = useTranslation();
  const { user, canAny, can, logout } = useAuth();
  const [opened, { toggle, close }] = useDisclosure(false);
  const location = useLocation();
  const { connection, lastOnlineAt } = useConnection();
  const installer = useInstall();
  useAppShortcuts();

  const { data: today } = useQuery({
    queryKey: ['utils', 'today'],
    queryFn: () => apiGet<DateConversion>('/api/v1/utils/date/'),
    staleTime: 10 * 60_000,
  });
  const { data: shop } = useQuery({
    queryKey: ['settings', 'shop'],
    queryFn: () => apiGet<ShopSettings>('/api/v1/settings/shop/'),
    staleTime: 5 * 60_000,
  });

  const { data: counts } = useQuery({
    queryKey: ['nav-counts'],
    queryFn: () => apiGet<NavCounts>('/api/v1/nav-counts/'),
    staleTime: 30_000,
    refetchInterval: 60_000,
  });

  const allowed = (item: NavItem) =>
    (item.perms.length === 0 || canAny(...item.perms)) &&
    // The shop can switch production tracking off (Settings → Shop).
    (item.to !== '/production' || shop?.track_production !== false);

  const navLink = (item: NavItem) => {
    const count = item.count ? (counts?.[item.count] ?? 0) : 0;
    return (
      <NavLink
        key={item.to}
        to={item.to}
        end={item.end}
        onClick={close}
        className={({ isActive }) => `${classes.link} ${isActive ? classes.linkActive : ''}`}
      >
        <item.icon size={18} stroke={1.7} />
        <span className={classes.linkLabel}>{t(item.label)}</span>
        {count > 0 && (
          <span
            className={classes.count}
            aria-label={
              item.count === 'low_stock'
                ? t('{{count}} items low', { count })
                : t('{{count}} open', { count })
            }
          >
            {count}
          </span>
        )}
      </NavLink>
    );
  };

  const initials = (user?.full_name || user?.username || '?')
    .split(' ')
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  const openChangePassword = () => {
    const id = modals.open({
      title: t('Change password'),
      children: <ChangePasswordForm onDone={() => modals.close(id)} />,
    });
  };

  return (
    // Dialogs render inside the router and auth providers, so their content can
    // use links, navigation and permissions like any page.
    <ModalsProvider labels={{ confirm: t('Confirm'), cancel: t('Cancel') }}>
      <AppShell
        layout="alt"
        header={{ height: 64 }}
        navbar={{ width: 248, breakpoint: 'md', collapsed: { mobile: !opened } }}
        padding={0}
      >
        <AppShell.Header className={classes.header}>
          <Group h="100%" px="md" justify="space-between" wrap="nowrap" gap="md">
            <Group gap="md" wrap="nowrap" miw={0} style={{ flex: 1 }}>
              <Burger
                opened={opened}
                onClick={toggle}
                hiddenFrom="md"
                size="sm"
                aria-label={t('Menu')}
              />
              <Box miw={0} className={classes.shopName}>
                <Text fw={600} size="sm" lineClamp={1}>
                  {shop?.name ?? 'ChhapaKhata'}
                </Text>
                <Text size="xs" c="dimmed" lineClamp={1} visibleFrom="sm">
                  {shop?.address || (today ? `${today.bs_long} · ${formatDate(today.ad)}` : '')}
                </Text>
              </Box>
              <GlobalSearch />
            </Group>
            <Group gap="xs" wrap="nowrap">
              {can(Perm.ORDERS_MANAGE) && (
                <ActionIcon
                  component={Link}
                  to="/orders/new"
                  variant="filled"
                  color="orange"
                  size={36}
                  radius="md"
                  hiddenFrom="sm"
                  aria-label={t('New order')}
                >
                  <IconPlus size={20} stroke={2.25} />
                </ActionIcon>
              )}
              <AttentionBell counts={counts} />
              <Menu position="bottom-end" width={240} shadow="md" closeOnItemClick>
                <Menu.Target>
                  <UnstyledButton className={classes.userButton} aria-label={t('Account menu')}>
                    <Group gap={8} wrap="nowrap">
                      <Avatar size={32} radius="xl" color="orange" variant="light">
                        {initials}
                      </Avatar>
                      <Box visibleFrom="sm" maw={140}>
                        <Text size="sm" fw={500} lineClamp={1}>
                          {user?.full_name || user?.username}
                        </Text>
                        <Text size="xs" c="dimmed" lineClamp={1}>
                          {user?.role_label}
                        </Text>
                      </Box>
                      <IconChevronDown size={14} />
                    </Group>
                  </UnstyledButton>
                </Menu.Target>
                <Menu.Dropdown>
                  {user?.business && (
                    <>
                      <Menu.Label>{user.business.name}</Menu.Label>
                      <Menu.Divider />
                    </>
                  )}
                  <Box px="sm" py={6}>
                    <TextSizeControl />
                  </Box>
                  <Menu.Divider />
                  <Menu.Item leftSection={<IconKey size={16} />} onClick={openChangePassword}>
                    {t('Change password')}
                  </Menu.Item>
                  <Menu.Item
                    leftSection={<IconKeyboard size={16} />}
                    onClick={openShortcuts}
                    visibleFrom="sm"
                  >
                    {t('Keyboard shortcuts')}
                  </Menu.Item>
                  {installer.canInstall && (
                    <Menu.Item
                      leftSection={<IconDeviceMobileDown size={16} />}
                      onClick={installer.install}
                    >
                      {t('Install app on this device')}
                    </Menu.Item>
                  )}
                  <Menu.Divider />
                  <Menu.Item leftSection={<IconLogout size={16} />} onClick={() => void logout()}>
                    {t('Sign out')}
                  </Menu.Item>
                </Menu.Dropdown>
              </Menu>
            </Group>
          </Group>
        </AppShell.Header>

        <AppShell.Navbar className={classes.navbar}>
          <AppShell.Section px="md" className={classes.brandRow}>
            <Link to="/" className={classes.brand} aria-label={t('ChhapaKhata home')}>
              <Logo size={30} />
            </Link>
            {/* On phones the open menu covers the top bar, so it closes from here. */}
            <CloseButton hiddenFrom="md" onClick={toggle} aria-label={t('Close menu')} />
          </AppShell.Section>
          <AppShell.Section grow component={ScrollArea} px="sm">
            <Stack gap={8} pb="sm">
              {NAV.map((section, index) => {
                const items = section.items.filter(allowed);
                if (items.length === 0) return null;
                return (
                  <Stack key={section.label ?? index} gap={2}>
                    {section.label && (
                      <Text className={classes.sectionLabel}>{t(section.label)}</Text>
                    )}
                    {items.map(navLink)}
                  </Stack>
                );
              })}
            </Stack>
          </AppShell.Section>
          <AppShell.Section px="sm" pt={6} className={classes.navFooter}>
            <Stack gap={2}>{NAV_FOOTER.filter(allowed).map(navLink)}</Stack>
            {today && (
              <Text size="xs" c="dimmed" px="sm" pt={6}>
                {t('Fiscal year')} {today.fiscal_year}
              </Text>
            )}
          </AppShell.Section>
        </AppShell.Navbar>

        <AppShell.Main className={classes.main}>
          {connection !== 'online' && (
            <Group className={classes.offline} gap="xs" justify="center" role="status">
              <IconWifiOff size={16} />
              <Text size="sm">
                {connection === 'no-network'
                  ? t('This device is offline.')
                  : t('The shop computer is not answering.')}{' '}
                {lastOnlineAt
                  ? t('Showing what was saved at {{time}}; changes cannot be saved yet.', {
                      time: formatDateTime(new Date(lastOnlineAt)),
                    })
                  : t('Changes cannot be saved yet.')}
              </Text>
            </Group>
          )}
          <Box className={classes.content}>
            <Suspense fallback={<PageSkeleton />} key={location.pathname}>
              <Outlet />
            </Suspense>
          </Box>
        </AppShell.Main>
      </AppShell>
    </ModalsProvider>
  );
}
