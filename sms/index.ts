/**
 * Text messages for the whole site (ADR 0153 d2), an extension in the fifth
 * format. It answers `sms.send`, as a payment extension answers
 * `checkout.payment`: the program asks it for every text message, from the
 * shop or from another extension (Bookings), after checking that the visitor
 * ticked the box for it. It sends through the provider the owner signed up
 * with and pays: Twilio (any country) or SendSMS.ro (Romania).
 *
 * A message that fails is tried again at most three times (after 5, 30 and
 * 120 minutes), then left as failed; each failure is written to the site's
 * log. Only the last three digits of a number are kept in its list.
 */
type Host = import('@uhlaka/sdk').ExtensionHost;

export const PROVIDERS = ['twilio', 'sendsms'] as const;
export type Provider = (typeof PROVIDERS)[number];

/** The minutes before each try again: three at most. */
export const AGAIN_MINUTES = [5, 30, 120];

interface Settings {
  provider: Provider;
  twilio_sid: string;
  twilio_token: string;
  twilio_from: string;
  sendsms_username: string;
  sendsms_key: string;
  sendsms_from: string;
  owner_number: string;
}

/** One message, as the program asks for it, and as a try again carries it. */
export interface Asked {
  to: string;
  text: string;
  what: string;
  from: string;
}

const str = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');

export async function settingsOf(host: Host): Promise<Settings> {
  const [row] = await host.collections.list('settings');
  return {
    provider: PROVIDERS.includes(row?.provider as Provider) ? (row?.provider as Provider) : 'twilio',
    twilio_sid: str(row?.twilio_sid),
    twilio_token: str(row?.twilio_token),
    twilio_from: str(row?.twilio_from),
    sendsms_username: str(row?.sendsms_username),
    sendsms_key: str(row?.sendsms_key),
    sendsms_from: str(row?.sendsms_from),
    owner_number: str(row?.owner_number),
  };
}

/** The owner's number as they typed it, in international form: `+` and digits; `0…` is read as Romanian. '' for none. */
export function ownerNumber(typed: string): string {
  const raw = typed.replace(/[\s().\-/]/g, '');
  const digits = raw.startsWith('+') ? raw.slice(1) : raw.startsWith('00') ? raw.slice(2) : raw.startsWith('0') ? `40${raw.slice(1)}` : '';
  return /^[1-9]\d{7,14}$/.test(digits) ? `+${digits}` : '';
}

/** What the list keeps of a number: its last three digits. */
export const masked = (number: string): string => (number === 'owner' ? 'owner' : `…${number.slice(-3)}`);

/** Why a provider refused, in a few words: its own message, never the key. */
type Sent = { ok: true; id: string } | { ok: false; error: string; again: boolean };

/**
 * Twilio's Messages API: a form posted with the account's SID and auth token,
 * from a Twilio number or a sender name (`From`), or a Messaging Service
 * (`MG…`). Answered 201 with the message's `sid`; an error has `code` and
 * `message`. A 4xx other than 429 is not tried again: it would fail the same.
 */
export async function viaTwilio(host: Host, s: Settings, to: string, text: string): Promise<Sent> {
  if (!s.twilio_sid || !s.twilio_token || !s.twilio_from) return { ok: false, error: 'Twilio has no account SID, auth token or sender yet: add them in Extensions → SMS', again: false };
  const body = new URLSearchParams({ To: to, Body: text, ...(s.twilio_from.startsWith('MG') ? { MessagingServiceSid: s.twilio_from } : { From: s.twilio_from }) });
  const answer = await host.fetch(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(s.twilio_sid)}/Messages.json`, {
    method: 'POST',
    headers: { authorization: `Basic ${btoa(`${s.twilio_sid}:${s.twilio_token}`)}`, 'content-type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });
  let said: { sid?: unknown; code?: unknown; message?: unknown } = {};
  try {
    said = JSON.parse(answer.body) as typeof said;
  } catch {
    // Not JSON: the status says enough.
  }
  if (answer.status >= 200 && answer.status < 300 && typeof said.sid === 'string') return { ok: true, id: said.sid };
  const why = typeof said.message === 'string' ? said.message : `Twilio answered ${answer.status}`;
  return { ok: false, error: `Twilio: ${why}${said.code ? ` (${String(said.code)})` : ''}`.slice(0, 200), again: answer.status >= 500 || answer.status === 429 };
}

/**
 * SendSMS.ro's JSON API (`api.sendsms.ro/json`, action `message_send`): the
 * account's username and API key, the number in E.164 without `+`, an
 * optional sender name of at most 11 characters. Answered `{ status, message,
 * details }`: a status of 0 or more is sent, `details` the message's id; a
 * negative one is an error (-8 the key, -64 no credit), tried again only
 * when it is SendSMS.ro's own (-16 internal, -32 routing).
 */
export async function viaSendsms(host: Host, s: Settings, to: string, text: string): Promise<Sent> {
  if (!s.sendsms_username || !s.sendsms_key) return { ok: false, error: 'SendSMS.ro has no username or API key yet: add them in Extensions → SMS', again: false };
  const query = new URLSearchParams({ action: 'message_send', username: s.sendsms_username, password: s.sendsms_key, to: to.replace(/^\+/, ''), text, ...(s.sendsms_from ? { from: s.sendsms_from.slice(0, 11) } : {}) });
  const answer = await host.fetch(`https://api.sendsms.ro/json?${query.toString()}`, { method: 'GET' });
  let said: { status?: unknown; message?: unknown; details?: unknown } = {};
  try {
    said = JSON.parse(answer.body) as typeof said;
  } catch {
    // Not JSON: the status says enough.
  }
  const status = typeof said.status === 'number' ? said.status : Number.NaN;
  if (answer.status >= 200 && answer.status < 300 && status >= 0) return { ok: true, id: String(said.details ?? '') };
  const why = typeof said.message === 'string' ? said.message : `answered ${answer.status}`;
  return { ok: false, error: `SendSMS.ro: ${why}${Number.isNaN(status) ? '' : ` (${status})`}`.slice(0, 200), again: answer.status >= 500 || status === -16 || status === -32 || Number.isNaN(status) };
}

