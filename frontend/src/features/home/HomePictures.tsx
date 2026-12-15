/**
 * Pictures of the app for the home page, drawn in HTML so they stay sharp at any
 * size and need no image files. They are decoration (hidden from screen readers);
 * the customers and amounts in them are made up.
 */
import {
  IconBuildingWarehouse,
  IconClipboardList,
  IconFileInvoice,
  IconLayoutDashboard,
  IconReceipt2,
  IconSearch,
  IconUserCheck,
  IconUsers,
} from '@tabler/icons-react';

import { LogoMark } from '@/components/Logo';

import classes from './HomePictures.module.css';

type Status = 'production' | 'ready' | 'delivered' | 'quotation';

const STATUS_LABEL: Record<Status, string> = {
  production: 'In production',
  ready: 'Ready',
  delivered: 'Delivered',
  quotation: 'Quotation',
};

const ORDERS: {
  no: string;
  customer: string;
  work: string;
  miti: string;
  status: Status;
  total: string;
  due: string;
}[] = [
  {
    no: 'ORD-00142',
    customer: 'Himal Tent House',
    work: 'Star flex 6 × 3 ft, vinyl, eyelets',
    miti: '11 Mangsir',
    status: 'production',
    total: '1,480.30',
    due: '1,480.30',
  },
  {
    no: 'ORD-00141',
    customer: 'Krishna Medical Hall',
    work: 'Signboard 8 × 2 ft, ACP',
    miti: '11 Mangsir',
    status: 'ready',
    total: '12,600.00',
    due: '6,600.00',
  },
  {
    no: 'ORD-00140',
    customer: 'Everest Youth Club',
    work: 'Banner 10 × 4 ft, 4 pcs',
    miti: '10 Mangsir',
    status: 'delivered',
    total: '6,215.00',
    due: '',
  },
  {
    no: 'ORD-00139',
    customer: 'Sagarmatha Stationers',
    work: 'Visiting cards, 500 pcs',
    miti: '10 Mangsir',
    status: 'quotation',
    total: '1,800.00',
    due: '',
  },
  {
    no: 'ORD-00138',
    customer: 'Rapti Motors',
    work: 'One-way vision 12 × 4 ft',
    miti: '9 Mangsir',
    status: 'delivered',
    total: '9,936.00',
    due: '2,000.00',
  },
  {
    no: 'ORD-00137',
    customer: 'Nepalgunj Sweets',
    work: 'Menu board, 3 pcs',
    miti: '9 Mangsir',
    status: 'production',
    total: '4,350.00',
    due: '4,350.00',
  },
];

function StatusChip({ status }: { status: Status }) {
  return (
    <span className={classes.chip} data-status={status}>
      {STATUS_LABEL[status]}
    </span>
  );
}

