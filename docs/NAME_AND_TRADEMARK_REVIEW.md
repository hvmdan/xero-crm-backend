# Name and trademark review — Xero CRM

**Status: EXTERNAL LEGAL ACTION REQUIRED; OWNER HAS ACCEPTED THE RISK.** The project owner decided to keep the "Xero CRM" name and accept the preliminary trademark risk. This is a preliminary, non-legal review; it does not clear the name for public release and is not legal advice.

Search date: 2026-11-28.

## Sources consulted

1. Official Xero website (https://www.xero.com/), homepage and legal footer, retrieved 2026-11-28.
2. Xero legal centre (https://www.xero.com/legal/), retrieved 2026-11-28.
3. USPTO trademark search portal (https://tmsearch.uspto.gov/search/search-information), retrieved 2026-11-28; only the portal title was accessible to this environment, not registrable results.
4. GitHub repository search API for `xero crm` (https://api.github.com/search/repositories?q=xero+crm), retrieved 2026-11-28.
5. npm registry search for `xero-crm` (https://registry.npmjs.org/-/v1/search?text=xero-crm), retrieved 2026-11-28.

Justia trademark search returned HTTP 403 and was not usable. WIPO/EUIPO full registry searches were not completed in this environment.

## Confirmed findings

- Xero Limited's official site states: "Xero", "Beautiful business" and "Your business supercharged" are trademarks of Xero Limited, with a 2026 copyright notice.
- Xero Limited operates a global accounting/payroll SaaS product using the Xero mark and maintains an app developer platform and App Store.
- GitHub search returned multiple public repositories whose names include `xero-crm`, `Xero-CRM`, `xero2crm`, `crmXeroWebhook` and similar strings. Exact names are not unique across GitHub.
- npm search returned 4,866 packages for `xero-crm`; prominent results include official Xero packages published by `eco-sdk@xero.com` (`xero-node`, `@xeroapi/xero-mcp-server`) and other third-party Xero integrations. No local package name conflict was introduced by this project; its package names remain `enterprise-crm-backend` and `crm-frontend`.

## Preliminary observations

- "Xero" is a well-known mark in accounting/business software. Combining it with "CRM" does not remove the apparent association with the Xero brand, especially for business software audiences.
- The project explicitly states it is independent and not affiliated with Xero Limited, but a disclaimer does not by itself resolve trademark risk.
- Registrability and coexistence depend on jurisdiction, goods/services classes, visual identity and use in commerce. No trademark register clearance was possible here.
- No domain registration or trademark filing was performed. Domain availability was not checked through an authoritative registrar API.

## Jurisdictions and limitations

- The official Xero footer is a global web presence; specific national registrations were not inspected.
- USPTO portal access was limited; no US registration number, status or goods/services analysis was obtained.
- EU/UK/WIPO registries were not searched.
- GitHub/npm results show naming collisions and ecosystem usage but are not trademark registers.

## Risks

- **High preliminary brand-confusion risk** from using "Xero" in a CRM product name in the same general business-software category as Xero Limited's accounting products.
- Risk of public-release pushback or a takedown/name dispute even if no immediate legal claim arises.
- Existing similarly named repositories may cause discovery ambiguity.

## Recommended next step

The owner has accepted the risk and chosen to keep the name, so no rename was performed. Legal clearance with counsel remains an external release blocker for anyone publishing the project under this name; no clearance has been obtained in this repository.
