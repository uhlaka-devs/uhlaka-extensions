/**
 * Romanian accounting software integration (ADR 0081 d4), an extension in the fourth format: it
 * answers the shop's `invoice.make` and `invoice.storno` with an invoice made
 * by the owner's invoicing app (Oblio, SmartBill or FGO), which reports it to
 * e-Factura (SPV) itself. It makes no invoice of its own and keeps none: the
 * shop keeps what it answers on the order.
 */
import { fgo } from './fgo.ts';
import { oblio } from './oblio.ts';
import { smartbill } from './smartbill.ts';

type Host = import('@uhlaka/sdk').ExtensionHost;

/** The extension's settings, the first row of `settings`. */
export interface Settings {
  id: string;
  app: 'oblio' | 'smartbill' | 'fgo';
  /** The account's e-mail (Oblio, SmartBill); FGO needs none. */
  email: string;
  /** Oblio's API secret, SmartBill's API token, or FGO's private key. */
  secret: string;
  /** The company's tax code (CIF), as the app knows it. */
  cif: string;
  series: string;
  /** The series of the storno invoices; '' for the invoices' own. */
  storno_series: string;
  /** The app's warehouse (gestiune), when it keeps stock; '' for none. */
  management: string;
  /** Mark a paid order's invoice as collected. */
  collect: boolean;
  /** FGO only: the site's address, as authorised in FGO's API settings; '' for uhlaka.org. */
  site?: string;
  /** FGO only: its test environment, whose invoices are not real. */
  test?: boolean;
}

/** An order as the shop lends it to an extension that uses `orders` (ADR 0065 d9, ADR 0081 d3). Money is in bani, with VAT. */
export interface Order {
  id: string;
  number: number;
  state: string;
  email: string;
  language: string;
  buyer: { name: string; email: string; phone: string; street: string; town: string; county: string; postcode: string; company: { name: string; taxCode: string; registration: string } | null };
  /** A line of quantity -1 is a deposit deducted on the final invoice (ADR 0154 d10); `product` '' a line of no product (a deposit, a form). */
  lines: { name: string; sku: string; price: number; quantity: number; rate: number; product?: string }[];
  /** `rate`: delivery's VAT rate, when the shop kept it. */
  shipping: { id: string; name: string; price: number; pickup: string; rate?: number };
  payment: string;
  totals: { subtotal: number; coupon?: string; discount?: number; shipping: number; total: number; vat: [number, number][] };
  currency: string;
  vat: boolean;
  /** Present when only a part of the order was given back (ADR 0135 d1): the order then holds only that part. */
  refund?: { id: string; total: number; restock?: boolean };
}

/** What an app made: the invoice's series and number, and its link in the app. */
export interface Made {
  series: string;
  number: string;
  link: string;
}

export interface App {
  title: string;
  /** Says what is missing from the settings, or '' when they can be used. */
  missing: (settings: Settings) => string;
  make: (host: Host, settings: Settings, order: Order) => Promise<Made & { pdf: string }>;
  storno: (host: Host, settings: Settings, order: Order, of: { series: string; number: string }) => Promise<Made & { pdf: string }>;
  /** Makes the storno of a part given back (`order.refund`); otherwise a part is refused, as its storno would cancel the whole invoice. */
  parts?: boolean;
}

/** Each invoicing app is a file of its own behind `App`. */
export const APPS: Record<Settings['app'], App> = { oblio, smartbill, fgo };

/** The app the owner chose, with settings it can use; otherwise what to add, and where. */
export async function ready(host: Host): Promise<{ app: App; settings: Settings }> {
  const [row] = (await host.collections.list('settings')) as unknown as Settings[];
  if (!row) throw new Error('Romanian accounting software integration is not set up yet: add the account in Extensions → Romanian accounting software integration');
  const app = APPS[row.app] ?? oblio;
  const missing = app.missing(row);
  if (missing) throw new Error(`${app.title}: ${missing}. Add it in Extensions → Romanian accounting software integration.`);
  return { app, settings: row };
}

/** Why a credit note for a part of an order is not made here, and what to do instead. */
export function partNotSent(app: App, of: { series: string; number: string }): string {
  return `${app.title}: a credit note for part of an order is not made by this extension yet, and the invoice was not cancelled. Make the credit note for this part in ${app.title} yourself, for invoice ${of.series}${of.number}.`;
}

interface Ask {
  question: string;
  order: Order;
  invoice?: { series: string; number: string };
}

export const actions = {
  async make(input: Ask, host: Host) {
    const { app, settings } = await ready(host);
    return app.make(host, settings, input.order);
  },
  async storno(input: Ask, host: Host) {
    if (!input.invoice?.number) throw new Error('the invoice to cancel was not given');
    const { app, settings } = await ready(host);
    // A part given back: an app whose storno cancels the whole invoice is not
    // asked, and nothing is reversed.
    if (input.order.refund && !app.parts) throw new Error(partNotSent(app, input.invoice));
    return app.storno(host, settings, input.order, input.invoice);
  },
};
