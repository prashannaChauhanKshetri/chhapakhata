import {
  ActionIcon,
  Button,
  Card,
  FileInput,
  Grid,
  Group,
  NumberInput,
  Paper,
  Select,
  Stack,
  Switch,
  Text,
  Textarea,
  TextInput,
  Tooltip,
} from '@mantine/core';
import { DatePickerInput } from '@mantine/dates';
import { useForm } from '@mantine/form';
import { modals } from '@mantine/modals';
import {
  IconBuildingStore,
  IconCheck,
  IconPhotoPlus,
  IconPlus,
  IconTrash,
} from '@tabler/icons-react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams } from 'react-router';

import { api, ensureCsrfCookie, fetchWithTimeout, unwrap } from '@/api/client';
import { ApiError } from '@/api/errors';
import { apiGet } from '@/api/http';
import type { Purchase, StockItem, Supplier } from '@/api/types';
import { PageHeader } from '@/components/PageHeader';
import { FormSkeleton } from '@/components/Skeletons';
import { QueryError } from '@/components/QueryError';
import { handleFormError, notifySuccess } from '@/lib/forms';
import { formatNPR, formatQty, todayISO, toNumber } from '@/lib/format';

import { openStockItemModal } from './StockForms';

interface LineValue {
  key: number;
  stock_item: string | null;
  quantity: number | string;
  roll_count: number | string;
  roll_width_ft: number | string;
  roll_length_ft: number | string;
  amount: number | string;
}

let lineKey = 0;
const emptyLine = (): LineValue => ({
  key: lineKey++,
  stock_item: null,
  quantity: '',
  roll_count: 1,
  roll_width_ft: '',
  roll_length_ft: '',
  amount: '',
});

function SupplierForm({ onDone }: { onDone: (s: Supplier | null) => void }) {
  const client = useQueryClient();
  const [busy, setBusy] = useState(false);
  const form = useForm({ initialValues: { name: '', phone: '', address: '', pan_no: '' } });
  const submit = form.onSubmit(async (values) => {
    setBusy(true);
    try {
      const supplier = await unwrap(api.POST('/api/v1/suppliers/', { body: values }));
      await client.invalidateQueries({ queryKey: ['suppliers'] });
      onDone(supplier);
    } catch (error) {
      handleFormError(error, form);
    } finally {
      setBusy(false);
    }
  });
  return (
    <form onSubmit={submit}>
      <Stack gap="sm">
        <TextInput label="Supplier name" data-autofocus {...form.getInputProps('name')} />
        <TextInput label="Phone" {...form.getInputProps('phone')} />
        <TextInput label="Address" {...form.getInputProps('address')} />
        <TextInput label="PAN / VAT no." maxLength={9} {...form.getInputProps('pan_no')} />
        <Group justify="flex-end">
          <Button variant="default" onClick={() => onDone(null)}>
            Cancel
          </Button>
          <Button type="submit" loading={busy}>
            Add supplier
          </Button>
        </Group>
      </Stack>
    </form>
  );
}

export default function PurchaseFormPage() {
  const { id } = useParams();
  const purchaseQuery = useQuery({
    queryKey: ['purchase', Number(id)],
    queryFn: () => apiGet<Purchase>(`/api/v1/purchases/${id}/`),
    enabled: !!id,
  });

  if (purchaseQuery.error)
    return <QueryError error={purchaseQuery.error} onRetry={() => void purchaseQuery.refetch()} />;
  if (id && !purchaseQuery.data) return <FormSkeleton />;
  return <PurchaseForm key={id ?? 'new'} purchase={purchaseQuery.data} />;
}

