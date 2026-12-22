# Changes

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
