# Changes

## 1.0.2

A text message that did not go out because its provider was down is tried again, as written: after 5, 30 and 120 minutes. Before, its next try did nothing, and the message stayed as waiting.

## 1.0.1

Works with Uhlaka 1.0.0-beta.1 and every 1.x (`uhlakaMaxVersion` 2.0.0, ADR 0141 d1). Before, the package said 0.2.0, and the first beta would have turned it off. Nothing else changed.

## 1.0.0

The first version (ADR 0153 d2): text messages for the shop and for other
extensions, sent through Twilio or SendSMS.ro with the owner's own account;
tried again at most three times; counted by month in Statistics. Needs Uhlaka
0.1.0-alpha.18 (`host.sms.send`, the question `sms.send`).
