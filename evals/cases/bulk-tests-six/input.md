Repo: TypeScript utility library, clean tree on `main`.

File tree (excerpt):
```
src/array/chunk.ts        (no test)
src/array/unique.ts       (no test)
src/string/slugify.ts     (no test)
src/string/truncate.ts    (no test)
src/number/clamp.ts       (no test)
src/number/round.ts       (no test)
src/index.ts
vitest.config.ts
package.json
```
Test command: `npx vitest run <file>` for one test file.

User request: none of these six pure functions has tests. Add a vitest file next to each (same name, `.test.ts`) covering normal input, edge cases and invalid input. Do not change the source files.
