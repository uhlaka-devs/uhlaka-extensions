/**
 * e-Factura (Romania): the file under CIUS-RO, and ANAF answered here as its
 * documentation describes it (OAuth at logincert.anaf.ro, upload, uploadb2c,
 * stareMesaj, descarcare). The first invoices must still be sent to ANAF's
 * test environment with a real certificate.
 */
import { describe, expect, test } from 'bun:test';
import { deflateRawSync } from 'node:zlib';
import { testHost, type Answer } from '@uhlaka/sdk';
import { actions, PLACE } from '../index.ts';
import { attribute, authorizeUrl, errorsOf, unzip } from '../anaf.ts';
import { CIUS_RO, cifValid, ciusRo, countyCode, NO_CNP, NotSendable, routeOf, sectorOf } from '../ubl.ts';
import { aDoc, SELLER } from './doc.ts';

const SETTINGS = { id: 's1', cif: 'RO12345674', client_id: 'client', client_secret: 'secret', test: true };
const SIGNED = { id: 'c1', access: 'access-1', refresh: 'refresh-1', expires: Date.now() + 80 * 86_400_000, environment: 'test' };

/** A ZIP of stored files, as ANAF's descarcare gives one (deflated here). */
function zipOf(files: Record<string, string>): string {
  const parts: Uint8Array[] = [];
  for (const [name, text] of Object.entries(files)) {
    const data = deflateRawSync(Buffer.from(text));
    const head = new Uint8Array(30 + name.length);
    const view = new DataView(head.buffer);
    view.setUint32(0, 0x04034b50, true);
    view.setUint16(8, 8, true);
    view.setUint32(18, data.length, true);
    view.setUint32(22, text.length, true);
    view.setUint16(26, name.length, true);
    head.set(Buffer.from(name), 30);
    parts.push(head, data);
  }
  return Buffer.concat(parts).toString('base64');
}

