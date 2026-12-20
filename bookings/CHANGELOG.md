# Changes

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
