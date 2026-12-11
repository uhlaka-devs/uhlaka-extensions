/**
 * ANAF's e-Factura web services, as this extension uses them: OAuth 2.0 at
 * `logincert.anaf.ro` (the owner signs in once with their qualified
 * certificate; the tokens are then renewed without it), and the REST
 * services at `api.anaf.ro` (`upload`, `uploadb2c`, `stareMesaj`,
 * `descarcare`), in the test or the production environment.
 *
 * Every call goes through `host.fetch`, to the two hosts the manifest
 * declares. What ANAF answers is read here and nowhere else.
 */
import type { Route } from './ubl.ts';

type Host = import('@uhlaka/sdk').ExtensionHost;

export const LOGIN = 'https://logincert.anaf.ro/anaf-oauth2/v1';
export const services = (test: boolean): string => `https://api.anaf.ro/${test ? 'test' : 'prod'}/FCTEL/rest`;

/** A failure worth trying again later: the network, ANAF busy, a token to renew. */
export class TryAgain extends Error {}
/** A token ANAF no longer takes: the owner signs in again. */
export class SignInAgain extends Error {}

/** The address the owner's browser is sent to, to sign in with their certificate. */
export function authorizeUrl(clientId: string, redirect: string, state: string): string {
  const query = new URLSearchParams({ response_type: 'code', client_id: clientId, redirect_uri: redirect, token_content_type: 'jwt', state });
  return `${LOGIN}/authorize?${query}`;
}

export interface Tokens {
  access: string;
  refresh: string;
  /** When the access token stops working, in milliseconds since 1970. */
  expires: number;
}

/**
 * Asks ANAF for tokens: for the code the owner's sign-in gave (within a
 * minute of it), or for new ones with the refresh token. The refresh token
 * changes each time: both are kept.
 */
export async function tokens(host: Host, client: { id: string; secret: string }, grant: { code: string; redirect: string } | { refresh: string }, now = Date.now()): Promise<Tokens> {
  const body = new URLSearchParams(
    'code' in grant
      ? { grant_type: 'authorization_code', code: grant.code, redirect_uri: grant.redirect, token_content_type: 'jwt' }
      : { grant_type: 'refresh_token', refresh_token: grant.refresh, token_content_type: 'jwt' },
  );
  let answer: { status: number; body: string };
  try {
    answer = await host.fetch(`${LOGIN}/token`, {
      method: 'POST',
      headers: { authorization: `Basic ${btoa(`${client.id}:${client.secret}`)}`, 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
      body: body.toString(),
    });
  } catch (error) {
    throw new TryAgain(`ANAF's sign-in could not be reached: ${error instanceof Error ? error.message : String(error)}`);
  }
  let json: Record<string, unknown> = {};
  try {
    json = JSON.parse(answer.body) as Record<string, unknown>;
  } catch {
    // Not JSON: said below by its status.
  }
  if (answer.status >= 500 || answer.status === 429) throw new TryAgain(`ANAF's sign-in answered ${answer.status}`);
  if (answer.status !== 200 || typeof json.access_token !== 'string') {
    const why = String(json.error_description ?? json.error ?? `answered ${answer.status}`);
    throw new SignInAgain(`ANAF refused the ${'code' in grant ? 'sign-in' : 'renewal'}: ${why}`);
  }
  const seconds = Number(json.expires_in);
  return {
    access: json.access_token,
    refresh: typeof json.refresh_token === 'string' ? json.refresh_token : 'refresh' in grant ? grant.refresh : '',
    expires: now + (Number.isFinite(seconds) && seconds > 0 ? seconds : 90 * 86_400) * 1000,
  };
}

/** An attribute of ANAF's XML answer, by its name, as it is written there. */
export const attribute = (xml: string, name: string): string => new RegExp(`\\b${name}="([^"]*)"`).exec(xml)?.[1] ?? '';
/** Every `errorMessage` ANAF lists, as text. */
export const errorsOf = (xml: string): string[] =>
  [...xml.matchAll(/errorMessage="([^"]*)"/g)].map((m) =>
    (m[1] ?? '')
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'")
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&amp;/g, '&'),
  );

