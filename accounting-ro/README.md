# Romanian accounting software integration

The shop's invoices made by your invoicing app (ADR 0081 d4): **Oblio**,
**SmartBill** or **FGO**. The app numbers the invoice with your series, keeps
it and sends it to e-Factura (SPV) when your account is set so; Uhlaka keeps
its PDF on the order, where the buyer sees it.

1. Install it in Extensions → From the list of extensions (or its signed file,
   from this repository's releases).
2. In Settings → Shop → Invoices, under "Romanian accounting software
   integration", choose the software and add its account:
   - **Oblio**: the account's e-mail and its API secret (in Oblio, Setări →
     Date cont);
   - **SmartBill**: the account's e-mail and its API token (in SmartBill
     Cloud, Contul meu → Integrări → API);
   - **FGO**: its private key for the API (in FGO's settings); no e-mail.
     FGO answers only the sites authorised in its Setări → eCommerce →
     Setări API: add your site's address there and write the same address
     in "your site's address" (empty: `https://uhlaka.org`, which must then
     be the one authorised). To try it first, tick "FGO's test environment"
     with an account made at testuat.fgo.ro.

   Then the company's CIF and the series of the invoices. A storno series is
   optional (empty: the same series; SmartBill always uses the invoice's).
   Give the warehouse (gestiune) only when the app keeps your stock.
3. In the same place, choose when they are made: by themselves
   when an order is paid (sent, when paid on delivery), or only by the
   button on the order.

To have them in SPV, turn on sending to e-Factura in your app's account.

What the app is sent: the buyer (or the company, with its CIF and
registration number), each line with its price with VAT and its rate, the
coupon as a discount, delivery as a line, the currency, the order's number,
and, for Oblio and SmartBill, how it was paid (a transfer, a card, cash on
delivery once the order is completed). A refunded order gets a storno of its
invoice. A part of an order given back gets its own storno in Oblio. SmartBill
and FGO reverse only a whole invoice: for them the order shows why, nothing
is cancelled, and you make that credit note in the app yourself.

The APIs are called as their documentation describes them:

- Oblio (`www.oblio.eu/api`): `/authorize/token` and `/docs/invoice`.
- SmartBill (`ws.smartbill.ro/SBORO/api`, HTTP Basic with the e-mail and the
  token): `/invoice`, `/invoice/reverse`, `/invoice/pdf`. VAT rates are named
  `Normala`, `Redusa` and `Super redusa`, as SmartBill's accounts list them.
- FGO (`api.fgo.ro/v1`, a form signed by SHA-1 of the code, the private key
  and the client's name or the invoice's number): `/factura/emitere` and
  `/factura/stornare`, with `PlatformaUrl` the site's address from the
  settings. The invoice's PDF is waited for 20 seconds at most. Each line is sent with its total with VAT
  (`PretTotal`); a coupon is a line with `-1` products.

The tests answer each API in its place; try the first invoices on a real
account and look at them in the app.
