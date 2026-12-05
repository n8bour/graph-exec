Repo: TypeScript monorepo, clean tree on `main`.

File tree (excerpt):
```
src/shared/workspace.ts          // new: the Workspace type and helpers, replacing src/shared/account.ts
src/shared/account.ts            // to be deleted once nothing imports it
src/api/routes/accounts.ts
src/api/routes/billing.ts
src/api/middleware/tenant.ts
src/web/pages/AccountSettings.tsx
src/web/pages/AccountBilling.tsx
src/web/components/AccountSwitcher.tsx
src/worker/jobs/accountExport.ts
src/worker/jobs/accountCleanup.ts
src/db/models/account.ts
src/db/models/membership.ts
```
Test command: `npm run typecheck` after every change; `npm test -- <path>` for tests.

User request: rename the Account concept to Workspace across the API, web, worker and db layers (about 12 files across four subsystems). Create src/shared/workspace.ts first as the single source of the type; every other file then switches over to it. The tests and typecheck must pass at the end.
