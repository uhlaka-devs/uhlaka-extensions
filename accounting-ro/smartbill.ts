/**
 * SmartBill (www.smartbill.ro), the second invoicing app of `accounting-ro`
 * (ADR 0081 d4). Its Cloud API, at `https://ws.smartbill.ro/SBORO/api`, is
 * reached with the account's e-mail and API token (HTTP Basic): `/invoice`
 * makes an invoice in the owner's series, `/invoice/reverse` its storno, and
 * `/invoice/pdf` gives its PDF. SmartBill numbers and keeps the invoice, and
 * sends it to e-Factura (SPV) when the account is set so.
 */
import type { App, Made, Order, Settings } from './index.ts';

type Host = import('@uhlaka/sdk').ExtensionHost;

export const API = 'https://ws.smartbill.ro/SBORO/api';

const lei = (bani: number): number => Math.round(bani) / 100;
const text = (value: unknown, max: number): string =>
  String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);

function headers(s: Settings, accept = 'application/json'): Record<string, string> {
  return { authorization: `Basic ${btoa(`${s.email}:${s.secret}`)}`, accept, 'content-type': 'application/json' };
}

/** What SmartBill answers; an error says why in `errorText`. */
async function call(host: Host, s: Settings, path: string, body: Record<string, unknown>): Promise<Record<string, unknown>> {
  const answer = await host.fetch(`${API}${path}`, { method: 'POST', headers: headers(s), body: JSON.stringify(body) });
  let parsed: Record<string, unknown> | null = null;
  try {
    const value: unknown = JSON.parse(answer.body);
    if (value && typeof value === 'object') parsed = value as Record<string, unknown>;
  } catch {
    // Not JSON: an error page.
  }
  const said = parsed?.errorText || parsed?.message || answer.body;
  if (answer.status >= 400 || !parsed || parsed.errorText) throw new Error(`SmartBill answered ${answer.status}: ${text(typeof said === 'string' ? said : JSON.stringify(said), 300)}`);
  return parsed;
}

/** The name SmartBill gives a VAT rate, as its accounts list them. */
export function taxName(rate: number): string | undefined {
  if (rate >= 19) return 'Normala';
  if (rate >= 9) return 'Redusa';
  if (rate > 0) return 'Super redusa';
  return undefined;
}

/** How the buyer paid, as SmartBill names it; null when it is not paid yet. */
export function paymentOf(order: Order): { value: number; type: string; isCash: boolean } | null {
  const done = ['paid', 'preparing', 'sent', 'completed'].includes(order.state);
  if (!done) return null;
  const value = lei(order.totals.total);
  if (order.payment === 'cod') return order.state === 'completed' ? { value, type: 'Ramburs', isCash: false } : null;
  if (order.payment === 'transfer') return { value, type: 'Ordin plata', isCash: false };
  return { value, type: 'Card', isCash: false };
}

