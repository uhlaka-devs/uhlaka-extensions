# Changes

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
