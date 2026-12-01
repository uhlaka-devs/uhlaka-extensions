/**
 * The NETOPIA Payments extension with the program (ADR 0076 d5): its manifest
 * read as the program reads it. Its own code is tested beside it, in
 * `netopia/test/`.
 */
import { describe, expect, test } from 'bun:test';
import { EXTENSION_FORMAT, extensionAsks, parseExtension } from '../uhlaka/src/core/index.ts';
import manifest from '../netopia/manifest.json';

describe('the NETOPIA extension, as the program reads it', () => {
  test('is a package of the fourth format, and says what it asks for', () => {
    const { pkg, problems } = parseExtension({ format: EXTENSION_FORMAT, manifest, code: 'export const actions = {};' });
    expect(problems).toEqual([]);
    expect(extensionAsks(pkg!.manifest)).toMatchObject({ payments: ['Card (NETOPIA)'], routes: ['/_/x/netopia/notify'], shop: true });
  });
});