/** The Orders screen: a table on a computer, a list of cards on a phone. */
export function OrdersPicture() {
  return (
    <div className={`${classes.window} ${classes.orders}`} aria-hidden="true">
      <div className={classes.ordersHead}>
        <div>
          <div className={classes.winTitle}>Orders</div>
          <div className={classes.winSub}>Every job from the counter to delivery</div>
        </div>
        <div className={classes.ordersTools}>
          <span className={classes.search}>
            <IconSearch size={15} />
            Search order, customer or phone
          </span>
          <span className={classes.fakeButton}>New order</span>
        </div>
      </div>
      <div className={classes.filters}>
        {['All 142', 'Quotation 6', 'In production 14', 'Ready 5', 'Delivered 117'].map((f, i) => (
          <span key={f} data-active={i === 0 || undefined}>
            {f}
          </span>
        ))}
      </div>
      <table className={classes.table}>
        <thead>
          <tr>
            <th>Order</th>
            <th>Customer</th>
            <th>Work</th>
            <th>Miti</th>
            <th>Status</th>
            <th data-num>Total</th>
            <th data-num>Due</th>
          </tr>
        </thead>
        <tbody>
          {ORDERS.map((o) => (
            <tr key={o.no}>
              <td className={classes.strong}>{o.no}</td>
              <td>{o.customer}</td>
              <td className={classes.soft}>{o.work}</td>
              <td className={classes.soft}>{o.miti}</td>
              <td>
                <StatusChip status={o.status} />
              </td>
              <td data-num className={classes.strong}>
                {o.total}
              </td>
              <td data-num className={o.due ? classes.due : undefined}>
                {o.due || '—'}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className={classes.cards}>
        {ORDERS.slice(0, 3).map((o) => (
          <div key={o.no} className={classes.card}>
            <div className={classes.cardTop}>
              <span className={classes.strong}>{o.customer}</span>
              <span className={classes.strong}>Rs {o.total}</span>
            </div>
            <div className={classes.soft}>
              {o.no}, {o.work}
            </div>
            <div className={classes.cardTop}>
              <StatusChip status={o.status} />
              {o.due ? (
                <span className={classes.due}>Due {o.due}</span>
              ) : (
                <span className={classes.paid}>Paid</span>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

const NAV = [
  { icon: IconLayoutDashboard, label: 'Dashboard' },
  { icon: IconClipboardList, label: 'Orders' },
  { icon: IconUsers, label: 'Customers' },
  { icon: IconFileInvoice, label: 'Invoices' },
  { icon: IconReceipt2, label: 'Payments' },
  { icon: IconBuildingWarehouse, label: 'Stock' },
  { icon: IconUserCheck, label: 'Staff & salary' },
];

const MONTHS: [string, number][] = [
  ['Asar', 52],
  ['Shrawan', 61],
  ['Bhadra', 47],
  ['Asoj', 83],
  ['Kartik', 72],
  ['Mangsir', 90],
];

const KHATA: [string, string, string, boolean][] = [
  ['ORD-00142', '11 Mangsir', '+ 1,480', false],
  ['eSewa payment', '2 Mangsir', '− 5,000', true],
  ['INV-0131', '27 Kartik', '+ 6,215', false],
  ['Cash payment', '19 Kartik', '− 3,000', true],
];

/** The dashboard on the shop PC, with a customer's khata on a phone in front. */
export function DevicesPicture() {
  return (
    <div className={classes.devices} aria-hidden="true">
      <div className={`${classes.window} ${classes.dashboard}`}>
        <div className={classes.side}>
          <div className={classes.sideLogo}>
            <LogoMark size={24} />
            ChhapaKhata
          </div>
          {NAV.map(({ icon: Icon, label }, i) => (
            <div key={label} className={classes.sideItem} data-active={i === 0 || undefined}>
              <Icon size={16} stroke={1.75} />
              {label}
            </div>
          ))}
        </div>
        <div className={classes.dashMain}>
          <div className={classes.dashHead}>
            <div>
              <div className={classes.winTitle}>Dashboard</div>
              <div className={classes.winSub}>Mangsir 2083</div>
            </div>
            <span className={classes.fakeButton}>New order</span>
          </div>
          <div className={classes.stats}>
            <div className={classes.stat}>
              <span className={classes.statLabel}>Sales this month</span>
              <span className={classes.statValue}>Rs 4,82,350</span>
              <span className={classes.paid}>+12 % on Kartik</span>
            </div>
            <div className={classes.stat}>
              <span className={classes.statLabel}>To collect</span>
              <span className={classes.statValue}>Rs 1,26,400</span>
              <span className={classes.soft}>from 23 customers</span>
            </div>
          </div>
          <div className={classes.chart}>
            <div className={classes.chartHead}>
              <span className={classes.strong}>Sales by month</span>
              <span className={classes.soft}>This fiscal year</span>
            </div>
            <div className={classes.bars}>
              {MONTHS.map(([m, v], i) => (
                <div
                  key={m}
                  className={classes.barCol}
                  data-now={i === MONTHS.length - 1 || undefined}
                >
                  <span className={classes.bar} style={{ height: `${v}%` }} />
                  <span className={classes.barLabel}>{m}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      <div className={classes.phone}>
        <div className={classes.screen}>
          <div className={classes.phoneTitle}>Himal Tent House</div>
          <div className={classes.balance}>
            <span className={classes.statLabel}>Balance due</span>
            <span className={classes.balanceValue}>Rs 13,930</span>
            <span className={classes.soft}>Oldest unpaid: 38 days</span>
          </div>
          <span className={`${classes.fakeButton} ${classes.wide}`}>Receive payment</span>
          <span className={classes.statLabel}>Khata</span>
          <div className={classes.entries}>
            {KHATA.map(([what, when, amount, credit]) => (
              <div key={what} className={classes.entry}>
                <div>
                  <div className={classes.strong}>{what}</div>
                  <div className={classes.tiny}>{when}</div>
                </div>
                <span className={credit ? classes.paid : classes.strong}>{amount}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
