/**
 * Merging duplicate customers and deleting customers added by mistake.
 *
 * A merge moves every order, bill, payment and ledger entry onto the customer
 * that is kept, then removes the other one. Printed bills keep the buyer name
 * they were printed with. Only a customer with nothing on record can be deleted.
 */
import {
  Alert,
  Anchor,
  Button,
  Card,
  Group,
  Loader,
  Radio,
  SegmentedControl,
  Stack,
  Text,
} from '@mantine/core';
import { modals } from '@mantine/modals';
import { IconAlertTriangle, IconCheck, IconGitMerge, IconTrash } from '@tabler/icons-react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';

import { api, unwrap } from '@/api/client';
import { apiGet } from '@/api/http';
import type { Customer, CustomerUsage, DuplicateGroup } from '@/api/types';
import { formatNPR, toNumber } from '@/lib/format';
import { notifyError, notifySuccess } from '@/lib/forms';
import i18n from '@/app/i18n';

import { CustomerSelect } from './CustomerSelect';

type Named = Pick<Customer, 'id' | 'name'>;

async function mergeInto(keep: Named, duplicate: Named) {
  return unwrap(
    api.POST('/api/v1/customers/{id}/merge/', {
      params: { path: { id: keep.id } },
      body: { duplicate: duplicate.id },
    }),
  );
}

/** "3 orders, 2 bills and 4 payments", leaving out what is zero. */
function useRecordsText() {
  const { t } = useTranslation();
  return (u: Pick<CustomerUsage, 'orders' | 'invoices' | 'payments'>) => {
    const parts = [
      u.orders ? t('{{count}} orders', { count: u.orders }) : '',
      u.invoices ? t('{{count}} bills', { count: u.invoices }) : '',
      u.payments ? t('{{count}} payments', { count: u.payments }) : '',
    ].filter(Boolean);
    if (parts.length === 0) return t('nothing on record');
    if (parts.length === 1) return parts[0];
    return `${parts.slice(0, -1).join(', ')} ${t('and')} ${parts[parts.length - 1]}`;
  };
}

