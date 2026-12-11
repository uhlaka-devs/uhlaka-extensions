/**
 * Google Search Console for Uhlaka (ADR 0129): what people searched for when
 * Google showed the site, and the pages they found, read with a service
 * account the owner adds to the site's property. Until 2026-12 this was in the
 * program (ADR 0077 d3); it holds a key to an outside service and talks only
 * to it, so by ADR 0076 d1b it is an extension.
 *
 * The report is a tab of Statistics. Google counts the last days late, so a
 * report ends three days ago. Each one asked is kept an hour, so opening the
 * tab again does not ask Google again.
 */
type Host = import('@uhlaka/sdk').ExtensionHost;

export interface Settings {
  clientEmail: string;
  privateKey: string;
  /** `https://example.com/` or `sc-domain:example.com`, as Search Console names it. */
  property: string;
}

/** One row Google counted: a search, a page or a day. */
export interface Row {
  key: string;
  clicks: number;
  impressions: number;
  /** Where it was on average in the results, 1 the first. */
  position: number;
}

const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const SCOPE = 'https://www.googleapis.com/auth/webmasters.readonly';
const DAY = 86_400_000;
/** Google's figures for the last days are not final yet. */
const LATE_DAYS = 3;
/** How long a report asked is kept before Google is asked again. */
export const KEPT_MS = 3_600_000;
/** How many searches and pages a report lists. */
const ROWS = 25;
const DAYS: Record<string, number> = { '7': 7, '30': 30, '365': 365 };

/** The key and the property kept in Settings, read; a reason the owner can act on when they are not right. */
export function readSettings(row: Record<string, unknown> | undefined): Settings {
  const KEY = 'The key is the JSON file Google gives for a service account: paste it whole in Settings → Google Search Console.';
  if (!row || typeof row.key !== 'string' || !row.key.trim()) throw new Error('Search Console is not connected yet: add the service account\'s key and the property in Settings → Google Search Console.');
  let key: unknown;
  try {
    key = JSON.parse(row.key);
  } catch {
    throw new Error(KEY);
  }
  const k = key as Record<string, unknown> | null;
  if (!k || typeof k !== 'object' || k.type !== 'service_account' || typeof k.client_email !== 'string' || typeof k.private_key !== 'string' || !k.private_key.includes('PRIVATE KEY')) throw new Error(KEY);
  const property = String(row.property ?? '').trim();
  if (!/^(https?:\/\/[^\s/]+\/|sc-domain:[a-z0-9.-]+)$/i.test(property)) throw new Error('The property is the site\'s address, such as https://example.com/ (with the last /), or sc-domain:example.com.');
  return { clientEmail: k.client_email.slice(0, 300), privateKey: k.private_key, property };
}

