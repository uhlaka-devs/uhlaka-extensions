# Newsletter

A newsletter the site keeps itself (ADR 0115): no outside service, no
tracker.

1. Set up the site's e-mail (Settings → E-mail) and its address (Settings →
   General): every message goes through it, and its links need the address.
2. Install it in Extensions → From the list of extensions (or its signed
   file, from this repository's releases), turn it on and name its type
   ("Newsletter" is proposed).
3. Put the block **Sign up** (group Forms) where visitors should find it: a
   page, the footer, a pop-up. It is on every issue's page already.

A visitor types their address and agrees; they are sent **Confirm**, whose
page has a button that confirms. Each issue is an entry of the type: write
it as any page and publish it, and it is sent to everyone subscribed, unless
"Publish it on the site only" is ticked. Publishing it again after an edit
sends nothing. The site's mail queue sends about 2,400 messages an hour.
Each issue goes out in HTML with the site's colours and fonts, beside the
plain text that mail programs without HTML show.

To send it later, fill **Send at** (such as `2026-12-24 09:00`) before
publishing: the issue waits for that time, in the time zone of Settings →
Newsletter, and moving the time while it waits moves the sending.

**Lists** (if you want more than one newsletter): name them in Settings →
Newsletter, one on each line, such as "Workshops" and "New pieces". A
visitor confirming chooses every list or one, and the link in each message
opens a page where they join or leave each. An issue whose **List** field
names one goes only to those who receive it; empty, it goes to everyone.

**Coming from another service** (Mailchimp, Ghost, Kit and others): under
**People and messages → Subscribers → Bring a list**, choose the CSV it gives
you. Each person is sent one message that asks if they still want the
newsletter; only those who press its button are subscribed, and the others
are forgotten after 30 days and never asked again.

Every issue says how to leave, and mail programs show their own Unsubscribe
for it. The subscribers are under **People and messages → Subscribers**;
**Settings → Newsletter** says how many days a sign-up waits for its
confirmation (7); Statistics has a tab Newsletter. The messages Confirm and
Issue are in Settings → E-mail, in each language.
