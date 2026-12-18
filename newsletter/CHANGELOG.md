# Changes

## 1.1.0

Lists, a time and HTML (ADR 0147): the owner may name lists in Settings →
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
