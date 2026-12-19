# Subscriptions

Plans that renew, sold by the shop (ADR 0112).

1. Turn on the shop (Shop → Settings) and visitor accounts (People →
   Visitors), and name the member levels the plans give there.
2. Install it in Extensions → From the list of extensions (or its signed
   file, from this repository's releases), turn it on and name its type
   ("Plans" is proposed). The type sells.
3. Write a plan: its price, under Plan **Renews every …** (1 for a month,
   12 for a year), **Counted in** (Months or Weeks: by the week, at most
   52), **Days free first** (empty for none, at most 90) and **Member level
   it gives** (the level's name). Pages and entries for members of that
   level are open to its subscribers.

Paid, a plan starts the buyer's subscription and gives the level; a buyer
with no account yet gets it when they make one with the same address. When
it is due, a renewal order is made: paid by card through Stripe it is taken
by itself; any other way, the buyer is sent the order to pay, and keeps the
level for the days set in Settings → Subscriptions. Not paid by then, it
ends and the level is taken.

A member stops renewing with **Stop renewing** on the plan's page and keeps
the plan until the end of what they paid; the owner does it from the order.
A refund ends it at once.

Days free (ADR 0151 d4) are given once to a buyer for a plan; the first
renewal comes when they end. A member changes plan with **Change to this
plan** on the other plan's page: to a dearer plan (by the day) at once,
less what is left of the period paid (`host.orders.changePlan`); to a
cheaper one when the period paid ends, by renewing into it
(`host.orders.again` with the other plan). The owner sees every
subscription in Shop → Subscriptions.

What it keeps is not content: who has which plan until when, and each
period paid, by its order. Plans are entries of the site, and stay when the
extension is turned off or removed.