/** The invoice SmartBill is asked to make for an order. */
export function invoiceOf(order: Order, s: Settings): Record<string, unknown> {
  const b = order.buyer;
  const company = b.company && b.company.name ? b.company : null;
  const currency = order.currency || 'RON';
  const vat = (rate: number) => (order.vat ? { taxName: taxName(rate), taxPercentage: rate } : { taxPercentage: 0 });
  // A line of no product (a deposit, ADR 0154 d10) is a service, out of the stock.
  const productOf = (l: Order['lines'][number]): Record<string, unknown> => ({
    name: text(l.name, 200) || `Product ${l.sku}`,
    ...(l.sku ? { code: text(l.sku, 60) } : {}),
    isDiscount: false,
    measuringUnitName: 'buc',
    currency,
    quantity: l.quantity,
    price: lei(l.price),
    isTaxIncluded: true,
    ...vat(l.rate),
    ...(s.management && l.product !== '' ? { warehouseName: s.management } : {}),
    isService: l.product === '',
    saveToDb: false,
  });
  // The deposit deducted comes after the coupon, which takes off only what is bought.
  const bought = order.lines.filter((l) => l.quantity > 0);
  const deducted = order.lines.filter((l) => l.quantity < 0);
  const products: Record<string, unknown>[] = bought.map(productOf);
  const discount = order.totals.discount ?? 0;
  const firstRate = order.vat ? (order.totals.vat[0]?.[0] ?? 0) : 0;
  if (discount > 0)
    products.push({
      name: text(`Cupon ${order.totals.coupon ?? ''}`, 200),
      isDiscount: true,
      numberOfItems: bought.length,
      measuringUnitName: 'buc',
      currency,
      isTaxIncluded: true,
      ...vat(firstRate),
      discountType: 1,
      discountValue: -lei(discount),
    });
  products.push(...deducted.map(productOf));
  if (order.totals.shipping > 0)
    products.push({ name: text(order.shipping.name, 200) || 'Livrare', isDiscount: false, measuringUnitName: 'buc', currency, quantity: 1, price: lei(order.totals.shipping), isTaxIncluded: true, ...vat(firstRate), isService: true, saveToDb: false });
  const payment = s.collect === false ? null : paymentOf(order);
  return {
    companyVatCode: s.cif,
    client: {
      name: text(company ? company.name : b.name, 200),
      ...(company ? { vatCode: text(company.taxCode, 30), regCom: text(company.registration, 40), isTaxPayer: /^RO/i.test(company.taxCode.trim()) } : { isTaxPayer: false }),
      address: text(b.street, 300),
      city: text(b.town, 60),
      county: text(b.county, 60),
      country: 'Romania',
      email: text(b.email || order.email, 120),
      phone: text(b.phone, 40),
      saveToDb: false,
    },
    issueDate: new Date().toISOString().slice(0, 10),
    seriesName: s.series,
    isDraft: false,
    currency,
    language: 'RO',
    mentions: `Comanda ${order.number}`,
    products,
    ...(s.management ? { useStock: true } : {}),
    ...(payment ? { payment } : {}),
  };
}

/** The storno of an invoice, all of it, made by SmartBill in the invoice's series. */
export function stornoOf(s: Settings, of: { series: string; number: string }): Record<string, unknown> {
  return { companyVatCode: s.cif, seriesName: of.series, number: of.number, issueDate: new Date().toISOString().slice(0, 10) };
}

/** What SmartBill made: its series, number and link. */
export function madeOf(answer: Record<string, unknown>): Made {
  const number = text(answer.number, 40);
  if (!number) throw new Error(`SmartBill did not answer the invoice's number: ${text(answer.message ?? JSON.stringify(answer), 200)}`);
  const link = typeof answer.documentViewUrl === 'string' ? answer.documentViewUrl : typeof answer.url === 'string' ? answer.url : '';
  return { series: text(answer.series, 40), number, link };
}

/** The invoice's PDF, in base64; '' when SmartBill does not give it. */
async function pdfOf(host: Host, s: Settings, made: Made): Promise<string> {
  const query = new URLSearchParams({ cif: s.cif, seriesname: made.series, number: made.number });
  try {
    const answer = await host.fetch(`${API}/invoice/pdf?${query}`, { headers: headers(s, 'application/octet-stream'), as: 'base64' });
    return answer.status < 400 && answer.body.startsWith('JVBER') ? answer.body : '';
  } catch {
    return '';
  }
}

async function send(host: Host, s: Settings, path: string, body: Record<string, unknown>): Promise<Made & { pdf: string }> {
  const made = madeOf(await call(host, s, path, body));
  return { ...made, pdf: await pdfOf(host, s, made) };
}

export const smartbill: App = {
  title: 'SmartBill',
  missing: (s) => (!s.email ? 'the e-mail of the SmartBill account is missing' : !s.secret ? 'the API token is missing' : !s.cif ? "the company's CIF is missing" : !s.series ? "the invoices' series is missing" : ''),
  make: (host, s, order) => send(host, s, '/invoice', invoiceOf(order, s)),
  storno: (host, s, _order, of) => send(host, s, '/invoice/reverse', stornoOf(s, of)),
};
