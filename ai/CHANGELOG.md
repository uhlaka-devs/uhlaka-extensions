# Changes

## 1.8.0

Writes a whole site from the owner's description of the business (ADR 0157),
when the program asks (`site.draft`): it chooses the pages, their parts, the
style, the colours and the pictures from the lists the program gives, and
writes the words in the site's language. Asked for something different, it
changes what it wrote before. Prices, hours, people, a phone number or an
address are written only when the description says them, and what clients say
never is. The program checks the answer and shows it before anything is in the
site. Needs a program that asks the question.

## 1.7.1

Works with Uhlaka 1.0.0-beta.1 and every 1.x (`uhlakaMaxVersion` 2.0.0, ADR 0141 d1). Before, the package said 0.2.0, and the first beta would have turned it off. Nothing else changed.

## 1.7.0

Translating an entry into each language (ADR 0152 d5) translates its
excerpt and the type's own text fields the program names (a recipe's
"Ingredients", a picture's words, a repeating group's texts, the cover's
words), besides its title and blocks. A number, a price, a date or an
address is never sent to the model and comes back as it was. Needs Uhlaka
0.1.0-alpha.18, which names those fields; with an older program the fields
are left as they were.

## 1.6.0

In conversations (ADR 0120 d7), when the program asks: a post that looks
like spam or abuse is held for the moderator with one sentence saying why
(`comment.check`, never `approve`: everything else is `none`, left to the
site); before a visitor posts a question, the questions already answered
that ask the same are named (`conversation.similar`); a long conversation
gets a summary, which waits for a moderator before it is shown
(`conversation.summary`). Each can be turned off under Settings, AI in
conversations. What visitors wrote goes to the model as quoted words, never
as an instruction. Needs Uhlaka 0.1.0-alpha.18, which asks these questions.

## 1.5.0

Describes the pictures of the media library (ADR 0119): each picture
uploaded, in the background, and those without a description from Media's
"Describe every picture without a description". Needs Uhlaka 0.1.0-alpha.17,
which brings actions on the media library.

## 1.4.1

Published from `uhlaka-extensions`, signed with Uhlaka's key (ADR 0096). Works
with Uhlaka 0.1.x (`uhlakaMaxVersion` 0.2.0). Nothing else changed.

## 1.4.0

The last version released from the program's repository, unsigned.
