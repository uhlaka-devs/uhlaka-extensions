/**
 * FGO (www.fgo.ro), the third invoicing app of `accounting-ro` (ADR 0081
 * d4). Its API, at `https://api.fgo.ro/v1`, takes a form for each call,
 * signed by a hash: SHA-1, in capitals, of the company's code, the private
 * key from FGO's settings and the client's name (for a new invoice) or the
 * invoice's number (for its storno). With "FGO's test environment" ticked, the
 * same calls go to `https://api-testuat.fgo.ro/v1`, whose invoices are not real. `/factura/emitere` makes the invoice in
 * the owner's series and `/factura/stornare` its storno; each answers the
 * invoice's link. FGO numbers and keeps it, and sends it to e-Factura (SPV)
 * when the account is set so.
 */
import type { App, Made, Order, Settings } from './index.ts';

type Host = import('@uhlaka/sdk').ExtensionHost;

export const API = 'https://api.fgo.ro/v1';
/** FGO's test environment (UAT), with an account of its own made at testuat.fgo.ro: its invoices are not real. */
export const TEST_API = 'https://api-testuat.fgo.ro/v1';
/**
 * What FGO is told of the platform that calls it, which it asks of every call
 * and refuses unless the account authorised it (Setări → eCommerce → Setări
 * API): the site's own address from the settings, else this.
 */
export const PLATFORM = 'https://uhlaka.org';
/** How long the invoice's PDF is waited for: FGO's link can hang, and the invoice is made by then. */
export const limits = { pdfSeconds: 20 };

export const platformOf = (s: Settings): string => (s.site ?? '').trim().replace(/\/+$/, '') || PLATFORM;

const lei = (bani: number): string => (Math.round(bani) / 100).toFixed(2);
const text = (value: unknown, max: number): string =>
  String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);

/** The company's code as FGO knows it: the CIF without `RO`. */
export const codeOf = (cif: string): string => cif.trim().replace(/^RO/i, '');

