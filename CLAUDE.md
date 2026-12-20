# Working rules for this repo

Mirafold Desktop is a **thin Electron shell** around the published `mirafold`
npm package. Read `README.md` first for the architecture; this file is the set
of rules that are easy to violate by accident. `GLOSSARY.md` is the Mirafold
product vocabulary (shell, daemon, session, viewport, …); docs and user-facing
copy here use its terms.

## The prime directive: this repo contains no product

There is no UI here, no server, no agent adapter, no protocol. All of that is
the `mirafold` package, consumed as an ordinary dependency. If a change here
starts to look like product behavior, it belongs upstream instead.

**Never vendor, patch, or fork anything out of `mirafold`.** The value of this
build is that it runs the exact artifact npm users install; a local divergence
destroys that and creates a second thing to keep in sync.

## Git workflow

- `main` is the production mirror and moves only at release time; `next` is
  staging. Normal work branches (`feature/*`, `fix/*`, `refactor/*`,
  `docs/*`) start from `next` and open pull requests back into `next`.
- **Every commit carries `Signed-off-by`** (the DCO check is required on both
  protected branches). Commit with `git commit -s`; `CONTRIBUTING.md` has a
  local hook that appends it automatically, and `git rebase --signoff`
  repairs a branch that missed it.
- A pull request stays open even after its checks pass. Complete the
  requested review and follow-up work there, then ask Kyle explicitly whether
  to merge when it appears ready. Opening the pull request or getting green
  checks is not merge approval; merge only after Kyle says yes.
- `docs/RELEASING.md` is the canonical branch and release runbook: automated
  Shell-intake releases push straight to `main` through the ruleset bypass;
  manual Desktop releases go `release/x.y.z` → PR into `main` → a signed `v*`
  tag pushed by Kyle → the `Release` workflow, then a `main` → `next` sync.

## Hard constraints

- **The daemon runs as a child process, never in-process.** Crash isolation,
  event-loop isolation, and per-folder working directories all depend on it.
  The reasoning is in `src/daemon.js`'s header; read it before proposing a
  change.
- **No preload script, no IPC, no `nodeIntegration`.** The window loads the
  daemon's page as an ordinary web page. Mirafold's security model assumes a
  plain browser context, and every bridge added here is a hole punched in it.
  Native capability belongs in the main process, which needs no bridge.
- **Never add `electron-rebuild`.** Both native modules are Node-API addons and
  load unmodified under Electron. A rebuild step would be pure liability.
- **Windows packages must be built on a Windows runner.** npm on Linux will not
  fetch the win32 platform binaries; a cross-built package installs and then
  fails on first use.

## Dependencies

Seven exact registry packages: runtime `mirafold` and `electron-updater`;
development `electron`, `electron-builder`, `@noble/hashes`, `ws`, and
`@modelcontextprotocol/sdk`. The last two are test clients for WebSocket and
render-tool protocol checks; they resolve from the test installation and are
not added to the packaged app. Do not borrow Shell's transitive dependencies.
The read-only release gate imports `@noble/hashes@2.4.0` directly to reproduce
builder blockmap digests. Builder 26.18.0 also installs its own 1.8.2 copy;
the functional blockmap checks establish compatibility across those versions.
The direct development dependency is absent from the packaged application.
Every direct package carries a real justification.

One additional development dependency, named `rimraf` for npm resolution,
points to our private `tools/temp-cleanup` package (`@mirafold/temp-cleanup`).
Only `temp@0.9.4` uses that override. Its literal-path cleanup API delegates to
Node's built-in `fs.rm`/`fs.rmSync`, preserving callback/synchronous calls and
Windows retries without the obsolete glob dependency. It has no dependencies
or install scripts and is not packaged with the app. Keep the source files
available in isolated lock-refresh and candidate-build directories through
`stageTempCleanup`; do not turn this into a general replacement for rimraf.
Remove it when the builder no longer includes `temp@0.9.4`.

A new dependency must earn its place. Prefer writing a small thing ourselves
when it's a sliver of convenience with no security-sensitive surface —
`src/login-env.js` is the worked example, replacing `fix-path`/`shell-env` with
fifteen lines. Take the dependency for genuine protocol depth, native/platform
code, a vendor SDK, or a security-hardened surface.

## Verification that actually counts

The deliverable is an installer a stranger can download and run. A dev-checkout
`npm start` proving something is a precondition, not a result.

Before calling a packaging change done:

1. Build the artifact.
2. Run it from **outside** the dev checkout, with `node_modules` out of the
   picture.
3. Exercise **both native modules**, since they're what packaging most often
   breaks: run a `!` shell command (that's `node-pty`), and open the file tree
   and edit a file externally to see it update (that's `@parcel/watcher`).
4. Quit, then check for orphans — no daemon, no agent CLI left running.

## The size question, already settled

The app is ~300 MB because the Claude and Codex SDKs each bundle a full agent
binary. That is not waste and not a packaging mistake — it is what lets the app
work without a separately installed CLI. It cannot be trimmed from this repo
without changing upstream. Don't re-derive this.

## Signing

Direct Windows downloads ship unsigned by decision. SmartScreen can warn about
an unrecognized file or publisher; device policy determines whether a per-file
continuation is offered. A conventional signature would establish the
publisher but would not guarantee an immediate reputation-free launch. The
planned Microsoft Store package is a separate, currently unimplemented target
that would receive free Store signing and Store-managed updates.

macOS is not built or supported. Apple documents a manual override for an app
from an unidentified developer, so do not describe unsigned Mac software as
categorically impossible to open. A normal supported direct Mac release would
require Developer ID signing, notarization, packaging, and real-Mac testing.