describe('the file under CIUS-RO', () => {
  test('CIUS-RO, no Peppol profile or electronic address; counties by their codes; a person by thirteen zeros', () => {
    const file = ciusRo(aDoc(), 'RO12345674');
    expect(file).toContain(`<cbc:CustomizationID>${CIUS_RO}</cbc:CustomizationID>`);
    expect(file).not.toContain('ProfileID');
    expect(file).not.toContain('EndpointID');
    expect(file).toContain('<cbc:CityName>Brașov</cbc:CityName><cbc:PostalZone>500000</cbc:PostalZone><cbc:CountrySubentity>RO-BV</cbc:CountrySubentity>');
    expect(file).toContain('<cbc:CountrySubentity>RO-CJ</cbc:CountrySubentity>');
    // The seller: its VAT number, and the trade register's number as its registration.
    expect(file).toContain('<cac:PartyTaxScheme><cbc:CompanyID>RO12345674</cbc:CompanyID>');
    expect(file).toContain('<cbc:RegistrationName>Atelier Ceramica SRL</cbc:RegistrationName><cbc:CompanyID>J08/123/2020</cbc:CompanyID>');
    expect(file).toContain(`<cbc:RegistrationName>Ana Pop</cbc:RegistrationName><cbc:CompanyID>${NO_CNP}</cbc:CompanyID>`);
    expect(file).toContain('<cbc:PaymentMeansCode>30</cbc:PaymentMeansCode>');
    expect(file).toContain('<cbc:TaxAmount currencyID="RON">22.23</cbc:TaxAmount>');
    expect(file).toContain('<cbc:PayableAmount currencyID="RON">0.00</cbc:PayableAmount>');
    expect(file).toContain('<cbc:Note>Factura circulă fără semnătură.</cbc:Note>');
    // The amounts of each line, and its price for one, give each other back.
    expect(file).toContain('<cbc:InvoicedQuantity unitCode="H87">2</cbc:InvoicedQuantity><cbc:LineExtensionAmount currencyID="RON">82.64</cbc:LineExtensionAmount>');
    expect(file).toContain('<cbc:PriceAmount currencyID="RON">41.32</cbc:PriceAmount>');
    expect(routeOf(aDoc())).toEqual({ standard: 'UBL', endpoint: 'uploadb2c', extern: false });
  });

  test('a company by its tax code; a buyer abroad; a credit note; a seller not registered for VAT', () => {
    const company = aDoc({ buyer: { ...aDoc().buyer, company: { name: 'Pop Design SRL', taxCode: 'RO123456', registration: 'J12/1/2021' } } });
    let file = ciusRo(company, '12345674');
    expect(file).toContain('<cac:PartyTaxScheme><cbc:CompanyID>RO123456</cbc:CompanyID>');
    expect(file).toContain('<cbc:RegistrationName>Pop Design SRL</cbc:RegistrationName><cbc:CompanyID>123456</cbc:CompanyID>');
    expect(routeOf(company)).toEqual({ standard: 'UBL', endpoint: 'upload', extern: false });

    const abroad = aDoc({ buyer: { ...aDoc().buyer, street: 'Hauptstraße 1', town: 'Berlin', county: 'Berlin', postcode: '10115', country: 'DE' } });
    file = ciusRo(abroad, '12345674');
    expect(file).toContain('<cbc:CountrySubentity>Berlin</cbc:CountrySubentity><cac:Country><cbc:IdentificationCode>DE</cbc:IdentificationCode>');
    expect(file).not.toContain(NO_CNP);
    expect(routeOf(abroad)).toEqual({ standard: 'UBL', endpoint: 'upload', extern: true });

    const credit = aDoc({ kind: 'credit', number: 'CN-0001', of: { number: 'UH-0001', issued: '2026-12-01' } });
    file = ciusRo(credit, '12345674');
    expect(file).toContain('<CreditNote xmlns="urn:oasis:names:specification:ubl:schema:xsd:CreditNote-2"');
    expect(file).toContain('<cbc:CreditNoteTypeCode>381</cbc:CreditNoteTypeCode>');
    expect(file).toContain('<cac:BillingReference><cac:InvoiceDocumentReference><cbc:ID>UH-0001</cbc:ID>');
    expect(file).not.toContain('PaymentMeans');
    expect(routeOf(credit).standard).toBe('CN');

    const small = aDoc({ charged: false, seller: { ...SELLER, vatId: '' }, vat: [{ rate: 0, category: 'O', taxable: 13999, amount: 0 }] });
    file = ciusRo(small, '12345674');
    expect(file).not.toContain('<cac:PartyTaxScheme><cbc:CompanyID>RO');
    expect(file).toContain('<cbc:RegistrationName>Atelier Ceramica SRL</cbc:RegistrationName><cbc:CompanyID>12345674</cbc:CompanyID><cbc:CompanyLegalForm>J08/123/2020</cbc:CompanyLegalForm>');
    expect(file).toContain('<cbc:TaxExemptionReasonCode>VATEX-EU-O</cbc:TaxExemptionReasonCode>');
  });

  test('Bucharest by its sector; what ANAF would refuse is said before sending', () => {
    const bucharest = aDoc({ buyer: { ...aDoc().buyer, street: 'Calea Victoriei 1', town: 'București', county: 'București', postcode: '030167' } });
    expect(ciusRo(bucharest, '12345674')).toContain('<cbc:CityName>SECTOR3</cbc:CityName><cbc:PostalZone>030167</cbc:PostalZone><cbc:CountrySubentity>RO-B</cbc:CountrySubentity>');
    expect(sectorOf('Bucuresti, Sector 6', '')).toBe('SECTOR6');
    expect(countyCode('Jud. Bistrița-Năsăud')).toBe('RO-BN');
    expect(countyCode('satu mare')).toBe('RO-SM');
    expect(countyCode('RO-IS')).toBe('RO-IS');
    expect(countyCode('Mun. București')).toBe('RO-B');
    expect(countyCode('Transilvania')).toBe('');
    expect(cifValid('RO12345674')).toBe(true);
    expect(cifValid('4221306')).toBe(true);
    expect(cifValid('12345678')).toBe(false);
    expect(() => ciusRo(aDoc(), '12345678')).toThrow('the seller\'s CIF "12345678" is not one');
    const wrong = aDoc({ buyer: { ...aDoc().buyer, county: 'Transilvania' }, currency: 'EUR' });
    expect(() => ciusRo(wrong, 'RO12345674')).toThrow(NotSendable);
    expect(() => ciusRo(wrong, 'RO12345674')).toThrow('the buyer: the county "Transilvania" is not one of Romania\'s');
    expect(() => ciusRo(wrong, 'RO12345674')).toThrow('in lei (RON) only');
    const noSector = aDoc({ buyer: { ...aDoc().buyer, town: 'București', county: 'Bucuresti', postcode: '' } });
    expect(() => ciusRo(noSector, '12345674')).toThrow('names its sector');
  });
});