/** Base64url, in the extension's process or in a Worker alike. */
function base64url(bytes: Uint8Array | string): string {
  const raw = typeof bytes === 'string' ? new TextEncoder().encode(bytes) : bytes;
  let text = '';
  for (const b of raw) text += String.fromCharCode(b);
  return btoa(text).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** A token to read Search Console, from a JWT signed with the service account's key. */
async function accessToken(settings: Settings, host: Host, now: number): Promise<string> {
  const at = Math.floor(now / 1000);
  const head = base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = base64url(JSON.stringify({ iss: settings.clientEmail, scope: SCOPE, aud: TOKEN_URL, iat: at, exp: at + 3600 }));
  const der = Uint8Array.from(atob(settings.privateKey.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '')), (c) => c.charCodeAt(0));
  let signature: Uint8Array;
  try {
    const key = await crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
    signature = new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(`${head}.${claims}`)));
  } catch {
    throw new Error('The service account\'s private key could not be read: paste the JSON file Google gave again.');
  }
  const response = await host.fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${head}.${claims}.${base64url(signature)}` }).toString(),
  });
  const answer = parse(response.body) as { access_token?: string; error_description?: string; error?: string };
  if (response.status >= 300 || !answer.access_token) throw new Error(`Google did not accept the key: ${answer.error_description ?? answer.error ?? response.status}`);
  return answer.access_token;
}

function parse(body: string): Record<string, unknown> {
  try {
    const value = JSON.parse(body) as unknown;
    return value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

const day = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

/** The days a range counts, both included, ending {@link LATE_DAYS} days ago. */
export function daysOf(range: string, now: number): { from: string; to: string; days: number } {
  const days = DAYS[range] ?? 30;
  return { from: day(now - (LATE_DAYS + days - 1) * DAY), to: day(now - LATE_DAYS * DAY), days };
}

/** What Google counted, by searches, pages or days, between two days. */
async function query(settings: Settings, host: Host, token: string, dimension: 'query' | 'page' | 'date', from: string, to: string): Promise<Row[]> {
  const response = await host.fetch(`https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(settings.property)}/searchAnalytics/query`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ startDate: from, endDate: to, dimensions: [dimension], rowLimit: dimension === 'date' ? 500 : ROWS }),
  });
  const answer = parse(response.body) as { rows?: { keys?: string[]; clicks?: number; impressions?: number; position?: number }[]; error?: { message?: string } };
  if (response.status >= 300) throw new Error(`Search Console did not answer: ${answer.error?.message ?? response.status}`);
  return (answer.rows ?? []).map((row) => ({
    key: String(row.keys?.[0] ?? ''),
    clicks: Number(row.clicks ?? 0),
    impressions: Number(row.impressions ?? 0),
    position: Math.round(Number(row.position ?? 0) * 10) / 10,
  }));
}

const path = (url: string): string => url.replace(/^https?:\/\/[^/]+/, '') || '/';
const tenth = (n: number): number => Math.round(n * 10) / 10;

/** The report as the admin draws one (ADR 0062 d7): totals, a bar a day, the searches and the pages. */
export function reportOf(days: string[], byDay: Row[], queries: Row[], pages: Row[]) {
  const counted = new Map(byDay.map((r) => [r.key, r]));
  const clicks = byDay.reduce((sum, r) => sum + r.clicks, 0);
  const shown = byDay.reduce((sum, r) => sum + r.impressions, 0);
  // Google's average position is weighed by the times shown.
  const position = shown ? tenth(byDay.reduce((sum, r) => sum + r.position * r.impressions, 0) / shown) : 0;
  // Each row: its clicks, and where it was on average (`#4.2`).
  const row = (r: Row, label: string) => ({ label: `${label} · #${r.position}`, value: r.clicks });
  return {
    totals: [
      { label: 'Clicks', value: clicks },
      { label: 'Times shown', value: shown },
      { label: 'Clicks for each 100 times shown', value: shown ? tenth((clicks / shown) * 100) : 0 },
      { label: 'Average position', value: position },
    ],
    chart: {
      labels: days,
      series: [
        { label: 'Clicks', values: days.map((d) => counted.get(d)?.clicks ?? 0) },
        { label: 'Times shown', values: days.map((d) => counted.get(d)?.impressions ?? 0) },
      ],
    },
    lists: [
      { title: 'What people searched for: clicks, and # the average position', rows: queries.map((r) => row(r, r.key)) },
      { title: 'The pages they found: clicks, and # the average position', rows: pages.map((r) => row(r, path(r.key))) },
    ],
  };
}

export const actions = {
  /**
   * The report for a range of Statistics (`7`, `30` or `365` days), kept an
   * hour for the same key, property and range.
   */
  async report(input: { range?: string; now?: number }, host: Host) {
    const now = typeof input.now === 'number' ? input.now : Date.now();
    const settings = readSettings((await host.collections.list('settings'))[0]);
    const { from, to, days } = daysOf(String(input.range ?? '30'), now);
    const asked = `${settings.clientEmail} ${settings.property} ${from} ${to}`;
    const kept = (await host.collections.find('reports', { where: { asked }, limit: 1 })).rows[0];
    if (kept && typeof kept.body === 'string' && now - Number(kept.at) < KEPT_MS) return JSON.parse(kept.body);
    const token = await accessToken(settings, host, now);
    const labels = Array.from({ length: days }, (_, i) => day(Date.parse(from) + i * DAY));
    const report = reportOf(labels, await query(settings, host, token, 'date', from, to), await query(settings, host, token, 'query', from, to), await query(settings, host, token, 'page', from, to));
    // Only the newest report of each range is worth keeping.
    for (const old of await host.collections.list('reports')) if (old.id !== kept?.id && now - Number(old.at) >= KEPT_MS) await host.collections.delete('reports', String(old.id));
    if (kept) await host.collections.update('reports', String(kept.id), { asked, at: now, body: JSON.stringify(report) });
    else await host.collections.insert('reports', { asked, at: now, body: JSON.stringify(report) });
    return report;
  },
};
