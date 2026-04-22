import { Router } from "express";
import { query } from "@anthropic-ai/claude-agent-sdk";

export function createEditorAIRoutes(): Router {
  const router = Router();

  // ─── Inline Completion (ghost text) ─────────────────────
  router.post("/api/editor/complete", async (req, res) => {
    const { prefix, suffix, language, filePath } = req.body as {
      prefix: string;
      suffix: string;
      language: string;
      filePath: string;
    };

    if (!prefix && !suffix) {
      res.json({ completion: "" });
      return;
    }

    try {
      const abortController = new AbortController();
      const timeout = setTimeout(() => abortController.abort(), 8000);

      let completion = "";
      const q = query({
        prompt: `Complete the code at the cursor position.

File: ${filePath} (${language})

BEFORE CURSOR:
${prefix.slice(-800)}

AFTER CURSOR:
${suffix.slice(0, 300)}

Output ONLY the code to insert. 1-3 lines max. No explanations. No markdown. No backticks. Match existing style. If nothing useful, respond empty.`,
        options: {
          abortController,
          maxTurns: 1,
          permissionMode: "bypassPermissions",
          allowDangerouslySkipPermissions: true,
          model: "claude-sonnet-4-6",
          disallowedTools: ["Agent", "Read", "Write", "Edit", "Bash", "Grep", "Glob", "WebSearch", "WebFetch"],
          systemPrompt: "Code completion engine. Output only raw code to insert at cursor. No explanations. No markdown fences. No backticks.",
        },
      });

      for await (const msg of q) {
        if (abortController.signal.aborted) break;
        if (msg.type === "assistant" && typeof msg.message === "object" && "content" in msg.message) {
          for (const block of (msg.message as any).content) {
            if (block.type === "text") {
              completion += block.text;
            }
          }
        }
        if (msg.type === "result") {
          const text = (msg as any).result;
          if (typeof text === "string") completion = text;
        }
      }

      clearTimeout(timeout);

      // Clean up markdown fences if added
      completion = completion
        .replace(/^```[\w]*\n?/gm, "")
        .replace(/\n?```$/gm, "")
        .trim();

      res.json({ completion });
    } catch (err: any) {
      res.json({ completion: "" });
    }
  });

  // ─── Inline Edit (Ctrl+I) ──────────────────────────────
  router.post("/api/editor/inline-edit", async (req, res) => {
    const { selectedCode, instruction, fullFileContent, language, filePath } = req.body as {
      selectedCode: string;
      instruction: string;
      fullFileContent: string;
      language: string;
      filePath: string;
    };

    try {
      const abortController = new AbortController();
      const timeout = setTimeout(() => abortController.abort(), 20000);

      let result = "";
      const q = query({
        prompt: `File: ${filePath} (${language})

${selectedCode ? `SELECTED CODE:\n${selectedCode}\n\n` : ""}FULL FILE:\n${fullFileContent.slice(0, 4000)}

INSTRUCTION: ${instruction}

${selectedCode
  ? "Apply the instruction to the selected code. Output ONLY the replacement code:"
  : "Apply the instruction to the file. Output ONLY the modified code:"}`,
        options: {
          abortController,
          maxTurns: 1,
          permissionMode: "bypassPermissions",
          allowDangerouslySkipPermissions: true,
          model: "claude-sonnet-4-6",
          disallowedTools: ["Agent", "Read", "Write", "Edit", "Bash", "Grep", "Glob", "WebSearch", "WebFetch"],
          systemPrompt: "You are a code editor. Apply the user's instruction to the code. Output ONLY the resulting code. No explanations. No markdown fences.",
        },
      });

      for await (const msg of q) {
        if (abortController.signal.aborted) break;
        if (msg.type === "assistant" && typeof msg.message === "object" && "content" in msg.message) {
          for (const block of (msg.message as any).content) {
            if (block.type === "text") {
              result += block.text;
            }
          }
        }
        if (msg.type === "result") {
          const text = (msg as any).result;
          if (typeof text === "string") result = text;
        }
      }

      clearTimeout(timeout);

      result = result
        .replace(/^```[\w]*\n?/gm, "")
        .replace(/\n?```$/gm, "")
        .trim();

      res.json({ result });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  return router;
}
