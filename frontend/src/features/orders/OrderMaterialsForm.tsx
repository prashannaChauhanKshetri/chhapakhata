import {
  ActionIcon,
  Alert,
  Button,
  Card,
  Grid,
  Group,
  NumberInput,
  Select,
  Stack,
  Text,
} from '@mantine/core';
import { modals } from '@mantine/modals';
import { IconPlus } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';

import { api, unwrap } from '@/api/client';
import { apiGet } from '@/api/http';
import type { OrderDetail, Paginated, Roll, StockItem } from '@/api/types';
import { notifyError, notifySuccess } from '@/lib/forms';
import { formatQty } from '@/lib/format';

interface MaterialLine {
  key: number;
  order_item: string | null;
  stock_item: string | null;
  quantity: number | string;
  roll: string | null;
}

function RollSelect({
  stockItemId,
  orderItem,
  value,
  onChange,
}: {
  stockItemId: number;
  orderItem: OrderDetail['items'][number] | undefined;
  value: string | null;
  onChange: (value: string | null) => void;
}) {
  const { data, error } = useQuery({
    queryKey: ['rolls', { stock_item: stockItemId, status: 'active' }],
    queryFn: () =>
      apiGet<Paginated<Roll>>('/api/v1/rolls/', {
        stock_item: stockItemId,
        status: 'active',
        page_size: 200,
        ordering: 'code',
      }),
  });
  const minWidth = orderItem
    ? Math.min(Number(orderItem.width_ft), Number(orderItem.height_ft))
    : 0;
  const rolls = (data?.results ?? []).filter((roll) => Number(roll.width_ft) >= minWidth);
  if (error) {
    return (
      <Alert color="red" title="Could not load rolls">
        {error instanceof Error ? error.message : 'Refresh and try again.'}
      </Alert>
    );
  }
  return (
    <Select
      label="Roll"
      placeholder={rolls.length ? 'Select roll' : 'No fitting rolls available'}
      data={rolls.map((roll) => ({
        value: String(roll.id),
        label: `${roll.code} · ${formatQty(roll.width_ft)} ft · ${formatQty(roll.remaining_sqft)} sq ft`,
      }))}
      value={value}
      onChange={onChange}
      searchable
      required
      nothingFoundMessage="No fitting rolls available"
      disabled={!rolls.length}
    />
  );
}

