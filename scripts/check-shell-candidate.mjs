#!/usr/bin/env node
// Non-publishing compatibility check. The source checkout and its production
// Shell pin stay intact; only a disposable Desktop installation uses the tgz.
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { packagedPaths, verifyPackagedPaths } from "./packaged-smoke.mjs";
import { stageTempCleanup } from "./temp-cleanup-support.mjs";

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

export function copyAllowed(file) {
  const name = path.basename(file);
  // Explicitly exclude .env, *.env, .env.*, and *.env.* before reading files.
  return name !== ".env" && !name.endsWith(".env") && !name.startsWith(".env.")
    && !name.includes(".env.") && ![".git", "node_modules", "dist", "decks"].includes(name);
}

export function packedShellFilename(report) {
  // npm 10 reports an array; npm 12 keys the same records by package name.
  const entries = Array.isArray(report) ? report : report && typeof report === "object" ? Object.values(report) : [];
  const item = entries[0];
  if (entries.length !== 1 || item?.name !== "mirafold" || !/^\d+\.\d+\.\d+$/.test(item.version)
      || item.filename !== `mirafold-${item.version}.tgz`) {
    throw new Error("expected one versioned Mirafold Shell archive");
  }
  return item.filename;
}

export function validateInstalledCandidate(metadata, shellMetadata, desktop, tarball) {
  const installedFrom = metadata.dependencies?.mirafold;
  if (shellMetadata.name !== "mirafold" || typeof installedFrom !== "string" || !installedFrom.startsWith("file:")
      || path.resolve(desktop, installedFrom.slice(5)) !== tarball) {
    throw new Error("installed Shell does not come from the supplied candidate archive");
  }
}

// A pre-release build can still have the published version number. Compare
// the browser, daemon and render server entry points before executing the app.
export function verifyCandidateEntries(candidate, appDirectory) {
  const packaged = path.join(appDirectory, "node_modules", "mirafold");
  for (const entry of ["dist/index.html", "dist-server/index.js", "dist-server/render-mcp.js"]) {
    if (!readFileSync(path.join(candidate, entry)).equals(readFileSync(path.join(packaged, entry)))) {
      throw new Error(`packaged Shell differs from the candidate at ${entry}`);
    }
  }
}

function run(command, args, cwd, capture = false) {
  const result = spawnSync(command, args, {
    cwd, encoding: "utf8", shell: false, windowsHide: true,
    stdio: capture ? ["ignore", "pipe", "inherit"] : "inherit",
    timeout: 600_000,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${path.basename(command)} ${args[0]} exited ${result.status}`);
  return result.stdout;
}

function npm(args, cwd, capture = false) {
  const cli = process.env.npm_execpath;
  if (!cli || !path.isAbsolute(cli) || path.basename(cli).toLowerCase() !== "npm-cli.js") {
    throw new Error("run this check through npm run test:shell-candidate");
  }
  return run(process.execPath, [cli, ...args], cwd, capture);
}

export function checkShellCandidate([platform, input, source]) {
  if (!["linux", "windows"].includes(platform) || (platform === "windows") !== (process.platform === "win32")) {
    throw new Error("run on the native linux or windows host");
  }
  if (!input || (input === "--source" ? !source : source !== undefined)) {
    throw new Error("usage: npm run test:shell-candidate -- linux|windows ARCHIVE.tgz|--source SOURCE_DIRECTORY");
  }
  const temporary = mkdtempSync(path.join(tmpdir(), "mirafold-shell-candidate-"));
  try {
    let tarball = path.resolve(input);
    const shell = input === "--source" ? path.join(temporary, "shell") : null;
    if (shell) {
      cpSync(path.resolve(source), shell, { recursive: true, filter: copyAllowed });
      const yarn = ["exec", "--yes", "--package=yarn@1.22.22", "--", "yarn"];
      npm([...yarn, "install", "--frozen-lockfile", "--ignore-scripts", "--non-interactive"], shell);
      npm([...yarn, "build"], shell);
      const packed = JSON.parse(npm(["pack", "--ignore-scripts", "--json", "--pack-destination", temporary], shell, true));
      tarball = path.join(temporary, packedShellFilename(packed));
    }
    const desktop = path.join(temporary, "desktop");
    mkdirSync(desktop);
    for (const name of ["src", "build", "package.json", "package-lock.json", "electron-builder.yml"]) {
      cpSync(path.join(ROOT, name), path.join(desktop, name), { recursive: true, filter: copyAllowed });
    }
    stageTempCleanup(ROOT, desktop, JSON.parse(readFileSync(path.join(desktop, "package.json"), "utf8")));
    npm(["install", "--save-exact", "--ignore-scripts", "--no-audit", "--no-fund", tarball], desktop);
    const metadata = JSON.parse(readFileSync(path.join(desktop, "package.json"), "utf8"));
    const installedShell = path.join(desktop, "node_modules", "mirafold");
    const shellMetadata = JSON.parse(readFileSync(path.join(installedShell, "package.json"), "utf8"));
    validateInstalledCandidate(metadata, shellMetadata, desktop, tarball);
    // Keep the packaged manifest a normal exact-version dependency; the tgz
    // path is a test installation detail, never a runtime dependency path.
    metadata.dependencies.mirafold = shellMetadata.version;
    writeFileSync(path.join(desktop, "package.json"), JSON.stringify(metadata, null, 2) + "\n");
    run(process.execPath, [path.join(desktop, "node_modules", "electron-builder", "cli.js"),
      platform === "windows" ? "--win" : "--linux", "--dir", "--publish", "never"], desktop);
    const paths = packagedPaths(platform, path.join(desktop, "dist"));
    verifyCandidateEntries(shell ?? installedShell, paths.appDirectory);
    const report = verifyPackagedPaths({
      platform, ...paths,
      expectedDesktopVersion: metadata.version,
      expectedShellVersion: shellMetadata.version,
    });
    process.stdout.write(JSON.stringify(report, null, 2) + "\n");
  } finally {
    rmSync(temporary, { recursive: true, force: true });
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { checkShellCandidate(process.argv.slice(2)); }
  catch (error) { process.stderr.write(`candidate check failed: ${error.message}\n`); process.exitCode = 1; }
}
