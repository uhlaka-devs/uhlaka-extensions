# Bookings

Appointments, free or paid (ADR 0114).

1. Turn on the shop (Settings → Shop) if any service is paid. A service with
   no price is free and needs no shop.
2. Install it in Extensions → From the list of extensions (or its signed
   file, from this repository's releases), turn it on and name its type
   ("Services" is proposed). The type sells.
3. Write a service: its price (or none, for a free one), and under Service
   **Minutes it lasts**, **Places at once** (more than one for a class),
   **Weekly hours** (`Mon-Fri 09:00-17:00; Sat 10:00-13:00`), and if you
   like every how many minutes a time starts, how many days ahead it may be
   booked (30) and how many hours of notice it needs (2).
4. Settings → Bookings: the time zone, the days closed, how long a paid
   booking waits for its payment, cancelling and the reminder.

The block **Book** is on every service's page. A visitor picks a day and a
time; left without a time, or with one that is taken, they are shown the
free times of that day as buttons. Free, the booking is confirmed at once;
paid, it is held and the visitor is sent to its order, where they choose how
to pay, and it is confirmed when paid. Not paid in time, it is released.
Every booking is told by e-mail ("Booked", with a link to its page, where a
free one is cancelled with a button), with a reminder before it.

The calendar of bookings is in the admin's **Shop** group. A paid booking's
time is on its order, and a refund cancels it. Members see theirs in My
account. What it keeps is not content: each booking, with the name, address
and phone given.
