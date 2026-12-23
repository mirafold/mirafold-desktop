import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { test } from "node:test";
import path from "node:path";
import { copyAllowed, packedShellFilename, validateInstalledCandidate, verifyCandidateEntries } from "../scripts/check-shell-candidate.mjs";

test("candidate copies reject every dotenv family and local artifacts by name", () => {
  for (const name of [".env", "service.env", ".env.local", "service.env.production", ".git", "node_modules", "dist", "decks"]) {
    assert.equal(copyAllowed(name), false, name);
  }
  for (const name of ["package.json", "package-lock.json", "src", "build", "electron-builder.yml", "environment.js"]) {
    assert.equal(copyAllowed(name), true, name);
  }
});

test("candidate pack output accepts npm 10/12 shapes and requires a single exact Shell filename", () => {
  const shell = { name: "mirafold", version: "0.10.0", filename: "mirafold-0.10.0.tgz" };
  assert.equal(packedShellFilename([shell]), shell.filename);
  assert.equal(packedShellFilename({ mirafold: shell }), shell.filename);
  for (const report of [null, [], [shell, shell], { a: shell, b: shell },
    [{ ...shell, name: "different-package" }], [{ ...shell, filename: "../outside.tgz" }],
    [{ ...shell, filename: "mirafold-0.9.1.tgz" }], [{ ...shell, version: "../outside" }]]) {
    assert.throws(() => packedShellFilename(report), /expected one versioned Mirafold/);
  }
});

test("candidate identity rejects an unrelated archive that leaves the old Shell installed", () => {
  const desktop = path.resolve("fixture-desktop");
  const archive = path.resolve(desktop, "../candidate.tgz");
  const shell = { name: "mirafold" };
  const manifest = (mirafold) => ({ dependencies: { mirafold } });
  assert.doesNotThrow(() => validateInstalledCandidate(manifest("file:../candidate.tgz"), shell, desktop, archive));
  assert.doesNotThrow(() => validateInstalledCandidate(manifest(`file:${archive}`), shell, desktop, archive));
  for (const pin of [undefined, "0.9.1", "file:../different.tgz", "https://example.invalid/candidate.tgz"]) {
    assert.throws(() => validateInstalledCandidate(manifest(pin), shell, desktop, archive), /supplied candidate archive/);
  }
  assert.throws(() => validateInstalledCandidate(manifest("file:../candidate.tgz"), { name: "unrelated" }, desktop, archive),
    /supplied candidate archive/);
});

test("a packaged Shell with the same version must match all three candidate entry points", (t) => {
  const root = mkdtempSync(path.join(tmpdir(), "mirafold-candidate-entries-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const candidate = path.join(root, "candidate");
  const app = path.join(root, "app");
  const packaged = path.join(app, "node_modules", "mirafold");
  const entries = ["dist/index.html", "dist-server/index.js", "dist-server/render-mcp.js"];
  for (const dir of [candidate, packaged]) {
    for (const entry of entries) {
      mkdirSync(path.dirname(path.join(dir, entry)), { recursive: true });
      writeFileSync(path.join(dir, entry), entry);
    }
    writeFileSync(path.join(dir, "package.json"), '{"name":"mirafold","version":"0.10.0"}');
  }
  verifyCandidateEntries(candidate, app);
  for (const entry of entries) {
    writeFileSync(path.join(packaged, entry), "other build");
    assert.throws(() => verifyCandidateEntries(candidate, app), { message: `packaged Shell differs from the candidate at ${entry}` });
    writeFileSync(path.join(packaged, entry), entry);
  }
});
