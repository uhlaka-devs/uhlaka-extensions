# Changes

## 1.0.0

The first version (ADR 0122 d5, d8). Each invoice and credit note the site
makes itself goes to ANAF's e-Factura, written under CIUS-RO 1.0.1:
`uploadb2c` for a person, `upload` for a company, `extern=DA` for a buyer
abroad. The order says where it is: sending, sent with its upload index,
accepted with ANAF's signed ZIP kept on the order, refused with ANAF's
reasons, or not sent. Signing in once with the owner's certificate
(OAuth at logincert.anaf.ro), the tokens renewed by themselves. ANAF's test
environment can be chosen. Needs Uhlaka 0.1.0-alpha.18 (`host.invoices.sent`).
Tried against ANAF as its documentation describes it; not yet with a real
certificate.
