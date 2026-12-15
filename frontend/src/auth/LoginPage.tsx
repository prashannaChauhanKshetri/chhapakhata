import {
  Alert,
  Anchor,
  Box,
  Button,
  Group,
  PasswordInput,
  Stack,
  Text,
  TextInput,
  Title,
} from '@mantine/core';
import { useForm } from '@mantine/form';
import { IconAlertCircle, IconChevronLeft } from '@tabler/icons-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { api, ensureCsrfCookie, unwrap } from '@/api/client';
import { errorMessage } from '@/api/errors';
import { goTo } from '@/app/publicNav';
import { LogoMark } from '@/components/Logo';
import { TextSizeControl } from '@/components/TextSizeControl';

import { useAuth } from './AuthContext';
import classes from './LoginPage.module.css';

/** A job slip on the khata page: what the shop does all day, priced by the square foot. */
function JobSlip() {
  const { t } = useTranslation();
  const lines: [string, string, string][] = [
    [t('Star flex banner'), t('10 × 4 ft, 2 pcs = 80 sq ft'), 'Rs 2,800'],
    [t('Eyelets'), t('16 pcs at Rs 5'), 'Rs 80'],
    [t('Vinyl sticker'), t('3 × 2 ft, 1 pc = 6 sq ft'), 'Rs 420'],
  ];
  return (
    <div className={classes.slip} aria-hidden="true">
      <div className={classes.slipPart}>
        <div className={classes.slipRow}>
          <span className={classes.slipTitle}>{t('Order ORD-00142')}</span>
          <span className={classes.slipMuted}>{t('29 Mangsir 2083')}</span>
        </div>
        <div className={classes.slipSub}>{t('Sagarmatha Stationers, Nepalgunj')}</div>
      </div>
      <div className={classes.slipPart}>
        {lines.map(([item, detail, amount]) => (
          <div key={item} className={classes.slipRow}>
            <div>
              <div className={classes.slipItem}>{item}</div>
              <div className={classes.slipMuted}>{detail}</div>
            </div>
            <span className={classes.slipItem}>{amount}</span>
          </div>
        ))}
      </div>
      <div className={classes.slipPart}>
        <div className={classes.slipRow}>
          <span className={classes.slipItem}>{t('Total')}</span>
          <span className={classes.slipTotal}>Rs 3,300</span>
        </div>
        <div className={classes.slipRow}>
          <span className={classes.slipStatus}>{t('In production')}</span>
          <span className={classes.slipSub}>{t('Paid Rs 1,000, due Rs 2,300')}</span>
        </div>
      </div>
    </div>
  );
}

function HomeLink({ light = false }: { light?: boolean }) {
  const { t } = useTranslation();
  return (
    <Anchor
      component="button"
      className={classes.home}
      data-light={light || undefined}
      onClick={() => goTo('/')}
    >
      <IconChevronLeft size={16} />
      {t('Home')}
    </Anchor>
  );
}

export function LoginPage() {
  const { t } = useTranslation();
  const { setUser } = useAuth();
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const form = useForm({
    initialValues: { username: '', password: '' },
    validate: {
      username: (v) => (v.trim() ? null : t('Enter your username')),
      password: (v) => (v ? null : t('Enter your password')),
    },
  });

  const submit = form.onSubmit(async (values) => {
    setError(null);
    setSubmitting(true);
    try {
      await ensureCsrfCookie();
      const me = await unwrap(
        api.POST('/api/v1/auth/login/', {
          body: { username: values.username.trim(), password: values.password },
        }),
      );
      setUser(me);
    } catch (err) {
      setError(errorMessage(err));
      form.setFieldValue('password', '');
    } finally {
      setSubmitting(false);
    }
  });

  return (
    <Box className={classes.page}>
      {/* The orange khata page: a full panel on a computer, a band on a phone. */}
      <div className={classes.brand}>
        <div className={classes.bandBar}>
          <HomeLink light />
          <Box className={classes.textSize} data-light>
            <TextSizeControl withLabel={false} />
          </Box>
        </div>
        <div className={classes.logo}>
          <span className={classes.logoTile}>
            <LogoMark size={36} />
          </span>
          <span className={classes.wordmark}>ChhapaKhata</span>
        </div>
        <Title order={1} className={classes.headline}>
          {t('Your print shop, from counter to collection')}
        </Title>
        <Text className={classes.sub}>
          {t('Orders, production, stock, billing and customer dues in one place.')}
        </Text>
        <JobSlip />
        <Text className={classes.footnote}>
          {t('Runs on the shop network and keeps working without internet.')}
        </Text>
      </div>

      <main className={classes.formSide}>
        <div className={classes.topBar}>
          <HomeLink />
          <Box className={classes.textSize}>
            <TextSizeControl withLabel={false} />
          </Box>
        </div>
        <form onSubmit={submit} noValidate className={classes.form}>
          <Stack gap="lg">
            <div>
              <Title order={2} className={classes.title}>
                {t('Sign in')}
              </Title>
              <Text className={classes.hint}>
                {t('Use the username and password the owner gave you.')}
              </Text>
            </div>
            {error && (
              <Alert color="red" variant="light" icon={<IconAlertCircle size={18} />}>
                {error}
              </Alert>
            )}
            <TextInput
              label={t('Username')}
              size="md"
              autoComplete="username"
              autoFocus
              {...form.getInputProps('username')}
            />
            <PasswordInput
              label={t('Password')}
              size="md"
              autoComplete="current-password"
              {...form.getInputProps('password')}
            />
            <Button type="submit" loading={submitting} fullWidth size="md">
              {t('Sign in')}
            </Button>
            <Text size="sm" c="dimmed" ta="center">
              {t('Forgot your password? Ask the owner to reset it.')}
            </Text>
          </Stack>
        </form>
        <Group gap="lg" className={classes.links}>
          <Anchor component="button" size="sm" c="dimmed" onClick={() => goTo('/terms')}>
            {t('Terms')}
          </Anchor>
          <Anchor component="button" size="sm" c="dimmed" onClick={() => goTo('/privacy')}>
            {t('Privacy')}
          </Anchor>
        </Group>
      </main>
    </Box>
  );
}
