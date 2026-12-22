# Changes

## 1.0.1

Works with Uhlaka 1.0.0-beta.1 and every 1.x (`uhlakaMaxVersion` 2.0.0, ADR 0141 d1). Before, the package said 0.2.0, and the first beta would have turned it off. Nothing else changed.

## 1.0.0

Google Search Console as an extension (ADR 0129), moved out of the program,
where it was since ADR 0077: what people searched for when Google showed the
site and the pages they found, read with a service account of the owner's.
The key and the property are added in Settings → Google Search Console; the
report is a tab of Statistics, for the last 7, 30 or 365 days Google has
counted, with the clicks and the times shown each day, and kept an hour.
