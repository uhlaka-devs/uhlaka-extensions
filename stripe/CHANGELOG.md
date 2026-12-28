# Changes

## 1.3.0

Gives money back to the card (ADR 0135 d1): Stripe answers `checkout.refund`,
so **Give money back** on an order can give all of it or a part back to the
card the buyer paid with, and Bookings can give a visitor's money back when
they cancel a paid booking themselves. Each refund is asked of Stripe with a
key made of the order's refund and its sum, so a refund asked again after an
answer that was lost is not given twice. The order's **Card payments** shows
how much was given back, kept from Stripe's own count in the `charge.refunded`
webhook too. **Refund by card** gives back what is left of the payment.
Needs Uhlaka 0.1.0-alpha.18 (in 1.0.0-beta.1), the first that asks
`checkout.refund`.

## 1.2.1

Works with Uhlaka 1.0.0-beta.1 and every 1.x (`uhlakaMaxVersion` 2.0.0, ADR 0141 d1). Before, the package said 0.2.0, and the first beta would have turned it off. Nothing else changed.

## 1.2.0

Renewals (ADR 0112): an order with a line that renews keeps the card at
Stripe, for a customer Stripe makes, and answers `checkout.again` by taking
each renewal with that card, without the buyer. A card Stripe will not charge
so leaves the renewal for the buyer to pay from the order. Needs Uhlaka
0.1.0-alpha.16.

## 1.1.1

Published from `uhlaka-extensions`, signed with Uhlaka's key (ADR 0096). Works
with Uhlaka 0.1.x (`uhlakaMaxVersion` 0.2.0). Nothing else changed.

## 1.1.0

The last version released from the program's repository, unsigned.
