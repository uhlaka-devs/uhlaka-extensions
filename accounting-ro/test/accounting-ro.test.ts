/**
 * Romanian accounting software integration (ADR 0081 d4): the shop's invoices made by the
 * owner's Oblio account. Oblio's API is answered here, as its documentation
 * describes it; the first invoices must still be tried on a real account.
 */
import { describe, expect, test } from 'bun:test';
import { courierHost, PDF } from '../../courier/test/host.ts';
import { actions } from '../index.ts';
import { collectOf, deliveryRate, invoiceOf, partStornoOf, stornoOf } from '../oblio.ts';
import { account, anOrder, oblioReplies } from './answers.ts';

describe('the Romanian accounting software integration extension', () => {
  test('the invoice asked of Oblio: the buyer, each line with its VAT, the coupon, delivery, how it was paid', () => {
    const body = invoiceOf(anOrder(), account as never);
    expect(body).toMatchObject({
      cif: 'RO37311090',
      seriesName: 'UH',
      currency: 'RON',
      language: 'RO',
      mentions: 'Comanda 7',
      orderNumber: '7',
      idempotencyKey: 'uhlaka-o1-invoice',
      client: { name: 'Ana Pop', address: 'Str. Mare 2', state: 'Cluj', city: 'Cluj-Napoca', country: 'Romania', email: 'ana@example.com', phone: '0722000000' },
      collect: { type: 'Ordin de plata', documentNumber: 'Comanda 7' },
    });
    // A person: no tax code.
    expect((body.client as Record<string, unknown>).cif).toBeUndefined();
    expect(body.products).toEqual([
      { name: 'Mug', code: 'M1', price: 50, measuringUnit: 'buc', quantity: 2, vatPercentage: 21, vatIncluded: 1, save: 0 },
      { name: 'Carte', price: 30, measuringUnit: 'buc', quantity: 1, vatPercentage: 11, vatIncluded: 1, save: 0 },
      { name: 'Cupon TOAMNA', discount: 13, discountType: 'valoric', discountAllAbove: 1 },
      { name: 'Curier', price: 20, measuringUnit: 'buc', quantity: 1, vatPercentage: 21, vatIncluded: 1, save: 0 },
    ]);
    expect(body.useStock).toBeUndefined();
  });

  test('a company, stock kept by the app, VAT not charged, nothing collected', () => {
    const company = anOrder({ buyer: { ...anOrder().buyer, company: { name: 'Ana SRL', taxCode: 'RO123', registration: 'J12/1/2020' } }, vat: false, totals: { subtotal: 13000, shipping: 0, total: 13000, vat: [] }, state: 'waiting' });
    const body = invoiceOf(company, { ...account, management: 'Depozit' } as never);
    expect(body.client).toMatchObject({ name: 'Ana SRL', cif: 'RO123', rc: 'J12/1/2020', contact: 'Ana Pop' });
    expect(body.useStock).toBe(1);
    expect(body.collect).toBeUndefined();
    const products = body.products as Record<string, unknown>[];
    expect(products).toHaveLength(2);
    expect(products[0]).toMatchObject({ management: 'Depozit', productType: 'Marfa', vatIncluded: 1 });
    expect(products[0]!.vatPercentage).toBeUndefined();
    // The owner asked not to mark them collected.
    expect(invoiceOf(anOrder(), { ...account, collect: false } as never).collect).toBeUndefined();
  });

  test('how it was paid, as Oblio names it, and the rate of delivery', () => {
    expect(collectOf(anOrder({ payment: 'stripe:card' }))?.type).toBe('Card');
    expect(collectOf(anOrder({ payment: 'cod', state: 'sent' }))).toBeNull();
    expect(collectOf(anOrder({ payment: 'cod', state: 'completed' }))?.type).toBe('Ramburs');
    expect(collectOf(anOrder({ state: 'waiting' }))).toBeNull();
    expect(deliveryRate(anOrder())).toBe(21);
    expect(deliveryRate(anOrder({ vat: false }))).toBe(0);
  });

  test('the storno names the invoice it cancels, in the storno series', () => {
    expect(stornoOf(anOrder(), { ...account, storno_series: 'ST' } as never, { series: 'UH', number: '0053' })).toEqual({
      cif: 'RO37311090',
      seriesName: 'ST',
      referenceDocument: { type: 'Factura', refund: 1, seriesName: 'UH', number: '0053' },
      mentions: 'Storno, comanda 7',
      idempotencyKey: 'uhlaka-o1-storno',
    });
    expect(stornoOf(anOrder(), account as never, { series: 'UH', number: '1' }).seriesName).toBe('UH');
  });

  test('makes the invoice in Oblio: a token, the invoice, its PDF from the link', async () => {
    const { host, calls } = courierHost(account, oblioReplies());
    const made = await actions.make({ question: 'invoice.make', order: anOrder() }, host);
    expect(made).toEqual({ series: 'UH', number: '0053', link: 'https://www.oblio.eu/utils/show_file/?ic=1&id=2&it=3', pdf: PDF });
    expect(calls.map((c) => `${c.method} ${c.url.pathname}`)).toEqual(['POST /api/authorize/token', 'POST /api/docs/invoice', 'GET /utils/show_file/']);
    expect(new URLSearchParams(calls[0]!.body).get('client_id')).toBe('shop@example.com');
    expect(new URLSearchParams(calls[0]!.body).get('client_secret')).toBe('s3cret');
    expect(calls[1]!.headers.authorization).toBe('Bearer tok-1');
    expect(calls.every((c) => c.url.hostname === 'www.oblio.eu')).toBe(true);
    // The storno, in the same run: the token asked once.
    const storno = await actions.storno({ question: 'invoice.storno', order: anOrder(), invoice: { series: 'UH', number: '0053' } }, host);
    expect([storno.series, storno.number]).toEqual(['ST', '0002']);
    expect(calls.filter((c) => c.url.pathname === '/api/authorize/token')).toHaveLength(1);
  });

  test('says what Oblio answered, and what is missing from the settings', async () => {
    const refused = courierHost(account, oblioReplies({ '/api/docs/invoice': { status: 400, body: { status: 400, statusMessage: 'Seria UH nu exista' } } }));
    await expect(actions.make({ question: 'invoice.make', order: anOrder() }, refused.host)).rejects.toThrow('Oblio answered 400: Seria UH nu exista');
    const badKey = courierHost(account, oblioReplies({ '/api/authorize/token': { status: 401, body: { statusMessage: 'Invalid client' } } }));
    await expect(actions.make({ question: 'invoice.make', order: anOrder() }, badKey.host)).rejects.toThrow('Oblio answered 401: Invalid client');
    const noNumber = courierHost(account, oblioReplies({ '/api/docs/invoice': { body: { status: 200, data: {} } } }));
    await expect(actions.make({ question: 'invoice.make', order: anOrder() }, noNumber.host)).rejects.toThrow("did not answer the invoice's number");
    // A link that gives no PDF: the invoice, without it.
    const noPdf = courierHost(account, oblioReplies({ '/utils/show_file/': { body: '<html>' } }));
    expect((await actions.make({ question: 'invoice.make', order: anOrder() }, noPdf.host)).pdf).toBe('');
    const half = courierHost({ ...account, secret: '' }, oblioReplies());
    await expect(actions.make({ question: 'invoice.make', order: anOrder() }, half.host)).rejects.toThrow('Oblio: the API secret is missing');
    expect(half.calls).toEqual([]);
    await expect(actions.storno({ question: 'invoice.storno', order: anOrder() }, courierHost(account, oblioReplies()).host)).rejects.toThrow('the invoice to cancel was not given');
  });

  test('a part given back is refused by SmartBill and FGO, and neither is asked to cancel the invoice', async () => {
    for (const [app, title] of [['smartbill', 'SmartBill'], ['fgo', 'FGO']] as const) {
      const shop = courierHost({ ...account, app }, oblioReplies());
      const part = { ...anOrder(), refund: { id: '2', total: 1500 } };
      await expect(actions.storno({ question: 'invoice.storno', order: part, invoice: { series: 'UH', number: '0053' } }, shop.host)).rejects.toThrow(
        `${title}: a credit note for part of an order is not made by this extension yet, and the invoice was not cancelled. Make the credit note for this part in ${title} yourself, for invoice UH0053.`,
      );
      expect(shop.calls).toEqual([]);
    }
  });

  test('Oblio: the storno of a part lists only that part, in minus, with its share of the coupon in plus', async () => {
    const part = anOrder({
      lines: [
        { name: 'Mug', sku: 'M1', price: 5000, quantity: 1, rate: 21, product: 'p1' },
        { name: 'Carte', sku: '', price: 3000, quantity: 1, rate: 11, product: 'p2' },
      ],
      shipping: { id: 'm1', name: 'Curier', price: 2000, pickup: '', rate: 21 },
      totals: { subtotal: 8000, coupon: 'TOAMNA', discount: 800, shipping: 2000, total: 9200, vat: [[11, 267], [21, 1215]] },
      refund: { id: '2', total: 9200, restock: true },
    });
    const body = partStornoOf(part, { ...account, storno_series: 'ST', management: 'Depozit' } as never, { series: 'UH', number: '0053' }, part.refund!);
    expect(body.referenceDocument).toEqual({ type: 'Factura', refund: 0, seriesName: 'UH', number: '0053' });
    expect(body.seriesName).toBe('ST');
    expect(body.idempotencyKey).toBe('uhlaka-o1-refund-2');
    expect(body.useStock).toBe(1);
    expect(body.collect).toBeUndefined();
    const products = body.products as { name: string; price: number; quantity: number; vatPercentage: number; management?: string }[];
    expect(products.map((p) => [p.name, p.price, p.quantity, p.vatPercentage, p.management])).toEqual([
      ['Mug', 50, -1, 21, 'Depozit'],
      ['Carte', 30, -1, 11, 'Depozit'],
      ['Cupon TOAMNA', 5, 1, 21, undefined],
      ['Cupon TOAMNA', 3, 1, 11, undefined],
      ['Curier', 20, -1, 21, undefined],
    ]);
    // The total is minus what was given back.
    expect(Math.round(products.reduce((n, p) => n + p.price * p.quantity, 0) * 100)).toBe(-9200);
    // Not back in stock: the document moves no stock.
    const kept = partStornoOf({ ...part, vat: false }, { ...account, management: 'Depozit' } as never, { series: 'UH', number: '0053' }, { id: '3', total: 9200 });
    expect(kept.useStock).toBeUndefined();
    expect((kept.products as { management?: string; vatPercentage?: number }[]).every((p) => !p.management && p.vatPercentage === undefined)).toBe(true);
    // Asked through the action, Oblio makes it.
    const shop = courierHost(account, oblioReplies());
    const made = await actions.storno({ question: 'invoice.storno', order: part, invoice: { series: 'UH', number: '0053' } }, shop.host);
    expect([made.series, made.number]).toEqual(['ST', '0002']);
  });
});
