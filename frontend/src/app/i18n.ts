/**
 * Translation layer. Keys are the English text itself (`t('New order')`), so
 * English needs no resource file and a Nepali file can be added later as a
 * plain English → Nepali map in src/locales/ne.json without touching screens.
 */
import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';

void i18n.use(initReactI18next).init({
  lng: 'en',
  fallbackLng: 'en',
  resources: {
    en: {
      // English text is the key; only singular forms of counted messages are listed.
      translation: {
        '{{count}} customers · {{amount}} over 90 days_one':
          '{{count}} customer · {{amount}} over 90 days',
        '{{count}} invoices_one': '{{count}} invoice',
        '{{count}} items_one': '{{count}} item',
        '{{count}} items low_one': '{{count}} item low',
        '{{count}} jobs_one': '{{count}} job',
        '{{count}} items below their stock level_one': '{{count}} item below its stock level',
        '{{count}} customers owe you_one': '{{count}} customer owes you',
        '{{count}} items below their level_one': '{{count}} item below its level',
        '{{count}} payments, by how they paid_one': '{{count}} payment, by how it was paid',
        '{{count}} items, at buying price_one': '{{count}} item, at buying price',
        'Where the {{count}} orders are now_one': 'Where the {{count}} order is now',
        '{{count}} months_one': '{{count}} month',
        '{{count}} weeks_one': '{{count}} week',
        '{{count}} days_one': '{{count}} day',
        '{{count}} Saturdays worked_one': '{{count}} Saturday worked',
        '{{count}} Saturdays off_one': '{{count}} Saturday off',
        '{{month}} so far: {{count}} working days_one': '{{month}} so far: {{count}} working day',
        '{{count}} payments_one': '{{count}} payment',
        '{{count}} orders_one': '{{count}} order',
        '{{count}} bills_one': '{{count}} bill',
        '{{count}} records_one': '{{count}} record',
        '{{count}} records merged into {{name}}._one': '{{count}} record merged into {{name}}.',
        'Orders, bills, payments and balances of the other {{count}} records move to the one you ticked, and those records are removed. This cannot be undone._one':
          'Orders, bills, payments and balance of the other record move to the one you ticked, and that record is removed. This cannot be undone.',
        'In {{count}} groups_one': 'In {{count}} group',
        'At buying price; {{count}} items have no price yet_one':
          'At buying price; {{count}} item has no price yet',
        '{{amount}} from {{count}} payments_one': '{{amount}} from {{count}} payment',
        '{{amount}} across {{count}} invoices_one': '{{amount}} on {{count}} invoice',
        '{{count}} customers with a balance_one': '{{count}} customer with a balance',
        '{{amount}} across {{count}} customers_one': '{{amount}} from {{count}} customer',
      },
    },
  },
  keySeparator: false,
  nsSeparator: false,
  returnEmptyString: false,
  showSupportNotice: false,
  interpolation: { escapeValue: false },
});

export default i18n;
