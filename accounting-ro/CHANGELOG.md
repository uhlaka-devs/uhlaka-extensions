# Changes

## 1.4.0

Oblio: a part of an order given back (ADR 0135 d1) gets its own storno, as
Oblio documents a partial one: it names the invoice and lists only that
part, each line in minus, the coupon's share in plus at each VAT rate, and
the delivery if it was given back. Each part has its own key
(`uhlaka-<order>-refund-<id>`), so two parts make two stornos. The invoice's
collection stays; stock moves only when the pieces went back into it.

SmartBill and FGO still refuse a part, as in 1.3.1: their APIs reverse only
a whole invoice.

## 1.3.1

A part of an order given back (ADR 0135 d1) is refused with a reason that
the order shows, and nothing is reversed. Before, Oblio, SmartBill and FGO
were each asked for the storno of the whole invoice, and Oblio answered a
second part with the first one's storno. Make the credit note for a part in
the app until the extension makes it. An order refunded all at once still
gets its storno.

## 1.3.0

The rest of a deposit (ADR 0154 d10): its invoice is the final one, the
whole with the coupon, then the deposit taken off at its VAT rate as a line
of quantity -1. In SmartBill and Oblio the coupon now comes before it, so it
takes off only what is bought; a line of no product (a deposit, a form) is a
service, out of the stock.

## 1.2.2

Works with Uhlaka 1.0.0-beta.1 and every 1.x (`uhlakaMaxVersion` 2.0.0, ADR 0141 d1). Before, the package said 0.2.0, and the first beta would have turned it off. Nothing else changed.

## 1.2.1

FGO's test environment: ticked in the settings, the invoices are made at
`api-testuat.fgo.ro`, with an account made at testuat.fgo.ro, and are not real.
Tried there on 2026-12-07: an invoice and its storno were made.

"Your site's address" for FGO: FGO refuses a call whose `PlatformaUrl` its
account has not authorised (Setări → eCommerce → Setări API), and an account
authorises its own site. Empty, it is still `https://uhlaka.org`.

The invoice's PDF is waited for 20 seconds at most: FGO's link can hang, and
the action then failed although the invoice was made.

## 1.2.0

SmartBill and FGO beside Oblio: choose the software in the settings. SmartBill
with the account's e-mail and API token, FGO with its private key. The tests
answer each API in its place; try the first invoices on a real account.

## 1.1.1

Published from `uhlaka-extensions`, signed with Uhlaka's key (ADR 0096). Works
with Uhlaka 0.1.x (`uhlakaMaxVersion` 0.2.0). Nothing else changed.

## 1.1.0

The last version released from the program's repository, unsigned.
