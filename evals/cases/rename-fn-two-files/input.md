Repo: TypeScript library `datekit`, clean tree on `main`.

File tree (excerpt):
```
src/format.ts          // exports fmtDate()
src/index.ts           // re-exports fmtDate from ./format
test/format.test.ts    // imports fmtDate from ../src/format
package.json
```
Test command: `npm test` (vitest, about 2 s).

User request: rename `fmtDate` to `formatDate` everywhere. It is only used in these files; nothing outside the package imports it yet.
