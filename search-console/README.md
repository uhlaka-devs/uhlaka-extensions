# Google Search Console

What people searched for when Google showed the site, and the pages they
found: clicks, times shown and average position, as a tab of **Statistics**
(ADR 0129; before, ADR 0077 d3 in the program).

1. In Google Cloud, create a project, turn on the **Google Search Console
   API**, and create a service account; download its key as JSON.
2. In Search Console, open the site's property, go to **Settings → Users and
   permissions**, and add the service account's e-mail with the permission
   **Restricted**.
3. Install the extension (Extensions → From the list of extensions), turn it
   on, and in **Settings → Google Search Console** paste the whole JSON file
   as the key and write the property: the site's address with its last `/`
   (`https://example.com/`), or `sc-domain:example.com` for a domain
   property.

The report ends three days ago, because Google counts the last days late.
Each report asked is kept an hour, so opening the tab again does not ask
Google again. The extension reaches only `oauth2.googleapis.com` and
`www.googleapis.com`, and sends Google nothing but the asking.
