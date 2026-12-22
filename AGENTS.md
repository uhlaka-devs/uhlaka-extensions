# AGENTS.md — uhlaka-extensions

For every agent working here. The project's rules are in the program's
repository, `uhlaka-devs/uhlaka` (`AGENTS.md`, `docs/adr/`); the decisions for
this repository are ADR 0095 and ADR 0096 there.

- **Layout.** One folder per extension at the root, `courier/` shared,
  `test/` for the tests that need the program, `uhlaka/` the program as a
  submodule. Never edit `uhlaka/` here: change the program in its repository,
  then move the submodule.
- **Imports.** An extension imports its own folder, `courier/`, packages and
  `@uhlaka/sdk`, never the program's sources. Only `test/` and `scripts/`
  import from `uhlaka/`.
- **Versions (ADR 0096 d6).** Any change to an extension that ships raises its
  manifest's `version` and adds `## <version>` at the top of its
  `CHANGELOG.md` (`bun scripts/check-changelogs.ts`). A release is the tag
  `<name>-v<version>`.
- **Program versions (ADR 0096 d4).** `uhlakaMinVersion` is the first version
  of the program an extension needs; every manifest says
  `uhlakaMaxVersion` itself: `2.0.0`, since the program keeps the extension
  contract from 1.0.0-beta.1 until 2.0.0 (ADR 0141 d1). The packing tool of
  an older program would write `0.2.0`, which beta 1 refuses.
- **Signing (ADR 0096 d2).** Only the release workflow signs, with the secret
  `UHLAKA_EXTENSION_KEY`. No key file is ever committed (`*.key.json` is
  ignored).
- **Before pushing:** `bun --cwd=uhlaka install`, `bun install`,
  `bun run check`. Tests run through `bun scripts/test.ts`, which leaves out
  the program's own.
- **Coverage.** CI fails when the extensions' code is under 96% of its lines,
  one file under 85%, or a file of an extension is loaded by no test
  (`scripts/coverage.ts`). Measure it with
  `bun scripts/test.ts --coverage --coverage-reporter=lcov --coverage-dir=coverage`,
  then `bun run coverage`. A new extension comes with its tests.
- **Language.** Everything here is in English.
