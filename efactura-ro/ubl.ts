/**
 * An invoice the site made (ADR 0122), written for Romania's e-Factura: UBL
 * 2.1 under CIUS-RO 1.0.1, Romania's rules on top of EN 16931. Written from
 * the invoice's data as `invoice.made` carries it, not by editing the
 * program's own XML, so that what ANAF asks never depends on how the program
 * writes its file:
 *
 * - `CustomizationID` of CIUS-RO, no Peppol `ProfileID` and no electronic
 *   address (ANAF knows the parties by their tax codes);
 * - a Romanian address names its county by ISO 3166-2 (`RO-CJ`), and one in
 *   Bucharest its sector as the town (`SECTOR3`);
 * - a person in Romania is named by a CNP of thirteen zeros, as ANAF allows
 *   when the shop does not ask for one; a company by its tax code;
 * - the seller by its VAT number when it charges VAT, and by its tax code
 *   (CIF) always.
 */

/** An invoice as `invoice.made` and `invoice.cancelled` carry it (the program's `InvoiceDoc`). Money in the smallest unit. */
export interface InvoiceDoc {
  kind: 'invoice' | 'credit';
  number: string;
  series: string;
  seq: number;
  issued: string;
  due: string;
  of?: { number: string; issued: string };
  order: { id: string; number: number };
  language: string;
  currency: string;
  seller: { name: string; street: string; town: string; region: string; postcode: string; country: string; vatId: string; registration: string; email: string; phone: string; iban: string; bank: string; footer: string };
  buyer: { name: string; email: string; phone: string; street: string; town: string; county: string; postcode: string; country: string; company: { name: string; taxCode: string; registration: string } | null };
  lines: { name: string; sku: string; quantity: number; price: number; rate: number; net: number; unit: string }[];
  discount: { code: string; byRate: { rate: number; gross: number; net: number }[] } | null;
  vat: { rate: number; category: 'S' | 'Z' | 'O'; taxable: number; amount: number }[];
  totals: { net: number; discount: number; taxable: number; vat: number; total: number; paid: number; due: number };
  charged: boolean;
  payment: { id: string; name: string };
  footer: string;
}

export const CIUS_RO = 'urn:cen.eu:en16931:2017#compliant#urn:efactura.mfinante.ro:CIUS-RO:1.0.1';
/** What ANAF takes for a person whose CNP the shop did not ask. */
export const NO_CNP = '0000000000000';

/** The counties of Romania by ISO 3166-2 (without `RO-`), by their names written without diacritics, lower case. */
const COUNTIES: Record<string, string> = {
  alba: 'AB', arad: 'AR', arges: 'AG', bacau: 'BC', bihor: 'BH', 'bistrita-nasaud': 'BN', botosani: 'BT', braila: 'BR', brasov: 'BV', bucuresti: 'B',
  buzau: 'BZ', 'caras-severin': 'CS', calarasi: 'CL', cluj: 'CJ', constanta: 'CT', covasna: 'CV', dambovita: 'DB', dolj: 'DJ', galati: 'GL', giurgiu: 'GR',
  gorj: 'GJ', harghita: 'HR', hunedoara: 'HD', ialomita: 'IL', iasi: 'IS', ilfov: 'IF', maramures: 'MM', mehedinti: 'MH', mures: 'MS', neamt: 'NT',
  olt: 'OT', prahova: 'PH', 'satu mare': 'SM', salaj: 'SJ', sibiu: 'SB', suceava: 'SV', teleorman: 'TR', timis: 'TM', tulcea: 'TL', vaslui: 'VS',
  valcea: 'VL', vrancea: 'VN',
};
const CODES = new Set(Object.values(COUNTIES));

/** Words without diacritics (ș and ş alike), lower case, spaces and dashes as one. */
const plain = (value: string): string =>
  value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s*-\s*/g, '-')
    .replace(/\s+/g, ' ')
    .trim();

/**
 * The county's code (`RO-CJ`) from what the buyer or the owner typed: its
 * name ("Cluj", "jud. Cluj", "Județul Cluj"), its code ("CJ", "RO-CJ"), or
 * Bucharest by any of its names. '' when it is not one.
 */
