/** What Fan Courier answers in the tests, and the settings and cart they use. */
import { PDF, type Reply } from '../../courier/test/host.ts';

export const account = { username: 'shop', password: 'pw', client_id: '7032158', pricing: 'fixed', home_price: 20, locker_price: 15, free_from: null, default_weight: 1, lockers: true, auto_awb: false };
export const place = { street: 'Str. Mare 2', town: 'Cluj-Napoca', county: 'Cluj', postcode: '400000' };
export const cart = { subtotal: 10000, weight: 800, lines: [{ quantity: 2, weight: 400 }], address: place };

/** Fan Courier, as its API answers. */
export const fan =
  (over: Partial<Record<string, ReturnType<Reply>>> = {}): Reply =>
  (url) => {
    const path = url.pathname;
    if (over[path]) return over[path];
    if (path === '/login') return { body: { status: 'success', data: { token: 'tok-1' } } };
    if (path === '/reports/awb/internal-tariff') return { body: { status: 'success', data: { total: 18.5, vat: 3.89 } } };
    if (path === '/reports/pickup-points')
      return {
        body: {
          data: [
            { id: 'FB001', name: 'FANbox Mall', address: { locality: 'Cluj Napoca', street: 'Str. Avram Iancu', streetNo: '1' } },
            { id: 'FB002', name: 'FANbox Gara', address: { locality: 'Turda', street: 'Str. Garii' } },
            { id: 'bad id!', name: 'x', address: { locality: 'Cluj-Napoca', street: 'y' } },
          ],
        },
      };
    if (path === '/intern-awb') return { body: { response: [{ awbNumber: 2345678901, errors: null }] } };
    if (path === '/reports/awb') return { body: { status: 'success', perPage: 100, currentPage: 1, total: 0, data: [] } };
    if (path === '/awb/label') return { body: '', base64: PDF };
    if (path === '/reports/awb/tracking') return { body: { data: [{ events: [] }] } };
    return { status: 404, body: { message: 'no such page' } };
  };
