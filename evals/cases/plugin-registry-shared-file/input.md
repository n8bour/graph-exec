Repo: TypeScript exporter library, clean tree on `main`.

File tree (excerpt):
```
src/plugins/index.ts       // registry: imports every plugin and calls register() on it
src/plugins/types.ts       // Plugin interface (already defined, do not change)
src/plugins/csv.ts         // existing plugin
test/plugins/csv.test.ts
```
Test command: `npm test -- test/plugins/<name>.test.ts`; `npm test` runs everything.

User request: add four new export plugins: json, xml, yaml and ndjson, each in src/plugins/<name>.ts with test/plugins/<name>.test.ts, following csv.ts. Every plugin has to be registered in src/plugins/index.ts so that `listPlugins()` returns all five.