export function countyCode(typed: string): string {
  let words = plain(typed).replace(/^(judetul|jud\.?|municipiul|mun\.?)\s*/, '');
  if (/^ro-/.test(words)) words = words.slice(3);
  if (CODES.has(words.toUpperCase())) return `RO-${words.toUpperCase()}`;
  if (/^(bucuresti|bucharest|municipiul bucuresti)\b/.test(words) || /^sector(ul)? ?[1-6]$/.test(words)) return 'RO-B';
  const found = COUNTIES[words] ?? COUNTIES[words.replace(/-/g, ' ')] ?? COUNTIES[words.replace(/ /g, '-')];
  return found ? `RO-${found}` : '';
}

/** Bucharest's sector, as CIUS-RO names the town there (`SECTOR3`): from the town's words, else the postcode (`03xxxx`). '' when neither says. */
export function sectorOf(town: string, postcode: string): string {
  const said = /sector(?:ul)?\s*([1-6])\b/.exec(plain(town));
  if (said) return `SECTOR${said[1]}`;
  const code = /^0([1-6])\d{4}$/.exec(postcode.replace(/\s+/g, ''));
  return code ? `SECTOR${code[1]}` : '';
}

/** What keeps an invoice from e-Factura: each problem, in words the owner can act on. */
export class NotSendable extends Error {}

const xml = (value: string): string => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
const cut = (value: string, most: number): string => xml(value.replace(/\s+/g, ' ').trim().slice(0, most));
const amount = (minor: number): string => (minor / 100).toFixed(2);
const percent = (rate: number): string => String(Math.round(rate * 100) / 100);
/** A price without VAT for one, to as many decimals as it takes for the quantity to give the line back. */
const unitNet = (line: InvoiceDoc['lines'][number]): string => {
  for (let digits = 2; digits <= 6; digits++) {
    const price = Number((line.net / 100 / line.quantity).toFixed(digits));
    if (Math.round(price * line.quantity * 100) === line.net) return price.toFixed(digits);
  }
  return (line.net / 100 / line.quantity).toFixed(6);
};
/** The UNCL4461 code of a way to pay: transfer, cash, a card through a provider, or another. */
const meansCode = (doc: InvoiceDoc): string => (doc.payment.id === 'transfer' ? (doc.seller.iban ? '30' : 'ZZZ') : doc.payment.id === 'cod' ? '10' : doc.payment.id.includes(':') ? '48' : 'ZZZ');

/** The digits of a Romanian tax code (CIF), without `RO`: `RO12345678` gives `12345678`. */
export const cifDigits = (code: string): string => code.replace(/\s+/g, '').replace(/^RO/i, '');

/**
 * Whether a Romanian tax code (CIF) is one: 2 to 10 digits whose last is
 * the control digit of the others (key 753217532), as ANAF checks it.
 */
export function cifValid(code: string): boolean {
  const digits = cifDigits(code);
  if (!/^\d{2,10}$/.test(digits)) return false;
  const body = digits.slice(0, -1).padStart(9, '0');
  const sum = [...'753217532'].reduce((n, k, i) => n + Number(k) * Number(body[i]), 0);
  return ((sum * 10) % 11) % 10 === Number(digits.at(-1));
}

/** How the file goes to ANAF: `upload` for a company in Romania, `uploadb2c` for a person, `extern` for a buyer abroad. */
export interface Route {
  standard: 'UBL' | 'CN';
  endpoint: 'upload' | 'uploadb2c';
  extern: boolean;
}

export function routeOf(doc: InvoiceDoc): Route {
  const abroad = (doc.buyer.country || 'RO').toUpperCase() !== 'RO';
  const company = !!doc.buyer.company?.taxCode;
  return { standard: doc.kind === 'credit' ? 'CN' : 'UBL', endpoint: !abroad && !company ? 'uploadb2c' : 'upload', extern: abroad };
}

