Repo: TypeScript REST API, clean tree on `main`.

File tree (excerpt):
```
src/handlers/users.ts       // GET /users
src/handlers/orders.ts      // GET /orders
src/handlers/invoices.ts    // GET /invoices
src/types/                  // existing shared types, but no pagination type yet
test/handlers/users.test.ts
test/handlers/orders.test.ts
test/handlers/invoices.test.ts
```
Test command: `npm test -- test/handlers/<name>.test.ts`.

User request: add cursor pagination to the three list endpoints. They must all use one shared contract: a new `src/types/pagination.ts` exporting `Page<T>` ({items, nextCursor}) and `parsePageParams(query)`. Update each handler and its test to use it.
