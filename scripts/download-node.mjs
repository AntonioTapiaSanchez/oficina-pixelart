/**
 * Downloads a standalone Node.js binary for the current (or specified) platform
 * and places it in src-tauri/binaries/ with the Tauri sidecar naming convention.
 *
 * Usage:
 *   node scripts/download-node.mjs                    # current platform
 *   node scripts/download-node.mjs aarch64-apple-darwin  # specific target
 */
import { execSync } from "child_process";
import { existsSync, mkdirSync, chmodSync, renameSync, unlinkSync } from "fs";
import { join } from "path";

const NODE_VERSION = "20.20.0";
const BINARIES_DIR = "src-tauri/binaries";

const targetTriple = process.argv[2] || getCurrentTriple();

const PLATFORM_MAP = {
  "aarch64-apple-darwin": { platform: "darwin", arch: "arm64", ext: "" },
  "x86_64-apple-darwin": { platform: "darwin", arch: "x64", ext: "" },
  "x86_64-pc-windows-msvc": { platform: "win", arch: "x64", ext: ".exe" },
  "aarch64-pc-windows-msvc": { platform: "win", arch: "arm64", ext: ".exe" },
  "x86_64-unknown-linux-gnu": { platform: "linux", arch: "x64", ext: "" },
  "aarch64-unknown-linux-gnu": { platform: "linux", arch: "arm64", ext: "" },
};

function getCurrentTriple() {
  const platform = process.platform;
  const arch = process.arch;
  if (platform === "darwin" && arch === "arm64") return "aarch64-apple-darwin";
  if (platform === "darwin" && arch === "x64") return "x86_64-apple-darwin";
  if (platform === "win32" && arch === "x64") return "x86_64-pc-windows-msvc";
  if (platform === "linux" && arch === "x64") return "x86_64-unknown-linux-gnu";
  if (platform === "linux" && arch === "arm64") return "aarch64-unknown-linux-gnu";
  throw new Error(`Unsupported platform: ${platform}-${arch}`);
}

const config = PLATFORM_MAP[targetTriple];
if (!config) {
  throw new Error(`Unsupported target: ${targetTriple}`);
}

if (!existsSync(BINARIES_DIR)) {
  mkdirSync(BINARIES_DIR, { recursive: true });
}

const outName = `node-${targetTriple}${config.ext}`;
const outPath = join(BINARIES_DIR, outName);

if (existsSync(outPath)) {
  console.log(`Node binary already exists: ${outPath}`);
  process.exit(0);
}

const isWindows = config.platform === "win";
const archiveName = isWindows
  ? `node-v${NODE_VERSION}-${config.platform}-${config.arch}.zip`
  : `node-v${NODE_VERSION}-${config.platform}-${config.arch}.tar.gz`;
const url = `https://nodejs.org/dist/v${NODE_VERSION}/${archiveName}`;
const nodeDir = `node-v${NODE_VERSION}-${config.platform}-${config.arch}`;

console.log(`Downloading Node.js ${NODE_VERSION} for ${targetTriple}...`);
console.log(`URL: ${url}`);

const tmpDir = join(BINARIES_DIR, "_tmp");
if (!existsSync(tmpDir)) mkdirSync(tmpDir, { recursive: true });

const archivePath = join(tmpDir, archiveName);

execSync(`curl -fsSL -o "${archivePath}" "${url}"`, { stdio: "inherit" });

if (isWindows) {
  execSync(`powershell -Command "Expand-Archive -Path '${archivePath}' -DestinationPath '${tmpDir}'"`, { stdio: "inherit" });
} else {
  execSync(`tar -xzf "${archivePath}" -C "${tmpDir}"`, { stdio: "inherit" });
}

const nodeBin = isWindows
  ? join(tmpDir, nodeDir, "node.exe")
  : join(tmpDir, nodeDir, "bin", "node");

renameSync(nodeBin, outPath);
if (!isWindows) chmodSync(outPath, 0o755);

// Cleanup
execSync(`rm -rf "${tmpDir}"`);

console.log(`Node binary saved to: ${outPath}`);
