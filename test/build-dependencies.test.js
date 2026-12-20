import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

const require = createRequire(import.meta.url);
const requireBuilder = createRequire(require.resolve("app-builder-lib"));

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
