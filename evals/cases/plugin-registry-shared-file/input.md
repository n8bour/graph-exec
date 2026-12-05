Repo: TypeScript exporter library, clean tree on `main`.

File tree (excerpt):
```
src/plugins/index.ts       // registry: imports every plugin and calls register() on it
src/plugins/types.ts       // Plugin interface (already defined, do not change)
src/plugins/csv/           // existing plugin, ~400 lines over 4 files:
  writer.ts                //   streaming writer (backpressure, 1M+ rows)
  escape.ts                //   quoting and escaping rules
  schema.ts                //   field mapping, type coercion, option validation
  index.ts                 //   plugin entry
test/plugins/csv/*.test.ts // ~45 tests
```
Test command: `npm test -- test/plugins/<name>`; `npm test` runs everything.

User request: add four new export plugins, json, xml, yaml and ndjson, each a full plugin like csv: its own folder src/plugins/<name>/ with a streaming writer, the format's escaping rules, schema mapping and option validation, plus tests in test/plugins/<name>/. Every plugin has to be registered in src/plugins/index.ts so that `listPlugins()` returns all five.
