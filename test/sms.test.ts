/**
 * The SMS extension with the program (ADR 0153 d2): its manifest read as the
 * program reads it, and a message tried again by the program's own queue. The
 * rest of its code is tested beside it, in `sms/test/`.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { EXTENSION_FORMAT, extensionAsks, parseExtension } from '../uhlaka/src/core/index.ts';
import { extensionHost } from '../uhlaka/src/site/extensions.ts';
import { Store } from '../uhlaka/src/site/store.ts';
import { checkViews } from '../uhlaka/src/view/index.ts';
import { packExtension } from '../uhlaka/tools/pack-extension.ts';
import manifest from '../sms/manifest.json';

let dir: string;
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'uhlaka-sms-'));
});
afterAll(() => rm(dir, { recursive: true, force: true }));

describe('the SMS extension, as the program reads it', () => {
  test('answers sms.send, reaches only its providers, and its screens are good', () => {
    const { pkg, problems } = parseExtension({ format: EXTENSION_FORMAT, manifest, code: 'export const actions = {};' });
    expect(problems).toEqual([]);
    expect(extensionAsks(pkg!.manifest)).toMatchObject({ texts: true, answers: ['sms.send'], egress: ['api.twilio.com', 'api.sendsms.ro'], uses: [] });
    expect(checkViews(manifest.views, { collections: pkg!.manifest.collections, actions: pkg!.manifest.actions }).problems).toEqual([]);
  });
});

describe('the queue', () => {
  const MINUTE = 60_000;

  /** The extension installed in a site, its provider answering each try with the next status, the last one repeated. */
  async function site(name: string, statuses: number[]) {
    const store = await Store.open(join(dir, `${name}.db`));
    const { file } = await packExtension('sms', dir);
    const pkg = await Bun.file(file).text();
    let asked = 0;
    const provider = async () => {
      const status = statuses[Math.min(asked++, statuses.length - 1)]!;
      return new Response(JSON.stringify(status < 300 ? { sid: 'SM1' } : { message: 'busy' }), { status });
    };
    const host = extensionHost(store, { log: () => {}, fetch: provider as unknown as typeof fetch });
    await host.install(pkg, (await host.offer(pkg)).sha256);
    await store.saveExtensionRow('sms', 'settings', { provider: 'twilio', twilio_sid: 'AC1', twilio_token: 't', twilio_from: '+15550001111' });
    const message = async () => (await store.extensionRows('sms', 'messages'))[0];
    return { store, host, message, asked: () => asked };
  }

  test('a message its provider could not take is sent at the next try', async () => {
    const { store, host, message, asked } = await site('again', [503, 201]);
    try {
      expect(await host.run('sms', 'send', { to: '+40722123456', text: 'Booked.', what: 'booking.made', from: 'bookings' })).toMatchObject({ sent: false });
      expect(await message()).toMatchObject({ state: 'waiting', tries: 1 });
      // Not before its five minutes.
      expect(await host.jobs(new Date(Date.now() + 4 * MINUTE))).toEqual([]);
      expect(await host.jobs(new Date(Date.now() + 6 * MINUTE))).toEqual(['sms.again']);
      expect(asked()).toBe(2);
      expect(await message()).toMatchObject({ state: 'sent', tries: 2, reference: 'SM1' });
      expect(await store.laterCount('sms')).toBe(0);
    } finally {
      host.close();
    }
  });

  test('one never taken is tried three times more, then left as failed', async () => {
    const { store, host, message, asked } = await site('failed', [503]);
    try {
      await host.run('sms', 'send', { to: '+40722123456', text: 'Booked.', what: 'booking.made', from: 'bookings' });
      for (const minutes of [6, 31, 121]) expect(await host.jobs(new Date(Date.now() + minutes * MINUTE))).toEqual(['sms.again']);
      expect(asked()).toBe(4);
      expect(await message()).toMatchObject({ state: 'failed', tries: 4, error: 'Twilio: busy' });
      expect(await store.laterCount('sms')).toBe(0);
    } finally {
      host.close();
    }
  });
});
