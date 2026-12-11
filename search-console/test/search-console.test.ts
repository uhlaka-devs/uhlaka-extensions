/**
 * The Search Console extension's own code (ADR 0129), on the SDK's test host:
 * the key and property read or refused with a reason, a token asked for a
 * JWT signed with the key, the report drawn as Statistics draws one, and a
 * report kept an hour.
 */
import { describe, expect, test } from 'bun:test';
import { generateKeyPairSync } from 'node:crypto';
import { testHost } from '@uhlaka/sdk';
import { actions, daysOf, KEPT_MS, readSettings } from '../index.ts';

const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const key = JSON.stringify({ type: 'service_account', client_email: 'reader@project.iam.gserviceaccount.com', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }) });
const NOW = Date.UTC(2026, 10, 22);

/** Google, as far as the extension asks it: a token for a signed JWT, then each dimension. */
const google = (fail = '') => (url: URL, init: { body: string; headers: Record<string, string> }) => {
  if (url.hostname === 'oauth2.googleapis.com') return fail === 'token' ? { status: 400, body: { error: 'invalid_grant', error_description: 'Invalid JWT Signature.' } } : { body: { access_token: 'tok' } };
  if (fail === 'report') return { status: 403, body: { error: { message: 'User does not have sufficient permission' } } };
  const dimension = (JSON.parse(init.body) as { dimensions: string[] }).dimensions[0];
  if (dimension === 'date') return { body: { rows: [{ keys: ['2026-11-18'], clicks: 3, impressions: 100, position: 5 }, { keys: ['2026-11-19'], clicks: 9, impressions: 300, position: 4 }] } };
  return { body: { rows: [{ keys: [dimension === 'query' ? 'oak table' : 'https://example.com/about/'], clicks: 12, impressions: 340, position: 4.26 }] } };
};
const fresh = (fail = '', settings: Record<string, unknown> = { id: 's', key, property: 'https://example.com/' }) =>
  testHost({ rows: { settings: [settings] }, unique: { reports: ['asked'] }, reply: google(fail) });

describe('the settings', () => {
  test('a service account key and a property, or why not', () => {
    expect(readSettings({ key, property: ' https://example.com/ ' })).toMatchObject({ clientEmail: 'reader@project.iam.gserviceaccount.com', property: 'https://example.com/' });
    expect(readSettings({ key, property: 'sc-domain:example.com' }).property).toBe('sc-domain:example.com');
    expect(() => readSettings(undefined)).toThrow('not connected yet');
    expect(() => readSettings({ key: 'not json', property: 'https://example.com/' })).toThrow('service account');
    expect(() => readSettings({ key: '{"type":"user"}', property: 'https://example.com/' })).toThrow('service account');
    expect(() => readSettings({ key, property: 'https://example.com' })).toThrow('the last /');
  });

  test('the days end three days ago, Google counting the last ones late', () => {
    expect(daysOf('30', NOW)).toEqual({ from: '2026-10-21', to: '2026-11-19', days: 30 });
    expect(daysOf('7', NOW)).toEqual({ from: '2026-11-13', to: '2026-11-19', days: 7 });
    expect(daysOf('nonsense', NOW).days).toBe(30);
  });
});

describe('the report', () => {
  test('totals, a bar a day, the searches and the pages, asked with a signed JWT', async () => {
    const { host, calls } = fresh();
    const report = await actions.report({ range: '7', now: NOW }, host);
    expect(report.totals).toEqual([
      { label: 'Clicks', value: 12 },
      { label: 'Times shown', value: 400 },
      { label: 'Clicks for each 100 times shown', value: 3 },
      { label: 'Average position', value: 4.3 },
    ]);
    expect(report.chart.labels).toHaveLength(7);
    expect(report.chart.series[0]).toEqual({ label: 'Clicks', values: [0, 0, 0, 0, 0, 3, 9] });
    expect(report.lists[0]!.rows).toEqual([{ label: 'oak table · #4.3', value: 12 }]);
    expect(report.lists[1]!.rows).toEqual([{ label: '/about/ · #4.3', value: 12 }]);
    const assertion = new URLSearchParams(calls[0]!.body).get('assertion') as string;
    expect(JSON.parse(Buffer.from(assertion.split('.')[1] as string, 'base64url').toString())).toMatchObject({ iss: 'reader@project.iam.gserviceaccount.com', scope: 'https://www.googleapis.com/auth/webmasters.readonly' });
    expect(calls[1]!.url.toString()).toBe('https://www.googleapis.com/webmasters/v3/sites/https%3A%2F%2Fexample.com%2F/searchAnalytics/query');
    expect(calls[1]!.headers.authorization).toBe('Bearer tok');
  });

  test('is kept an hour, then asked again', async () => {
    const { host, calls, rows } = fresh();
    await actions.report({ range: '30', now: NOW }, host);
    const asked = calls.length;
    await actions.report({ range: '30', now: NOW + KEPT_MS - 1 }, host);
    expect(calls.length).toBe(asked);
    await actions.report({ range: '30', now: NOW + KEPT_MS }, host);
    expect(calls.length).toBe(asked * 2);
    expect(rows.reports).toHaveLength(1);
  });

  test('says what Google answered when it refuses', async () => {
    await expect(actions.report({ now: NOW }, fresh('token').host)).rejects.toThrow('Invalid JWT Signature.');
    await expect(actions.report({ now: NOW }, fresh('report').host)).rejects.toThrow('sufficient permission');
  });
});
