Repo: Express + TypeScript API, clean tree on `main`.

File tree (excerpt):
```
src/routes/index.ts         // mounts all routers
src/routes/health.ts        // existing GET /health -> 200 ok
src/services/db.ts          // exports pingDb(): Promise<boolean>
test/routes/health.test.ts
package.json
```
Test command: `npm test`.

User request: add GET /health/ready that returns 503 until pingDb() succeeds and 200 afterwards, next to the existing /health route, with tests.
