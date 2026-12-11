# e-Factura (Romania)

Sends the invoices Uhlaka makes itself to ANAF's **e-Factura** (SPV), and
says on each order where its invoice is (ADR 0122 d5, d8). For a shop whose
invoices Uhlaka makes (Settings → Shop → Invoices → "Uhlaka makes them"). A
shop whose invoices are made by Oblio, SmartBill or FGO does not need it:
those apps send to e-Factura themselves (`accounting-ro`).

## What it does

- Hears each invoice and credit note the site makes (`invoice.made`,
  `invoice.cancelled`) and writes it under **CIUS-RO 1.0.1**, Romania's rules
  on top of the European standard: the county by its code (`RO-CJ`), the
  sector as the town in Bucharest (`SECTOR3`, from the town's words or the
  postcode), a person by a CNP of thirteen zeros (the shop does not ask for
  one), a company by its tax code.
- Uploads it: `uploadb2c` for a person, `upload` for a company, with
  `extern=DA` for a buyer abroad, `standard=CN` for a credit note. When ANAF
  cannot be reached, or the site is not signed in, it tries again, for about
  three days (the law asks for five working days).
- Asks ANAF how the upload went until it is accepted or refused, then keeps
  ANAF's ZIP on the order, for the owner: the invoice with the ministry's
  signature, or the errors.
- Says each step on the order, under the invoice: *being sent*, *sent* with
  the upload index, *accepted*, *refused* with ANAF's reasons, or *not sent*.
  Shop → e-Factura lists them all; one not sent can be sent again from there.

An invoice ANAF refuses cannot be changed: correct what it says (the buyer's
county, for instance), make a credit note (refund the order) and a new
invoice.

## Set it up

1. In ANAF's SPV, with your qualified certificate: register as an
   application developer (Servicii Online → Înregistrare utilizatori →
   Dezvoltatori aplicații) and make an OAuth profile for **E-Factura**. Its
   callback address is your site's address followed by
   `/_/x/efactura-ro/anaf` (`https://example.com/_/x/efactura-ro/anaf`).
   ANAF gives a **client ID** and a **client secret**.
2. Install this extension in Extensions → From the list of extensions.
3. In Settings → Shop → Invoices, under "e-Factura (Romania)": the company's
   CIF, the client ID and the client secret. Tick **ANAF's test
   environment** to try it first: those invoices are not real.
4. Press **Sign in to ANAF**, open the page it gives in the browser where
   your certificate is, within 15 minutes, and sign in. ANAF sends you back
   to the site, which keeps the access. **Is the site signed in?** says
   until when; it is renewed by itself every day, a month before it ends.

The site's address (Settings → Site) must start with `https://`: ANAF sends
the browser back to it.

## What it calls

Only `logincert.anaf.ro` (signing in, renewing) and `api.anaf.ro`
(`/test/FCTEL/rest/…` or `/prod/FCTEL/rest/…`: `upload`, `uploadb2c`,
`stareMesaj`, `descarcare`).