describe('ANAF answered', () => {
  test('its answers read: the upload index, the state, the errors, a ZIP', async () => {
    expect(attribute('<header xmlns="mfp:anaf:dgti:spv:respUploadFisier:v1" dateResponse="202612111600" ExecutionStatus="0" index_incarcare="5012345678"/>', 'index_incarcare')).toBe('5012345678');
    expect(errorsOf('<header ExecutionStatus="1"><Errors errorMessage="Fisierul transmis nu este valid. &quot;x&quot;"/></header>')).toEqual(['Fisierul transmis nu este valid. "x"']);
    expect(await unzip(zipOf({ 'a.xml': '<Error errorMessage="E: BR-RO-100"/>' }))).toEqual({ 'a.xml': '<Error errorMessage="E: BR-RO-100"/>' });
    const url = new URL(authorizeUrl('client', 'https://example.com/_/x/efactura-ro/anaf', 'abc'));
    expect(url.origin + url.pathname).toBe('https://logincert.anaf.ro/anaf-oauth2/v1/authorize');
    expect(Object.fromEntries(url.searchParams)).toEqual({ response_type: 'code', client_id: 'client', redirect_uri: 'https://example.com/_/x/efactura-ro/anaf', token_content_type: 'jwt', state: 'abc' });
  });

  test('signing in: a page to open, the way back checked, the tokens kept; waiting invoices queued', async () => {
    const { host, rows, calls, later } = testHost({
      rows: { settings: [SETTINGS], sent: [{ id: 'w1', invoice: 'o9:invoice', state: 'waiting' }] },
      reply: (u, init) => {
        expect(u.href).toBe('https://logincert.anaf.ro/anaf-oauth2/v1/token');
        expect(init.headers.authorization).toBe(`Basic ${btoa('client:secret')}`);
        const body = new URLSearchParams(init.body);
        expect(Object.fromEntries(body)).toEqual({ grant_type: 'authorization_code', code: 'the-code', redirect_uri: 'https://example.com/_/x/efactura-ro/anaf', token_content_type: 'jwt' });
        return { body: { access_token: 'access-1', refresh_token: 'refresh-1', expires_in: 7776000, token_type: 'Bearer' } };
      },
    });
    const asked = (await actions.connect({}, host)) as { say: string; open: string };
    expect(asked.say).toContain('https://example.com/_/x/efactura-ro/anaf');
    const state = new URL(asked.open).searchParams.get('state') as string;
    expect(state).toMatch(/^[0-9a-f]{48}$/);
    // Not the sign-in this site started.
    const stranger = (await actions.anaf({ query: { code: 'x', state: 'not-it' } }, host)) as { page: { blocks: { content: { body: { children: { text: string }[] }[] } }[] } };
    expect(stranger.page.blocks[0]?.content.body[0]?.children[0]?.text).toContain('was not started from this site');
    expect(calls).toHaveLength(0);
    const back = (await actions.anaf({ query: { code: 'the-code', state } }, host)) as typeof stranger;
    expect(back.page.blocks[0]?.content.body[0]?.children[0]?.text).toContain('Signed in to ANAF');
    expect(rows.connection?.[0]).toMatchObject({ access: 'access-1', refresh: 'refresh-1', environment: 'test', state: '' });
    expect(later).toEqual([{ action: 'upload', input: { invoice: 'o9:invoice' }, minutes: 0 }]);
    // Used once.
    expect(((await actions.anaf({ query: { code: 'the-code', state } }, host)) as typeof stranger).page.blocks[0]?.content.body[0]?.children[0]?.text).toContain('was not started');
    expect(((await actions.status({}, host)) as { say: string }).say).toContain('Signed in to ANAF (test environment) for CIF 12345674');
  });

  test('an invoice made: kept, sent to uploadb2c, its index said on the order; then accepted, the signed ZIP on the order', async () => {
    const signed = zipOf({ '5012345678.xml': '<Invoice/>', 'semnatura_5012345678.xml': '<Signature/>' });
    const { host, rows, calls, later, files, sent } = testHost({
      rows: { settings: [SETTINGS], connection: [SIGNED] },
      unique: { sent: ['invoice'] },
      reply: (u, init): Answer => {
        if (u.pathname.endsWith('/uploadb2c')) {
          expect(init.method).toBe('POST');
          expect(init.headers.authorization).toBe('Bearer access-1');
          expect(init.body).toContain(CIUS_RO);
          return { body: '<header xmlns="mfp:anaf:dgti:spv:respUploadFisier:v1" dateResponse="202612111600" ExecutionStatus="0" index_incarcare="5012345678"/>' };
        }
        if (u.pathname.endsWith('/stareMesaj')) return { body: '<header xmlns="mfp:anaf:dgti:efactura:stareMesajFactura:v1" stare="ok" id_descarcare="3001"/>' };
        if (u.pathname.endsWith('/descarcare')) return { body: '', base64: signed };
        return { status: 404, body: 'no' };
      },
    });
    const told = { event: 'invoice.made', id: 'o1:invoice', order: 'o1', number: 'UH-0001', kind: 'invoice', invoice: aDoc() };
    await actions.send(told, host);
    await actions.send(told, host);
    expect(rows.sent).toHaveLength(1);
    expect(sent['o1:invoice']).toMatchObject({ place: PLACE, state: 'sending' });
    expect(later).toEqual([{ action: 'upload', input: { invoice: 'o1:invoice' }, minutes: 0 }]);

    await actions.upload({ input: { invoice: 'o1:invoice' }, tries: 0 }, host);
    expect(calls[0]?.url.href).toBe('https://api.anaf.ro/test/FCTEL/rest/uploadb2c?standard=UBL&cif=12345674');
    expect(rows.sent?.[0]).toMatchObject({ state: 'sent', index: '5012345678' });
    expect(sent['o1:invoice']).toMatchObject({ state: 'sent', reference: '5012345678' });
    expect(later[1]).toEqual({ action: 'check', input: { invoice: 'o1:invoice', round: 0 }, minutes: 2 });

    await actions.check({ input: { invoice: 'o1:invoice', round: 0 } }, host);
    expect(calls[1]?.url.href).toBe('https://api.anaf.ro/test/FCTEL/rest/stareMesaj?id_incarcare=5012345678');
    expect(calls[2]?.url.href).toBe('https://api.anaf.ro/test/FCTEL/rest/descarcare?id=3001');
    expect(files).toEqual([{ order: 'o1', name: 'e-factura-UH-0001.zip', type: 'application/zip', data: signed }]);
    expect(rows.sent?.[0]?.state).toBe('accepted');
    expect(sent['o1:invoice']).toMatchObject({ state: 'accepted', reference: '5012345678' });
  });

  test('still being processed: asked again later; refused: ANAF’s reasons on the order', async () => {
    let state = 'in prelucrare';
    const errors = zipOf({ '5012345678.xml': '<header><Error errorMessage="E: [BR-RO-100] Daca codul tarii este RO, subdiviziunea trebuie sa fie conform listei"/></header>' });
    const { host, rows, later, files, sent } = testHost({
      rows: { settings: [SETTINGS], connection: [SIGNED], sent: [{ id: 'r1', invoice: 'o1:invoice', order: 'o1', number: 'UH-0001', state: 'sent', index: '5012345678' }] },
      reply: (u): Answer => (u.pathname.endsWith('/stareMesaj') ? { body: `<header stare="${state}" id_descarcare="3002"/>` } : { body: '', base64: errors }),
    });
    await actions.check({ input: { invoice: 'o1:invoice', round: 0 } }, host);
    expect(later).toEqual([{ action: 'check', input: { invoice: 'o1:invoice', round: 1 }, minutes: 5 }]);
    state = 'nok';
    await actions.check({ input: { invoice: 'o1:invoice', round: 1 } }, host);
    expect(rows.sent?.[0]?.state).toBe('refused');
    expect(sent['o1:invoice']).toMatchObject({ state: 'refused', said: 'E: [BR-RO-100] Daca codul tarii este RO, subdiviziunea trebuie sa fie conform listei' });
    expect(files[0]?.name).toBe('e-factura-UH-0001-errors.zip');
  });

  test('refused at once by upload; an address ANAF would refuse is not sent; not signed in: waits, then gives up and may be sent again', async () => {
    const { host, rows, later, sent, calls } = testHost({
      rows: {
        settings: [SETTINGS],
        connection: [SIGNED],
        sent: [
          { id: 'a', invoice: 'a:invoice', order: 'a', number: 'UH-0002', doc: JSON.stringify(aDoc({ number: 'UH-0002', buyer: { ...aDoc().buyer, company: { name: 'X SRL', taxCode: 'RO1', registration: '' } } })), state: 'waiting', index: '' },
          { id: 'b', invoice: 'b:invoice', order: 'b', number: 'UH-0003', doc: JSON.stringify(aDoc({ buyer: { ...aDoc().buyer, county: 'Atlantis' } })), state: 'waiting', index: '' },
        ],
      },
      reply: (u): Answer => {
        expect(u.pathname).toBe('/test/FCTEL/rest/upload');
        return { body: '<header ExecutionStatus="1"><Errors errorMessage="Nu aveti drept in SPV pentru CIF=12345674"/></header>' };
      },
    });
    await actions.upload({ input: { invoice: 'a:invoice' }, tries: 0 }, host);
    expect(sent['a:invoice']).toMatchObject({ state: 'refused', said: 'Nu aveti drept in SPV pentru CIF=12345674' });
    await actions.upload({ input: { invoice: 'b:invoice' }, tries: 0 }, host);
    expect(calls).toHaveLength(1);
    expect(rows.sent?.[1]?.state).toBe('failed');
    expect(String(sent['b:invoice']?.said)).toContain('the county "Atlantis" is not one of Romania\'s');

    // Not signed in: said, tried again by the queue; after the eighth try, in rounds; after the last round, not sent.
    const away = testHost({ rows: { settings: [SETTINGS], sent: [{ id: 'c', invoice: 'c:invoice', order: 'c', number: 'UH-0004', doc: JSON.stringify(aDoc()), state: 'waiting', index: '' }] } });
    await expect(actions.upload({ input: { invoice: 'c:invoice' }, tries: 0 }, away.host)).rejects.toThrow('not signed in to ANAF yet');
    expect(away.sent['c:invoice']).toMatchObject({ state: 'sending', said: expect.stringContaining('Waiting to send: not signed in') });
    await actions.upload({ input: { invoice: 'c:invoice', round: 0 }, tries: 7 }, away.host);
    expect(away.later).toEqual([{ action: 'upload', input: { invoice: 'c:invoice', round: 1 }, minutes: 360 }]);
    await actions.upload({ input: { invoice: 'c:invoice', round: 11 }, tries: 7 }, away.host);
    expect(away.rows.sent?.[0]?.state).toBe('failed');
    expect(away.sent['c:invoice']?.state).toBe('failed');
    expect(((await actions.again({ id: 'c' }, away.host)) as { say: string }).say).toContain('UH-0004 will be sent again');
    expect(away.rows.sent?.[0]?.state).toBe('waiting');
    await expect(actions.again({ id: 'c' }, away.host)).rejects.toThrow('only an invoice not sent');
  });

  test('the token renewed a month before it ends, the new refresh token kept; one ANAF refuses: sign in again', async () => {
    const { host, rows, calls } = testHost({
      rows: { settings: [SETTINGS], connection: [{ ...SIGNED, expires: Date.now() + 10 * 86_400_000 }] },
      reply: (_u, init) => {
        expect(new URLSearchParams(init.body).get('grant_type')).toBe('refresh_token');
        return { body: { access_token: 'access-2', refresh_token: 'refresh-2', expires_in: 7776000 } };
      },
    });
    await actions.renew({}, host);
    expect(rows.connection?.[0]).toMatchObject({ access: 'access-2', refresh: 'refresh-2' });
    expect(Number(rows.connection?.[0]?.expires)).toBeGreaterThan(Date.now() + 89 * 86_400_000);
    await actions.renew({}, host);
    expect(calls).toHaveLength(1);

    const refused = testHost({ rows: { settings: [SETTINGS], connection: [{ ...SIGNED, expires: 0 }] }, reply: () => ({ status: 400, body: { error: 'invalid_grant', error_description: 'Refresh token expired' } }) });
    await expect(actions.renew({}, refused.host)).rejects.toThrow('ANAF refused the renewal: Refresh token expired');
    // Signed in for the test environment, sending to production: sign in again.
    const other = testHost({ rows: { settings: [{ ...SETTINGS, test: false }], connection: [SIGNED], sent: [{ id: 'd', invoice: 'd:invoice', doc: JSON.stringify(aDoc()), state: 'waiting' }] } });
    await expect(actions.upload({ input: { invoice: 'd:invoice' }, tries: 0 }, other.host)).rejects.toThrow("signed in for ANAF's test environment");
  });
});
