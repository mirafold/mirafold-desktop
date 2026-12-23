import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

const require = createRequire(import.meta.url);
const requireBuilder = createRequire(require.resolve("app-builder-lib"));

test("the builder uses a patched development-only plist and round-trips property lists", async (t) => {
  const lock = require("../package-lock.json");
  const records = Object.entries(lock.packages).filter(([name]) => name.endsWith("node_modules/plist"));
  const project = path.dirname(require.resolve("../package-lock.json"));
  const entry = requireBuilder.resolve("plist");
  const installed = records.find(([name]) => entry.startsWith(path.join(project, name) + path.sep));
  assert.ok(installed, "builder resolved plist outside the locked installation");
  assert.equal(require(path.join(project, installed[0], "package.json")).version, installed[1].version);
  for (const [name, record] of records) {
    assert.equal(record.dev, true, name);
    assert.equal(record.version, "5.2.2", name);
  }

  // Exercise the builder's CommonJS imports across the change to an ESM package.
  const { savePlistFile, parsePlistFile } = require("app-builder-lib/out/util/plist");
  const root = mkdtempSync(path.join(tmpdir(), "mirafold-plist-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const file = path.join(root, "Info.plist");
  const data = { name: "A & B", settings: { enabled: false, values: [0, 1, "two"] } };
  await savePlistFile(file, data);
  assert.deepEqual(await parsePlistFile(file), data);
});

test("patched archive libraries retain the builder's create/read/extract APIs", async (t) => {
  const root = mkdtempSync(path.join(tmpdir(), "mirafold-build-dependencies-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const source = path.join(root, "source");
  mkdirSync(source);
  const content = Buffer.from("packaged bytes\n");
  writeFileSync(path.join(source, "fixture.txt"), content);
  const asar = requireBuilder("@electron/asar");
  const archive = path.join(root, "fixture.asar");
  await asar.createPackage(source, archive);
  assert.deepEqual(asar.extractFile(archive, "fixture.txt"), content);
  assert.equal(asar.statFile(archive, "fixture.txt").size, content.length);
  asar.uncacheAll();

  const tar = requireBuilder("tar");
  const tarball = path.join(root, "fixture.tar.gz");
  await tar.create({ gzip: true, file: tarball, cwd: source }, ["fixture.txt"]);
  const target = path.join(root, "unpacked");
  mkdirSync(target);
  await tar.extract({ file: tarball, cwd: target });
  assert.deepEqual(readFileSync(path.join(target, "fixture.txt")), content);
});
