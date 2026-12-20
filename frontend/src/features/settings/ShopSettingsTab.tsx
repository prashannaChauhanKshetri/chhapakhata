import {
  Alert,
  Button,
  Card,
  ColorInput,
  FileInput,
  Grid,
  Group,
  Image,
  NumberInput,
  SegmentedControl,
  Stack,
  Switch,
  Text,
  Textarea,
  TextInput,
} from '@mantine/core';
import { useForm } from '@mantine/form';
import { IconCheck, IconEye, IconInfoCircle, IconUpload } from '@tabler/icons-react';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ensureCsrfCookie, fetchWithTimeout } from '@/api/client';
import { ApiError } from '@/api/errors';
import { FILE_TIMEOUT_MS, openFile } from '@/api/files';
import type { ShopSettings } from '@/api/types';
import { FormSkeleton } from '@/components/Skeletons';
import { SectionCard } from '@/components/SectionCard';
import { handleFormError, notifyError, notifySuccess } from '@/lib/forms';
import { toNumber } from '@/lib/format';

import { useShopSettings } from '../orders/useCatalog';

type ImageField = 'logo' | 'stamp_image' | 'signature_image';
const IMAGE_FIELDS: { key: ImageField; label: string; hint: string }[] = [
  {
    key: 'logo',
    label: 'Logo',
    hint: 'Top-left of every document. PNG with transparent background works best.',
  },
  {
    key: 'stamp_image',
    label: 'Stamp',
    hint: 'Printed over the signature area of invoices and quotations.',
  },
  { key: 'signature_image', label: 'Signature', hint: 'Authorised signature for invoices.' },
];

/** Print colours that stay clear on paper and with white text on them. */
const PRINT_COLOURS = ['#1D4E89', '#0F766E', '#166534', '#7A1F1F', '#9A3412', '#5B21B6', '#0B1220'];

