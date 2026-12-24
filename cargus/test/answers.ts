/** What Cargus answers in the tests, and the settings and cart they use. */
import { anOrder, PDF, type Reply } from '../../courier/test/host.ts';

export const account = { api_key: 'sub-key', username: 'shop', password: 'pw', location: '', pricing: 'fixed', home_price: 20, locker_price: 15, free_from: null, default_weight: 1, lockers: true, auto_awb: false };
export const place = { street: 'Str. Mare 2', town: 'Cluj-Napoca', county: 'Cluj', postcode: '400000' };
export const cart = { subtotal: 10000, weight: 800, lines: [{ quantity: 2, weight: 400 }], address: place };

export const cargus =
  (over: Partial<Record<string, ReturnType<Reply>>> = {}): Reply =>
  (url) => {
    const path = url.pathname.replace(/^\/api/, '');
    if (over[path]) return over[path];
    if (path === '/LoginUser') return { body: 'tok-c' };
    if (path === '/PickupLocations') return { body: [{ LocationId: 201234, Name: 'Depozit' }] };
    if (path === '/PudoPoints') return { body: [{ Id: 9001, Name: 'Ship & Go Kaufland', City: 'Cluj-Napoca', Address: 'Str. Fabricii 1' }, { Id: 9002, Name: 'Other', City: 'Dej', Address: 'x' }] };
    if (path === '/ShippingCalculation') return { body: { Subtotal: 15, Tax: 3.15, GrandTotal: 18.15 } };
    if (path === '/Awbs/GetByDate') return { body: [] };
    if (path === '/Awbs') return { body: 1012345678 };
    if (path === '/AwbDocuments') return { body: PDF };
    if (path === '/AwbTrace') return { body: [{ Code: '1012345678', Event: [] }] };
    return { status: 404, body: { message: 'no such page' } };
  };

export const ours = (over = {}) => anOrder({ shipping: { id: 'cargus:home', name: 'Cargus', price: 2000, pickup: '' }, ...over });
export const sentTo = (calls: { url: URL; body: string }[], path: string) => JSON.parse(calls.find((c) => c.url.pathname === `/api${path}`)!.body);
