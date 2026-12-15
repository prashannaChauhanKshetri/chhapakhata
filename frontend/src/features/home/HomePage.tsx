import { Button, Text, Title } from '@mantine/core';
import {
  IconBuildingWarehouse,
  IconCalendarEvent,
  IconCash,
  IconCheck,
  IconFileInvoice,
  IconMail,
  IconNotebook,
  IconReceipt2,
  IconUsers,
} from '@tabler/icons-react';

import { goTo } from '@/app/publicNav';

import { ContactButton, EMAIL } from './ContactButton';
import classes from './HomePage.module.css';
import { DevicesPicture, OrdersPicture } from './HomePictures';
import { PublicFooter, PublicNav } from './PublicChrome';

/** What goes wrong in a busy agency, and what ChhapaKhata does about it. */
const PROBLEMS = [
  {
    icon: IconNotebook,
    before: 'Orders on paper slips and WhatsApp',
    after:
      'Every order in one place, priced as you type: size × rate, add-ons and the minimum charge.',
  },
  {
    icon: IconCash,
    before: '“How much did we charge him last time?”',
    after: 'A returning customer’s last rate fills itself in. No guessing, no arguments.',
  },
  {
    icon: IconReceipt2,
    before: 'Udhar in a notebook, then forgotten',
    after: 'Every customer’s khata: what they owe, since when, and a statement to send them.',
  },
  {
    icon: IconBuildingWarehouse,
    before: 'Flex rolls run out and nobody knows where they went',
    after: 'Stock by the roll: the square feet used on each job, and the waste.',
  },
  {
    icon: IconFileInvoice,
    before: 'Bills typed in Word, numbers skipped',
    after: 'IRD-style bills with PAN, VAT 13 % and gap-free numbers each fiscal year.',
  },
  {
    icon: IconUsers,
    before: 'Salary worked out by hand at month end',
    after: 'Daily attendance becomes salary by the Nepali month, with a slip to sign.',
  },
];

const STEPS = [
  { title: 'Counter', text: 'Take the order. The price is there before the customer asks.' },
  { title: 'Press', text: 'Follow each job to delivery, with the roll it was printed on.' },
  { title: 'Bill', text: 'One click: a proper tax invoice, on A4, A5 or a 3-inch printer.' },
  { title: 'Khata', text: 'Paid, part paid or udhar: the customer’s balance is always right.' },
];

const DEVICES = [
  'This month’s sales and money to collect, at a glance',
  'Each customer’s khata, ready to show or send',
  'Receive a payment from your phone',
  'A personal login for each person',
];

const NEPAL = [
  {
    icon: IconCalendarEvent,
    title: 'Miti everywhere',
    text: 'A Nepali calendar on every date, AD beside it.',
  },
  {
    icon: IconCash,
    title: 'Lakh and crore',
    text: 'Rs. 1,20,000 written the way you read it, with amounts in words.',
  },
  {
    icon: IconReceipt2,
    title: 'eSewa, Khalti, Fonepay',
    text: 'Cash, bank, cheque, QR, advance or udhar.',
  },
  {
    icon: IconFileInvoice,
    title: 'Fiscal year from Shrawan',
    text: 'Bill numbers start again on 1 Shrawan.',
  },
];

const TRUST = [
  'On the shop PC and on your phone',
  'A personal login for each person',
  'Your shop’s data seen by your shop only',
  'Backed up every night, encrypted',
];

