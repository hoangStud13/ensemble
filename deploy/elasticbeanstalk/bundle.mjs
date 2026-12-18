// Builds one Elastic Beanstalk source bundle (dist/ensemble-eb.zip) with:
//   server.js      backend bundled into a single file, dependencies included
//   public/        built frontend
//   package.json   "start": "node server.js", no dependencies, so EB has nothing to install
//   agents/        role definitions of the agents (markdown)
//   .platform/     nginx config: request body limit, event streams without buffering
// Usage: npm run bundle:eb (from the repo root)
//        node deploy/elasticbeanstalk/bundle.mjs --no-zip   (CI: CodePipeline zips dist/eb itself)

import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, "../..");
const out = join(repo, "dist", "eb");
const zipFile = join(repo, "dist", "ensemble-eb.zip");
const npm = process.platform === "win32" ? "npm.cmd" : "npm";

const run = (cmd, args, cwd) => execFileSync(cmd, args, { cwd, stdio: "inherit", shell: process.platform === "win32" });

rmSync(out, { recursive: true, force: true });
rmSync(zipFile, { force: true });
mkdirSync(out, { recursive: true });

console.log("1/4 frontend build");
run(npm, ["run", "build"], join(repo, "frontend"));
cpSync(join(repo, "frontend", "dist"), join(out, "public"), { recursive: true });

console.log("2/4 backend bundle");
const esbuild = createRequire(join(repo, "backend", "package.json"))("esbuild");
await esbuild.build({
  entryPoints: [join(repo, "backend", "src", "index.ts")],
  outfile: join(out, "server.js"),
  bundle: true,
  platform: "node",
  target: "node22",
  format: "cjs",
  minify: true,
  sourcemap: false,
  // Every dependency (@anthropic-ai/sdk, @aws-sdk/client-s3) is bundled into server.js.
  logLevel: "warning",
});

console.log("3/4 agents, package.json and .platform");
const agentsSrc = join(repo, "backend", "agents");
if (existsSync(agentsSrc)) {
  cpSync(agentsSrc, join(out, "agents"), { recursive: true });
} else {
  console.warn("WARNUNG: backend/agents/ fehlt, das Bundle enthaelt keine Agentenrollen.");
}
writeFileSync(
  join(out, "package.json"),
  JSON.stringify({ name: "ensemble", private: true, scripts: { start: "node server.js" } }, null, 2),
);
cpSync(join(here, ".platform"), join(out, ".platform"), { recursive: true });

if (process.argv.includes("--no-zip")) {
  console.log(`\nDone: ${out}`);
  process.exit(0);
}

console.log("4/4 zip");
const entries = ["server.js", "package.json", "public", ".platform", ...(existsSync(join(out, "agents")) ? ["agents"] : [])];
if (process.platform === "win32") {
  // Windows' own bsdtar writes zip files with forward slashes, which EB (Linux) needs.
  // Compress-Archive in Windows PowerShell 5.1 writes backslashes and breaks the bundle.
  const tar = join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe");
  if (!existsSync(tar)) throw new Error(`tar.exe not found at ${tar}`);
  execFileSync(tar, ["-a", "-c", "-f", zipFile, ...entries], { cwd: out, stdio: "inherit" });
} else {
  execFileSync("zip", ["-qr", zipFile, ...entries], { cwd: out, stdio: "inherit" });
}

console.log(`\nDone: ${zipFile}`);
