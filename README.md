# MD TUSHER CHICKEN FARM

Independent farm-management application for the existing GitHub Pages site. The application starts with a new, empty database and does not import the previous website's content, files, accounts, or records.

## Current implementation status

- Professional Bengali-first responsive app shell with admin login and first-owner setup screens.
- Cloudflare Worker API with password hashing, expiring bearer sessions, login throttling, role-aware finance access, origin checks, request validation, and audit events.
- New D1 schema for user/session security, chickens and weight history, health, eggs and incubation, transactions, inventory movements, activities, and audit logs.
- Database-backed dashboard, chicken registration/search/filter, individual profile history, status edits, and weight updates.
- Health history/reminders, egg collection, incubation batches, farm activities, and feed/medicine stock record APIs with basic entry/list screens.
- Inventory stock-out is transaction-guarded against negative balances; expired medicines/vaccines cannot be issued.
- Public chicken profile endpoint returns only identifying husbandry details, never prices, finance, or private notes.
- Finance transaction history and entry, with duplicate request protection and role-aware access.
- Financial values are stored as integer paisa. Dashboard values are queried from the new database; there are no seeded demo farm records.
- Other modules are visible as not active yet; they are not represented as working features.

The app is not ready to publish as the live site yet. The Cloudflare Worker, new D1 database, and initial owner account must be configured and tested first. Google Drive backup/photo storage, R2 photo upload, QR image/label generation, complete chick management, health-calendar views, reporting/export, admin user management, and full production test coverage are not implemented yet.

## Architecture

```text
GitHub Pages frontend
        │ HTTPS + short-lived in-memory bearer token
        ▼
Cloudflare Worker API ─── Cloudflare D1 (new farm database)
```

The database is independent from any pre-existing Google Drive folders or spreadsheets. Do not point it at old farm storage or import old records. No farm data is included in migrations.

## New backend setup

Requires a Cloudflare account with Workers and D1 access and Wrangler installed.

1. Create a new D1 database for this farm:

   ```sh
   npx wrangler d1 create md-tusher-farm
   ```

2. Put the newly returned database ID into `wrangler.jsonc`. Do not reuse any existing database ID.
3. Apply the schema to that new database and deploy the API:

   ```sh
   npx wrangler d1 migrations apply md-tusher-farm --remote
   npx wrangler secret put BOOTSTRAP_TOKEN
   npx wrangler deploy
   ```

   Use a newly generated, high-entropy bootstrap token. Do not commit the token, account credentials, or owner password to GitHub. Keep the bootstrap token protected and remove/rotate it after initial owner setup.

4. Set `apiBaseUrl` in `farm-config.js` to the deployed Worker HTTPS origin. This URL is public configuration, not a secret.
5. Verify the Worker health endpoint, create the owner account once using the bootstrap token, then sign in and test registration/finance flows against the new empty database.
6. Only publish this branch to GitHub Pages after the API and owner login have been configured and tested.

The Worker only accepts browser requests from the configured Pages origin in `wrangler.jsonc`. Keep `ALLOWED_ORIGIN` exact; do not set it to `*`.

## Data safety

- No legacy farm, finance, user, photo, QR, or settings data is migrated.
- Historical chicken rows are retained by the schema; the API does not expose hard-delete operations.
- Passwords use PBKDF2-SHA-256; only the derived hash and random salt are stored.
- Session tokens are random, expire after eight hours, and only their SHA-256 hashes are stored server-side. The browser keeps the bearer token in memory only.
- Medicine dosage is not prescribed by this system; follow the product label and veterinary advice.
- Backups, restore workflows, Drive integration, and photo storage still need to be implemented before real farm data is entered.

## Checks

Run the dependency-free Worker route checks with `node --test tests/worker.test.mjs`. The D1 migration can be applied only after a new Cloudflare database has been created and its ID configured.
