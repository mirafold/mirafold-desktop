import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { closeSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rm, rmSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { test } from "node:test";
import { runInNewContext } from "node:vm";

const require = createRequire(import.meta.url);
const temp = require("temp").track();
const cleanup = createRequire(require.resolve("temp"))("rimraf");

function fixture(t) {
  const root = mkdtempSync(path.join(tmpdir(), "mirafold-temp-cleanup-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const directory = path.join(root, "literal {a,b} [brackets] space");
  mkdirSync(directory);
  return { root, directory };
}

test("temp resolves only the local literal-path cleanup adapter", () => {
  assert.equal(cleanup, require("../tools/temp-cleanup/index.cjs"));
  const lock = require("../package-lock.json");
  assert.equal(lock.packages["node_modules/rimraf"].resolved, "tools/temp-cleanup");
  assert.equal(lock.packages["tools/temp-cleanup"].name, "@mirafold/temp-cleanup");
  const oldGlobs = Object.entries(lock.packages).filter(([name, entry]) =>
    name.endsWith("node_modules/glob") && Number(entry.version?.split(".")[0]) < 14);
  assert.deepEqual(oldGlobs, []);
});

test("the installer's real temp API cleans files and directories through callbacks", async (t) => {
  const { directory } = fixture(t);
  const file = temp.openSync({ dir: directory, prefix: "file-" });
  closeSync(file.fd);
  const child = await promisify(temp.mkdir)({ dir: directory, prefix: "directory-" });
  writeFileSync(path.join(child, "contents.txt"), "owned fixture");
  assert.deepEqual(await promisify(temp.cleanup)(), { files: 1, dirs: 1 });
  assert.equal(existsSync(file.path), false);
  assert.equal(existsSync(child), false);
});

test("synchronous temp cleanup tolerates missing files and leaves junction/symlink targets intact", (t) => {
  const { root, directory } = fixture(t);
  const outside = path.join(root, "outside");
  mkdirSync(outside);
  const keep = path.join(outside, "keep.txt");
  writeFileSync(keep, "keep outside the removed tree");
  const child = temp.mkdirSync({ dir: directory, prefix: "directory-" });
  symlinkSync(outside, path.join(child, "linked-directory"), process.platform === "win32" ? "junction" : "dir");
  const file = temp.openSync({ dir: directory, prefix: "already-removed-" });
  closeSync(file.fd);
  unlinkSync(file.path);
  assert.deepEqual(temp.cleanupSync(), { files: 1, dirs: 1 });
  assert.equal(existsSync(child), false);
  assert.equal(readFileSync(keep, "utf8"), "keep outside the removed tree");
});

test("cleanup treats missing glob-shaped paths literally and preserves native path behavior", async (t) => {
  const { root: directory } = fixture(t);
  const survivor = path.join(directory, "keep-a.txt");
  writeFileSync(survivor, "keep");
  await promisify(cleanup)(path.join(directory, "keep-[ab].txt"));
  cleanup.sync(path.join(directory, "keep-{a,b}.txt"));
  assert.equal(readFileSync(survivor, "utf8"), "keep");

  // Windows treats a descendant of a file as missing; Linux reports ENOTDIR.
  // The adapter must preserve Node's behavior on the host filesystem.
  const target = path.join(survivor, "child");
  const nativeOptions = { recursive: true, force: true, maxRetries: 0 };
  const nativeError = await new Promise((resolve) => rm(target, nativeOptions, resolve));
  const error = await new Promise((resolve) => cleanup(target, { maxBusyTries: 0 }, resolve));
  assert.equal(error?.code, nativeError?.code);
  let nativeSyncError;
  try { rmSync(target, nativeOptions); } catch (error) { nativeSyncError = error; }
  if (nativeSyncError) {
    assert.throws(() => cleanup.sync(target, { maxBusyTries: 0 }), { code: nativeSyncError.code });
  } else {
    assert.doesNotThrow(() => cleanup.sync(target, { maxBusyTries: 0 }));
  }
  assert.throws(() => cleanup.sync(survivor, { glob: true }), /supports only maxBusyTries/);
  assert.equal(existsSync(survivor), true);
});

test("cleanup forwards filesystem failures unchanged through both legacy APIs", async () => {
  // Inject a filesystem failure so this contract does not depend on OS error
  // mapping or whether the runner can bypass file permissions.
  const failure = Object.assign(new Error("fixture filesystem failure"), { code: "EACCES" });
  const module = { exports: {} };
  runInNewContext(readFileSync(new URL("../tools/temp-cleanup/index.cjs", import.meta.url), "utf8"), {
    module,
    require(name) {
      assert.equal(name, "node:fs");
      return {
        rm(_target, _options, callback) { queueMicrotask(() => callback(failure)); },
        rmSync() { throw failure; },
      };
    },
  });
  const failingCleanup = module.exports;
  let callbacks = 0;
  const error = await new Promise((resolve) => failingCleanup("fixture", { maxBusyTries: 0 }, (error) => {
    callbacks += 1;
    resolve(error);
  }));
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(callbacks, 1);
  assert.equal(error, failure);
  assert.throws(() => failingCleanup.sync("fixture", { maxBusyTries: 0 }), (error) => error === failure);
});
