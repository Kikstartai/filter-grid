import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dir, "..");
const CORE = "@kikstart/filter-grid";
const PACKAGES = [
  "packages/filter-grid",
  "packages/filter-grid-react",
  "packages/filter-grid-sql",
  "packages/filter-grid-postgrest",
];
const BUMPED = [...PACKAGES.map((dir) => `${dir}/package.json`), "bun.lock"];

interface Manifest {
  name: string;
  version: string;
  dependencies?: Record<string, string>;
}

function fail(message: string): never {
  console.error(`release: ${message}`);
  process.exit(1);
}

function run(command: string[], cwd = root): void {
  console.log(`\n$ ${command.join(" ")}${cwd === root ? "" : `  (in ${cwd})`}`);
  const result = Bun.spawnSync(command, {
    cwd: join(root, cwd),
    stdio: ["inherit", "inherit", "inherit"],
  });
  if (result.exitCode !== 0) {
    throw new Error(`${command.join(" ")} exited with ${result.exitCode}`);
  }
}

function read(command: string[]): string {
  const result = Bun.spawnSync(command, {
    cwd: root,
    stdout: "pipe",
    stderr: "pipe",
  });
  if (result.exitCode !== 0) {
    fail(`${command.join(" ")} failed: ${result.stderr.toString().trim()}`);
  }
  return result.stdout.toString().trim();
}

function bump(dir: string, version: string): string {
  const path = join(root, dir, "package.json");
  const manifest = JSON.parse(readFileSync(path, "utf8")) as Manifest;
  manifest.version = version;
  if (manifest.dependencies?.[CORE]) {
    manifest.dependencies[CORE] = version;
  }
  writeFileSync(path, `${JSON.stringify(manifest, null, 2)}\n`);
  return manifest.name;
}

const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const version = args.find((arg) => !arg.startsWith("--"));
if (!version || !/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(version)) {
  fail("usage: bun run release [--dry-run] <version>, for example 0.5.0");
}
if (read(["git", "status", "--porcelain"]) !== "") {
  fail("the working tree is not clean; commit or stash first");
}
if (!dryRun) {
  console.log(`publishing as ${read(["npm", "whoami"])}`);
}

const published: string[] = [];
let names: string[] = [];
try {
  run(["bun", "run", "typecheck"]);
  run(["bun", "run", "lint"]);
  run(["bun", "run", "test"]);
  names = PACKAGES.map((dir) => bump(dir, version));
  run(["bun", "install"]);
  run(["bun", "run", "build:package"]);
  for (const [index, dir] of PACKAGES.entries()) {
    run(
      [
        "npm",
        "publish",
        "--access",
        "public",
        ...(dryRun ? ["--dry-run"] : []),
      ],
      dir,
    );
    published.push(`${names[index]}@${version}`);
  }
} catch (error) {
  if (dryRun) {
    run(["git", "checkout", "--", ...BUMPED]);
  }
  const remaining = names.slice(published.length);
  console.error(`\nrelease: ${(error as Error).message}`);
  console.error(`published: ${published.join(", ") || "none"}`);
  if (!dryRun && remaining.length > 0) {
    console.error(
      `not published: ${remaining.join(", ")}; the version bump is left uncommitted`,
    );
  }
  process.exit(1);
}

if (dryRun) {
  run(["git", "checkout", "--", ...BUMPED]);
} else {
  run(["git", "commit", "-m", `Release ${version}`, "--", ...BUMPED]);
  run(["git", "tag", `v${version}`]);
}

console.log(
  `\n${dryRun ? "Dry run, nothing uploaded. Would publish" : "Published"}:`,
);
for (const entry of published) {
  console.log(`  ${entry}`);
}
if (!dryRun) {
  console.log(
    `Committed "Release ${version}" and tagged v${version}; push with git push --follow-tags.`,
  );
}
