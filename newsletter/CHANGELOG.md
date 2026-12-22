# Changes

## 1.2.0

Bring a list from another service (ADR 0159): Subscribers has a tab for the
CSV of Mailchimp, Ghost, Kit and others. Each person is sent one message,
"Keep receiving", and becomes a subscriber only by its button; one who does
not press it in 30 days is forgotten and never asked again. Those the file
says left or bounced are not brought, nor anyone who left here. Needs Uhlaka
0.1.0-alpha.18 with ADR 0159.

## 1.1.2

An address is kept for a member signed in only when it is their account's
own, or once they confirm it from the link sent to it, signed in. Before, an
address typed by a member signed in was tied to their account even when it
was someone else's.

## 1.1.1

Works with Uhlaka 1.0.0-beta.1 and every 1.x (`uhlakaMaxVersion` 2.0.0, ADR 0141 d1). Before, the package said 0.2.0, and the first beta would have turned it off. Nothing else changed.

## 1.1.0

Lists, a time and HTML (ADR 0148): the owner may name lists in Settings →
Newsletter, one a line; confirming chooses every list or one, and the page
each message links to joins or leaves each list, the last one left leaving
the newsletter; an issue may go to one list only. "Send at" holds an issue,
published, until a time read in the settings' time zone (Europe/Bucharest by
default), read again each minute so the owner may move it. Each issue is
sent in HTML too, drawn by the program in the site's look, beside its plain
text. Needs Uhlaka 0.1.0-alpha.18.

## 1.0.0

A newsletter kept by the site (ADR 0115): issues as a dated type, each a
page of the site; the block Sign up, with its consent kept and double opt-in
by a button on the page "Confirm" links to; each issue sent when it is first
published, unless kept on the site only, a batch a minute through the site's
mail queue, with its title and words and where to leave; leaving by a button
or the mail program's own Unsubscribe (RFC 8058); sign-ups never confirmed
forgotten; Subscribers under People, Settings → Newsletter, Newsletter in My
account and in "download my data", the column Sent, a tab of Statistics.
Needs Uhlaka 0.1.0-alpha.16.
