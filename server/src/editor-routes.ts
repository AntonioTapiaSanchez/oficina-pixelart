import { Router } from "express";
import { readFile, writeFile, stat } from "node:fs/promises";
import path from "node:path";

const MAX_FILE_SIZE = 1024 * 1024; // 1MB

const LANG_MAP: Record<string, string> = {
  ".ts": "typescript", ".tsx": "typescript",
  ".js": "javascript", ".jsx": "javascript",
  ".json": "json", ".md": "markdown",
  ".css": "css", ".scss": "scss", ".less": "less",
  ".html": "html", ".htm": "html",
  ".yaml": "yaml", ".yml": "yaml",
  ".py": "python", ".sh": "shell", ".bash": "shell", ".zsh": "shell",
  ".rs": "rust", ".go": "go", ".java": "java", ".kt": "kotlin",
  ".sql": "sql", ".xml": "xml", ".svg": "xml",
  ".ini": "ini", ".toml": "ini",
  ".graphql": "graphql", ".gql": "graphql",
  ".swift": "swift", ".m": "objective-c",
  ".c": "c", ".cpp": "cpp", ".h": "cpp",
  ".rb": "ruby", ".php": "php", ".lua": "lua",
  ".dockerfile": "dockerfile",
};

// Files matched by full name (not extension)
const NAME_MAP: Record<string, string> = {
  ".env": "ini", ".env.local": "ini", ".env.development": "ini",
  ".env.production": "ini", ".env.staging": "ini",
  ".gitignore": "ini", ".npmrc": "ini", ".easignore": "ini",
  ".detoxrc.js": "javascript", ".babelrc": "json",
  "Dockerfile": "dockerfile", "Makefile": "makefile",
};

const BINARY_EXTENSIONS = new Set([
  ".png", ".jpg", ".jpeg", ".gif", ".ico", ".bmp", ".webp",
  ".woff", ".woff2", ".ttf", ".otf", ".eot",
  ".zip", ".tar", ".gz", ".bz2",
  ".exe", ".dll", ".so", ".dylib",
  ".pdf", ".mp3", ".mp4", ".wav",
]);

function detectLanguage(filePath: string): string {
  const fileName = path.basename(filePath);
  // Check full filename first (for dotfiles like .env, .gitignore)
  if (NAME_MAP[fileName]) return NAME_MAP[fileName];
  // Check extension
  const ext = path.extname(filePath).toLowerCase();
  return LANG_MAP[ext] || "plaintext";
}

export function createEditorRoutes(): Router {
  const router = Router();

  router.get("/api/editor/read", async (req, res) => {
    const relativePath = req.query.path as string;
    const projectPath = req.query.project as string;

    if (!relativePath) {
      res.status(400).json({ error: "path query parameter required" });
      return;
    }

    const cwd = projectPath || process.cwd();
    let fullPath = path.resolve(cwd, relativePath);

    // Security: must be within project
    if (!fullPath.startsWith(path.resolve(cwd))) {
      res.status(403).json({ error: "Path outside project directory" });
      return;
    }

    // Binary check
    const ext = path.extname(fullPath).toLowerCase();
    if (BINARY_EXTENSIONS.has(ext)) {
      res.status(400).json({ error: "Binary file cannot be edited" });
      return;
    }

    try {
      // Try the path directly first
      try {
        await stat(fullPath);
      } catch {
        // If not found, try common alternate locations
        const alternates = [
          path.resolve(cwd, ".claude", relativePath),   // .claude/agents/x.md → agents/x.md
          path.resolve(cwd, relativePath.replace(/^\.claude\//, "")), // strip .claude/ prefix
        ];
        let found = false;
        for (const alt of alternates) {
          if (!alt.startsWith(path.resolve(cwd))) continue; // security check
          try {
            await stat(alt);
            fullPath = alt;
            found = true;
            break;
          } catch {}
        }
        if (!found) {
          res.status(404).json({ error: "File not found" });
          return;
        }
      }

      const stats = await stat(fullPath);
      if (stats.size > MAX_FILE_SIZE) {
        res.status(400).json({ error: "File too large (max 1MB)" });
        return;
      }
      const content = await readFile(fullPath, "utf-8");
      const language = detectLanguage(fullPath);
      res.json({ content, language, size: stats.size, mtime: stats.mtimeMs });
    } catch (err: any) {
      if (err.code === "ENOENT") {
        res.status(404).json({ error: "File not found" });
        return;
      }
      res.status(500).json({ error: err.message });
    }
  });

  router.post("/api/editor/write", async (req, res) => {
    const { path: relativePath, content } = req.body as { path?: string; content?: string };
    const projectPath = req.query.project as string;

    if (!relativePath || content === undefined) {
      res.status(400).json({ error: "path and content required" });
      return;
    }

    const cwd = projectPath || process.cwd();
    const fullPath = path.resolve(cwd, relativePath);

    if (!fullPath.startsWith(path.resolve(cwd))) {
      res.status(403).json({ error: "Path outside project directory" });
      return;
    }

    try {
      await writeFile(fullPath, content, "utf-8");
      const stats = await stat(fullPath);
      res.json({ ok: true, mtime: stats.mtimeMs });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  return router;
}
