import { Group, Kbd, Loader, Modal, Stack, Text, TextInput, UnstyledButton } from '@mantine/core';
import { useDebouncedValue, useDisclosure, useHotkeys } from '@mantine/hooks';
import { IconClipboardList, IconFileInvoice, IconSearch, IconUser } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { type ReactNode, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';

import { apiGet } from '@/api/http';
import type { Customer, InvoiceList, OrderList, Paginated } from '@/api/types';
import { useAuth } from '@/auth/AuthContext';
import { formatRupees } from '@/lib/format';
import { Perm } from '@/lib/permissions';

import classes from './GlobalSearch.module.css';

interface Hit {
  key: string;
  to: string;
  icon: ReactNode;
  title: string;
  sub: string;
  right?: string;
}

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

/**
 * The search box in the top bar: one place to find an order, a customer or a
 * bill by number, name or phone. Ctrl+K (⌘K on a Mac) opens it from anywhere.
 * Each kind is searched only if the user may open it.
 */
export function GlobalSearch() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { can } = useAuth();
  const [opened, { open, close }] = useDisclosure(false);
  const [text, setText] = useState('');
  const [query] = useDebouncedValue(text.trim(), 250);
  const [active, setActive] = useState(0);

  useHotkeys([['mod+K', () => (opened ? close() : open())]], []);

  const enabled = opened && query.length >= 2;
  const orders = useQuery({
    queryKey: ['search', 'orders', query],
    queryFn: () => apiGet<Paginated<OrderList>>('/api/v1/orders/', { search: query, page_size: 5 }),
    enabled: enabled && can(Perm.ORDERS_VIEW),
  });
  const customers = useQuery({
    queryKey: ['search', 'customers', query],
    queryFn: () =>
      apiGet<Paginated<Customer>>('/api/v1/customers/', { search: query, page_size: 5 }),
    enabled: enabled && can(Perm.CUSTOMERS_VIEW),
  });
  const invoices = useQuery({
    queryKey: ['search', 'invoices', query],
    queryFn: () =>
      apiGet<Paginated<InvoiceList>>('/api/v1/invoices/', { search: query, page_size: 5 }),
    enabled: enabled && can(Perm.INVOICES_VIEW),
  });

  const groups: { label: string; hits: Hit[] }[] = [
    {
      label: t('Customers'),
      hits: (customers.data?.results ?? []).map((c) => ({
        key: `c${c.id}`,
        to: `/customers/${c.id}`,
        icon: <IconUser size={16} />,
        title: c.name,
        sub: [c.phone, c.address].filter(Boolean).join(', '),
      })),
    },
    {
      label: t('Orders'),
      hits: (orders.data?.results ?? []).map((o) => ({
        key: `o${o.id}`,
        to: `/orders/${o.id}`,
        icon: <IconClipboardList size={16} />,
        title: `${o.order_no} · ${o.customer.name}`,
        sub: `${o.status_label}, ${o.order_date_bs} BS`,
        right: formatRupees(o.total),
      })),
    },
    {
      label: t('Bills'),
      hits: (invoices.data?.results ?? []).map((i) => ({
        key: `i${i.id}`,
        to: `/invoices/${i.id}`,
        icon: <IconFileInvoice size={16} />,
        title: `${i.invoice_no} · ${i.customer_name}`,
        sub: `${i.status_label}, ${i.invoice_date_bs} BS`,
        right: formatRupees(i.total),
      })),
    },
  ].filter((g) => g.hits.length > 0);
  const flat = groups.flatMap((g) => g.hits);
  const loading =
    enabled && (orders.isFetching || customers.isFetching || invoices.isFetching) && !flat.length;

  const go = (hit: Hit | undefined) => {
    if (!hit) return;
    close();
    setText('');
    void navigate(hit.to);
  };

  return (
    <>
      <UnstyledButton className={classes.trigger} onClick={open} aria-label={t('Search')}>
        <IconSearch size={16} />
        <span className={classes.placeholder}>{t('Search orders, customers or bills')}</span>
        <Kbd size="xs" className={classes.kbd}>
          {isMac ? '⌘ K' : 'Ctrl K'}
        </Kbd>
      </UnstyledButton>

      <Modal
        opened={opened}
        onClose={close}
        withCloseButton={false}
        centered={false}
        yOffset="10vh"
        size="lg"
        padding={0}
        title={null}
        aria-label={t('Search')}
      >
        <TextInput
          data-autofocus
          value={text}
          onChange={(e) => {
            setText(e.currentTarget.value);
            setActive(0);
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setActive((a) => Math.min(a + 1, flat.length - 1));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setActive((a) => Math.max(a - 1, 0));
            } else if (e.key === 'Enter') {
              e.preventDefault();
              go(flat[active]);
            }
          }}
          placeholder={t('Order no., bill no., customer name or phone')}
          leftSection={loading ? <Loader size={16} /> : <IconSearch size={18} />}
          size="md"
          variant="unstyled"
          className={classes.input}
          aria-label={t('Search orders, customers or bills')}
        />
        <div className={classes.results} role="listbox">
          {query.length < 2 ? (
            <Text size="sm" c="dimmed" p="md">
              {t('Type at least two letters or digits.')}
            </Text>
          ) : !loading && flat.length === 0 && !orders.isFetching ? (
            <Text size="sm" c="dimmed" p="md">
              {t('Nothing found for “{{query}}”.', { query })}
            </Text>
          ) : (
            groups.map((g) => (
              <Stack key={g.label} gap={0} pb="xs">
                <Text size="xs" c="dimmed" fw={500} px="md" pt="sm" pb={4}>
                  {g.label}
                </Text>
                {g.hits.map((hit) => {
                  const index = flat.indexOf(hit);
                  return (
                    <UnstyledButton
                      key={hit.key}
                      role="option"
                      aria-selected={index === active}
                      data-active={index === active || undefined}
                      className={classes.hit}
                      onMouseEnter={() => setActive(index)}
                      onClick={() => go(hit)}
                    >
                      <Group gap="sm" wrap="nowrap">
                        <span className={classes.hitIcon}>{hit.icon}</span>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <Text size="sm" fw={500} lineClamp={1}>
                            {hit.title}
                          </Text>
                          {hit.sub && (
                            <Text size="xs" c="dimmed" lineClamp={1}>
                              {hit.sub}
                            </Text>
                          )}
                        </div>
                        {hit.right && (
                          <Text size="sm" className="num">
                            {hit.right}
                          </Text>
                        )}
                      </Group>
                    </UnstyledButton>
                  );
                })}
              </Stack>
            ))
          )}
        </div>
      </Modal>
    </>
  );
}
