/**
 * The release workflow's own steps (ADR 0096 d3, d6): the changes read from a
 * CHANGELOG.md, an entry in the list, the list made of each extension's newest
 * release, and the check that each version raised says what changed.
 */
import { describe, expect, test } from 'bun:test';
import { after, catalogOf, changelogProblem, changesOf, DOWNLOADS, entryOf, extensionFolders } from '../scripts/lib.ts';

describe('the release', () => {
  test('reads a CHANGELOG.md newest first, each paragraph on one line', () => {
    expect(changesOf('# Changes\n\n## 1.1.0\n\nRefunds from the order,\nin one click.\n\nAnd a fix.\n\n## not a version\n\n## 1.0.0\n\nFirst.\n')).toEqual([
      { version: '1.1.0', notes: 'Refunds from the order, in one click.\n\nAnd a fix.' },
      { version: '1.0.0', notes: 'First.' },
    ]);
  });

  test('every extension here says its version first in its CHANGELOG.md', async () => {
    const folders = await extensionFolders();
    expect(folders).toContain('stripe');
    expect(folders).not.toContain('courier');
    expect((await Promise.all(folders.map(changelogProblem))).filter(Boolean)).toEqual([]);
  });

  test('writes an entry with the file’s address and SHA-256, and the list of each one’s newest', () => {
    const packed = JSON.stringify({ format: 'uhlaka.extension/5', manifest: { name: 'stripe', displayName: 'Stripe', version: '1.2.0', uhlakaMinVersion: '0.1.0', uhlakaMaxVersion: '0.2.0', publisher: 'uhlaka' }, code: '' });
    const entry = entryOf(packed, 'stripe-v1.2.0', 'stripe-1.2.0.uhlaka-extension', '## 1.2.0\n\nNew.\n');
    expect(entry).toMatchObject({ name: 'stripe', version: '1.2.0', uhlakaMaxVersion: '0.2.0', url: `${DOWNLOADS}/stripe-v1.2.0/stripe-1.2.0.uhlaka-extension`, changes: [{ version: '1.2.0', notes: 'New.' }] });
    expect(entry.sha256).toBe(new Bun.CryptoHasher('sha256').update(packed).digest('hex'));
    const list = catalogOf([{ name: 'stripe', version: '1.10.0' }, { name: 'stripe', version: '1.9.0' }, { name: 'ai', version: '1.0.0-beta.2' }, { name: 'ai', version: '1.0.0' }]);
    expect(list).toEqual({ format: 'uhlaka.catalog/1', extensions: [{ name: 'ai', version: '1.0.0' }, { name: 'stripe', version: '1.10.0' }] });
    expect([after('1.0.0-beta.10', '1.0.0-beta.9'), after('1.0.0', '1.0.0'), after('0.9.9', '1.0.0')]).toEqual([true, false, false]);
  });
});
