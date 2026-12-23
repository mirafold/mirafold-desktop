import { copyFileSync, mkdirSync } from "node:fs";
import path from "node:path";

// Lock-only release preparation and candidate installation run outside the
// checkout. Carry the two source files needed by the local build dependency.
export function stageTempCleanup(root, destination, metadata) {
  if (metadata.devDependencies?.rimraf !== "file:tools/temp-cleanup") return;
  const relative = path.join("tools", "temp-cleanup");
  mkdirSync(path.join(destination, relative), { recursive: true });
  // Closed file allowlist: never recursively copy local files or dotenvs.
  for (const filename of ["package.json", "index.cjs"]) {
    copyFileSync(path.join(root, relative, filename), path.join(destination, relative, filename));
  }
}
