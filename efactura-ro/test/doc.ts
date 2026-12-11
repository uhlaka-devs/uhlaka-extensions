/** Invoices as `invoice.made` carries them, for the tests: two mugs at 21%, a book at 11%, delivery, a coupon. */
import type { InvoiceDoc } from '../ubl.ts';

export const SELLER: InvoiceDoc['seller'] = {
  name: 'Atelier Ceramica SRL',
  street: 'Str. Lungă 12',
  town: 'Brașov',
  region: 'Brașov',
  postcode: '500000',
  country: 'RO',
  vatId: 'RO12345678',
  registration: 'J08/123/2020',
  email: 'facturi@atelier.ro',
  phone: '0268 000 000',
  iban: 'RO49AAAA1B31007593840000',
  bank: 'Banca',
  footer: '',
};

export function aDoc(over: Partial<InvoiceDoc> = {}): InvoiceDoc {
  return {
    kind: 'invoice',
    number: 'UH-0001',
    series: 'UH',
    seq: 1,
    issued: '2026-12-11',
    due: '2026-12-11',
    order: { id: 'o1', number: 1042 },
    language: 'ro',
    currency: 'RON',
    seller: SELLER,
    buyer: { name: 'Ana Pop', email: 'ana@example.com', phone: '0722 000 000', street: 'Str. Mare 2', town: 'Cluj-Napoca', county: 'Cluj', postcode: '400000', country: 'RO', company: null },
    lines: [
      { name: 'Mug, blue glaze', sku: 'M1', quantity: 2, price: 5000, rate: 21, net: 8264, unit: 'H87' },
      { name: 'Book', sku: '', quantity: 1, price: 3000, rate: 11, net: 2703, unit: 'H87' },
      { name: 'Courier', sku: '', quantity: 1, price: 2000, rate: 21, net: 1653, unit: 'C62' },
    ],
    discount: { code: 'WINTER', byRate: [{ rate: 21, gross: 769, net: 636 }, { rate: 11, gross: 231, net: 208 }] },
    vat: [
      { rate: 21, category: 'S', taxable: 9281, amount: 1949 },
      { rate: 11, category: 'S', taxable: 2495, amount: 274 },
    ],
    totals: { net: 12620, discount: 844, taxable: 11776, vat: 2223, total: 13999, paid: 13999, due: 0 },
    charged: true,
    payment: { id: 'transfer', name: 'Bank transfer' },
    footer: 'Factura circulă fără semnătură.',
    ...over,
  };
}
