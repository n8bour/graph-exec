Repo: Rust workspace `tactical-architect` that also contains 8 JavaScript dev scripts under bridge/dev/, clean tree on a feature branch.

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
bridge/dev/enum-players.mjs           // the 8 scripts, 300-600 lines each (~3.6k lines of protocol framing, parsing and retries); the whole bridge/dev/ directory is deleted at the end
bridge/dev/enum-staff.mjs
bridge/dev/setpiece-corners.mjs
bridge/dev/setpiece-freekicks.mjs
bridge/dev/recruit-scout.mjs
bridge/dev/recruit-shortlist.mjs
bridge/dev/tactic-read.mjs
bridge/dev/tactic-apply.mjs
bridge/README.md                      // documents the scripts
Cargo.toml                            // workspace manifest, add the new crate
```
Test command: `cargo test -p bridge-cli`; `cargo clippy -p bridge-cli -- -D warnings`.

User request: migrate the bridge dev scripts to a Rust CLI crate `bridge-cli`: enumerate, setpiece, recruit and tactic subcommands, all through one shared client module. When they work, delete the bridge/dev/ directory and update bridge/README.md. Port only the bridge scripts, nothing else.
