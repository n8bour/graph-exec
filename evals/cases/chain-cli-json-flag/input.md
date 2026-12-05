Repo: Rust CLI `tally`, clean tree on `main`.

File tree (excerpt):
```
src/main.rs        // clap args struct: Args { path, top }
src/count.rs       // fn count(path) -> Vec<Entry>
src/render.rs      // fn render_table(&[Entry]) -> String
src/lib.rs
tests/cli.rs       // runs the binary and checks stdout
README.md          // documents flags
Cargo.toml
```
Test command: `cargo test`.

User request: add a `--json` flag that prints the entries as a JSON array instead of the table. It needs: the flag in main.rs, a `render_json` function in render.rs that main.rs calls, a test in tests/cli.rs, and a line in README.md.