/** One try: through the provider the owner chose; a call that throws is tried again. */
async function attempt(host: Host, s: Settings, to: string, text: string): Promise<Sent> {
  try {
    return s.provider === 'sendsms' ? await viaSendsms(host, s, to, text) : await viaTwilio(host, s, to, text);
  } catch (error) {
    return { ok: false, error: (error instanceof Error ? error.message : String(error)).slice(0, 200), again: true };
  }
}

/** This month's counts, one row a month (`2026-12`). */
async function count(host: Host, field: 'sent' | 'failed'): Promise<void> {
  const month = new Date().toISOString().slice(0, 7);
  await host.collections.add('months', month, { [field]: 1 }, { month, sent: 0, failed: 0 });
}

const DAY = 86_400_000;

export const actions = {
  /** Asked `sms.send` by the program: sent now, or kept to be tried again. */
  async send(input: { to?: unknown; text?: unknown; what?: unknown; from?: unknown }, host: Host) {
    const s = await settingsOf(host);
    const asked: Asked = { to: str(input.to), text: str(input.text), what: str(input.what) || 'message', from: str(input.from) };
    const to = asked.to === 'owner' ? ownerNumber(s.owner_number) : asked.to;
    if (!to) return { sent: false, error: 'no number of your own is set for these messages: add it in Extensions → SMS' };
    if (!/^\+[1-9]\d{7,14}$/.test(to) || !asked.text) return { sent: false, error: 'a message has a number in international form and words' };
    const result = await attempt(host, s, to, asked.text);
    const row = await host.collections.insert('messages', {
      at: new Date().toISOString().slice(0, 16),
      to: masked(asked.to === 'owner' ? 'owner' : to),
      what: asked.what,
      from: asked.from,
      provider: s.provider,
      state: result.ok ? 'sent' : result.again ? 'waiting' : 'failed',
      tries: 1,
      error: result.ok ? '' : result.error,
      reference: result.ok ? result.id : '',
    });
    if (result.ok) {
      await count(host, 'sent');
      return { sent: true };
    }
    if (result.again) await host.later('again', { id: row.id, to, text: asked.text, tries: 1 }, AGAIN_MINUTES[0]);
    else await count(host, 'failed');
    return { sent: false, error: result.again ? `${result.error}; tried again in ${AGAIN_MINUTES[0]} minutes` : result.error };
  },

  /**
   * A message tried again (at most three times), queued by `send`: what was
   * queued comes under `input`, beside the queue's own `tries`. Never throws:
   * the queue would try it more.
   */
  async again(job: { input?: { id?: unknown; to?: unknown; text?: unknown; tries?: unknown } | null }, host: Host) {
    const input = job.input ?? {};
    const id = str(input.id);
    const row = id ? await host.collections.read('messages', id) : null;
    if (!row || row.state !== 'waiting') return null;
    const tries = Number(input.tries) || 1;
    const result = await attempt(host, await settingsOf(host), str(input.to), str(input.text));
    if (result.ok) {
      await host.collections.update('messages', id, { state: 'sent', tries: tries + 1, error: '', reference: result.id });
      await count(host, 'sent');
      return null;
    }
    const more = result.again && tries < AGAIN_MINUTES.length;
    await host.collections.update('messages', id, { state: more ? 'waiting' : 'failed', tries: tries + 1, error: result.error });
    if (more) await host.later('again', { id, to: input.to, text: input.text, tries: tries + 1 }, AGAIN_MINUTES[tries]);
    else {
      await count(host, 'failed');
      // Into the site's log: an extension's own lines go there.
      console.error(`SMS: a text message (${String(row.what)}) was not sent after ${tries + 1} tries: ${result.error}`);
    }
    return null;
  },

  /** The messages of the last days, for Statistics: how many were sent and failed this month, and what about. */
  async report(input: { range?: unknown; now?: unknown }, host: Host) {
    const now = typeof input.now === 'number' ? input.now : Date.now();
    const month = new Date(now).toISOString().slice(0, 7);
    const days = input.range === 'today' ? 0 : Number(input.range) || 30;
    const since = days === 0 ? new Date(now).toISOString().slice(0, 10) : new Date(now - days * DAY).toISOString().slice(0, 16);
    const kept = await host.collections.read('months', month);
    const recent = await host.collections.find('messages', { where: { at: { gte: since } }, order: '-at', limit: 500 });
    const by = new Map<string, number>();
    for (const row of recent.rows) if (row.state === 'sent') by.set(String(row.what), (by.get(String(row.what)) ?? 0) + 1);
    return {
      totals: [
        { label: 'Sent this month', value: Number(kept?.sent ?? 0) },
        { label: 'Failed this month', value: Number(kept?.failed ?? 0) },
        { label: 'Sent in this time', value: recent.rows.filter((r) => r.state === 'sent').length },
      ],
      chart: null,
      lists: [
        { title: 'Sent, by what they were about', rows: [...by].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([label, value]) => ({ label, value })) },
        { title: 'Failed lately', rows: recent.rows.filter((r) => r.state === 'failed').slice(0, 20).map((r) => ({ label: `${String(r.at).replace('T', ' ')} ${String(r.what)}: ${String(r.error)}`, value: Number(r.tries) || 1 })) },
      ],
    };
  },
};
