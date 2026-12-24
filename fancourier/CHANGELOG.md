# Changes

## 1.1.4

An AWB that Fan Courier made but whose answer was lost on the way (the connection dropped, the server stopped) is found and taken over at the next try, by the button or by itself, instead of a second one being made. When Fan Courier cannot say whether the order has an AWB, none is made and the order's button says so. The reference on the AWB is now the order's number and the end of its id (`order-1042-9f3c2a7b1d5e`), so that it belongs to one order only.

## 1.1.3

An AWB asked for twice at the same moment, by the button and by itself or by a button pressed twice, is made once: the second waits for the first and shows it. Needs Uhlaka 0.1.0-alpha.18 (`host.claim`, ADR 0110 d6).

## 1.1.2

Works with Uhlaka 1.0.0-beta.1 and every 1.x (`uhlakaMaxVersion` 2.0.0, ADR 0141 d1). Before, the package said 0.2.0, and the first beta would have turned it off. Nothing else changed.

## 1.1.1

Published from `uhlaka-extensions`, signed with Uhlaka's key (ADR 0096). Works
with Uhlaka 0.1.x (`uhlakaMaxVersion` 0.2.0). Nothing else changed.

## 1.1.0

The last version released from the program's repository, unsigned.
