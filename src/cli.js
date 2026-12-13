#!/usr/bin/env node
"use strict";

const path = require("path");
const { parseArgs } = require("util");
const { audit } = require("./index");
const { fetchDirectoryIndex } = require("./directory");

const USAGE = `Usage: rn-newarch-ready [project-path] [options]

Options:
  -h, --help                 Show usage and exit
  --json                     Print a machine-readable report
  --offline, --no-directory  Skip the React Native Directory lookup

Examples:
  rn-newarch-ready ./path/to/app
  rn-newarch-ready --offline
  rn-newarch-ready --json`;

async function main(argv) {
  let parsed;

  try {
    parsed = parseArgs({
      args: argv.slice(2),
      allowPositionals: true,
      options: {
        help: { type: "boolean", short: "h" },
        json: { type: "boolean" },
        "no-directory": { type: "boolean" },
        offline: { type: "boolean" },
      },
    });

    if (parsed.positionals.length > 1) {
      throw new Error("Expected at most one project path.");
    }
  } catch (error) {
    process.stderr.write(`${error.message}\n\n${USAGE}\n`);
    process.exitCode = 2;
    return;
  }

  const { values, positionals } = parsed;

  if (values.help) {
    process.stdout.write(`${USAGE}\n`);
    return;
  }

  const offline = values.offline || values["no-directory"];
  const projectDir = path.resolve(positionals[0] || process.cwd());

  const directory = offline ? null : await fetchDirectoryIndex();
  const report = audit(projectDir, { directory });
  report.directoryUsed = Boolean(directory);

  if (values.json) {
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  } else {
    process.stdout.write(`${formatReport(report)}\n`);
  }

  if (report.summary.verdict !== "ready") {
    process.exitCode = 1;
  }
}

function formatReport(report) {
  const { project, dependencies, summary } = report;
  const lines = [];

  lines.push("React Native — New Architecture readiness");
  lines.push(`  react-native: ${project.rnVersion || "unknown"}`);
  lines.push(
    `  New Arch enabled: android=${fmt(project.newArchEnabled.android)} ` +
      `ios=${fmt(project.newArchEnabled.ios)} expo=${fmt(project.newArchEnabled.expo)}`,
  );
  if (!report.directoryUsed) {
    lines.push("  (directory lookup skipped — local signals only)");
  }
  lines.push("");

  const archived = dependencies.filter((d) => d.archived);
  if (archived.length > 0) {
    lines.push(
      "Archived / unmaintained native dependencies (plan a replacement):",
    );
    for (const dep of archived) {
      lines.push(`  - ${dep.name}@${dep.version || "?"}`);
    }
    lines.push("");
  }

  const localNative = report.localNativeModules || [];
  if (localNative.length > 0) {
    lines.push(
      "App-local native modules using only legacy APIs (migrate to TurboModule/Fabric):",
    );
    for (const mod of localNative) {
      lines.push(`  - ${mod.path} [${mod.signals.join(", ")}]`);
    }
    lines.push("");
  }

  const dependencyNative = report.dependencyNativeModules || [];
  if (dependencyNative.length > 0) {
    lines.push(
      "Installed dependency native modules with legacy-only API signals (review as migration candidates):",
    );
    for (const mod of dependencyNative) {
      lines.push(
        `  - ${mod.dependency}: ${mod.path} [${mod.signals.join(", ")}]`,
      );
    }
    lines.push("");
  }

  const likely = dependencies.filter((d) => d.status === "likely-supported");
  if (likely.length > 0) {
    lines.push(
      "Likely supported per RN Directory (library-level — confirm your installed version):",
    );
    for (const dep of likely) {
      lines.push(`  - ${dep.name}@${dep.version || "?"}`);
    }
    lines.push("");
  }

  const unknown = dependencies.filter((d) => d.status === "unknown");
  if (unknown.length > 0) {
    lines.push(
      "Native dependencies we couldn't auto-confirm (verify via reactnative.directory or the library docs):",
    );
    for (const dep of unknown) {
      lines.push(`  - ${dep.name}@${dep.version || "?"}`);
    }
    lines.push("");
  }

  const notInstalled = dependencies.filter((d) => d.status === "not-installed");
  if (notInstalled.length > 0) {
    lines.push(
      "Runtime dependencies that are not installed (install and re-run):",
    );
    for (const dep of notInstalled) {
      lines.push(`  - ${dep.name}`);
    }
    lines.push("");
  }

  const c = summary.counts;
  lines.push(
    `Summary: ${c.supported || 0} supported, ${c["likely-supported"] || 0} likely, ` +
      `${c.unknown || 0} unknown, ${c["not-installed"] || 0} not installed, ` +
      `${c["not-native"] || 0} non-native, ${summary.archived} archived`,
  );
  lines.push(`Verdict: ${summary.verdict}`);
  return lines.join("\n");
}

function fmt(value) {
  if (value === null) {
    return "?";
  }
  return value ? "yes" : "no";
}

main(process.argv).catch((err) => {
  process.stderr.write(`${err && err.stack ? err.stack : err}\n`);
  process.exitCode = err && err.code === "INVALID_PROJECT" ? 2 : 1;
});