/** A postal address under CIUS-RO; in Romania, its county's code and, in Bucharest, the sector as the town. */
function address(who: string, a: { street: string; town: string; postcode: string; region: string; country: string }, problems: string[]): string {
  const country = (a.country || 'RO').toUpperCase();
  let town = a.town;
  let region = a.region;
  if (country === 'RO') {
    region = countyCode(a.region) || (sectorOf(a.town, '') || /^bucuresti\b/.test(plain(a.town)) ? 'RO-B' : '');
    if (!region) problems.push(`${who}: the county "${a.region}" is not one of Romania's`);
    if (region === 'RO-B') {
      town = sectorOf(a.town, a.postcode);
      if (!town) problems.push(`${who}: an address in Bucharest names its sector (Sector 1 to 6) in the town or by its postcode`);
    }
  }
  if (!a.street.trim()) problems.push(`${who}: the street is missing`);
  if (!town.trim()) problems.push(`${who}: the town is missing`);
  return (
    '<cac:PostalAddress>' +
    `<cbc:StreetName>${cut(a.street, 150)}</cbc:StreetName>` +
    `<cbc:CityName>${cut(town, 50)}</cbc:CityName>` +
    (a.postcode.trim() ? `<cbc:PostalZone>${cut(a.postcode, 20)}</cbc:PostalZone>` : '') +
    (region ? `<cbc:CountrySubentity>${cut(region, 50)}</cbc:CountrySubentity>` : '') +
    `<cac:Country><cbc:IdentificationCode>${xml(country)}</cbc:IdentificationCode></cac:Country></cac:PostalAddress>`
  );
}

/**
 * The invoice or credit note under CIUS-RO, for the seller whose tax code is
 * `cif`. Throws `NotSendable` with every problem when ANAF would refuse it
 * for something only the owner can fix (a county that is not one).
 */
