/**
 * The SMS extension with the program (ADR 0153 d2): its manifest read as the
 * program reads it. Its own code is tested beside it, in `sms/test/`.
 */
import { describe, expect, test } from 'bun:test';
import { EXTENSION_FORMAT, extensionAsks, parseExtension } from '../uhlaka/src/core/index.ts';
import { checkViews } from '../uhlaka/src/view/index.ts';
import manifest from '../sms/manifest.json';

describe('the SMS extension, as the program reads it', () => {
  test('answers sms.send, reaches only its providers, and its screens are good', () => {
    const { pkg, problems } = parseExtension({ format: EXTENSION_FORMAT, manifest, code: 'export const actions = {};' });
    expect(problems).toEqual([]);
    expect(extensionAsks(pkg!.manifest)).toMatchObject({ texts: true, answers: ['sms.send'], egress: ['api.twilio.com', 'api.sendsms.ro'], uses: [] });
    expect(checkViews(manifest.views, { collections: pkg!.manifest.collections, actions: pkg!.manifest.actions }).problems).toEqual([]);
  });
});
