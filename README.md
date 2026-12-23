# Uhlaka's extensions

The extensions Uhlaka publishes: payments (Stripe, NETOPIA), couriers (Fan
Courier, Sameday, Cargus), invoices by Romanian accounting software (Oblio), Romania's e-Factura for the invoices Uhlaka makes,
courses, subscriptions, bookings, text messages (Twilio, SendSMS.ro), a newsletter, Google Search Console, AI writing help, the pages on which volunteers translate Uhlaka, and fourteen more ready-made sites (three packs, data only). Each is released on its own, signed with
Uhlaka's key, and listed for every site
([ADR 0096](https://github.com/uhlaka-devs/uhlaka/blob/main/docs/adr/0096-extensions-signed-listed-and-in-their-own-repository.md)).

An owner installs and updates them in the admin, in **Extensions → From the
list of extensions**. Nothing updates by itself.

| Folder | What it is |
|---|---|
| `<name>/` | One extension: `manifest.json`, its code (`index.ts`), `CHANGELOG.md`, its own tests in `test/` |
| `sites-…/` | Ready-made sites (ADR 0123 p3): a manifest and content files in `sites/`, no code |
| `courier/` | Code the three couriers share; not an extension |
| `test/` | The tests that need the program: each extension packed, installed and run by it |
| `uhlaka/` | The program, as a git submodule: its packing tool, its manifest reader, its runner |
| `scripts/` | The release: pack and sign, the entry in the list, the list |

## Work on them

```sh
git clone --recurse-submodules https://github.com/uhlaka-devs/uhlaka-extensions
bun --cwd=uhlaka install
bun install
bun run check            # types, changelogs, tests (bun scripts/test.ts, not the program's)
```

An extension imports only its own folder, `courier/`, packages and
`@uhlaka/sdk` (the program's `sdk/`, MIT): the host's type and `testHost`, a
host kept in memory for its tests
([ADR 0095](https://github.com/uhlaka-devs/uhlaka/blob/main/docs/adr/0095-extensions-ready-for-a-repository-of-their-own.md)).
When the program changes what an extension may do, move the submodule to that
commit in the same pull request.

## Release one

1. Raise its `version` in `manifest.json` and add `## <version>` at the top of
   its `CHANGELOG.md`, saying what changed: the admin shows it before an
   update.
2. Merge, then push the tag `<name>-v<version>` (`stripe-v1.2.0`), or run the
   Release workflow from the Actions tab with that tag: it releases `main` and
   makes the tag there.

The workflow packs it with the program's tool, signs it with Uhlaka's key
`uhlaka-2026` (the secret `UHLAKA_EXTENSION_KEY`; fingerprint
`7158 acff 61a7 d023 5622 71b1 3a59 e4bf`, which the admin shows as
"Signed by Uhlaka"),
publishes the file, its SHA-256 and its entry, and makes the list again:
`catalog.json` in the release `catalog`.

## Licence

MIT ([LICENSE](LICENSE)); the program is AGPL-3.0. An extension you start from
these may carry any licence.