export function ciusRo(doc: InvoiceDoc, cif: string): string {
  const problems: string[] = [];
  const credit = doc.kind === 'credit';
  const root = credit ? 'CreditNote' : 'Invoice';
  const cur = xml(doc.currency);
  const money = (tag: string, minor: number): string => `<cbc:${tag} currencyID="${cur}">${amount(minor)}</cbc:${tag}>`;
  const notSubject = !doc.charged;
  const category = (rate: number, c: 'S' | 'Z' | 'O', reason = false): string =>
    `<cbc:ID>${c}</cbc:ID>${c === 'O' ? '' : `<cbc:Percent>${percent(rate)}</cbc:Percent>`}${c === 'O' && reason ? '<cbc:TaxExemptionReasonCode>VATEX-EU-O</cbc:TaxExemptionReasonCode><cbc:TaxExemptionReason>Neplatitor de TVA</cbc:TaxExemptionReason>' : ''}<cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>`;
  const categoryOf = (rate: number): 'S' | 'Z' | 'O' => (notSubject ? 'O' : rate > 0 ? 'S' : 'Z');
  const s = doc.seller;
  const b = doc.buyer;
  const sellerCif = cifDigits(cif);
  if (!cifValid(cif)) problems.push(`the seller's CIF "${cif}" is not one: its digits, with or without RO, as ANAF knows it (its last digit checks the others)`);
  if ((s.country || 'RO').toUpperCase() !== 'RO') problems.push('e-Factura is for a seller in Romania: the seller\'s country is not Romania');
  const sellerVat = !notSubject ? s.vatId.replace(/\s+/g, '').toUpperCase() : '';
  const registration = cifDigits(s.registration) === sellerCif ? '' : s.registration.trim();
  if (doc.currency !== 'RON') problems.push(`the invoice is in ${doc.currency}: this version sends invoices in lei (RON) only`);
  const seller =
    '<cac:AccountingSupplierParty><cac:Party>' +
    `<cac:PartyName><cbc:Name>${cut(s.name, 200)}</cbc:Name></cac:PartyName>` +
    address('the seller', s, problems) +
    (sellerVat ? `<cac:PartyTaxScheme><cbc:CompanyID>${xml(sellerVat)}</cbc:CompanyID><cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:PartyTaxScheme>` : '') +
    // Registered for VAT: its VAT number, and the trade register's number (J…) as its registration; otherwise its CIF.
    `<cac:PartyLegalEntity><cbc:RegistrationName>${cut(s.name, 200)}</cbc:RegistrationName><cbc:CompanyID>${sellerVat && registration ? cut(registration, 100) : xml(sellerCif)}</cbc:CompanyID>${!sellerVat && registration ? `<cbc:CompanyLegalForm>${cut(registration, 100)}</cbc:CompanyLegalForm>` : ''}</cac:PartyLegalEntity>` +
    (s.phone || s.email ? `<cac:Contact>${s.phone ? `<cbc:Telephone>${cut(s.phone, 100)}</cbc:Telephone>` : ''}${s.email ? `<cbc:ElectronicMail>${cut(s.email, 100)}</cbc:ElectronicMail>` : ''}</cac:Contact>` : '') +
    '</cac:Party></cac:AccountingSupplierParty>';
  const buyerName = b.company?.name || b.name;
  const abroad = (b.country || 'RO').toUpperCase() !== 'RO';
  const taxCode = (b.company?.taxCode ?? '').replace(/\s+/g, '').toUpperCase();
  // A company: its VAT number when it has one (RO…, or another country's), and its tax code; a person in Romania: no CNP asked.
  const buyerVat = taxCode && /^[A-Z]{2}/.test(taxCode) ? taxCode : '';
  const buyerId = taxCode ? (abroad ? taxCode : cifDigits(taxCode)) : abroad ? '' : NO_CNP;
  const buyer =
    '<cac:AccountingCustomerParty><cac:Party>' +
    `<cac:PartyName><cbc:Name>${cut(buyerName, 200)}</cbc:Name></cac:PartyName>` +
    address('the buyer', { street: b.street, town: b.town, postcode: b.postcode, region: b.county, country: b.country }, problems) +
    (buyerVat ? `<cac:PartyTaxScheme><cbc:CompanyID>${xml(buyerVat)}</cbc:CompanyID><cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:PartyTaxScheme>` : '') +
    `<cac:PartyLegalEntity><cbc:RegistrationName>${cut(buyerName, 200)}</cbc:RegistrationName>${buyerId ? `<cbc:CompanyID>${xml(buyerId)}</cbc:CompanyID>` : ''}</cac:PartyLegalEntity>` +
    (b.phone || b.email ? `<cac:Contact><cbc:Name>${cut(b.name, 100)}</cbc:Name>${b.phone ? `<cbc:Telephone>${cut(b.phone, 100)}</cbc:Telephone>` : ''}${b.email ? `<cbc:ElectronicMail>${cut(b.email, 100)}</cbc:ElectronicMail>` : ''}</cac:Contact>` : '') +
    '</cac:Party></cac:AccountingCustomerParty>';
  if (problems.length) throw new NotSendable(problems.join('; '));
  const code = meansCode(doc);
  const means =
    `<cac:PaymentMeans><cbc:PaymentMeansCode>${code}</cbc:PaymentMeansCode><cbc:PaymentID>${xml(doc.number)}</cbc:PaymentID>` +
    (code === '30' && s.iban ? `<cac:PayeeFinancialAccount><cbc:ID>${xml(s.iban.replace(/\s+/g, ''))}</cbc:ID>${s.bank ? `<cbc:Name>${cut(s.bank, 100)}</cbc:Name>` : ''}</cac:PayeeFinancialAccount>` : '') +
    '</cac:PaymentMeans>';
  const allowances = (doc.discount?.byRate ?? [])
    .map((d) => `<cac:AllowanceCharge><cbc:ChargeIndicator>false</cbc:ChargeIndicator><cbc:AllowanceChargeReasonCode>95</cbc:AllowanceChargeReasonCode><cbc:AllowanceChargeReason>${cut(doc.discount?.code ? `Cupon ${doc.discount.code}` : 'Reducere', 100)}</cbc:AllowanceChargeReason>${money('Amount', d.net)}<cac:TaxCategory>${category(d.rate, categoryOf(d.rate))}</cac:TaxCategory></cac:AllowanceCharge>`)
    .join('');
  const taxes =
    `<cac:TaxTotal>${money('TaxAmount', doc.totals.vat)}` +
    doc.vat.map((v) => `<cac:TaxSubtotal>${money('TaxableAmount', v.taxable)}${money('TaxAmount', v.amount)}<cac:TaxCategory>${category(v.rate, v.category, true)}</cac:TaxCategory></cac:TaxSubtotal>`).join('') +
    '</cac:TaxTotal>';
  const totals =
    '<cac:LegalMonetaryTotal>' +
    money('LineExtensionAmount', doc.totals.net) +
    money('TaxExclusiveAmount', doc.totals.taxable) +
    money('TaxInclusiveAmount', doc.totals.total) +
    (doc.totals.discount ? money('AllowanceTotalAmount', doc.totals.discount) : '') +
    (doc.totals.paid ? money('PrepaidAmount', doc.totals.paid) : '') +
    money('PayableAmount', doc.totals.due) +
    '</cac:LegalMonetaryTotal>';
  const lineTag = credit ? 'CreditNoteLine' : 'InvoiceLine';
  const quantityTag = credit ? 'CreditedQuantity' : 'InvoicedQuantity';
  const lines = doc.lines
    .map(
      (l, i) =>
        `<cac:${lineTag}><cbc:ID>${i + 1}</cbc:ID><cbc:${quantityTag} unitCode="${xml(l.unit)}">${l.quantity}</cbc:${quantityTag}>${money('LineExtensionAmount', l.net)}` +
        // CIUS-RO keeps an item's name to 100 characters.
        `<cac:Item><cbc:Name>${cut(l.name, 100)}</cbc:Name>${l.sku ? `<cac:SellersItemIdentification><cbc:ID>${cut(l.sku, 100)}</cbc:ID></cac:SellersItemIdentification>` : ''}<cac:ClassifiedTaxCategory>${category(l.rate, categoryOf(l.rate))}</cac:ClassifiedTaxCategory></cac:Item>` +
        `<cac:Price><cbc:PriceAmount currencyID="${cur}">${unitNet(l)}</cbc:PriceAmount></cac:Price></cac:${lineTag}>`,
    )
    .join('');
  const footer = (doc.footer || s.footer || '').trim();
  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    `<${root} xmlns="urn:oasis:names:specification:ubl:schema:xsd:${root}-2" xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2" xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">` +
    `<cbc:CustomizationID>${CIUS_RO}</cbc:CustomizationID>` +
    `<cbc:ID>${xml(doc.number)}</cbc:ID><cbc:IssueDate>${doc.issued}</cbc:IssueDate>` +
    (credit ? '' : `<cbc:DueDate>${doc.due}</cbc:DueDate>`) +
    `<cbc:${credit ? 'CreditNoteTypeCode' : 'InvoiceTypeCode'}>${credit ? '381' : '380'}</cbc:${credit ? 'CreditNoteTypeCode' : 'InvoiceTypeCode'}>` +
    // CIUS-RO keeps a note to 300 characters.
    (footer ? `<cbc:Note>${cut(footer, 300)}</cbc:Note>` : '') +
    `<cbc:DocumentCurrencyCode>${cur}</cbc:DocumentCurrencyCode>` +
    `<cbc:BuyerReference>${doc.order.number}</cbc:BuyerReference>` +
    `<cac:OrderReference><cbc:ID>${doc.order.number}</cbc:ID></cac:OrderReference>` +
    (doc.of ? `<cac:BillingReference><cac:InvoiceDocumentReference><cbc:ID>${xml(doc.of.number)}</cbc:ID><cbc:IssueDate>${doc.of.issued}</cbc:IssueDate></cac:InvoiceDocumentReference></cac:BillingReference>` : '') +
    seller +
    buyer +
    (credit ? '' : means) +
    (credit ? '' : `<cac:PaymentTerms><cbc:Note>${xml(doc.totals.due ? `Scadenta ${doc.due}` : 'Achitata')}</cbc:Note></cac:PaymentTerms>`) +
    allowances +
    taxes +
    totals +
    lines +
    `</${root}>\n`
  );
}
