import { build } from "esbuild";
import { cpSync, mkdirSync, existsSync, renameSync, readdirSync, readFileSync, writeFileSync } from "fs";
import { join } from "path";

const OUTDIR = "src-tauri/binaries";

// Use splitting to handle circular dependencies properly
await build({
  entryPoints: ["server/src/index.ts"],
  bundle: true,
  platform: "node",
  target: "node20",
  format: "esm",
  splitting: true,
  outdir: join(OUTDIR, "server-chunks"),
  banner: {
    js: [
      'import { createRequire as _createRequire } from "node:module";',
      'const require = _createRequire(import.meta.url);',
    ].join("\n"),
  },
  external: [
    // Native modules that can't be bundled
    "canvas",
    // Claude Agent SDK spawns child processes — must stay unbundled
    "@anthropic-ai/claude-agent-sdk",
    // node-pty is a native module — must stay unbundled
    "node-pty",
  ],
});

// Copy all chunks to binaries/ and rename .js → .mjs to avoid module type warnings
const chunksDir = join(OUTDIR, "server-chunks");
const chunkFiles = readdirSync(chunksDir).filter(f => f.endsWith(".js"));

// First pass: copy entry point, renaming chunk imports
let entryContent = readFileSync(join(chunksDir, "index.js"), "utf-8");
for (const file of chunkFiles) {
  if (file !== "index.js") {
    const mjsName = file.replace(".js", ".mjs");
    entryContent = entryContent.replaceAll(`./${file}`, `./${mjsName}`);
  }
}
writeFileSync(join(OUTDIR, "server.mjs"), entryContent);

// Second pass: copy and rename chunks, also fixing cross-chunk imports
for (const file of chunkFiles) {
  if (file === "index.js") continue;
  let content = readFileSync(join(chunksDir, file), "utf-8");
  for (const other of chunkFiles) {
    if (other !== file && other !== "index.js") {
      content = content.replaceAll(`./${other}`, `./${other.replace(".js", ".mjs")}`);
    }
  }
  writeFileSync(join(OUTDIR, file.replace(".js", ".mjs")), content);
}

// Copy claude-agent-sdk to node_modules next to the bundle
// so require() can resolve it at runtime
const sdkSrc = "node_modules/@anthropic-ai/claude-agent-sdk";
const sdkDst = join(OUTDIR, "node_modules", "@anthropic-ai", "claude-agent-sdk");
mkdirSync(join(OUTDIR, "node_modules", "@anthropic-ai"), { recursive: true });
cpSync(sdkSrc, sdkDst, { recursive: true });

// Copy node-pty native module
const ptySource = join("node_modules", "node-pty");
const ptyDest = join(OUTDIR, "node_modules", "node-pty");
if (existsSync(ptySource)) {
  cpSync(ptySource, ptyDest, { recursive: true });
  console.log("Copied node-pty to binaries/node_modules/node-pty");
} else {
  console.warn("node-pty not found — terminal will use fallback mode");
}

// Copy built-in agents (.md files) so scanner can discover them at runtime
const agentsSrc = "server/src/built-in-agents";
const agentsDst = join(OUTDIR, "built-in-agents");
if (existsSync(agentsSrc)) {
  cpSync(agentsSrc, agentsDst, { recursive: true });
  console.log("Built-in agents copied to binaries/built-in-agents/");
}

// Copy client/dist so Express can serve static files in production
const clientSrc = "client/dist";
const clientDst = join(OUTDIR, "client-dist");
cpSync(clientSrc, clientDst, { recursive: true });

console.log("Server bundled to src-tauri/binaries/server.mjs");
console.log("Claude Agent SDK copied to src-tauri/binaries/node_modules/");
console.log("Client dist copied to src-tauri/binaries/client-dist/");