function ShopForm({ shop }: { shop: ShopSettings }) {
  const { t } = useTranslation();
  const client = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [files, setFiles] = useState<Partial<Record<ImageField, File | null>>>({});
  const [remove, setRemove] = useState<Partial<Record<ImageField, boolean>>>({});
  const form = useForm({
    initialValues: {
      name: shop.name,
      tagline: shop.tagline ?? '',
      address: shop.address ?? '',
      phone: shop.phone ?? '',
      email: shop.email ?? '',
      pan_vat_number: shop.pan_vat_number ?? '',
      is_vat_registered: shop.is_vat_registered ?? false,
      vat_rate: toNumber(shop.vat_rate) as number | string,
      default_min_sqft: toNumber(shop.default_min_sqft) as number | string,
      round_total_to_rupee: shop.round_total_to_rupee ?? false,
      track_production: shop.track_production ?? true,
      material_deduction_mode: shop.material_deduction_mode ?? 'manual',
      front_desk_max_discount_percent: toNumber(shop.front_desk_max_discount_percent) as
        | number
        | string,
      invoice_footer_note: shop.invoice_footer_note ?? '',
      payment_info: shop.payment_info ?? '',
      print_color: shop.print_color ?? '#1D4E89',
      print_text_size: (shop.print_text_size ?? 'normal') as string,
      print_header: (shop.print_header ?? 'left') as string,
      quotation_validity_days: shop.quotation_validity_days ?? 7,
      quotation_terms: shop.quotation_terms ?? '',
      order_number_pattern: shop.order_number_pattern ?? '',
      job_number_pattern: shop.job_number_pattern ?? '',
      invoice_number_pattern: shop.invoice_number_pattern ?? '',
      receipt_number_pattern: shop.receipt_number_pattern ?? '',
      purchase_number_pattern: shop.purchase_number_pattern ?? '',
    },
    validate: { name: (v) => (v.trim() ? null : t('Enter the shop name')) },
  });

  const preview = (size: 'a4' | 'a5') =>
    openFile(`/api/v1/settings/shop/preview/?size=${size}`).catch((e) =>
      notifyError(e, t('Could not create the preview')),
    );

  const submit = form.onSubmit(async (values) => {
    setBusy(true);
    try {
      const body = new FormData();
      Object.entries(values).forEach(([k, v]) => body.append(k, String(v)));
      IMAGE_FIELDS.forEach(({ key }) => {
        const file = files[key];
        if (file) body.append(key, file);
        if (remove[key]) body.append(`remove_${key}`, 'true');
      });
      const response = await fetchWithTimeout(
        '/api/v1/settings/shop/',
        {
          method: 'PATCH',
          body,
          credentials: 'same-origin',
          headers: { 'X-CSRFToken': await ensureCsrfCookie() },
        },
        FILE_TIMEOUT_MS,
      );
      if (!response.ok) throw await ApiError.fromResponse(response);
      await client.invalidateQueries({ queryKey: ['settings', 'shop'] });
      setFiles({});
      setRemove({});
      notifySuccess(t('Shop settings saved'));
    } catch (error) {
      handleFormError(error, form);
    } finally {
      setBusy(false);
    }
  });

  return (
    <form onSubmit={submit} noValidate>
      <Stack gap="lg">
        <Grid gap="lg" align="flex-start">
          <Grid.Col span={{ base: 12, lg: 7 }}>
            <Stack gap="lg">
              <SectionCard
                title={t('Shop details')}
                description={t('Printed on every bill, quotation and statement.')}
              >
                <Grid gap="sm">
                  <Grid.Col span={12}>
                    <TextInput label={t('Shop name')} {...form.getInputProps('name')} />
                  </Grid.Col>
                  <Grid.Col span={12}>
                    <TextInput label={t('Tagline')} {...form.getInputProps('tagline')} />
                  </Grid.Col>
                  <Grid.Col span={12}>
                    <TextInput label={t('Address')} {...form.getInputProps('address')} />
                  </Grid.Col>
                  <Grid.Col span={{ base: 12, sm: 6 }}>
                    <TextInput
                      label={t('Phone')}
                      description={t('Several numbers? Separate them with |')}
                      placeholder="9848029918 | 9867362776"
                      {...form.getInputProps('phone')}
                    />
                  </Grid.Col>
                  <Grid.Col span={{ base: 12, sm: 6 }}>
                    <TextInput
                      label={t('Email')}
                      description={t('Optional')}
                      {...form.getInputProps('email')}
                    />
                  </Grid.Col>
                  <Grid.Col span={12}>
                    <TextInput
                      label={t('PAN / VAT number')}
                      maxLength={20}
                      {...form.getInputProps('pan_vat_number')}
                    />
                  </Grid.Col>
                </Grid>
              </SectionCard>

              <SectionCard
                title={t('Bills and quotations')}
                description={t('What prints on bills and quotations, besides the shop details.')}
              >
                <Grid gap="md">
                  {IMAGE_FIELDS.map(({ key, label, hint }) => {
                    const current = shop[key];
                    return (
                      <Grid.Col key={key} span={{ base: 12, sm: 4 }}>
                        <Stack gap={6}>
                          <FileInput
                            label={t(label)}
                            description={t(hint)}
                            accept="image/png,image/jpeg,image/webp"
                            placeholder={current ? t('Replace image') : t('Choose image')}
                            leftSection={<IconUpload size={16} />}
                            clearable
                            value={files[key] ?? null}
                            onChange={(file) => setFiles((f) => ({ ...f, [key]: file }))}
                          />
                          {current && !remove[key] && (
                            <Group gap="sm">
                              <Image
                                src={current}
                                alt={label}
                                h={48}
                                w="auto"
                                fit="contain"
                                radius="sm"
                                bg="slate.0"
                                p={4}
                              />
                              <Button
                                size="compact-xs"
                                variant="subtle"
                                color="red"
                                onClick={() => setRemove((r) => ({ ...r, [key]: true }))}
                              >
                                {t('Remove')}
                              </Button>
                            </Group>
                          )}
                          {remove[key] && (
                            <Text size="xs" c="red.7">
                              {t('Will be removed when you save.')}
                            </Text>
                          )}
                        </Stack>
                      </Grid.Col>
                    );
                  })}
                  <Grid.Col span={12}>
                    <TextInput
                      label={t('Invoice footer note')}
                      {...form.getInputProps('invoice_footer_note')}
                    />
                  </Grid.Col>
                  <Grid.Col span={{ base: 12, sm: 5 }}>
                    <NumberInput
                      label={t('Quotation valid for (days)')}
                      min={1}
                      max={90}
                      allowDecimal={false}
                      {...form.getInputProps('quotation_validity_days')}
                    />
                  </Grid.Col>
                  <Grid.Col span={{ base: 12, sm: 7 }}>
                    <Textarea
                      label={t('Quotation terms')}
                      autosize
                      minRows={1}
                      {...form.getInputProps('quotation_terms')}
                    />
                  </Grid.Col>
                </Grid>
              </SectionCard>

              <SectionCard title={t('Print layout')}>
                <Text size="sm" c="dimmed" mb="sm">
                  {t(
                    'How bills, quotations and statements look. The shop name, address, phone and email above print at the top of every page.',
                  )}
                </Text>
                <Grid gap="md">
                  <Grid.Col span={{ base: 12, sm: 6 }}>
                    <ColorInput
                      label={t('Colour')}
                      description={t('Headings, table headers and the balance-due bar')}
                      format="hex"
                      withPicker={false}
                      swatches={PRINT_COLOURS}
                      swatchesPerRow={6}
                      {...form.getInputProps('print_color')}
                    />
                  </Grid.Col>
                  <Grid.Col span={{ base: 12, sm: 6 }}>
                    <Stack gap={4}>
                      <Text size="sm" fw={500}>
                        {t('Text size')}
                      </Text>
                      <SegmentedControl
                        data={[
                          { value: 'normal', label: t('Normal') },
                          { value: 'large', label: t('Large') },
                        ]}
                        {...form.getInputProps('print_text_size')}
                      />
                    </Stack>
                  </Grid.Col>
                  <Grid.Col span={12}>
                    <Stack gap={4}>
                      <Text size="sm" fw={500}>
                        {t('Header')}
                      </Text>
                      <SegmentedControl
                        data={[
                          { value: 'left', label: t('Shop on the left') },
                          { value: 'center', label: t('Centred letterhead') },
                        ]}
                        {...form.getInputProps('print_header')}
                      />
                    </Stack>
                  </Grid.Col>
                  <Grid.Col span={12}>
                    <Textarea
                      label={t('Payment information')}
                      description={t(
                        'Bank account, eSewa / Khalti number and so on. Printed on bills, quotations and statements.',
                      )}
                      placeholder={
                        'NIC Asia Bank · A/C 0123456789 · OM Traders\neSewa / Khalti: 98XXXXXXXX'
                      }
                      autosize
                      minRows={2}
                      {...form.getInputProps('payment_info')}
                    />
                  </Grid.Col>
                  <Grid.Col span={12}>
                    <Group gap="xs">
                      <Button
                        variant="default"
                        leftSection={<IconEye size={16} />}
                        disabled={form.isDirty()}
                        onClick={() => preview('a4')}
                      >
                        {t('Preview a sample bill (A4)')}
                      </Button>
                      <Button
                        variant="default"
                        disabled={form.isDirty()}
                        onClick={() => preview('a5')}
                      >
                        {t('A5')}
                      </Button>
                      {form.isDirty() && (
                        <Text size="xs" c="dimmed">
                          {t('Save the settings first to preview them.')}
                        </Text>
                      )}
                    </Group>
                  </Grid.Col>
                </Grid>
              </SectionCard>
            </Stack>
          </Grid.Col>

          <Grid.Col span={{ base: 12, lg: 5 }}>
            <Stack gap="lg">
              <SectionCard title={t('Tax and pricing')}>
                <Stack gap="md">
                  <SwitchRow
                    label={t('VAT registered')}
                    description={t('Adds VAT to quotations and invoices')}
                    {...form.getInputProps('is_vat_registered', { type: 'checkbox' })}
                  />
                  <Grid gap="sm">
                    <Grid.Col span={{ base: 12, xs: 6 }}>
                      <NumberInput
                        label={t('VAT rate %')}
                        min={0}
                        max={100}
                        decimalScale={2}
                        disabled={!form.values.is_vat_registered}
                        {...form.getInputProps('vat_rate')}
                      />
                    </Grid.Col>
                    <Grid.Col span={{ base: 12, xs: 6 }}>
                      <NumberInput
                        label={t('Default minimum sq ft')}
                        min={0}
                        decimalScale={2}
                        {...form.getInputProps('default_min_sqft')}
                      />
                      <Text size="xs" c="dimmed" mt={4}>
                        {t('Smaller items are charged as this size')}
                      </Text>
                    </Grid.Col>
                    <Grid.Col span={12}>
                      <NumberInput
                        label={t('Front desk discount limit %')}
                        min={0}
                        max={100}
                        decimalScale={2}
                        {...form.getInputProps('front_desk_max_discount_percent')}
                      />
                      <Text size="xs" c="dimmed" mt={4}>
                        {t('Bigger discounts need the owner.')}
                      </Text>
                    </Grid.Col>
                  </Grid>
                  <SwitchRow
                    label={t('Round totals to the rupee')}
                    description={t('A bill of Rs 18,419.40 becomes Rs 18,419.')}
                    {...form.getInputProps('round_total_to_rupee', { type: 'checkbox' })}
                  />
                </Stack>
                <Alert color="slate" variant="light" mt="md" icon={<IconInfoCircle size={16} />}>
                  {t(
                    'Rate changes apply to new orders only. Quoted and confirmed orders keep their rates.',
                  )}
                </Alert>
              </SectionCard>

              <SectionCard title={t('Work tracking')}>
                <SwitchRow
                  label={t('Track production')}
                  description={t('Job board, stages and operator log for the print floor.')}
                  {...form.getInputProps('track_production', { type: 'checkbox' })}
                />
                <Alert color="slate" variant="light" mt="md" icon={<IconCheck size={16} />}>
                  {form.values.track_production
                    ? t(
                        'On: jobs move Design → Ready for print → Printing → Finishing → Ready, and orders are delivered from the board.',
                      )
                    : t(
                        'Off for this shop: there is no Production page, job board or stage updates. Orders go from confirmed straight to billed and paid.',
                      )}{' '}
                  {t('Nothing is deleted; switch it back any time.')}
                </Alert>
              </SectionCard>

              <SectionCard
                title={t('Material tracking')}
                description={t('How raw materials and print rolls are deducted from stock.')}
              >
                <Stack gap="sm">
                  <SegmentedControl
                    fullWidth
                    data={[
                      { value: 'automatic', label: t('Automatic') },
                      { value: 'manual', label: t('Manual') },
                    ]}
                    {...form.getInputProps('material_deduction_mode')}
                  />
                  <Alert color="slate" variant="light" icon={<IconInfoCircle size={16} />}>
                    {form.values.material_deduction_mode === 'automatic'
                      ? t(
                          'Configured materials are deducted when an order is confirmed. If stock is short, no materials are deducted; review the shortage from Order Details.',
                        )
                      : t(
                          'Stock is deducted only when someone records the quantities used from Order Details.',
                        )}
                  </Alert>
                </Stack>
              </SectionCard>

              <SectionCard title={t('Document numbers')}>
                <Text size="sm" c="dimmed" mb="sm">
                  {t(
                    'Use {n} for the running number, {n:04d} for zero-padding and {fy} for the fiscal year (e.g. 2083/84). Invoice and receipt numbers restart each fiscal year.',
                  )}
                </Text>
                <Grid gap="sm">
                  {(
                    [
                      ['order_number_pattern', 'Orders'],
                      ['job_number_pattern', 'Jobs'],
                      ['invoice_number_pattern', 'Invoices'],
                      ['receipt_number_pattern', 'Receipts'],
                      ['purchase_number_pattern', 'Purchases'],
                    ] as const
                  ).map(([key, label]) => (
                    <Grid.Col key={key} span={{ base: 12, xs: 6 }}>
                      <TextInput
                        label={t(label)}
                        styles={{ input: { fontFamily: 'var(--mantine-font-family-monospace)' } }}
                        {...form.getInputProps(key)}
                      />
                    </Grid.Col>
                  ))}
                </Grid>
              </SectionCard>
            </Stack>
          </Grid.Col>
        </Grid>

        <Card padding="md">
          <Group justify="flex-end">
            <Button type="submit" loading={busy} leftSection={<IconCheck size={16} />}>
              {t('Save settings')}
            </Button>
          </Group>
        </Card>
      </Stack>
    </form>
  );
}

/** A setting that is on or off: what it does on the left, the switch on the right. */
function SwitchRow({
  label,
  description,
  ...props
}: { label: string; description?: string } & React.ComponentProps<typeof Switch>) {
  return (
    <Group justify="space-between" wrap="nowrap" gap="md" align="flex-start">
      <div>
        <Text size="sm" fw={500}>
          {label}
        </Text>
        {description && (
          <Text size="xs" c="dimmed">
            {description}
          </Text>
        )}
      </div>
      <Switch {...props} aria-label={label} mt={2} />
    </Group>
  );
}

export function ShopSettingsTab() {
  const { data } = useShopSettings();
  if (!data) return <FormSkeleton sections={3} />;
  return <ShopForm key={data.updated_at} shop={data} />;
}