function PurchaseForm({ purchase }: { purchase?: Purchase }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const client = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [billImage, setBillImage] = useState<File | null>(null);
  const [billOnly, setBillOnly] = useState(purchase?.status === 'pending');
  const { data: suppliers = [] } = useQuery({
    queryKey: ['suppliers'],
    queryFn: () => apiGet<Supplier[]>('/api/v1/suppliers/', { is_active: 'true' }),
  });
  const { data: items = [] } = useQuery({
    queryKey: ['stock-items', { is_active: 'true' }],
    queryFn: () => apiGet<StockItem[]>('/api/v1/stock-items/', { is_active: 'true' }),
  });

  const form = useForm({
    initialValues: {
      supplier: purchase ? String(purchase.supplier) : null,
      purchase_date: purchase?.purchase_date ?? todayISO(),
      bill_no: purchase?.bill_no ?? '',
      notes: purchase?.notes ?? '',
      lines: purchase?.lines.length
        ? purchase.lines.map((line) => ({
            key: lineKey++,
            stock_item: String(line.stock_item),
            quantity: line.quantity,
            roll_count: line.roll_count ?? 1,
            roll_width_ft: line.roll_width_ft ?? '',
            roll_length_ft: line.roll_length_ft ?? '',
            amount: line.amount,
          }))
        : [emptyLine()],
    },
    validate: {
      supplier: (v) => (v ? null : t('Choose the supplier')),
    },
  });

  const addSupplier = () => {
    const id = modals.open({
      title: t('New supplier'),
      children: (
        <SupplierForm
          onDone={(supplier) => {
            modals.close(id);
            if (supplier) form.setFieldValue('supplier', String(supplier.id));
          }}
        />
      ),
    });
  };

  const total = form.values.lines.reduce((sum, l) => sum + toNumber(l.amount), 0);

  const submit = form.onSubmit(async (values) => {
    if (billOnly && !billImage && !purchase?.bill_image) {
      form.setFieldError('bill_image', t('Attach a bill photo to save this purchase for later.'));
      return;
    }
    if (!billOnly) {
      if (!values.lines.length) {
        form.setFieldError('lines', t('Add an item, or save the bill photo for later.'));
        return;
      }
      for (const [index, line] of values.lines.entries()) {
        const item = items.find((candidate) => String(candidate.id) === line.stock_item);
        if (!item) {
          form.setFieldError(`lines.${index}.stock_item`, t('Choose the item'));
          return;
        }
        if (line.amount === '') {
          form.setFieldError(`lines.${index}.amount`, t('Enter the bill amount'));
          return;
        }
        if (
          item.is_roll_media
            ? toNumber(line.roll_count) < 1 ||
              toNumber(line.roll_width_ft) <= 0 ||
              toNumber(line.roll_length_ft) <= 0
            : toNumber(line.quantity) <= 0
        ) {
          form.setFieldError(
            item.is_roll_media ? `lines.${index}.roll_width_ft` : `lines.${index}.quantity`,
            item.is_roll_media
              ? t('Enter roll count, width, and length')
              : t('Enter a quantity above zero'),
          );
          return;
        }
      }
    }
    setBusy(true);
    try {
      const body = new FormData();
      body.append('supplier', String(Number(values.supplier)));
      body.append('purchase_date', values.purchase_date);
      body.append('bill_no', values.bill_no);
      body.append('notes', values.notes);
      body.append(
        'lines',
        JSON.stringify(
          (billOnly ? [] : values.lines).map((l) => {
            const item = items.find((i) => String(i.id) === l.stock_item);
            return item?.is_roll_media
              ? {
                  stock_item: Number(l.stock_item),
                  amount: String(toNumber(l.amount)),
                  roll_count: toNumber(l.roll_count),
                  roll_width_ft: String(l.roll_width_ft),
                  roll_length_ft: String(l.roll_length_ft),
                }
              : {
                  stock_item: Number(l.stock_item),
                  amount: String(toNumber(l.amount)),
                  quantity: String(l.quantity),
                };
          }),
        ),
      );
      if (billImage) body.append('bill_image', billImage);
      const response = await fetchWithTimeout(
        purchase ? `/api/v1/purchases/${purchase.id}/` : '/api/v1/purchases/',
        {
          method: purchase ? 'PUT' : 'POST',
          body,
          credentials: 'same-origin',
          headers: { 'X-CSRFToken': await ensureCsrfCookie() },
        },
      );
      if (!response.ok) throw await ApiError.fromResponse(response);
      const saved = (await response.json()) as Purchase;
      await Promise.all(
        ['purchases', 'purchase', 'stock-items', 'rolls', 'stock-movements', 'dashboard'].map((k) =>
          client.invalidateQueries({ queryKey: [k] }),
        ),
      );
      notifySuccess(
        purchase
          ? t('Purchase {{no}} updated', { no: saved.purchase_no })
          : t('Purchase {{no}} recorded', { no: saved.purchase_no }),
      );
      navigate('/purchases');
    } catch (error) {
      handleFormError(error, form, t('Purchase not saved'));
    } finally {
      setBusy(false);
    }
  });

  return (
    <>
      <PageHeader
        back={{ to: '/purchases', label: t('Purchases') }}
        title={purchase ? t('Edit purchase') : t('New purchase')}
        description={
          purchase
            ? t('Correct purchase details; stock changes are recorded and checked.')
            : t('Enter what the supplier bill says, or save its photo and add stock items later.')
        }
      />
      <form onSubmit={submit} noValidate>
        <Grid gap="lg">
          <Grid.Col span={{ base: 12, lg: 8 }}>
            <Stack gap="lg">
              <Card>
                <Grid gap="sm">
                  <Grid.Col span={{ base: 12, md: 5 }}>
                    <Group gap="xs" align="flex-end" wrap="nowrap">
                      <Select
                        style={{ flex: 1 }}
                        label={t('Supplier')}
                        searchable
                        data={suppliers.map((s) => ({ value: String(s.id), label: s.name }))}
                        {...form.getInputProps('supplier')}
                      />
                      <Tooltip label={t('New supplier')}>
                        <ActionIcon
                          variant="default"
                          size={36}
                          onClick={addSupplier}
                          aria-label={t('New supplier')}
                        >
                          <IconBuildingStore size={18} />
                        </ActionIcon>
                      </Tooltip>
                    </Group>
                  </Grid.Col>
                  <Grid.Col span={{ base: 6, md: 3 }}>
                    <DatePickerInput
                      label={t('Bill date')}
                      valueFormat="D MMM YYYY"
                      maxDate={todayISO()}
                      {...form.getInputProps('purchase_date')}
                    />
                  </Grid.Col>
                  <Grid.Col span={{ base: 6, md: 4 }}>
                    <TextInput label={t('Supplier bill no.')} {...form.getInputProps('bill_no')} />
                  </Grid.Col>
                </Grid>
                <Switch
                  mt="md"
                  label={t('Save bill photo only; add item details later')}
                  description={t(
                    'This saves the bill as pending and does not change stock until you add its items.',
                  )}
                  checked={billOnly}
                  onChange={(event) => {
                    const checked = event.currentTarget.checked;
                    setBillOnly(checked);
                    if (!checked && form.values.lines.length === 0)
                      form.setFieldValue('lines', [emptyLine()]);
                  }}
                />
              </Card>

              {billOnly ? (
                <Card>
                  <Text fw={600} size="lg" mb="sm">
                    {t('Item details saved later')}
                  </Text>
                  <Text size="sm" c="dimmed">
                    {t(
                      'No stock is added yet. Open this purchase from the Purchases list when you are ready to enter its items.',
                    )}
                  </Text>
                </Card>
              ) : (
                <Card>
                  <Text fw={600} size="lg" mb="sm">
                    {t('Items')}
                  </Text>
                  <Stack gap="sm">
                    {form.values.lines.map((line, i) => {
                      const item = items.find((x) => String(x.id) === line.stock_item);
                      const sqft =
                        toNumber(line.roll_count) *
                        toNumber(line.roll_width_ft) *
                        toNumber(line.roll_length_ft);
                      return (
                        <Paper key={line.key} radius="md" p="md" bg="var(--ck-subtle)">
                          <Grid gap="sm" align="flex-end">
                            <Grid.Col span={{ base: 12, md: item?.is_roll_media ? 6 : 5 }}>
                              <Group gap="xs" align="flex-end" wrap="nowrap">
                                <Select
                                  style={{ flex: 1 }}
                                  label={t('Item')}
                                  searchable
                                  data={items.map((x) => ({
                                    value: String(x.id),
                                    label: `${x.name} (${x.unit_label})`,
                                  }))}
                                  {...form.getInputProps(`lines.${i}.stock_item`)}
                                />
                                <Tooltip label={t('Add stock item')}>
                                  <ActionIcon
                                    variant="default"
                                    size={36}
                                    onClick={() =>
                                      openStockItemModal(undefined, (stockItem) =>
                                        form.setFieldValue(
                                          `lines.${i}.stock_item`,
                                          String(stockItem.id),
                                        ),
                                      )
                                    }
                                    aria-label={t('Add stock item')}
                                  >
                                    <IconPlus size={18} />
                                  </ActionIcon>
                                </Tooltip>
                              </Group>
                            </Grid.Col>
                            {item?.is_roll_media ? (
                              <>
                                <Grid.Col span={{ base: 4, md: 2 }}>
                                  <NumberInput
                                    label={t('Rolls')}
                                    min={1}
                                    allowDecimal={false}
                                    {...form.getInputProps(`lines.${i}.roll_count`)}
                                  />
                                </Grid.Col>
                                <Grid.Col span={{ base: 4, md: 2 }}>
                                  <NumberInput
                                    label={t('Width ft')}
                                    min={0}
                                    decimalScale={2}
                                    {...form.getInputProps(`lines.${i}.roll_width_ft`)}
                                  />
                                </Grid.Col>
                                <Grid.Col span={{ base: 4, md: 2 }}>
                                  <NumberInput
                                    label={t('Length ft')}
                                    min={0}
                                    decimalScale={2}
                                    {...form.getInputProps(`lines.${i}.roll_length_ft`)}
                                  />
                                </Grid.Col>
                              </>
                            ) : (
                              <Grid.Col span={{ base: 12, md: 3 }}>
                                <NumberInput
                                  label={
                                    item
                                      ? t('Quantity ({{unit}})', { unit: item.unit_label })
                                      : t('Quantity')
                                  }
                                  min={0}
                                  decimalScale={2}
                                  {...form.getInputProps(`lines.${i}.quantity`)}
                                />
                              </Grid.Col>
                            )}
                            <Grid.Col span={{ base: 10, md: 'auto' }}>
                              <NumberInput
                                label={t('Amount (Rs)')}
                                min={0}
                                decimalScale={2}
                                thousandSeparator=","
                                {...form.getInputProps(`lines.${i}.amount`)}
                              />
                            </Grid.Col>
                            <Grid.Col span={{ base: 2, md: 'content' }}>
                              <ActionIcon
                                color="red"
                                size={36}
                                disabled={form.values.lines.length === 1}
                                onClick={() => form.removeListItem('lines', i)}
                                aria-label={t('Remove line')}
                              >
                                <IconTrash size={16} />
                              </ActionIcon>
                            </Grid.Col>
                          </Grid>
                          {item?.is_roll_media && sqft > 0 && (
                            <Text size="xs" c="dimmed" mt={6}>
                              {t('{{sqft}} sq ft in total', { sqft: formatQty(sqft) })}
                              {toNumber(line.amount) > 0
                                ? ` · Rs ${formatQty(toNumber(line.amount) / sqft)} per sq ft`
                                : ''}
                            </Text>
                          )}
                        </Paper>
                      );
                    })}
                    <Button
                      variant="default"
                      w="fit-content"
                      leftSection={<IconPlus size={16} />}
                      onClick={() => form.insertListItem('lines', emptyLine())}
                    >
                      {t('Add another item')}
                    </Button>
                  </Stack>
                </Card>
              )}
            </Stack>
          </Grid.Col>

          <Grid.Col span={{ base: 12, lg: 4 }}>
            <Card style={{ position: 'sticky', top: 'calc(64px + var(--mantine-spacing-lg))' }}>
              <Text fw={600} size="lg" mb="sm">
                {t('Summary')}
              </Text>
              <Stack gap="xs">
                <Group justify="space-between">
                  <Text size="sm" c="dimmed">
                    {t('Items')}
                  </Text>
                  <Text size="sm" className="num">
                    {billOnly ? t('Pending') : form.values.lines.filter((l) => l.stock_item).length}
                  </Text>
                </Group>
                <Group
                  justify="space-between"
                  align="baseline"
                  pt="xs"
                  style={{ borderTop: '1px solid var(--ck-border)' }}
                >
                  <Text fw={600}>{t('Bill total')}</Text>
                  {billOnly ? (
                    <Text fw={600} size="sm">
                      {t('Add items later')}
                    </Text>
                  ) : (
                    <Text fw={600} fz={22} className="num">
                      {formatNPR(total)}
                    </Text>
                  )}
                </Group>
                <Textarea
                  label={t('Notes')}
                  placeholder={t('Optional')}
                  autosize
                  minRows={2}
                  {...form.getInputProps('notes')}
                />
                <FileInput
                  label={t('Supplier bill photo')}
                  description={
                    purchase?.bill_image && !billImage
                      ? t('A photo is already attached; upload another to replace it.')
                      : t('Optional · image up to 10 MB')
                  }
                  accept="image/*"
                  clearable
                  error={form.errors.bill_image}
                  leftSection={<IconPhotoPlus size={16} />}
                  value={billImage}
                  onChange={setBillImage}
                />
                <Button
                  type="submit"
                  loading={busy}
                  fullWidth
                  leftSection={<IconCheck size={16} />}
                >
                  {purchase
                    ? t('Save changes')
                    : billOnly
                      ? t('Save bill for later')
                      : t('Save purchase')}
                </Button>
                <Text size="xs" c="dimmed">
                  {billOnly
                    ? t('Stock remains unchanged until you add the items.')
                    : t('Stock is adjusted when you save.')}
                </Text>
              </Stack>
            </Card>
          </Grid.Col>
        </Grid>
      </form>
    </>
  );
}
