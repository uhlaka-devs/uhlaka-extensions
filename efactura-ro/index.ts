/**
 * e-Factura (Romania), ADR 0122 d5 and d8: sends each invoice and credit
 * note the site makes itself to ANAF's e-Factura (SPV), and says on the
 * order where it is. An extension in the fourth format.
 *
 * - It hears `invoice.made` and `invoice.cancelled`, writes the invoice under
 *   CIUS-RO (`ubl.ts`) and keeps it, then uploads it as work queued once:
 *   `upload` for a company, `uploadb2c` for a person, `extern=DA` for a buyer
 *   abroad, `standard=CN` for a credit note.
 * - It asks ANAF how the upload went (`stareMesaj`) until it is accepted or
 *   refused, then keeps ANAF's ZIP on the order for the owner: the invoice
 *   with the ministry's signature, or the errors.
 * - Each step is said on the order with `host.invoices.sent`: sending, sent
 *   (with the upload's index), accepted, refused (with ANAF's reasons), or
 *   not sent when it gave up.
 *
 * The owner registers an application in ANAF's SPV (with their qualified
 * certificate), gives this extension its client id and secret, and signs in
 * once from Settings → Shop → Invoices. ANAF sends the browser back to the
 * route `anaf`; the tokens are kept, and renewed every day by `renew` before
 * they end (the refresh token changes each time, and lasts a year).
 */
import { authorizeUrl, download, SignInAgain, stateOf, tokens, TryAgain, unzip, upload, services, errorsOf, type Tokens } from './anaf.ts';
import { cifDigits, ciusRo, type InvoiceDoc, NotSendable, routeOf } from './ubl.ts';

type Host = import('@uhlaka/sdk').ExtensionHost;

/** Where an invoice goes, as the order says it. */
export const PLACE = 'e-Factura (ANAF)';
/** How long a sign-in started from the admin may take to come back. */
const SIGN_IN_MINUTES = 15;
/** The access token is renewed when it has fewer days than this left. */
const RENEW_DAYS = 30;
/** The tries `host.later` gives one queued job (the program's LATER_TRIES). */
const LATER_TRIES = 8;
/** After the eighth try, uploading starts again this much later, so many times: about three days in all, inside the law's five working days. */
const ROUND_MINUTES = 360;
const ROUNDS = 12;
/** When to ask again how an upload went: a few minutes, then longer. */
const CHECK_MINUTES = [2, 5, 10, 30, 60, 120, 240, 480];

export interface Settings {
  id: string;
  cif: string;
  client_id: string;
  client_secret: string;
  test: boolean;
}

/** The one row of `connection`: the sign-in under way, and the tokens. */
interface Connection {
  id: string;
  state?: string;
  asked?: number;
  access?: string;
  refresh?: string;
  expires?: number;
  environment?: string;
}

/** One invoice as this extension keeps it. */
export interface Sent {
  id: string;
  invoice: string;
  order: string;
  number: string;
  kind: 'invoice' | 'credit';
  /** The invoice as it was told, JSON: the file is written from it each time it is sent. */
  doc: string;
  state: 'waiting' | 'sent' | 'accepted' | 'refused' | 'failed';
  index: string;
  said: string;
}

const ROUTE = 'anaf';
const callbackOf = (url: string): string => `${url.replace(/\/+$/, '')}/_/x/efactura-ro/${ROUTE}`;

async function settingsOf(host: Host): Promise<Settings> {
  const [row] = (await host.collections.list('settings')) as unknown as Settings[];
  const missing = !row ? ['the company\'s CIF', 'the client ID', 'the client secret'] : [!cifDigits(row.cif ?? '') && "the company's CIF", !row.client_id && 'the client ID', !row.client_secret && 'the client secret'].filter(Boolean);
  if (missing.length || !row) throw new SignInAgain(`e-Factura is not set up yet: add ${missing.join(', ')} in Settings → Shop → Invoices`);
  return row;
}

async function connectionOf(host: Host): Promise<Connection> {
  const [row] = (await host.collections.list('connection')) as unknown as Connection[];
  return row ?? (await host.collections.insert('connection', {})) as unknown as Connection;
}

