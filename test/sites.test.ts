/**
 * The packs of ready-made sites with the program (ADR 0123 p3): each packed,
 * installed and turned on, its sites offered after the program's and applied
 * to a new site. The rules are the ones the program holds its own six to.
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { cleanReadyHead, parseExtension, readyWordsIn } from '../uhlaka/src/core/index.ts';
import { applyReadySite, readReadySite, readyCards } from '../uhlaka/src/site/ready-sites.ts';
import { fill } from '../uhlaka/src/site/start.ts';
import { Store } from '../uhlaka/src/site/store.ts';
import { packExtension } from '../uhlaka/tools/pack-extension.ts';

const PACKS = {
  'sites-community': ['association', 'school', 'event', 'kindergarten', 'club'],
  'sites-services': ['builder', 'garage', 'vet', 'agency', 'estate'],
  'sites-leisure': ['hotel', 'gym', 'wedding', 'magazine'],
};
const LANGUAGES = ['ro', 'fr', 'es', 'pt', 'it', 'de'];
const root = join(import.meta.dir, '..');
const dir = await mkdtemp(join(tmpdir(), 'uhlaka-sites-'));
afterAll(() => rm(dir, { recursive: true, force: true }));

for (const [folder, ids] of Object.entries(PACKS)) {
  describe(folder, async () => {
    const packed = JSON.parse(await Bun.file((await packExtension(join(root, folder), dir)).file).text());
    const { pkg, problems } = parseExtension(packed);

    test('is a package of data only, with every file of its folder', async () => {
      expect(problems).toEqual([]);
      expect(pkg?.code).toBe('');
      expect(pkg?.manifest.sites?.map((s) => cleanReadyHead(s.ready)?.id)).toEqual(ids);
      expect((await readdir(join(root, folder, 'sites'))).sort()).toEqual(ids.map((id) => `${id}.uhlaka.json`).sort());
    });

    for (const [i, id] of ids.entries()) {
      const raw = pkg?.manifest.sites?.[i];

      test(`${id}: drafts, small pictures that say what they show, every word in each language`, () => {
        const { head, file } = readReadySite(JSON.stringify(raw))!;
        expect(head.needs).toEqual([]);
        expect(file.pages?.length).toBeGreaterThanOrEqual(2);
        expect(file.pages?.every((p) => p.published === null)).toBe(true);
        const named = new Set(file.media.map((m) => m.name));
        expect(named.has(head.picture ?? '')).toBe(true);
        expect(file.media.reduce((sum, m) => sum + Buffer.from(m.data, 'base64').length, 0)).toBeLessThanOrEqual(400 * 1024);
        const look = (v: unknown): void => {
          if (Array.isArray(v)) v.forEach(look);
          else if (v && typeof v === 'object') {
            const o = v as Record<string, unknown>;
            if (typeof o.src === 'string' && o.src.startsWith('/media/')) {
              expect(named.has(o.src.slice(7))).toBe(true);
              expect(String(o.alt ?? '').length).toBeGreaterThan(5);
            }
            Object.values(o).forEach(look);
          }
        };
        look(file.pages);
        look(file.types);
        const asked = [head.name, head.line, ...readyWordsIn({ name: head.name, line: head.line, pages: file.pages, forms: file.forms, types: file.types, settings: file.settings })];
        for (const language of LANGUAGES) expect({ language, missing: asked.filter((w) => !head.words[language]?.[w]) }).toEqual({ language, missing: [] });
      });
    }

    test('installed and on, its sites are offered, and each makes a new site in Romanian', async () => {
      for (const id of ids) {
        const store = await Store.open(':memory:');
        await fill(store, 'served', 'sample');
        await store.setSite({ ...(await store.site()), language: 'ro' });
        await store.installExtension(packed, 'a'.repeat(64));
        await store.enableExtension(folder, true);
        expect((await readyCards(store, 'ro')).map((c) => c.id)).toEqual(expect.arrayContaining(ids));
        const report = await applyReadySite(store, id, 'new');
        expect(report.left).toEqual([]);
        expect(report.notes).toEqual([]);
        expect((await store.pages()).length).toBe(report.pages);
        expect(await store.publishedSiteStyle()).toBeTruthy();
      }
    });
  });
}
