import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const rootDir = process.cwd();
const extDir = path.join(rootDir, "extension");
const manifestPath = path.join(extDir, "manifest.json");
const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));

const RUNTIME_FILES = [
  "manifest.json",
  "background.js",
  "content.js",
  "popup.html",
  "popup.js",
  "icons/icon16.png",
  "icons/icon48.png",
  "icons/icon128.png",
];

// Verify manifest version, icons, and all required runtime files exist
if (manifest.manifest_version !== 3) {
  throw new Error("Expected Manifest V3");
}
for (const rel of RUNTIME_FILES) {
  const full = path.join(extDir, rel);
  if (!fs.existsSync(full)) {
    throw new Error(`Missing required extension file: ${rel}`);
  }
}

// Verify zero localhost entries in production host permissions
const allHosts = [
  ...(manifest.host_permissions ?? []),
  ...(manifest.content_scripts ?? []).flatMap((cs) => cs.matches ?? []),
];
if (allHosts.some((h) => h.includes("localhost") || h.includes("127.0.0.1"))) {
  throw new Error("Production manifest must not contain localhost host permissions");
}

const stageDir = path.join(rootDir, "dist", "extension-stage");
const zipPath = path.join(rootDir, "dist", `applyx-extension-v${manifest.version}.zip`);

fs.rmSync(stageDir, { recursive: true, force: true });
fs.rmSync(zipPath, { force: true });
fs.mkdirSync(stageDir, { recursive: true });

for (const rel of RUNTIME_FILES) {
  const src = path.join(extDir, rel);
  const dest = path.join(stageDir, rel);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(src, dest);
}

execFileSync(
  "powershell.exe",
  [
    "-NoProfile",
    "-Command",
    `$ProgressPreference = 'SilentlyContinue'; Compress-Archive -Path '${stageDir}\\*' -DestinationPath '${zipPath}' -Force`,
  ],
  { stdio: "inherit" }
);

fs.rmSync(stageDir, { recursive: true, force: true });
const stat = fs.statSync(zipPath);
console.log(`Packaged ${zipPath} (${stat.size} bytes) with ${RUNTIME_FILES.length} files.`);
