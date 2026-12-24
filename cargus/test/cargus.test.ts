/**
 * The Cargus extension (ADR 0079): the price at checkout, Ship & Go
 * lockers, the AWB with its label and cash on delivery, and the parcel
 * followed. What all three couriers share is tested with Fan Courier; here,
 * what Cargus's API is asked and answers.
 */
import { describe, expect, test } from 'bun:test';
import { actions, labelOf, lockersOf, SHIP_AND_GO, STANDARD, totalOf, whereOf } from '../index.ts';
import { courierHost, PDF } from '../../courier/test/host.ts';
import { account, cargus, cart, ours, sentTo } from './answers.ts';

describe('the Cargus extension', () => {
  test('reads what Cargus answers', () => {
    expect(totalOf({ GrandTotal: 18.15 })).toBe(1815);
    expect(() => totalOf({})).toThrow('did not give a price');
    expect(whereOf([{ Event: [] }])).toBe('waiting');
    expect(whereOf([{ Event: [{ Description: 'Preluat de curier' }] }])).toBe('moving');
    expect(whereOf([{ Event: [{ Description: 'Preluat' }, { Description: 'Livrat' }] }])).toBe('delivered');
    expect(whereOf([{ Event: [{ Description: 'Nelivrat - adresa gresita' }] }])).toBe('moving');
    expect(whereOf([{ Event: [{ Description: 'Retur la expeditor' }] }])).toBe('returned');
    expect(lockersOf([{ Id: 1, Name: 'Box', City: 'Iaşi', StreetName: 'Str. Lungă', StreetNo: '3' }], 'iasi')).toEqual([{ id: '1', name: 'Box', address: 'Str. Lungă 3, Iaşi' }]);
    expect(labelOf(PDF)).toBe(PDF);
    expect(() => labelOf('error')).toThrow('did not give the label');
  });

  test('at checkout: the fixed price and Ship & Go points in the buyer’s town; Cargus’s price when chosen', async () => {
    const { host, calls } = courierHost(account, cargus());
    expect(await actions.quote(cart, host)).toEqual([
      { id: 'home', name: 'Cargus', price: 2000 },
      { id: 'locker', name: 'Ship & Go', price: 1500, points: [{ id: '9001', name: 'Ship & Go Kaufland', address: 'Str. Fabricii 1, Cluj-Napoca' }] },
    ]);
    expect(JSON.parse(calls[0]!.body)).toEqual({ UserName: 'shop', Password: 'pw' });
    expect(calls[1]!.headers).toMatchObject({ 'ocp-apim-subscription-key': 'sub-key', authorization: 'Bearer tok-c' });
    const priced = courierHost({ ...account, pricing: 'courier', lockers: false }, cargus());
    expect(await actions.quote(cart, priced.host)).toEqual([{ id: 'home', name: 'Cargus', price: 1815 }]);
    expect(sentTo(priced.calls, '/ShippingCalculation')).toMatchObject({ Sender: { LocationId: 201234 }, Recipient: { LocalityName: 'Cluj-Napoca', CountyName: 'Cluj' }, TotalWeight: 1, ServiceId: STANDARD });
  });

  test('the AWB: with cash on delivery, from the chosen pick-up point, to the door or a Ship & Go point; the label as Cargus gives it', async () => {
    const cod = ours({ payment: 'cod' });
    const { host, calls, files, moved } = courierHost({ ...account, location: '777' }, cargus(), [cod]);
    expect(await actions.awb({ order: cod }, host)).toBe('AWB 1012345678 made. Its label is on the order.');
    const made = sentTo(calls, '/Awbs');
    expect(made).toMatchObject({ Sender: { LocationId: 777 }, ServiceId: STANDARD, CashRepayment: 120, TotalWeight: 1, PackageContent: '2 × Mug', CustomString: 'order-7-o1' });
    expect(made.Recipient).toMatchObject({ Name: 'Ana Pop', LocalityName: 'Cluj-Napoca', AddressText: 'Str. Mare 2', PhoneNumber: '0722000000' });
    expect(made).not.toHaveProperty('DeliveryPudoPoint');
    expect(calls.some((c) => c.url.pathname === '/api/PickupLocations')).toBe(false);
    const label = calls.find((c) => c.url.pathname === '/api/AwbDocuments')!;
    expect(label.url.searchParams.get('barCodes')).toBe('["1012345678"]');
    expect(files[0]).toMatchObject({ name: 'awb-1012345678.pdf', data: PDF });
    expect(moved).toEqual(['tracking o1 1012345678']);

    const boxed = ours({ id: 'b', shipping: { id: 'cargus:locker:9001', name: 'Ship & Go: Kaufland', price: 1500, pickup: 'x' } });
    const box = courierHost(account, cargus(), [boxed]);
    await actions.awb({ order: boxed }, box.host);
    expect(sentTo(box.calls, '/Awbs')).toMatchObject({ ServiceId: SHIP_AND_GO, DeliveryPudoPoint: 9001, CashRepayment: 0, Sender: { LocationId: 201234 } });
  });

  test('an AWB whose answer was lost is found in Cargus’s list and taken over; a cancelled one is not; when Cargus cannot say, none is made', async () => {
    const order = ours();
    const other = (n: number) => ({ BarCode: String(1000 + n), CustomString: `order-${n}-x`, Status: 'Tiparit' });
    // Fewer in a page than asked for, and the order's on the second.
    const pages = [[other(1), other(2)], [other(3), { BarCode: 1099, CustomString: 'order-7-o1', Status: 'Tiparit' }]];
    const listed = (list: unknown[][]) =>
      courierHost(account, (url, init) => (url.pathname === '/api/Awbs/GetByDate' ? { body: list[Number(url.searchParams.get('pageNumber')) - 1] ?? [] } : cargus()(url, init)), [order]);
    const lost = listed(pages);
    expect(await actions.awb({ order }, lost.host)).toBe('This order has AWB 1099. Its label is on the order.');
    expect(lost.calls.some((c) => c.url.pathname === '/api/Awbs')).toBe(false);
    const asked = lost.calls.find((c) => c.url.pathname === '/api/Awbs/GetByDate')!.url.searchParams;
    expect(asked.get('FromDate')).toMatch(/^\d\d-\d\d-20\d\d$/);
    expect(asked.get('ToDate')).not.toBe(asked.get('FromDate'));
    const cancelled = listed([[{ BarCode: '1099', CustomString: 'order-7-o1', Status: 'Anulat' }]]);
    expect(await actions.awb({ order }, cancelled.host)).toBe('AWB 1012345678 made. Its label is on the order.');
    for (const answer of [{ status: 500, body: 'down' }, { body: { Error: 'x' } }]) {
      const down = courierHost(account, cargus({ '/Awbs/GetByDate': answer }), [order]);
      await expect(actions.awb({ order }, down.host)).rejects.toThrow('No AWB was made: Cargus could not say whether order 7 has one already.');
      expect(down.calls.some((c) => c.url.pathname === '/api/Awbs')).toBe(false);
    }
  });

  test('what Cargus refuses is said', async () => {
    const order = ours();
    const refused = courierHost(account, cargus({ '/LoginUser': { status: 401, body: { message: 'Access denied due to invalid subscription key.' } } }), [order]);
    await expect(actions.awb({ order }, refused.host)).rejects.toThrow('Cargus answered 401: Access denied due to invalid subscription key.');
    const odd = courierHost(account, cargus({ '/Awbs': { body: { Error: 'Localitate invalida' } } }), [order]);
    await expect(actions.awb({ order }, odd.host)).rejects.toThrow('Cargus did not make the AWB: {"Error":"Localitate invalida"}');
    expect(odd.rows.shipments).toEqual([]);
    const missing = courierHost({ ...account, api_key: '' }, cargus(), [order]);
    await expect(actions.awb({ order }, missing.host)).rejects.toThrow('Cargus: the API key is missing.');
  });

  test('the parcel followed until it is delivered', async () => {
    const order = ours();
    let trace: unknown = [{ Event: [{ Description: 'Preluat de curier' }] }];
    const { host, moved } = courierHost(account, (url, init) => (url.pathname === '/api/AwbTrace' ? { body: trace } : cargus()(url, init)), [order]);
    await actions.awb({ order }, host);
    await actions.follow({ input: { order: 'o1' } }, host);
    trace = [{ Event: [{ Description: 'Preluat de curier' }, { Description: 'Livrat' }] }];
    await actions.follow({ input: { order: 'o1' } }, host);
    expect(moved).toEqual(['tracking o1 1012345678', 'sent o1 1012345678', 'completed o1']);
  });
});