/** The page a visitor sees at the bare address before signing in. */
export function HomePage() {
  const signIn = () => goTo('/login');

  return (
    <div className={classes.page}>
      <PublicNav
        links={[
          { href: '#problem', label: 'Why' },
          { href: '#how', label: 'How it works' },
          { href: '#contact', label: 'Contact' },
        ]}
      />

      <main>
        {/* Hero: the promise, then the Orders screen on the khata band ------------------ */}
        <section className={classes.hero}>
          <div className={`${classes.wrap} ${classes.heroText}`}>
            <Text className={classes.kicker}>
              For advertising agencies and print shops in Nepal
            </Text>
            <Title order={1} className={classes.heroTitle}>
              Every job and every rupee, from counter to collection.
            </Title>
            <Text className={classes.lead}>
              ChhapaKhata (छापाखाता) is the account book for flex, banner, signboard and print work.
              Price a job by the square foot, bill it in Miti with VAT, and always know who still
              owes you.
            </Text>
            <div className={classes.ctas}>
              <ContactButton size="lg">Get it for your shop</ContactButton>
              <Button size="lg" variant="default" onClick={signIn}>
                Sign in
              </Button>
            </div>
          </div>
          <div className={classes.showcase}>
            <div className={`${classes.khata} ${classes.showcaseBand}`} aria-hidden="true" />
            <div className={classes.wrap}>
              <OrdersPicture />
            </div>
          </div>
        </section>

        {/* The problem, as a page of the khata: before and after -------------------------- */}
        <section id="problem" className={classes.section}>
          <div className={classes.wrap}>
            <div className={classes.sectionHead}>
              <Title order={2} className={classes.sectionTitle}>
                Busy shops lose money in small ways, every day.
              </Title>
              <Text className={classes.sectionLead}>
                Not in one big mistake: in a rate quoted too low, an udhar nobody chased, a roll
                that went missing. ChhapaKhata closes those gaps.
              </Text>
            </div>
            <div className={classes.book}>
              <div className={`${classes.bookRow} ${classes.bookHead}`} aria-hidden="true">
                <span>Before</span>
                <span className={classes.bookAfterHead}>With ChhapaKhata</span>
              </div>
              {PROBLEMS.map(({ icon: Icon, before, after }) => (
                <div key={before} className={classes.bookRow}>
                  <p className={classes.before}>
                    <Icon size={20} stroke={1.75} aria-hidden="true" />
                    <s>{before}</s>
                  </p>
                  <p className={classes.after}>{after}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* How a job moves ---------------------------------------------------------------- */}
        <section id="how" className={`${classes.section} ${classes.tinted}`}>
          <div className={classes.wrap}>
            <div className={classes.sectionHead}>
              <Title order={2} className={classes.sectionTitle}>
                One job, four stops, nothing written twice.
              </Title>
            </div>
            <ol className={classes.steps}>
              {STEPS.map((s, i) => (
                <li key={s.title} className={classes.step}>
                  <span className={classes.stepNo} data-last={i === STEPS.length - 1 || undefined}>
                    {i + 1}
                  </span>
                  <Text className={classes.stepTitle}>{s.title}</Text>
                  <Text className={classes.stepText}>{s.text}</Text>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* On the PC and the phone ---------------------------------------------------------- */}
        <section className={classes.section}>
          <div className={`${classes.wrap} ${classes.devices}`}>
            <DevicesPicture />
            <div>
              <Title order={2} className={classes.sectionTitle}>
                On the shop PC, and on your phone.
              </Title>
              <Text className={classes.sectionLead}>
                Staff take orders and print bills at the counter. You see the day’s sales and who
                owes what from anywhere.
              </Text>
              <ul className={classes.ticks}>
                {DEVICES.map((d) => (
                  <li key={d}>
                    <span className={classes.tick} aria-hidden="true">
                      <IconCheck size={14} stroke={2.25} />
                    </span>
                    {d}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>

        {/* Made for Nepal ---------------------------------------------------------------- */}
        <section className={classes.nepal}>
          <div className={classes.wrap}>
            <div className={classes.sectionHead}>
              <Title order={2} className={classes.sectionTitle}>
                Built around how shops here actually work.
              </Title>
            </div>
            <div className={classes.nepalGrid}>
              {NEPAL.map(({ icon: Icon, title, text }) => (
                <div key={title} className={classes.nepalItem}>
                  <Icon size={24} stroke={1.75} className={classes.nepalIcon} />
                  <Text className={classes.nepalTitle}>{title}</Text>
                  <Text className={classes.nepalText}>{text}</Text>
                </div>
              ))}
            </div>
            <ul className={classes.trust}>
              {TRUST.map((text) => (
                <li key={text}>
                  <IconCheck size={16} stroke={2} aria-hidden="true" />
                  {text}
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* Contact, on the khata band ------------------------------------------------------- */}
        <section id="contact" className={`${classes.khata} ${classes.contact}`}>
          <div className={classes.wrap}>
            <Title order={2} className={classes.contactTitle}>
              Run an advertising agency or a print shop?
            </Title>
            <Text className={classes.contactText}>
              Write to me. I will set ChhapaKhata up with your own rates, customers and old records,
              and show your staff how to use it.
            </Text>
            <ContactButton
              size="lg"
              variant="white"
              mt="xl"
              leftSection={<IconMail size={18} />}
              className={classes.contactButton}
            >
              Email me
            </ContactButton>
            <Text className={classes.email}>{EMAIL}</Text>
          </div>
        </section>
      </main>

      <PublicFooter />
    </div>
  );
}
