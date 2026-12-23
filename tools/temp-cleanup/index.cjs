// Scoped to temp@0.9.4, which passes literal paths and maxBusyTries only.
// Node owns recursive removal and Windows retries; no path is parsed as a glob.
const { rm, rmSync } = require("node:fs");

function removalOptions(options = {}) {
  if (!options || typeof options !== "object" || Array.isArray(options)
      || Object.keys(options).some((key) => key !== "maxBusyTries")) {
    throw new TypeError("temp cleanup supports only maxBusyTries");
  }
  return { recursive: true, force: true, maxRetries: options.maxBusyTries ?? 3, retryDelay: 100 };
}

function cleanup(target, options, callback) {
  if (typeof options === "function") {
    callback = options;
    options = undefined;
  }
  return rm(target, removalOptions(options), callback);
}

cleanup.sync = (target, options) => rmSync(target, removalOptions(options));
module.exports = cleanup;
