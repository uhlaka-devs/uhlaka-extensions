# Changes

## 1.4.0

A calendar feed for each person or room (ADR 0154 d9): Settings → Bookings
lists one private address for each, holding only their bookings, its name
the site's and the person's; the whole feed stays as it was.

Two visitors who book, or cancel, at the same moment are taken one after the other (`host.claim`, ADR 0110 d6): the second sees what the first took, and is shown the times still free.

A calendar feed holds every booking from a month ago on, up to 5,000; before, it stopped at the first 500.

A deposit (ADR 0154 d10): a service may ask for a percent when booking (one
date, with the services added after it, or a stay; a series is paid whole).
The order holds the deposit; the days the owner sets before the date, the
program makes the rest, the whole less the deposit, so its invoice deducts
it. Online, the visitor is sent their booking's page, which says what is left
and offers to pay it; at the place, nobody is told and the owner marks it paid
in Orders. Cancelled by the visitor with the money back, a rest already paid
is given back too. Needs Uhlaka 0.1.0-alpha.18.

## 1.3.1

Works with Uhlaka 1.0.0-beta.1 and every 1.x (`uhlakaMaxVersion` 2.0.0, ADR 0141 d1). Before, the package said 0.2.0, and the first beta would have turned it off. Nothing else changed.

## 1.3.0

Bookings that repeat, take several services or cost more on some days (ADR
0153 d1): a series every day, week or two weeks, as many times as the owner
allows (12), every date held at once, the taken ones shown before booking
and the rest booked or nothing, paid in one order or date by date, one page
listing the dates, each cancelled alone or all that are left, a date paid
at once given back alone; services the owner names added after a service,
one after another with the same person or room, offered only where all of
them fit, a line each on one order; prices by day of the week or by season,
the dearest that holds, shown before booking and counted by the program from
the same rules, a stay adding each night's price. A time now counts every
booking that overlaps it, not only those that start then. Needs Uhlaka
0.1.0-alpha.18.

## 1.2.0

Text messages (ADR 0153 d2), through the SMS extension when it is on: the
booking form has a box, never ticked by default, "Send me a text message
about my booking"; Settings → Bookings turns on, each on its own, a text when
a booking is made, a reminder (the same hours before as the e-mail), a text
when it is cancelled, and a text to the owner's own number for each new
booking. The e-mail reminder can now be off while the text reminder is on.
Needs Uhlaka 0.1.0-alpha.18.

## 1.1.0

Stays and people (ADR 0148): a service booked by the night, from the day of
arriving to the day of leaving, every night taken or none, its order counting
the nights; people or rooms named on a service, one a line, each its own
calendar, chosen by the visitor or the first free one, and the calendar in
the Shop showing one or everyone, a stay drawn over its days; a coupon typed
in the block where the service takes them; the owner's calendar feed (iCal),
whose address the clock writes in Settings → Bookings; a visitor cancelling a
paid booking on its page within the owner's hours, when the owner allows it,
the whole order given back by the way that paid. Needs Uhlaka 0.1.0-alpha.18.

## 1.0.0

Appointments, free or paid (ADR 0114): a type of services the shop sells
(free with no price), minutes, places at once, weekly hours, days ahead and
hours of notice; the block Book with the free times of a day as buttons; a
seat no two people take; a paid booking held until its order is paid and
released when not; Booked, Cancelled and a reminder by e-mail to the address
typed; cancelling with a button on the booking's page; the calendar in the
Shop, Bookings in My account, the column Booked, a tab of Statistics and the
booking on its order. Needs Uhlaka 0.1.0-alpha.16.