const environmentOf = (settings: Settings): string => (settings.test ? 'test' : 'prod');

/** A token that works now: the one kept, renewed first when it is about to end. */
async function tokenOf(host: Host, settings: Settings, now = Date.now()): Promise<string> {
  const kept = await connectionOf(host);
  if (!kept.refresh || !kept.access) throw new SignInAgain('not signed in to ANAF yet: press "Sign in to ANAF" in Settings → Shop → Invoices');
  if (kept.environment && kept.environment !== environmentOf(settings)) throw new SignInAgain(`signed in for ANAF's ${kept.environment} environment: sign in again for the ${environmentOf(settings)} one`);
  if ((kept.expires ?? 0) - now > RENEW_DAYS * 86_400_000) return kept.access;
  return (await renewed(host, settings, kept, now)).access;
}

async function renewed(host: Host, settings: Settings, kept: Connection, now = Date.now()): Promise<Tokens> {
  const fresh = await tokens(host, { id: settings.client_id, secret: settings.client_secret }, { refresh: kept.refresh ?? '' }, now);
  await host.collections.update('connection', kept.id, { access: fresh.access, refresh: fresh.refresh, expires: fresh.expires });
  return fresh;
}

/** Says on the order where the invoice is (ADR 0122 d5). */
async function tell(host: Host, row: Pick<Sent, 'invoice' | 'index'>, state: 'sending' | 'sent' | 'accepted' | 'refused' | 'failed', said = ''): Promise<void> {
  try {
    await host.invoices.sent(row.invoice, { place: PLACE, state, ...(row.index ? { reference: row.index } : {}), ...(said ? { said: said.slice(0, 1000) } : {}) });
  } catch {
    // Only what the order shows: never a reason to undo what ANAF already took (the shop turned off meanwhile).
  }
}

async function failed(host: Host, row: Sent, said: string): Promise<void> {
  await host.collections.update('sent', row.id, { state: 'failed', said });
  await tell(host, row, 'failed', said);
}

async function rowOf(host: Host, invoice: string): Promise<Sent | null> {
  const { rows } = await host.collections.find('sent', { where: { invoice }, limit: 1 });
  return (rows[0] as unknown as Sent | undefined) ?? null;
}

interface Told {
  event?: string;
  id?: string;
  order?: string;
  number?: string;
  kind?: string;
  invoice?: InvoiceDoc;
}

interface Queued {
  input?: { invoice?: string; round?: number; asked?: number };
  tries?: number;
}

