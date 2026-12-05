Repo: TypeScript API client `acme-sdk`, clean tree on `main`. About 90 source files overall, but only two matter here.

File tree (excerpt):
```
src/http/client.ts      // fetch wrapper, calls retryWithBackoff() around every request
src/http/retry.ts       // retryWithBackoff(), isRetryable(), backoff delays
src/http/client.test.ts // already covers retry behaviour via a mock server
src/resources/...       // 40+ resource modules, they only call client.request()
src/index.ts
package.json
```
Test command: `npm test` (vitest).

User request: overhaul our retry strategy. Switch from fixed delays to exponential backoff with full jitter, cap it at 5 attempts, honour the `Retry-After` header on 429 and 503, and stop retrying non-idempotent POSTs unless the caller passes `idempotencyKey`. The resource modules must keep working unchanged. Existing tests should stay green.
