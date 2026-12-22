/**
 * SmartBill and FGO in `accounting-ro` (ADR 0081 d4): each app's API answered
 * here, as its documentation describes it; the first invoices must still be
 * tried on a real account.
 */
import { describe, expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { courierHost, PDF, type Reply } from '../../courier/test/host.ts';
import { actions } from '../index.ts';
import { codeOf, hashOf, limits, invoiceOf as fgoInvoice, stornoOf as fgoStorno } from '../fgo.ts';
import { paymentOf, invoiceOf as sbInvoice, stornoOf as sbStorno, taxName } from '../smartbill.ts';
import { account, anOrder } from './answers.ts';
import { invoiceOf as oblioInvoice } from '../oblio.ts';

const smartbillAccount = { ...account, app: 'smartbill', secret: 'tok3n' };
const fgoAccount = { ...account, app: 'fgo', email: '', secret: 'PRIVATEKEY', storno_series: 'STF' };

/** SmartBill's Cloud API, as it answers. */
const smartbillReplies =
  (over: Partial<Record<string, ReturnType<Reply>>> = {}): Reply =>
  (url) => {
    const path = url.pathname;
    if (over[path]) return over[path];
    if (path === '/SBORO/api/invoice') return { body: { errorText: '', message: '', number: '0042', series: 'UH', url: '' } };
    if (path === '/SBORO/api/invoice/reverse') return { body: { errorText: '', message: '', number: '0043', series: 'UH', url: '' } };
    if (path === '/SBORO/api/invoice/pdf') return { body: '', base64: PDF };
    return { status: 404, body: { errorText: 'Not found' } };
  };

/** FGO's API, as it answers. */
const fgoReplies =
  (over: Partial<Record<string, ReturnType<Reply>>> = {}): Reply =>
  (url) => {
    const path = url.pathname;
    if (over[path]) return over[path];
    if (path === '/v1/factura/emitere') return { body: { Success: true, Message: '', Factura: { Numar: '17', Serie: 'UH', Link: 'https://api.fgo.ro/v1/factura/print/abc' } } };
    if (path === '/v1/factura/stornare') return { body: { Success: true, Message: '', Factura: { Numar: '3', Serie: 'STF', Link: 'https://api.fgo.ro/v1/factura/print/def' } } };
    if (path.startsWith('/v1/factura/print/')) return { body: '', base64: PDF };
    return { status: 404, body: { Success: false, Message: 'Not found' } };
  };

describe('SmartBill', () => {
  test('the invoice asked of SmartBill: the buyer, each line with VAT included, the coupon, delivery as a service, how it was paid', () => {
    const body = sbInvoice(anOrder(), smartbillAccount as never);
    expect(body).toMatchObject({
      companyVatCode: 'RO37311090',
      seriesName: 'UH',
      isDraft: false,
      currency: 'RON',
      mentions: 'Comanda 7',
      client: { name: 'Ana Pop', isTaxPayer: false, address: 'Str. Mare 2', city: 'Cluj-Napoca', county: 'Cluj', country: 'Romania', email: 'ana@example.com', saveToDb: false },
      payment: { value: 137, type: 'Ordin plata', isCash: false },
    });
    expect(body.products).toEqual([
      { name: 'Mug', code: 'M1', isDiscount: false, measuringUnitName: 'buc', currency: 'RON', quantity: 2, price: 50, isTaxIncluded: true, taxName: 'Normala', taxPercentage: 21, isService: false, saveToDb: false },
      { name: 'Carte', isDiscount: false, measuringUnitName: 'buc', currency: 'RON', quantity: 1, price: 30, isTaxIncluded: true, taxName: 'Redusa', taxPercentage: 11, isService: false, saveToDb: false },
      { name: 'Cupon TOAMNA', isDiscount: true, numberOfItems: 2, measuringUnitName: 'buc', currency: 'RON', isTaxIncluded: true, taxName: 'Normala', taxPercentage: 21, discountType: 1, discountValue: -13 },
      { name: 'Curier', isDiscount: false, measuringUnitName: 'buc', currency: 'RON', quantity: 1, price: 20, isTaxIncluded: true, taxName: 'Normala', taxPercentage: 21, isService: true, saveToDb: false },
    ]);
    expect(body.useStock).toBeUndefined();
  });

  test('a company, stock kept by SmartBill, VAT not charged, nothing collected; the storno', () => {
    const company = anOrder({ buyer: { ...anOrder().buyer, company: { name: 'Ana SRL', taxCode: 'RO123', registration: 'J12/1/2020' } }, vat: false, totals: { subtotal: 13000, shipping: 0, total: 13000, vat: [] }, state: 'waiting' });
    const body = sbInvoice(company, { ...smartbillAccount, management: 'Depozit' } as never);
    expect(body.client).toMatchObject({ name: 'Ana SRL', vatCode: 'RO123', regCom: 'J12/1/2020', isTaxPayer: true });
    expect(body.useStock).toBe(true);
    expect(body.payment).toBeUndefined();
    const products = body.products as Record<string, unknown>[];
    expect(products).toHaveLength(2);
    expect(products[0]).toMatchObject({ warehouseName: 'Depozit', taxPercentage: 0 });
    expect(products[0]!.taxName).toBeUndefined();
    expect(sbInvoice(anOrder(), { ...smartbillAccount, collect: false } as never).payment).toBeUndefined();
    expect(sbStorno(smartbillAccount as never, { series: 'UH', number: '0042' })).toMatchObject({ companyVatCode: 'RO37311090', seriesName: 'UH', number: '0042' });
  });

  test('how it was paid, and the names of the rates', () => {
    expect(paymentOf(anOrder({ payment: 'stripe:card' }))?.type).toBe('Card');
    expect(paymentOf(anOrder({ payment: 'cod', state: 'sent' }))).toBeNull();
    expect(paymentOf(anOrder({ payment: 'cod', state: 'completed' }))?.type).toBe('Ramburs');
    expect(paymentOf(anOrder({ state: 'waiting' }))).toBeNull();
    expect([taxName(21), taxName(19), taxName(11), taxName(9), taxName(5), taxName(0)]).toEqual(['Normala', 'Normala', 'Redusa', 'Redusa', 'Super redusa', undefined]);
  });

  test('makes the invoice in SmartBill with the e-mail and token, then its PDF; the storno', async () => {
    const { host, calls } = courierHost(smartbillAccount, smartbillReplies());
    const made = await actions.make({ question: 'invoice.make', order: anOrder() }, host);
    expect(made).toEqual({ series: 'UH', number: '0042', link: '', pdf: PDF });
    expect(calls.map((c) => `${c.method} ${c.url.pathname}`)).toEqual(['POST /SBORO/api/invoice', 'GET /SBORO/api/invoice/pdf']);
    expect(calls[0]!.headers.authorization).toBe(`Basic ${btoa('shop@example.com:tok3n')}`);
    expect(Object.fromEntries(calls[1]!.url.searchParams)).toEqual({ cif: 'RO37311090', seriesname: 'UH', number: '0042' });
    expect(calls.every((c) => c.url.hostname === 'ws.smartbill.ro')).toBe(true);
    const storno = await actions.storno({ question: 'invoice.storno', order: anOrder(), invoice: { series: 'UH', number: '0042' } }, host);
    expect([storno.series, storno.number]).toEqual(['UH', '0043']);
  });

  test('says what SmartBill answered, and what is missing', async () => {
    const refused = courierHost(smartbillAccount, smartbillReplies({ '/SBORO/api/invoice': { status: 400, body: { errorText: 'Seria UH nu exista', message: '' } } }));
    await expect(actions.make({ question: 'invoice.make', order: anOrder() }, refused.host)).rejects.toThrow('SmartBill answered 400: Seria UH nu exista');
    const inBody = courierHost(smartbillAccount, smartbillReplies({ '/SBORO/api/invoice': { body: { errorText: 'Clientul nu are nume' } } }));
    await expect(actions.make({ question: 'invoice.make', order: anOrder() }, inBody.host)).rejects.toThrow('SmartBill answered 200: Clientul nu are nume');
    const page = courierHost(smartbillAccount, smartbillReplies({ '/SBORO/api/invoice': { status: 502, body: '<html>Bad gateway</html>' } }));
    await expect(actions.make({ question: 'invoice.make', order: anOrder() }, page.host)).rejects.toThrow('SmartBill answered 502');
    const noNumber = courierHost(smartbillAccount, smartbillReplies({ '/SBORO/api/invoice': { body: { errorText: '', message: 'ok' } } }));
    await expect(actions.make({ question: 'invoice.make', order: anOrder() }, noNumber.host)).rejects.toThrow("SmartBill did not answer the invoice's number");
    const noPdf = courierHost(smartbillAccount, smartbillReplies({ '/SBORO/api/invoice/pdf': { status: 500, body: 'error' } }));
    expect((await actions.make({ question: 'invoice.make', order: anOrder() }, noPdf.host)).pdf).toBe('');
    const linked = courierHost(smartbillAccount, smartbillReplies({ '/SBORO/api/invoice': { body: { errorText: '', number: '1', series: 'UH', documentViewUrl: 'https://cloud.smartbill.ro/x' } } }));
    expect((await actions.make({ question: 'invoice.make', order: anOrder() }, linked.host)).link).toBe('https://cloud.smartbill.ro/x');
    const half = courierHost({ ...smartbillAccount, email: '' }, smartbillReplies());
    await expect(actions.make({ question: 'invoice.make', order: anOrder() }, half.host)).rejects.toThrow('SmartBill: the e-mail of the SmartBill account is missing');
    expect(half.calls).toEqual([]);
  });
});

describe('FGO', () => {
  test('the hash FGO checks: SHA-1 of the code, the key and the client or number, in capitals', async () => {
    // FGO's own example: SHA-1(28645181234567890Ionescu Popescu).
    expect(await hashOf('2864518', '1234567890', 'Ionescu Popescu')).toBe(createHash('sha1').update('28645181234567890Ionescu Popescu').digest('hex').toUpperCase());
    expect(codeOf(' RO37311090 ')).toBe('37311090');
  });

  test('the invoice asked of FGO: a form with the buyer, each line priced whole with VAT, the coupon as a negative line, delivery', async () => {
    const form = await fgoInvoice(anOrder(), fgoAccount as never);
    expect(form).toMatchObject({
      CodUnic: '37311090',
      Hash: await hashOf('37311090', 'PRIVATEKEY', 'Ana Pop'),
      Serie: 'UH',
      Valuta: 'RON',
      TipFactura: 'Factura',
      Text: 'Comanda 7',
      IdExtern: 'o1',
      VerificareDuplicat: 'true',
      PlatformaUrl: 'https://uhlaka.org',
      'Client[Denumire]': 'Ana Pop',
      'Client[Tip]': 'PF',
      'Client[Judet]': 'Cluj',
      'Client[Localitate]': 'Cluj-Napoca',
      'Continut[0][Denumire]': 'Mug',
      'Continut[0][CodArticol]': 'M1',
      'Continut[0][NrProduse]': '2',
      'Continut[0][PretTotal]': '100.00',
      'Continut[0][CotaTVA]': '21',
      'Continut[1][Denumire]': 'Carte',
      'Continut[1][PretTotal]': '30.00',
      'Continut[1][CotaTVA]': '11',
      'Continut[2][Denumire]': 'Cupon TOAMNA',
      'Continut[2][NrProduse]': '-1',
      'Continut[2][PretTotal]': '-13.00',
      'Continut[3][Denumire]': 'Curier',
      'Continut[3][PretTotal]': '20.00',
      'Continut[3][CotaTVA]': '21',
    });
    expect(form['Continut[1][CodArticol]']).toBeUndefined();
    expect(form['Client[CodUnic]']).toBeUndefined();
    const company = await fgoInvoice(anOrder({ buyer: { ...anOrder().buyer, company: { name: 'Ana SRL', taxCode: 'RO123', registration: 'J12/1/2020' } }, vat: false, totals: { subtotal: 13000, shipping: 0, total: 13000, vat: [] } }), { ...fgoAccount, management: 'G1' } as never);
    expect(company).toMatchObject({ 'Client[Tip]': 'PJ', 'Client[CodUnic]': 'RO123', 'Client[NrRegCom]': 'J12/1/2020', 'Client[PlatitorTVA]': 'true', 'Continut[0][CodGestiune]': 'G1', 'Continut[0][CotaTVA]': '0', Hash: await hashOf('37311090', 'PRIVATEKEY', 'Ana SRL') });
    expect(await fgoStorno(fgoAccount as never, { series: 'UH', number: '17' })).toMatchObject({ CodUnic: '37311090', Hash: await hashOf('37311090', 'PRIVATEKEY', '17'), Serie: 'UH', Numar: '17', SerieStorno: 'STF' });
    expect((await fgoStorno({ ...fgoAccount, storno_series: '' } as never, { series: 'UH', number: '17' })).SerieStorno).toBeUndefined();
  });

  test('makes the invoice in FGO, then its PDF from the link; the storno', async () => {
    const { host, calls } = courierHost(fgoAccount, fgoReplies());
    const made = await actions.make({ question: 'invoice.make', order: anOrder() }, host);
    expect(made).toEqual({ series: 'UH', number: '17', link: 'https://api.fgo.ro/v1/factura/print/abc', pdf: PDF });
    expect(calls.map((c) => `${c.method} ${c.url.pathname}`)).toEqual(['POST /v1/factura/emitere', 'GET /v1/factura/print/abc']);
    expect(calls[0]!.headers['content-type']).toBe('application/x-www-form-urlencoded');
    expect(new URLSearchParams(calls[0]!.body).get('Client[Denumire]')).toBe('Ana Pop');
    const storno = await actions.storno({ question: 'invoice.storno', order: anOrder(), invoice: { series: 'UH', number: '17' } }, host);
    expect([storno.series, storno.number]).toEqual(['STF', '3']);
  });

  test('with its test environment ticked, the same calls go to api-testuat.fgo.ro', async () => {
    const { host, calls } = courierHost({ ...fgoAccount, test: true }, fgoReplies());
    await actions.make({ question: 'invoice.make', order: anOrder() }, host);
    expect(calls[0]!.url.href).toBe('https://api-testuat.fgo.ro/v1/factura/emitere');
    await actions.storno({ question: 'invoice.storno', order: anOrder(), invoice: { series: 'UH', number: '17' } }, host);
    expect(calls.at(-2)!.url.href).toBe('https://api-testuat.fgo.ro/v1/factura/stornare');
  });

  test("tells FGO the site's own address when it is set, else uhlaka.org", async () => {
    const own = courierHost({ ...fgoAccount, site: ' https://shop.example.ro/ ' }, fgoReplies());
    await actions.make({ question: 'invoice.make', order: anOrder() }, own.host);
    expect(new URLSearchParams(own.calls[0]!.body).get('PlatformaUrl')).toBe('https://shop.example.ro');
    await actions.storno({ question: 'invoice.storno', order: anOrder(), invoice: { series: 'UH', number: '17' } }, own.host);
    expect(new URLSearchParams(own.calls.at(-2)!.body).get('PlatformaUrl')).toBe('https://shop.example.ro');
    const plain = courierHost(fgoAccount, fgoReplies());
    await actions.make({ question: 'invoice.make', order: anOrder() }, plain.host);
    expect(new URLSearchParams(plain.calls[0]!.body).get('PlatformaUrl')).toBe('https://uhlaka.org');
  });

  test("an invoice's PDF that does not come in time is left out, and the invoice is kept", async () => {
    const { host } = courierHost(fgoAccount, fgoReplies());
    const fetch = host.fetch.bind(host);
    host.fetch = ((url: string, init?: never) => (url.includes('/print/') ? new Promise(() => {}) : fetch(url, init))) as typeof host.fetch;
    const before = limits.pdfSeconds;
    limits.pdfSeconds = 0.05;
    try {
      expect(await actions.make({ question: 'invoice.make', order: anOrder() }, host)).toMatchObject({ series: 'UH', number: '17', pdf: '' });
    } finally {
      limits.pdfSeconds = before;
    }
  });

  test('says what FGO answered, and what is missing; a link elsewhere is not fetched', async () => {
    const refused = courierHost(fgoAccount, fgoReplies({ '/v1/factura/emitere': { body: { Success: false, Message: 'Hash invalid' } } }));
    await expect(actions.make({ question: 'invoice.make', order: anOrder() }, refused.host)).rejects.toThrow('FGO answered 200: Hash invalid');
    const page = courierHost(fgoAccount, fgoReplies({ '/v1/factura/emitere': { status: 503, body: 'down' } }));
    await expect(actions.make({ question: 'invoice.make', order: anOrder() }, page.host)).rejects.toThrow('FGO answered 503: down');
    const noNumber = courierHost(fgoAccount, fgoReplies({ '/v1/factura/emitere': { body: { Success: true, Factura: {} } } }));
    await expect(actions.make({ question: 'invoice.make', order: anOrder() }, noNumber.host)).rejects.toThrow("FGO did not answer the invoice's number");
    for (const Link of ['https://evil.example/x.pdf', 'not a link', 'http://api.fgo.ro/x']) {
      const elsewhere = courierHost(fgoAccount, fgoReplies({ '/v1/factura/emitere': { body: { Success: true, Factura: { Numar: '1', Serie: 'UH', Link } } } }));
      expect((await actions.make({ question: 'invoice.make', order: anOrder() }, elsewhere.host)).pdf).toBe('');
      expect(elsewhere.calls).toHaveLength(1);
    }
    const noPdf = courierHost(fgoAccount, fgoReplies({ '/v1/factura/print/abc': { body: '<html>' } }));
    expect((await actions.make({ question: 'invoice.make', order: anOrder() }, noPdf.host)).pdf).toBe('');
    const half = courierHost({ ...fgoAccount, secret: '' }, fgoReplies());
    await expect(actions.make({ question: 'invoice.make', order: anOrder() }, half.host)).rejects.toThrow("FGO: the API's private key is missing");
    expect(half.calls).toEqual([]);
  });
});

describe('a deposit and its rest (ADR 0154 d10)', () => {
  // The rest of a stay: the room, the coupon on it, the deposit paid with order 6 taken off at its rate; nothing sent.
  const rest = anOrder({
    lines: [
      { name: 'Camera', sku: '', price: 30000, quantity: 2, rate: 11, product: 'rooms/sea' },
      { name: 'Scădere avans plătit cu comanda 6', sku: '', price: 16200, quantity: -1, rate: 11, product: '' },
    ],
    shipping: { id: '', name: '', price: 0, pickup: '' },
    totals: { subtotal: 43800, coupon: 'TEN', discount: 6000, shipping: 0, total: 37800, vat: [[11, 3746]] },
  });

  test('SmartBill and Oblio: the coupon on what is bought, the deposit after it, a service out of the stock', () => {
    const sb = sbInvoice(rest, { ...smartbillAccount, management: 'Depozit' } as never).products as Record<string, unknown>[];
    expect(sb.map((p) => [p.name, p.quantity ?? null, p.numberOfItems ?? null])).toEqual([
      ['Camera', 2, null],
      ['Cupon TEN', null, 1],
      ['Scădere avans plătit cu comanda 6', -1, null],
    ]);
    expect(sb[2]).toMatchObject({ price: 162, isService: true });
    expect(sb[2]!.warehouseName).toBeUndefined();
    expect(sb[0]).toMatchObject({ warehouseName: 'Depozit', isService: false });
    const ob = oblioInvoice(rest, { ...account, management: 'Depozit' } as never).products as Record<string, unknown>[];
    expect(ob.map((p) => p.name)).toEqual(['Camera', 'Cupon TEN', 'Scădere avans plătit cu comanda 6']);
    expect(ob[2]).toMatchObject({ quantity: -1, price: 162, productType: 'Serviciu' });
    expect(ob[2]!.management).toBeUndefined();
  });
});