export const actions = {
  /**
   * `invoice.made` or `invoice.cancelled`: the file written under CIUS-RO and
   * kept, then the upload queued. An invoice heard twice is sent once.
   */
  async send(input: Told, host: Host) {
    const doc = input.invoice;
    const invoice = String(input.id ?? '');
    if (!doc || !invoice) return;
    if (await rowOf(host, invoice)) return;
    const row = { invoice, order: String(input.order ?? doc.order.id), number: doc.number, kind: doc.kind, doc: JSON.stringify(doc), state: 'waiting', index: '', said: '' };
    await host.collections.insert('sent', row);
    await tell(host, row, 'sending');
    await host.later('upload', { invoice }, 0);
  },

  /** Work queued once: the upload, tried again with a growing wait, then in rounds of six hours for about three days. */
  async upload(input: Queued, host: Host) {
    const invoice = String(input.input?.invoice ?? '');
    const round = Number(input.input?.round ?? 0);
    // Queued twice (by a sign-in, or a button pressed twice), it goes to ANAF once: the second finds it sent (ADR 0110 d6).
    await host.claim(`upload:${invoice}`);
    const row = await rowOf(host, invoice);
    if (!row || row.state !== 'waiting') return;
    let doc: InvoiceDoc;
    try {
      doc = JSON.parse(row.doc) as InvoiceDoc;
    } catch {
      return failed(host, row, 'Not sent: the invoice kept for it could not be read. Send its XML from the order to SPV by hand.');
    }
    try {
      const settings = await settingsOf(host);
      let file: string;
      try {
        file = ciusRo(doc, settings.cif);
      } catch (error) {
        if (!(error instanceof NotSendable)) throw error;
        // Refused here, before ANAF: what the owner must know, on the order.
        return failed(host, row, `Not sent: ${error.message}. An invoice cannot change: correct the details, then make a credit note and a new invoice.`);
      }
      const token = await tokenOf(host, settings);
      const answer = await upload(host, services(settings.test), token, file, cifDigits(settings.cif), routeOf(doc));
      if ('refused' in answer) {
        const said = answer.refused.join('; ');
        await host.collections.update('sent', row.id, { state: 'refused', said });
        await tell(host, row, 'refused', said);
        return;
      }
      await host.collections.update('sent', row.id, { state: 'sent', index: answer.index, said: '' });
      await tell(host, { ...row, index: answer.index }, 'sent');
      await host.later('check', { invoice, round: 0 }, CHECK_MINUTES[0]);
    } catch (error) {
      const why = error instanceof Error ? error.message : String(error);
      const last = Number(input.tries ?? 0) >= LATER_TRIES - 1;
      if (!(error instanceof TryAgain) && !(error instanceof SignInAgain)) {
        // Not ANAF being away: tried again as any failure.
        if (!last) throw error;
      }
      if (!last) {
        await tell(host, row, 'sending', `Waiting to send: ${why}`);
        throw error;
      }
      if (round + 1 < ROUNDS) {
        await tell(host, row, 'sending', `Waiting to send: ${why}`);
        await host.later('upload', { invoice, round: round + 1 }, ROUND_MINUTES);
        return;
      }
      await failed(host, row, `Not sent: ${why}. Send it again from Shop → e-Factura once this is fixed.`);
    }
  },

  /** Work queued once: how the upload went. Still being processed: asked again later. Done: ANAF's ZIP kept on the order. */
  async check(input: Queued, host: Host) {
    const invoice = String(input.input?.invoice ?? '');
    const round = Number(input.input?.round ?? 0);
    const row = await rowOf(host, invoice);
    if (!row || row.state !== 'sent' || !row.index) return;
    const settings = await settingsOf(host);
    const token = await tokenOf(host, settings);
    const base = services(settings.test);
    const now = await stateOf(host, base, token, row.index);
    if (now.state === 'processing') {
      const wait = CHECK_MINUTES[Math.min(round + 1, CHECK_MINUTES.length - 1)] as number;
      await host.later('check', { invoice, round: round + 1 }, wait);
      return;
    }
    if (now.state === 'refused') {
      const said = now.errors.join('; ');
      await host.collections.update('sent', row.id, { state: 'refused', said });
      await tell(host, row, 'refused', said);
      return;
    }
    const zip = now.download ? await download(host, base, token, now.download) : '';
    let said = '';
    if (zip) {
      await host.files.put({ order: row.order, name: `e-factura-${row.number.replace(/[^A-Za-z0-9._-]+/g, '-')}${now.state === 'nok' ? '-errors' : ''}.zip`, type: 'application/zip', data: zip });
      if (now.state === 'nok') {
        const files = await unzip(zip).catch(() => ({}) as Record<string, string>);
        said = Object.values(files).flatMap(errorsOf).join('; ');
      }
    }
    if (now.state === 'ok') {
      await host.collections.update('sent', row.id, { state: 'accepted', said: '' });
      await tell(host, row, 'accepted');
    } else {
      said ||= 'ANAF refused the invoice: its reasons are in the ZIP on the order.';
      await host.collections.update('sent', row.id, { state: 'refused', said });
      await tell(host, row, 'refused', said);
    }
  },

  /** A button on an invoice not sent: queued again from the start. */
  async again(input: { id?: string }, host: Host) {
    const row = (await host.collections.read('sent', String(input.id ?? ''))) as unknown as Sent | null;
    if (!row) throw new Error('there is no such invoice');
    if (row.state !== 'failed') throw new Error('only an invoice not sent is sent again');
    await host.collections.update('sent', row.id, { state: 'waiting', said: '' });
    await tell(host, row, 'sending');
    await host.later('upload', { invoice: row.invoice }, 0);
    return { say: `${row.number} will be sent again in a minute.` };
  },

  /**
   * The owner's button: the page where they sign in with their certificate,
   * for a sign-in that must come back within 15 minutes.
   */
  async connect(_input: unknown, host: Host) {
    const settings = await settingsOf(host);
    const site = await host.site();
    if (!site.url.startsWith('https://')) return { say: "First set the site's address, starting with https://, in Settings → Site: ANAF sends you back to it." };
    const state = Array.from(crypto.getRandomValues(new Uint8Array(24)), (b) => b.toString(16).padStart(2, '0')).join('');
    const kept = await connectionOf(host);
    await host.collections.update('connection', kept.id, { state, asked: Date.now() });
    return {
      say: `Open the page below in the browser where your qualified certificate is, within ${SIGN_IN_MINUTES} minutes, and sign in. ANAF then sends you back to ${callbackOf(site.url)}, the address your application in SPV must have as its callback.`,
      open: authorizeUrl(settings.client_id, callbackOf(site.url), state),
    };
  },

  /** The owner's button: whether the site is signed in, and until when. */
  async status(_input: unknown, host: Host) {
    const site = await host.site();
    const callback = site.url ? callbackOf(site.url) : "the site's address (set it in Settings → Site) followed by /_/x/efactura-ro/anaf";
    let settings: Settings;
    try {
      settings = await settingsOf(host);
    } catch (error) {
      return { say: `${(error as Error).message}. The callback address for your application in SPV: ${callback}.` };
    }
    const kept = await connectionOf(host);
    if (!kept.refresh) return { say: `Not signed in to ANAF yet. The callback address for your application in SPV: ${callback}.` };
    const until = new Date(kept.expires ?? 0).toISOString().slice(0, 10);
    return { say: `Signed in to ANAF (${kept.environment === 'test' ? 'test environment' : 'production'}) for CIF ${cifDigits(settings.cif)}; the token is renewed by itself, and works until ${until}.` };
  },

  /** The route ANAF sends the owner back to, with the code to exchange at once (ANAF takes it for a minute). */
  async anaf(input: { query?: Record<string, string> }, host: Host) {
    const q = input.query ?? {};
    const page = (title: string, body: string) => ({ page: { title, blocks: [{ type: 'text', content: { body: [{ type: 'paragraph', children: [{ text: body }] }] } }] } });
    const kept = await connectionOf(host);
    if (!q.state || !kept.state || q.state !== kept.state || Date.now() - (kept.asked ?? 0) > SIGN_IN_MINUTES * 60_000) {
      return page('e-Factura', 'This sign-in was not started from this site, or it took longer than 15 minutes. Start it again from Settings → Shop → Invoices.');
    }
    // Used once, whatever happens next.
    await host.collections.update('connection', kept.id, { state: '', asked: 0 });
    if (!q.code) return page('e-Factura', `ANAF did not sign you in${q.error ? `: ${q.error_description || q.error}` : ''}. Start again from Settings → Shop → Invoices.`);
    const settings = await settingsOf(host);
    const site = await host.site();
    try {
      const got = await tokens(host, { id: settings.client_id, secret: settings.client_secret }, { code: q.code, redirect: callbackOf(site.url) });
      await host.collections.update('connection', kept.id, { access: got.access, refresh: got.refresh, expires: got.expires, environment: environmentOf(settings) });
    } catch (error) {
      return page('e-Factura', `${(error as Error).message}. Start again from Settings → Shop → Invoices.`);
    }
    // Invoices that waited for the sign-in go now.
    const { rows } = await host.collections.find('sent', { where: { state: 'waiting' }, limit: 100 });
    for (const r of rows) await host.later('upload', { invoice: String(r.invoice) }, 0);
    return page('e-Factura', 'Signed in to ANAF. The site now sends its invoices to e-Factura by itself. You can close this page.');
  },

  /** Every day: the access token renewed a month before it ends, which renews the refresh token too. */
  async renew(_input: unknown, host: Host) {
    let settings: Settings;
    try {
      settings = await settingsOf(host);
    } catch {
      return;
    }
    const kept = await connectionOf(host);
    if (!kept.refresh || (kept.expires ?? 0) - Date.now() > RENEW_DAYS * 86_400_000) return;
    await renewed(host, settings, kept);
  },
};
