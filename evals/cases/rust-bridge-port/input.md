Repo: Rust workspace `tactical-architect` that also contains 24 JavaScript dev scripts under bridge/dev/*.mjs, clean tree on a feature branch.

File tree (excerpt):
```
crates/core/src/lib.rs
crates/bridge-cli/Cargo.toml          // new crate, to be created
crates/bridge-cli/src/main.rs         // clap entry point + subcommand registry, to be created
crates/bridge-cli/src/client.rs       // shared TCP client for the game plugin on 127.0.0.1:27029, to be created
crates/bridge-cli/src/enumerate.rs    // new: port of bridge/dev/enum-*.mjs
crates/bridge-cli/src/setpiece.rs     // new: port of bridge/dev/setpiece-*.mjs
crates/bridge-cli/src/recruit.rs      // new: port of bridge/dev/recruit-*.mjs
crates/bridge-cli/src/tactic.rs       // new: port of bridge/dev/tactic-*.mjs (writes to the live game, needs --yes)
bridge/dev/                           // 24 .mjs scripts; delete the whole directory at the end
bridge/README.md                      // documents the scripts
Cargo.toml                            // workspace manifest, add the new crate
```
Test command: `cargo test -p bridge-cli`; `cargo clippy -p bridge-cli -- -D warnings`.

User request: migrate the bridge dev scripts to a Rust CLI crate `bridge-cli`: enumerate, setpiece, recruit and tactic subcommands, all through one shared client module. When they work, delete the bridge/dev/ directory and update bridge/README.md. Port only the bridge scripts, nothing else.
