import { ActionIcon, Group, Select, Text, Tooltip } from '@mantine/core';
import { useDebouncedValue } from '@mantine/hooks';
import { IconPlus, IconUserPlus } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { apiGet } from '@/api/http';
import type { Customer, Paginated } from '@/api/types';
import { formatNPR, toNumber } from '@/lib/format';

import { openCustomerModal } from './CustomerForm';

interface CustomerSelectProps {
  value: Customer | null;
  onChange: (customer: Customer | null) => void;
  error?: React.ReactNode;
  disabled?: boolean;
  label?: string;
  /** Offer "add a new customer" (default true). */
  allowNew?: boolean;
  /** Only customers that are turned on (default true). */
  activeOnly?: boolean;
  /** Leave this customer out of the list. */
  exclude?: number;
}

const NEW = '__new__';

/** Search customers by name, phone or PAN; add a new one without leaving the form. */
export function CustomerSelect({
  value,
  onChange,
  error,
  disabled,
  label,
  allowNew = true,
  activeOnly = true,
  exclude,
}: CustomerSelectProps) {
  const { t } = useTranslation();
  const [search, setSearch] = useState('');
  const [debounced] = useDebouncedValue(search, 250);
  const { data, isFetching } = useQuery({
    queryKey: ['customers', 'picker', debounced, activeOnly],
    queryFn: () =>
      apiGet<Paginated<Customer>>('/api/v1/customers/', {
        search: debounced,
        is_active: activeOnly ? 'true' : undefined,
        page_size: 20,
      }),
    enabled: !disabled,
    placeholderData: (previous) => previous,
  });

  const options = useMemo(() => {
    const list = (data?.results ?? []).filter((c) => c.id !== exclude);
    const all = value && !list.some((c) => c.id === value.id) ? [value, ...list] : list;
    return all;
  }, [data, value, exclude]);

  const label_ = (c: Customer) => (c.phone ? `${c.name} · ${c.phone}` : c.name);

  // Offer to add the typed name whenever it doesn't exactly match an existing customer.
  const typed = search.trim();
  const showAdd =
    allowNew &&
    !disabled &&
    typed.length >= 2 &&
    !isFetching &&
    debounced === search &&
    !options.some((c) => c.name.toLowerCase() === typed.toLowerCase() || label_(c) === typed);
  const addNew = (name: string) =>
    openCustomerModal({ initialName: name, onSaved: (c) => onChange(c) });

  return (
    <Group gap="xs" align="flex-start" wrap="nowrap">
      <Select
        style={{ flex: 1 }}
        label={label ?? t('Customer')}
        placeholder={t('Search by name, phone or PAN')}
        searchable
        clearable
        disabled={disabled}
        error={error}
        value={value ? String(value.id) : null}
        searchValue={search}
        onSearchChange={setSearch}
        data={[
          ...options.map((c) => ({ value: String(c.id), label: label_(c) })),
          ...(showAdd ? [{ value: NEW, label: typed }] : []),
        ]}
        filter={({ options: opts }) => opts}
        nothingFoundMessage={isFetching ? t('Searching…') : t('Type a name, phone or PAN')}
        onChange={(id) => {
          if (id === NEW) {
            addNew(typed);
            return;
          }
          onChange(options.find((c) => String(c.id) === id) ?? null);
        }}
        renderOption={({ option }) => {
          if (option.value === NEW) {
            return (
              <Group gap="xs" wrap="nowrap" c="slate.8">
                <IconPlus size={16} />
                <Text size="sm" fw={500}>
                  {t('Add “{{name}}” as a new customer', { name: typed })}
                </Text>
              </Group>
            );
          }
          const c = options.find((x) => String(x.id) === option.value);
          if (!c) return option.label;
          const balance = toNumber(c.balance);
          return (
            <Group justify="space-between" w="100%" wrap="nowrap" gap="sm">
              <div style={{ minWidth: 0 }}>
                <Text size="sm" lineClamp={1}>
                  {c.name}
                </Text>
                <Text size="xs" c="dimmed" lineClamp={1}>
                  {[c.phone, c.address].filter(Boolean).join(' · ') || '—'}
                </Text>
              </div>
              {balance !== 0 && (
                <Text size="xs" c={balance > 0 ? 'red.7' : 'green.7'} className="num">
                  {balance > 0 ? t('Due') : t('Advance')} {formatNPR(Math.abs(balance))}
                </Text>
              )}
            </Group>
          );
        }}
      />
      {allowNew && !disabled && (
        <Tooltip label={t('New customer')}>
          <ActionIcon
            variant="default"
            size={36}
            mt={label === '' ? 0 : 25}
            aria-label={t('New customer')}
            onClick={() => addNew(search)}
          >
            <IconUserPlus size={18} />
          </ActionIcon>
        </Tooltip>
      )}
    </Group>
  );
}