function MergeForm({
  customer,
  onDone,
}: {
  customer: Customer;
  onDone: (keptId: number | null) => void;
}) {
  const { t } = useTranslation();
  const client = useQueryClient();
  const records = useRecordsText();
  const [other, setOther] = useState<Customer | null>(null);
  const [keepThis, setKeepThis] = useState('this');
  const [busy, setBusy] = useState(false);

  const keep = keepThis === 'this' ? customer : other;
  const remove = keepThis === 'this' ? other : customer;
  const { data: usage } = useQuery({
    queryKey: ['customer', remove?.id, 'usage'],
    queryFn: () => apiGet<CustomerUsage>(`/api/v1/customers/${remove!.id}/usage/`),
    enabled: !!remove,
  });
  const balance = toNumber(remove?.balance);

  const submit = async () => {
    if (!keep || !remove) return;
    setBusy(true);
    try {
      await mergeInto(keep, remove);
      await client.invalidateQueries();
      notifySuccess(t('{{name}} is merged into {{keep}}.', { name: remove.name, keep: keep.name }));
      onDone(keep.id);
    } catch (err) {
      notifyError(err, t('Could not merge'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Stack gap="md">
      <Text size="sm" c="dimmed">
        {t(
          'Use this when the same customer was added twice. Everything moves onto the one you keep, and the other is removed.',
        )}
      </Text>
      <CustomerSelect
        label={t('The other record of {{name}}', { name: customer.name })}
        value={other}
        onChange={setOther}
        allowNew={false}
        activeOnly={false}
        exclude={customer.id}
      />
      {other && (
        <Stack gap={6}>
          <Text size="sm" fw={500}>
            {t('Which one to keep?')}
          </Text>
          <SegmentedControl
            fullWidth
            value={keepThis}
            onChange={setKeepThis}
            data={[
              {
                value: 'this',
                label: customer.phone ? `${customer.name} · ${customer.phone}` : customer.name,
              },
              {
                value: 'other',
                label: other.phone ? `${other.name} · ${other.phone}` : other.name,
              },
            ]}
          />
        </Stack>
      )}
      {keep && remove && (
        <Alert color="orange" icon={<IconGitMerge size={18} />} title={t('What will happen')}>
          <Stack gap={4}>
            <Text size="sm">
              {usage
                ? t('{{records}} of {{name}} move to {{keep}}.', {
                    records: records(usage),
                    name: remove.name,
                    keep: keep.name,
                  })
                : t('Counting what moves…')}
            </Text>
            {balance !== 0 && (
              <Text size="sm">
                {balance > 0
                  ? t('Its due of {{amount}} is added to {{keep}}.', {
                      amount: formatNPR(balance),
                      keep: keep.name,
                    })
                  : t('Its advance of {{amount}} is added to {{keep}}.', {
                      amount: formatNPR(-balance),
                      keep: keep.name,
                    })}
              </Text>
            )}
            <Text size="sm">
              {t(
                'Phone, address and PAN that {{keep}} is missing are copied over. Bills already printed keep the name on them.',
                { keep: keep.name },
              )}
            </Text>
            <Text size="sm" fw={500}>
              {t('The other record is then removed. This cannot be undone.')}
            </Text>
          </Stack>
        </Alert>
      )}
      <Group justify="flex-end">
        <Button variant="default" onClick={() => onDone(null)}>
          {t('Cancel')}
        </Button>
        <Button
          leftSection={<IconGitMerge size={16} />}
          disabled={!keep || !remove || !usage}
          loading={busy}
          onClick={() => void submit()}
        >
          {t('Merge')}
        </Button>
      </Group>
    </Stack>
  );
}

/** Merge another record of this customer into one of the two. */
export function openMergeCustomer(customer: Customer, onMerged: (keptId: number) => void) {
  const modalId = modals.open({
    title: i18n.t('Merge duplicate customer'),
    size: 'lg',
    children: (
      <MergeForm
        customer={customer}
        onDone={(keptId) => {
          modals.close(modalId);
          if (keptId !== null) onMerged(keptId);
        }}
      />
    ),
  });
}

function DeleteForm({
  customer,
  onDone,
}: {
  customer: Customer;
  onDone: (deleted: boolean, merge?: boolean) => void;
}) {
  const { t } = useTranslation();
  const client = useQueryClient();
  const records = useRecordsText();
  const [busy, setBusy] = useState(false);
  const { data: usage, error } = useQuery({
    queryKey: ['customer', customer.id, 'usage'],
    queryFn: () => apiGet<CustomerUsage>(`/api/v1/customers/${customer.id}/usage/`),
  });

  const remove = async () => {
    setBusy(true);
    try {
      await unwrap(
        api.DELETE('/api/v1/customers/{id}/', { params: { path: { id: customer.id } } }),
      );
      client.removeQueries({ queryKey: ['customer', customer.id] });
      await client.invalidateQueries({ queryKey: ['customers'] });
      notifySuccess(t('{{name}} is deleted.', { name: customer.name }));
      onDone(true);
    } catch (err) {
      notifyError(err, t('Could not delete'));
    } finally {
      setBusy(false);
    }
  };

  if (error) {
    return <Text size="sm">{t('Could not check this customer. Try again.')}</Text>;
  }
  if (!usage) {
    return (
      <Group justify="center" py="md">
        <Loader size="sm" />
      </Group>
    );
  }

  if (!usage.can_delete) {
    return (
      <Stack gap="md">
        <Alert color="yellow" icon={<IconAlertTriangle size={18} />}>
          {t(
            '{{name}} has {{records}}, so it cannot be deleted: bills and payments must stay on record.',
            { name: customer.name, records: records(usage) },
          )}
        </Alert>
        <Text size="sm">
          {t(
            'If this is a second record of another customer, merge the two. If you no longer work with them, edit the customer and turn them off; they stay in old bills and reports.',
          )}
        </Text>
        <Group justify="flex-end">
          <Button variant="default" onClick={() => onDone(false)}>
            {t('Close')}
          </Button>
          <Button leftSection={<IconGitMerge size={16} />} onClick={() => onDone(false, true)}>
            {t('Merge instead')}
          </Button>
        </Group>
      </Stack>
    );
  }

  return (
    <Stack gap="md">
      <Text size="sm">
        {t('{{name}} has no orders, bills or payments. Deleting removes the customer for good.', {
          name: customer.name,
        })}
      </Text>
      <Group justify="flex-end">
        <Button variant="default" onClick={() => onDone(false)}>
          {t('Cancel')}
        </Button>
        <Button
          color="red"
          leftSection={<IconTrash size={16} />}
          loading={busy}
          onClick={() => void remove()}
        >
          {t('Delete customer')}
        </Button>
      </Group>
    </Stack>
  );
}

/** Delete a customer with nothing on record; otherwise explain and offer a merge. */
export function openDeleteCustomer(
  customer: Customer,
  { onDeleted, onMerged }: { onDeleted: () => void; onMerged: (keptId: number) => void },
) {
  const modalId = modals.open({
    title: i18n.t('Delete {{name}}?', { name: customer.name }),
    children: (
      <DeleteForm
        customer={customer}
        onDone={(deleted, merge) => {
          modals.close(modalId);
          if (deleted) onDeleted();
          else if (merge) openMergeCustomer(customer, onMerged);
        }}
      />
    ),
  });
}

function DuplicateGroupCard({ group, onMerged }: { group: DuplicateGroup; onMerged: () => void }) {
  const { t } = useTranslation();
  const [keepId, setKeepId] = useState(String(group.customers[0].id));
  const [busy, setBusy] = useState(false);
  const keep = group.customers.find((c) => String(c.id) === keepId)!;
  const others = group.customers.filter((c) => c.id !== keep.id);

  const merge = async () => {
    setBusy(true);
    try {
      for (const other of others) await mergeInto(keep, other);
      notifySuccess(
        t('{{count}} records merged into {{name}}.', { count: others.length, name: keep.name }),
      );
      onMerged();
    } catch (err) {
      notifyError(err, t('Could not merge'));
      onMerged();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card withBorder padding="md">
      <Group justify="space-between" mb="xs" wrap="nowrap">
        <Text fw={600}>{group.name}</Text>
        <Text size="sm" c="dimmed">
          {t('{{count}} records', { count: group.customers.length })}
        </Text>
      </Group>
      <Radio.Group value={keepId} onChange={setKeepId}>
        <Stack gap="xs">
          {group.customers.map((c) => {
            const balance = toNumber(c.balance);
            return (
              <Radio
                key={c.id}
                value={String(c.id)}
                label={
                  <Group gap={8} wrap="wrap">
                    <Anchor component={Link} to={`/customers/${c.id}`} size="sm" target="_blank">
                      {[c.name, c.phone].filter(Boolean).join(' · ')}
                    </Anchor>
                    {!c.is_active && (
                      <Text size="xs" c="dimmed">
                        {t('(off)')}
                      </Text>
                    )}
                  </Group>
                }
                description={[
                  t('{{count}} orders', { count: c.orders_count }),
                  balance > 0
                    ? t('owes {{amount}}', { amount: formatNPR(balance) })
                    : balance < 0
                      ? t('advance {{amount}}', { amount: formatNPR(-balance) })
                      : t('nothing due'),
                  c.address,
                  t('added {{date}}', { date: c.created_at_bs }),
                ]
                  .filter(Boolean)
                  .join(' · ')}
              />
            );
          })}
        </Stack>
      </Radio.Group>
      <Group justify="space-between" mt="sm" wrap="wrap" gap="xs">
        <Text size="xs" c="dimmed">
          {t('Tick the one to keep. The others move onto it and are removed.')}
        </Text>
        <Button
          size="xs"
          leftSection={<IconGitMerge size={14} />}
          loading={busy}
          onClick={() =>
            modals.openConfirmModal({
              title: t('Merge into {{name}}?', { name: keep.name }),
              children: (
                <Text size="sm">
                  {t(
                    'Orders, bills, payments and balances of the other {{count}} records move to the one you ticked, and those records are removed. This cannot be undone.',
                    { count: others.length },
                  )}
                </Text>
              ),
              labels: { confirm: t('Merge'), cancel: t('Cancel') },
              onConfirm: () => void merge(),
            })
          }
        >
          {t('Merge into the ticked one')}
        </Button>
      </Group>
    </Card>
  );
}

function DuplicatesList() {
  const { t } = useTranslation();
  const client = useQueryClient();
  const { data, error, isFetching, refetch } = useQuery({
    queryKey: ['customers', 'duplicates'],
    queryFn: () => apiGet<DuplicateGroup[]>('/api/v1/customers/duplicates/'),
  });

  if (error) return <Text size="sm">{t('Could not load the list. Try again.')}</Text>;
  if (!data) {
    return (
      <Group justify="center" py="md">
        <Loader size="sm" />
      </Group>
    );
  }
  if (data.length === 0) {
    return (
      <Group gap="xs" py="md">
        <IconCheck size={18} color="var(--mantine-color-green-7)" />
        <Text size="sm">{t('No two customers share a name.')}</Text>
      </Group>
    );
  }
  return (
    <Stack gap="md">
      <Text size="sm" c="dimmed">
        {t(
          'Customers with the same name. Check the phone and address first: two different people can share a name.',
        )}
      </Text>
      {data.map((group) => (
        <DuplicateGroupCard
          key={group.customers.map((c) => c.id).join('-')}
          group={group}
          onMerged={() => {
            void client.invalidateQueries({ queryKey: ['customers'] });
            void refetch();
          }}
        />
      ))}
      {isFetching && (
        <Group justify="center">
          <Loader size="xs" />
        </Group>
      )}
    </Stack>
  );
}

/** Every group of customers that share a name, to merge one group at a time. */
export function openDuplicateCustomers() {
  modals.open({
    title: i18n.t('Customers added more than once'),
    size: 'lg',
    children: <DuplicatesList />,
  });
}
