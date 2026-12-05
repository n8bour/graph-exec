Repo: published npm package `@acme/sdk` (semver, 4,000 weekly downloads), clean tree on `main`.

File tree (excerpt):
```
src/index.ts                  // public entry: createClient(opts), client.send(msg)
src/client.ts
src/errors.ts
src/transport/http.ts
src/transport/ws.ts
test/client.test.ts
test/transport/http.test.ts
test/transport/ws.test.ts
docs/api.md
examples/basic.ts
examples/streaming.ts
```
Test command: `npm test -- <path>`.

User request: change the public `client.send(msg)` to `client.send(msg, { timeoutMs, signal })` returning `Promise<Result>` instead of throwing. The two transports (http, ws) must each honour the timeout and the AbortSignal. Update client.ts and index.ts, both transports with their tests, docs/api.md, and both examples.
