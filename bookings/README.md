# Bookings

Appointments and stays, free or paid (ADR 0114, ADR 0148, ADR 0153).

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
   - **Booked by** the night, for rooms and stays: the visitor picks the day
     they arrive and the day they leave, every night must be free, and the
     price is counted for each night. **Arrives from** and **leaves by** are
     the hours shown on the booking.
   - **People or rooms**, one a line (such as "Ana" and "Mihai", or "Room 1"
     and "Room 2"): each has its own calendar, and the visitor chooses one
     or takes the first free.
   - **Visitors may type a coupon**: the block shows a Coupon field, and the shop's
     coupons lower the order.
   - **Prices by day or season**, one rule a line: `Sat-Sun 180`,
     `2027-06-01 to 2027-08-31 220`, `06-01 to 08-31 220` (every year),
     `06-01 to 08-31 Sat-Sun 250`. The dearest that holds wins, else the
     service's price; shown before booking, and counted by the shop from the
     same rules. A stay adds each night's price.
   - **Visitors may book it to repeat**: the block asks how often (every day,
     week or two weeks) and how many times, up to **Times it may repeat, at
     most** (12). Every date is held at once; taken ones are shown first, and
     the visitor books the rest or nothing. **A booking that repeats is
     paid** at once (one order) or each date on its own (an order each, a
     later one waiting until a day before it).
   - **Services a visitor may add after it**, one name a line (`Colour`):
     the block offers two of them; they follow the service, with the same
     person or room, and a time is offered only where all of them fit.
   - **Deposit paid when booking, in percent**: the visitor pays only that
     part (of one date with its added services, or of a stay; a series is
     paid whole). **The rest is paid** online, before the date, or at the
     place; **Days before the date the rest is asked for** (3). Then the shop
     makes an order of the rest, the whole less the deposit, so its invoice
     deducts the deposit. Online, the visitor is e-mailed their booking's
     page, which shows what is left and a button to pay it; at the place,
     mark that order paid in Shop → Orders when you take the money.
4. Settings → Bookings: the time zone, the days closed, how long a paid
   booking waits for its payment, cancelling and the reminder. If you allow
   it, a visitor may also cancel a **paid** booking within the same hours and
   get the whole order back, when the way they paid gives money back by
   itself (a card); otherwise they ask you.
5. Also in Settings → Bookings, after a minute: the **address of the calendar
   feed**. Add it to your calendar app (Google Calendar, Apple Calendar,
   Outlook) as a calendar "from the internet" to see every booking there.
   Keep it private; clear it and a new one is made.
   Below it, **a feed for each person or room**: one line each, with its own
   address, holding only that person's or room's bookings, to give each
   person the calendar of their own work. Each address is private too.

The block **Book** is on every service's page. A visitor picks a day and a
time; left without a time, or with one that is taken, they are shown the
free times of that day as buttons. Free, the booking is confirmed at once;
paid, it is held and the visitor is sent to its order, where they choose how
to pay, and it is confirmed when paid. Not paid in time, it is released.
Every booking is told by e-mail ("Booked", with a link to its page, where a
free one is cancelled with a button), with a reminder before it.

The calendar of bookings is in the admin's **Shop** group, for everyone or
one person or room, a stay drawn over each of its days. A paid booking's
time is on its order, and a refund cancels it. Members see theirs in My
account. What it keeps is not content: each booking, with the name, address
and phone given.
