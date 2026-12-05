Repo: TypeScript CLI `forge`, clean tree on `main`.

File tree (excerpt):
```
src/cli/index.ts                 // builds the commander program, registers every command
src/cli/commands/init.ts         // existing
src/cli/commands/init.test.ts
src/cli/commands/lint.ts         // new
src/cli/commands/lint.test.ts
src/cli/commands/pack.ts         // new
src/cli/commands/pack.test.ts
src/cli/commands/publish.ts      // new
src/cli/commands/publish.test.ts
src/cli/commands/doctor.ts       // new
src/cli/commands/doctor.test.ts
```
Test command: `npx vitest run <file>`.

User request: add four subcommands, lint, pack, publish and doctor, each in its own file under src/cli/commands/ with a test, and register all of them in src/cli/index.ts so `forge --help` lists them. The command contracts are independent of each other.
