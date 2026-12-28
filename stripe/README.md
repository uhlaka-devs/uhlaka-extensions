# Stripe

Card payments at checkout through Stripe Checkout (ADR 0076 d5).

1. Install it in Extensions → From the list of extensions (or its signed file,
   from this repository's releases).
2. In Settings → Shop → How buyers pay, under Stripe, add the secret key (Stripe dashboard → Developers →
   API keys). A test key (`sk_test_…`) takes test cards only.
3. In Stripe's dashboard → Developers → Webhooks, add an endpoint
   `https://<your site>/_/x/stripe/webhook` with the events
   `checkout.session.completed`, `checkout.session.async_payment_succeeded`,
   `checkout.session.expired` and `charge.refunded`; copy its signing secret
   (`whsec_…`) into the same place.

Without the webhook, a payment is still found: each one is checked 15 minutes
after it starts, and again with a growing wait, up to eight times. In the
Orders screen, "Check the card payment" asks Stripe at once.

Money is given back from the order's own **Give money back**, all of it or a
part, by choosing to give it back to the card the buyer paid with
(`checkout.refund`): the program keeps the refund on the order, with Stripe's
`re_…` reference and its credit note. Bookings uses the same answer when a
visitor cancels a paid booking themselves. "Refund by card" gives back at once
whatever is left of the payment, but keeps no refund on the order. The order's
page shows its card payment, and how much of it was given back, under "Card
payments".
