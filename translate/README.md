# Translate

Volunteers translate Uhlaka's words on uhlaka.org itself
([ADR 0164](https://github.com/uhlaka-devs/uhlaka/blob/main/docs/adr/0164-volunteers-translate-on-uhlaka-org.md)).
Made for that site; another site gains nothing from it, unless it keeps texts
in a GitHub repository laid out as
[`uhlaka-languages`](https://github.com/uhlaka-devs/uhlaka-languages) is.

1. Install it in Extensions → From the list of extensions, and turn it on.
   Visitor accounts must be on (People → Visitors).
2. In Settings → Translate → Languages, press **Bring the texts now**. After
   that they are brought every six hours.
3. In **Reviewers**, add who approves each language: the e-mail of their
   account on the site, and the languages (`fr, pt-BR`).
4. Link to `/_/x/translate/languages` from the site's menu.

| Address | What it is |
|---|---|
| `/_/x/translate/languages` | Every language, how much is translated and how much people reviewed |
| `/_/x/translate/work?language=fr` | A language's parts; the texts of one, each with a field; a search |
| `/_/x/translate/review?language=fr` | What waits for a reviewer |
| `/_/x/translate/export?language=fr` | What people approved, as JSON, 500 at a time (`offset`); no names |

The site only reads the repository, with no key. The repository's `sync`
workflow reads the export, checks it again and commits it; its `release`
workflow makes the signed packs.
