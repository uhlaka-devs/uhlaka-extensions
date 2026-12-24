/**
 * The Sameday extension (ADR 0079): the price at checkout, easybox lockers,
 * the AWB with its label and cash on delivery, and the parcel followed. What
 * all three couriers share is tested with Fan Courier; here, what Sameday's
 * API is asked and answers.
 */
import { describe, expect, test } from 'bun:test';
import { actions, costOf, form, lockersOf, pickupOf, servicesOf, whereOf } from '../index.ts';
import { courierHost, PDF } from '../../courier/test/host.ts';
import { account, cart, ours, sameday, sent } from './answers.ts';

describe('the Sameday extension', () => {
  test('reads what Sameday answers', () => {
    expect(pickupOf({ data: [{ id: 1, contactPersons: [{ id: 9 }] }] })).toEqual({ point: '1', person: '9' });
    expect(() => pickupOf({ data: [] })).toThrow('no pick-up point');
    expect(servicesOf({ data: [{ id: 3, name: '24H' }, { id: 4, name: 'Locker NextDay' }] })).toEqual({ home: '3', locker: '4' });
    expect(() => servicesOf({ data: [] })).toThrow('no 24H service');
    expect(costOf({ amount: 17.85 })).toBe(1785);
    expect(() => costOf({})).toThrow('did not give a price');
    expect(whereOf({ expeditionHistory: [{ statusLabel: 'AWB emis' }] })).toBe('waiting');
    expect(whereOf({ expeditionHistory: [{ statusLabel: 'AWB emis' }, { statusLabel: 'Preluat de curier' }] })).toBe('moving');
    expect(whereOf({ expeditionSummary: { delivered: true }, expeditionHistory: [] })).toBe('delivered');
    expect(whereOf({ expeditionHistory: [{ statusLabel: 'Nelivrat - destinatar absent' }] })).toBe('moving');
    expect(whereOf({ expeditionHistory: [{ statusLabel: 'Returnat la expeditor' }] })).toBe('returned');
    expect(lockersOf({ data: [{ lockerId: 1, name: 'Box', city: 'Bucureşti', address: 'Str. 1' }] }, 'Bucuresti')).toEqual([{ id: '1', name: 'Box', address: 'Str. 1, Bucureşti' }]);
    expect(form({ a: 1, b: { c: 'x y', d: '' }, e: null })).toEqual(['a=1', 'b%5Bc%5D=x%20y']);
  });

  test('at checkout: the fixed price and easyboxes in the buyer’s town; Sameday’s price when chosen', async () => {
    const { host } = courierHost(account, sameday());
    expect(await actions.quote(cart, host)).toEqual([
      { id: 'home', name: 'Sameday', price: 2000 },
      { id: 'locker', name: 'easybox', price: 1500, points: [{ id: '501', name: 'easybox Iulius', address: 'Str. Alexandru Vaida Voevod 53B, Cluj-Napoca' }] },
    ]);
    const priced = courierHost({ ...account, pricing: 'courier', lockers: false }, sameday());
    expect(await actions.quote(cart, priced.host)).toEqual([{ id: 'home', name: 'Sameday', price: 1785 }]);
    const asked = sent(priced.calls, '/api/awb/estimate-cost');
    expect(asked.get('service')).toBe('7');
    expect(asked.get('packageWeight')).toBe('0.8');
    expect(asked.get('awbRecipient[cityString]')).toBe('Cluj-Napoca');
    expect(priced.calls[0]!.headers).toMatchObject({ 'x-auth-username': 'shop', 'x-auth-password': 'pw' });
    expect(priced.calls[1]!.headers['x-auth-token']).toBe('tok-s');
  });

  test('the demo account is called on its own host', async () => {
    const { host, calls } = courierHost({ ...account, demo: true, pricing: 'courier', lockers: false }, sameday());
    await actions.quote(cart, host);
    expect(new Set(calls.map((c) => c.url.host))).toEqual(new Set(['sameday-api.demo.zitec.com']));
  });

  test('the AWB: from the account’s default pick-up point, with cash on delivery, to the door or an easybox', async () => {
    const cod = ours({ payment: 'cod' });
    const { host, calls, files, moved } = courierHost(account, sameday(), [cod]);
    expect(await actions.awb({ order: cod }, host)).toBe('AWB 1SDY24000123 made. Its label is on the order.');
    const made = sent(calls, '/api/awb');
    expect(made.get('pickupPoint')).toBe('12');
    expect(made.get('contactPerson')).toBe('3');
    expect(made.get('service')).toBe('7');
    expect(made.get('cashOnDelivery')).toBe('120');
    expect(made.get('awbRecipient[name]')).toBe('Ana Pop');
    expect(made.get('awbRecipient[phoneNumber]')).toBe('0722000000');
    expect(made.get('clientInternalReference')).toBe('order-7-o1');
    expect(made.get('lockerLastMile')).toBeNull();
    expect(files[0]).toMatchObject({ name: 'awb-1SDY24000123.pdf', data: PDF });
    expect(calls.some((c) => c.url.pathname === '/api/awb/download/1SDY24000123')).toBe(true);
    expect(moved).toEqual(['tracking o1 1SDY24000123']);

    const boxed = ours({ id: 'b', shipping: { id: 'sameday:locker:501', name: 'easybox: Iulius', price: 1500, pickup: 'x' } });
    const box = courierHost(account, sameday(), [boxed]);
    await actions.awb({ order: boxed }, box.host);
    const toBox = sent(box.calls, '/api/awb');
    expect(toBox.get('service')).toBe('15');
    expect(toBox.get('lockerLastMile')).toBe('501');
    expect(toBox.get('cashOnDelivery')).toBe('0');
  });

  test('an AWB whose answer was lost is taken over; a cancelled one is not; when Sameday cannot say, none is made', async () => {
    const order = ours();
    const found = '/api/client/awb/order-7-o1';
    const had = { [found]: { body: { awbNumber: '1SDY9' } } };
    const lost = courierHost(account, sameday(had), [order]);
    expect(await actions.awb({ order }, lost.host)).toBe('This order has AWB 1SDY9. Its label is on the order.');
    expect(lost.calls.some((c) => c.url.pathname === '/api/awb')).toBe(false);
    expect(lost.rows.shipments).toMatchObject([{ order: 'o1', awb: '1SDY9', state: 'made' }]);
    expect(lost.moved).toEqual(['tracking o1 1SDY9']);
    const cancelled = courierHost(account, sameday({ ...had, [`/api/client/awb/1SDY9/status`]: { body: { expeditionSummary: { canceled: true } } } }), [order]);
    expect(await actions.awb({ order }, cancelled.host)).toBe('AWB 1SDY24000123 made. Its label is on the order.');
    for (const answer of [{ status: 500, body: { message: 'down' } }, { body: {} }]) {
      const down = courierHost(account, sameday({ [found]: answer }), [order]);
      await expect(actions.awb({ order }, down.host)).rejects.toThrow('No AWB was made: Sameday could not say whether order 7 has one already.');
      expect(down.calls.some((c) => c.url.pathname === '/api/awb')).toBe(false);
    }
  });

  test('what Sameday refuses is said', async () => {
    const order = ours();
    const refused = courierHost(account, sameday({ '/api/authenticate': { status: 401, body: { message: 'Bad credentials' } } }), [order]);
    await expect(actions.awb({ order }, refused.host)).rejects.toThrow('Sameday answered 401: Bad credentials');
    const noAwb = courierHost(account, sameday({ '/api/awb': { status: 400, body: { message: 'Validation failed' } } }), [order]);
    await expect(actions.awb({ order }, noAwb.host)).rejects.toThrow('Sameday answered 400: Validation failed');
    expect(noAwb.rows.shipments).toEqual([]);
  });

  test('the parcel followed until it is delivered', async () => {
    const order = ours();
    let status: unknown = { expeditionHistory: [{ statusLabel: 'Preluat de curier' }] };
    const { host, moved } = courierHost(account, (url, init) => (url.pathname.endsWith('/status') ? { body: status } : sameday()(url, init)), [order]);
    await actions.awb({ order }, host);
    await actions.follow({ input: { order: 'o1' } }, host);
    status = { expeditionSummary: { delivered: true }, expeditionHistory: [] };
    await actions.follow({ input: { order: 'o1' } }, host);
    expect(moved).toEqual(['tracking o1 1SDY24000123', 'sent o1 1SDY24000123', 'completed o1']);
  });
});