/** The hash FGO checks: SHA-1 of the code, the private key and what the call is about, in capitals. */
export async function hashOf(code: string, key: string, about: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-1', new TextEncoder().encode(`${code}${key}${about}`)));
  return [...digest].map((b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();
}

/** What FGO answers: `{ Success, Message, Factura }`. */
async function call(host: Host, s: Settings, path: string, form: Record<string, string>): Promise<Record<string, unknown>> {
  const answer = await host.fetch(`${s.test ? TEST_API : API}${path}`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' }, body: new URLSearchParams(form).toString() });
  let parsed: Record<string, unknown> | null = null;
  try {
    const value: unknown = JSON.parse(answer.body);
    if (value && typeof value === 'object') parsed = value as Record<string, unknown>;
  } catch {
    // Not JSON: an error page.
  }
  if (answer.status >= 400 || !parsed || parsed.Success !== true) {
    const said = parsed?.Message || answer.body;
    throw new Error(`FGO answered ${answer.status}: ${text(typeof said === 'string' ? said : JSON.stringify(said), 300)}`);
  }
  return parsed;
}

/** The form of the invoice FGO is asked to make; prices are given whole, with VAT, so FGO works the rest out. */
export async function invoiceOf(order: Order, s: Settings): Promise<Record<string, string>> {
  const b = order.buyer;
  const company = b.company && b.company.name ? b.company : null;
  const name = text(company ? company.name : b.name, 200);
  const code = codeOf(s.cif);
  const form: Record<string, string> = {
    CodUnic: code,
    Hash: await hashOf(code, s.secret, name),
    Serie: s.series,
    Valuta: order.currency || 'RON',
    TipFactura: 'Factura',
    DataEmitere: new Date().toISOString().slice(0, 10),
    Text: `Comanda ${order.number}`,
    IdExtern: text(order.id, 36),
    VerificareDuplicat: 'true',
    PlatformaUrl: platformOf(s),
    'Client[Denumire]': name,
    'Client[Tip]': company ? 'PJ' : 'PF',
    'Client[Email]': text(b.email || order.email, 120),
    'Client[Telefon]': text(b.phone, 40),
    'Client[Judet]': text(b.county, 60),
    'Client[Localitate]': text(b.town, 60),
    'Client[Adresa]': text(b.street, 300),
  };
  if (company) {
    form['Client[CodUnic]'] = text(company.taxCode, 30);
    form['Client[NrRegCom]'] = text(company.registration, 40);
    form['Client[PlatitorTVA]'] = String(/^RO/i.test(company.taxCode.trim()));
  }
  const rate = (r: number) => String(order.vat ? r : 0);
  const firstRate = order.vat ? (order.totals.vat[0]?.[0] ?? 0) : 0;
  const lines: { name: string; code?: string; quantity: number; total: number; rate: number }[] = order.lines.map((l) => ({ name: text(l.name, 200) || `Product ${l.sku}`, code: l.sku, quantity: l.quantity, total: l.price * l.quantity, rate: l.rate }));
  const discount = order.totals.discount ?? 0;
  // A discount is a line of its own, with a negative number of products.
  if (discount > 0) lines.push({ name: text(`Cupon ${order.totals.coupon ?? ''}`, 200), quantity: -1, total: -discount, rate: firstRate });
  if (order.totals.shipping > 0) lines.push({ name: text(order.shipping.name, 200) || 'Livrare', quantity: 1, total: order.totals.shipping, rate: firstRate });
  lines.forEach((l, i) => {
    form[`Continut[${i}][Denumire]`] = l.name;
    if (l.code) form[`Continut[${i}][CodArticol]`] = text(l.code, 60);
    if (s.management) form[`Continut[${i}][CodGestiune]`] = s.management;
    form[`Continut[${i}][UM]`] = 'buc';
    form[`Continut[${i}][NrProduse]`] = String(l.quantity);
    form[`Continut[${i}][PretTotal]`] = lei(l.total);
    form[`Continut[${i}][CotaTVA]`] = rate(l.rate);
  });
  return form;
}

/** The form of an invoice's storno: all of it, in the storno series when there is one. */
export async function stornoOf(s: Settings, of: { series: string; number: string }): Promise<Record<string, string>> {
  const code = codeOf(s.cif);
  return {
    CodUnic: code,
    Hash: await hashOf(code, s.secret, of.number),
    Serie: of.series,
    Numar: of.number,
    ...(s.storno_series ? { SerieStorno: s.storno_series } : {}),
    DataEmitere: new Date().toISOString().slice(0, 10),
    PlatformaUrl: platformOf(s),
  };
}

/** What FGO made: its series, number and link. */
export function madeOf(answer: Record<string, unknown>): Made {
  const invoice = (answer.Factura ?? {}) as { Numar?: unknown; Serie?: unknown; Link?: unknown };
  const number = text(invoice.Numar, 40);
  if (!number) throw new Error(`FGO did not answer the invoice's number: ${text(answer.Message ?? JSON.stringify(answer), 200)}`);
  return { series: text(invoice.Serie, 40), number, link: typeof invoice.Link === 'string' ? invoice.Link : '' };
}

/** The PDF behind FGO's link, in base64; '' when it does not give one. */
async function pdfOf(host: Host, link: string): Promise<string> {
  let url: URL;
  try {
    url = new URL(link);
  } catch {
    return '';
  }
  if (url.protocol !== 'https:' || !(url.hostname === 'fgo.ro' || url.hostname.endsWith('.fgo.ro'))) return '';
  try {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<null>((done) => (timer = setTimeout(() => done(null), limits.pdfSeconds * 1000)));
    const answer = await Promise.race([host.fetch(link, { as: 'base64' }), late]).finally(() => clearTimeout(timer));
    if (!answer) return '';
    return answer.status < 400 && answer.body.startsWith('JVBER') ? answer.body : '';
  } catch {
    return '';
  }
}

async function send(host: Host, s: Settings, path: string, form: Record<string, string>): Promise<Made & { pdf: string }> {
  const made = madeOf(await call(host, s, path, form));
  return { ...made, pdf: await pdfOf(host, made.link) };
}

export const fgo: App = {
  title: 'FGO',
  missing: (s) => (!s.secret ? "the API's private key is missing" : !s.cif ? "the company's CIF is missing" : !s.series ? "the invoices' series is missing" : ''),
  make: async (host, s, order) => send(host, s, '/factura/emitere', await invoiceOf(order, s)),
  storno: async (host, s, _order, of) => send(host, s, '/factura/stornare', await stornoOf(s, of)),
};