function OrderMaterialsForm({ order, onDone }: { order: OrderDetail; onDone: () => void }) {
  const [lines, setLines] = useState<MaterialLine[]>([
    {
      key: 0,
      order_item: String(order.items[0]?.id ?? ''),
      stock_item: null,
      quantity: '',
      roll: null,
    },
  ]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { data: stockItems = [], error: stockItemsError } = useQuery({
    queryKey: ['stock-items', { is_active: true }],
    queryFn: () => apiGet<StockItem[]>('/api/v1/stock-items/', { is_active: true }),
  });

  const updateLine = (key: number, patch: Partial<MaterialLine>) => {
    setLines((current) => current.map((line) => (line.key === key ? { ...line, ...patch } : line)));
  };

  const submit = async () => {
    setError(null);
    if (
      lines.some(
        (line) =>
          !line.order_item ||
          !line.stock_item ||
          !line.quantity ||
          Number(line.quantity) <= 0 ||
          (stockItems.find((item) => String(item.id) === line.stock_item)?.is_roll_media &&
            !line.roll),
      )
    ) {
      setError('Choose an order item, stock item, quantity, and roll when required.');
      return;
    }

    setBusy(true);
    try {
      await unwrap(
        api.POST('/api/v1/orders/{id}/materials/', {
          params: { path: { id: order.id } },
          body: {
            lines: lines.map((line) => ({
              order_item: Number(line.order_item),
              stock_item: Number(line.stock_item),
              quantity: String(line.quantity),
              ...(line.roll ? { roll: Number(line.roll) } : {}),
            })),
          },
        }),
      );
      notifySuccess('Materials recorded');
      onDone();
    } catch (submitError) {
      notifyError(submitError);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Stack gap="sm">
      {error && <Alert color="red">{error}</Alert>}
      {stockItemsError && (
        <Alert color="red" title="Could not load stock items">
          {stockItemsError instanceof Error ? stockItemsError.message : 'Refresh and try again.'}
        </Alert>
      )}
      {lines.map((line, index) => {
        const orderItem = order.items.find((item) => String(item.id) === line.order_item);
        const stockItem = stockItems.find((item) => String(item.id) === line.stock_item);
        return (
          <Card key={line.key} withBorder padding="sm">
            <Group justify="space-between" mb="xs">
              <Text size="xs" fw={600} c="dimmed">
                Material {index + 1}
              </Text>
              <ActionIcon
                aria-label={`Remove material ${index + 1}`}
                variant="subtle"
                color="red"
                disabled={lines.length === 1}
                onClick={() =>
                  setLines((current) => current.filter((entry) => entry.key !== line.key))
                }
              >
                ×
              </ActionIcon>
            </Group>
            <Grid align="flex-end" gap="sm">
              <Grid.Col span={{ base: 12, sm: 6 }}>
                <Select
                  label="Order item"
                  data={order.items.map((item) => ({
                    value: String(item.id),
                    label: `${item.line_no}. ${item.media_name}`,
                  }))}
                  value={line.order_item}
                  onChange={(value) => updateLine(line.key, { order_item: value, roll: null })}
                  searchable
                />
              </Grid.Col>
              <Grid.Col span={{ base: 12, sm: 6 }}>
                <Select
                  label="Stock item"
                  data={stockItems.map((item) => ({
                    value: String(item.id),
                    label: `${item.name} · ${formatQty(item.on_hand)} ${item.unit}`,
                  }))}
                  value={line.stock_item}
                  onChange={(value) => updateLine(line.key, { stock_item: value, roll: null })}
                  searchable
                />
              </Grid.Col>
              {stockItem?.is_roll_media && (
                <Grid.Col span={{ base: 12, sm: 6 }}>
                  <RollSelect
                    stockItemId={stockItem.id}
                    orderItem={orderItem}
                    value={line.roll}
                    onChange={(value) => updateLine(line.key, { roll: value })}
                  />
                </Grid.Col>
              )}
              <Grid.Col span={{ base: 12, sm: 6 }}>
                <NumberInput
                  label={
                    stockItem?.is_roll_media
                      ? 'Square feet used'
                      : `Quantity${stockItem ? ` (${stockItem.unit})` : ''}`
                  }
                  min={0.01}
                  decimalScale={2}
                  value={line.quantity}
                  onChange={(value) => updateLine(line.key, { quantity: value })}
                />
              </Grid.Col>
            </Grid>
          </Card>
        );
      })}
      <Group justify="space-between">
        <Button
          variant="light"
          leftSection={<IconPlus size={16} />}
          disabled={!!stockItemsError}
          onClick={() =>
            setLines((current) => [
              ...current,
              {
                key: Math.max(-1, ...current.map((line) => line.key)) + 1,
                order_item: String(order.items[0]?.id ?? ''),
                stock_item: null,
                quantity: '',
                roll: null,
              },
            ])
          }
        >
          Add material
        </Button>
        <Text size="xs" c="dimmed">
          Stock will be checked before anything is deducted.
        </Text>
      </Group>
      <Group justify="flex-end" mt="xs">
        <Button variant="default" onClick={onDone}>
          Cancel
        </Button>
        <Button loading={busy} disabled={!!stockItemsError} onClick={() => void submit()}>
          Record materials
        </Button>
      </Group>
    </Stack>
  );
}

export function openOrderMaterials(order: OrderDetail, onSaved: () => void) {
  const id = modals.open({
    title: `Materials · ${order.order_no}`,
    size: 'xl',
    children: (
      <OrderMaterialsForm
        order={order}
        onDone={() => {
          modals.close(id);
          onSaved();
        }}
      />
    ),
  });
}
