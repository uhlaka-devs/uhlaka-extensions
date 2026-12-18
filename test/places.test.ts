/**
 * Each extension puts each of its screens in a place the admin already has
 * (ADR 0089 d2), read as the program reads its manifest. Moved here from the
 * program's tests with the extensions (ADR 0096 d1).
 */
import { expect, test } from 'bun:test';
import { EXTENSION_FORMAT, parseExtension } from '../uhlaka/src/core/index.ts';
import type { ViewPlace } from '../uhlaka/src/view/index.ts';

const CODE = 'export const actions = {};';
const places: Record<string, Record<string, ViewPlace>> = {
  stripe: { 'stripe.settings': 'settings.payments', 'stripe.payments': 'orders' },
  netopia: { 'netopia.settings': 'settings.payments', 'netopia.payments': 'orders' },
  fancourier: { 'fancourier.settings': 'settings.delivery', 'fancourier.shipments': 'orders' },
  sameday: { 'sameday.settings': 'settings.delivery', 'sameday.shipments': 'orders' },
  cargus: { 'cargus.settings': 'settings.delivery', 'cargus.shipments': 'orders' },
  'accounting-ro': { 'accounting-ro.settings': 'settings.invoices' },
  ai: { 'ai.providers': 'settings', 'ai.conversations': 'settings', 'ai.usage': 'stats' },
  newsletter: { 'newsletter.subscribers': 'people', 'newsletter.settings': 'settings', 'newsletter.report': 'stats' },
};

test.each(Object.keys(places))('%s puts each screen where it belongs', async (name) => {
  const { pkg, problems } = parseExtension({ format: EXTENSION_FORMAT, manifest: await Bun.file(`${import.meta.dir}/../${name}/manifest.json`).json(), code: CODE });
  expect(problems).toEqual([]);
  expect(Object.fromEntries(pkg!.manifest.views.map((v) => [v.id, v.place]))).toEqual(places[name]!);
});