/** One call to the services, with the token; a token refused is said as such, ANAF busy as worth trying again. */
async function call(host: Host, url: string, token: string, init: { method?: string; body?: string; as?: 'base64' } = {}): Promise<string> {
  let answer: { status: number; body: string };
  try {
    answer = await host.fetch(url, {
      method: init.method ?? 'GET',
      headers: { authorization: `Bearer ${token}`, ...(init.body !== undefined ? { 'content-type': 'text/plain' } : {}) },
      ...(init.body !== undefined ? { body: init.body } : {}),
      ...(init.as ? { as: init.as } : {}),
    });
  } catch (error) {
    throw new TryAgain(`ANAF could not be reached: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (answer.status === 401 || answer.status === 403) throw new SignInAgain(`ANAF refused the token (${answer.status})`);
  if (answer.status >= 500 || answer.status === 429) throw new TryAgain(`ANAF answered ${answer.status}`);
  if (answer.status !== 200) {
    let said = answer.body.slice(0, 300);
    try {
      const json = JSON.parse(answer.body) as Record<string, unknown>;
      said = String(json.message ?? json.eroare ?? json.error ?? said);
    } catch {
      // As it came.
    }
    throw new Error(`ANAF answered ${answer.status}: ${said}`);
  }
  return answer.body;
}

/** What `upload` answered: the upload's index, or ANAF's reasons for refusing the file at once. */
export type Uploaded = { index: string } | { refused: string[] };

/** Uploads the file; `cif` is the seller's tax code, digits only. */
export async function upload(host: Host, base: string, token: string, file: string, cif: string, route: Route): Promise<Uploaded> {
  const query = new URLSearchParams({ standard: route.standard, cif });
  if (route.extern) query.set('extern', 'DA');
  const answer = await call(host, `${base}/${route.endpoint}?${query}`, token, { method: 'POST', body: file });
  const index = attribute(answer, 'index_incarcare');
  if (attribute(answer, 'ExecutionStatus') === '0' && index) return { index };
  const errors = errorsOf(answer);
  if (!errors.length) throw new TryAgain(`ANAF's answer to the upload was not understood: ${answer.slice(0, 200)}`);
  return { refused: errors };
}

/** Where an upload is: still being processed, accepted or refused (with the id of what to download), or refused at once. */
export type Processed = { state: 'processing' } | { state: 'ok' | 'nok'; download: string } | { state: 'refused'; errors: string[] };

export async function stateOf(host: Host, base: string, token: string, index: string): Promise<Processed> {
  const answer = await call(host, `${base}/stareMesaj?${new URLSearchParams({ id_incarcare: index })}`, token);
  const state = attribute(answer, 'stare');
  if (state === 'in prelucrare') return { state: 'processing' };
  if (state === 'ok' || state === 'nok') return { state, download: attribute(answer, 'id_descarcare') };
  if (state) return { state: 'refused', errors: [state, ...errorsOf(answer)] };
  const errors = errorsOf(answer);
  throw new TryAgain(errors.length ? `ANAF: ${errors.join('; ')}` : `ANAF's answer was not understood: ${answer.slice(0, 200)}`);
}

/** The ZIP ANAF keeps for an upload: the invoice and the ministry's signature, or the errors and the signature. In base64. */
export async function download(host: Host, base: string, token: string, id: string): Promise<string> {
  const body = await call(host, `${base}/descarcare?${new URLSearchParams({ id })}`, token, { as: 'base64' });
  // A ZIP starts with PK; anything else is ANAF saying why there is none.
  if (!body.startsWith('UEsD')) throw new TryAgain(`ANAF gave no file to download: ${atob(body).slice(0, 200)}`);
  return body;
}

/** The files of a ZIP, by name, as text: the errors ANAF lists are in one of them. */
export async function unzip(base64: string): Promise<Record<string, string>> {
  const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  const view = new DataView(bytes.buffer);
  const files: Record<string, string> = {};
  for (let at = 0; at + 30 <= bytes.length && view.getUint32(at, true) === 0x04034b50; ) {
    const method = view.getUint16(at + 8, true);
    const flags = view.getUint16(at + 6, true);
    const size = view.getUint32(at + 18, true);
    const nameLength = view.getUint16(at + 26, true);
    const extra = view.getUint16(at + 28, true);
    const name = new TextDecoder().decode(bytes.subarray(at + 30, at + 30 + nameLength));
    const start = at + 30 + nameLength + extra;
    // A size kept after the data (bit 3) is not read here: such a file is left out.
    if (flags & 8) break;
    const packed = bytes.subarray(start, start + size);
    if (method === 0) files[name] = new TextDecoder().decode(packed);
    else if (method === 8) files[name] = await new Response(new Blob([packed]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
    at = start + size;
  }
  return files;
}
