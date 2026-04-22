import { query } from "@anthropic-ai/claude-agent-sdk";
import { saveArtifact } from "./workspace-manager.js";
import { broadcast } from "./ws.js";

// ─── Types ───────────────────────────────────────────────

interface AiAnalysisResult {
  save: boolean;
  section: string;
  title: string;
  type: string;
  content: string;
}

// ─── Auto-save Rules ─────────────────────────────────────

function matchesTestResults(output: string): boolean {
  if (output.length < 200) return false;
  const lower = output.toLowerCase();
  return lower.includes("tests:") || (lower.includes("test") && lower.includes("pass"));
}

function matchesErrorOutput(output: string): boolean {
  if (output.length < 300) return false;
  return output.includes("Error:") || output.includes("at ");
}

// ─── AI Analysis ─────────────────────────────────────────

async function analyzeWithAI(
  toolName: string,
  toolOutput: string,
): Promise<AiAnalysisResult | null> {
  const abortController = new AbortController();
  const timeout = setTimeout(() => abortController.abort(), 8000);

  try {
    let result = "";
    const q = query({
      prompt: `Analyze this tool output and decide if it should be saved as a workspace artifact.

Tool: ${toolName}
Output (first 500 chars):
${toolOutput.slice(0, 500)}

Respond with ONLY a JSON object (no markdown, no backticks):
{"save": boolean, "section": "reports|flows|incidents|references|notes|artifacts|patterns", "title": "descriptive title", "type": "report|flow|incident|reference|note|pattern|artifact", "content": "formatted markdown summary"}

If the output is trivial or not worth saving, respond: {"save": false, "section": "", "title": "", "type": "", "content": ""}`,
      options: {
        abortController,
        maxTurns: 1,
        permissionMode: "bypassPermissions",
        allowDangerouslySkipPermissions: true,
        model: "claude-sonnet-4-6",
        disallowedTools: [
          "Agent",
          "Read",
          "Write",
          "Edit",
          "Bash",
          "Grep",
          "Glob",
          "WebSearch",
          "WebFetch",
        ],
        systemPrompt:
          "You are a workspace artifact analyzer. You only output valid JSON. No markdown fences. No explanations.",
      },
    });

    for await (const msg of q) {
      if (abortController.signal.aborted) break;
      if (
        msg.type === "assistant" &&
        typeof msg.message === "object" &&
        "content" in msg.message
      ) {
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

    // Extract JSON from the result
    const jsonMatch = result.match(/\{[\s\S]*\}/);
    if (!jsonMatch) return null;

    const parsed = JSON.parse(jsonMatch[0]) as AiAnalysisResult;
    if (!parsed.save) return null;
    return parsed;
  } catch (err) {
    clearTimeout(timeout);
    console.error(`[workspace] AI analysis failed:`, err);
    return null;
  }
}

// ─── Main Entry Point ────────────────────────────────────

export async function analyzeToolOutput(
  projectPath: string,
  agentId: string,
  agentType: string,
  toolName: string,
  toolOutput: string,
  sessionId?: string,
): Promise<void> {
  try {
    // Skip trivial output
    if (toolOutput.length < 200) {
      return;
    }
    console.log(`[workspace] Analyzing ${toolName} output (${toolOutput.length} chars) for ${agentType}`);

    // ── Auto-save: test results ──
    if (toolName === "Bash" && matchesTestResults(toolOutput)) {
      const title = `Test results — ${new Date().toISOString().split("T")[0]}`;
      const section = "reports";
      const type = "report";
      const content = `## Test Results\n\n\`\`\`\n${toolOutput.slice(0, 5000)}\n\`\`\``;

      const fileName = await saveArtifact(projectPath, agentType, section, title, type, content, {
        session: sessionId,
        trigger: "auto:test-results",
      });

      broadcast({
        type: "workspace:saved",
        agentId,
        section,
        fileName,
        title,
        artifactType: type,
      });
      return;
    }

    // ── Auto-save: error output ──
    if (toolName === "Bash" && matchesErrorOutput(toolOutput)) {
      const title = `Error report — ${new Date().toISOString().split("T")[0]}`;
      const section = "incidents";
      const type = "incident";
      const content = `## Error Report\n\n\`\`\`\n${toolOutput.slice(0, 5000)}\n\`\`\``;

      const fileName = await saveArtifact(projectPath, agentType, section, title, type, content, {
        session: sessionId,
        trigger: "auto:error-output",
      });

      broadcast({
        type: "workspace:saved",
        agentId,
        section,
        fileName,
        title,
        artifactType: type,
      });
      return;
    }

    // ── AI analysis for non-matching outputs ──
    broadcast({ type: "workspace:analyzing", agentId });

    const analysis = await analyzeWithAI(toolName, toolOutput);
    if (!analysis) return;

    const fileName = await saveArtifact(
      projectPath,
      agentType,
      analysis.section,
      analysis.title,
      analysis.type,
      analysis.content,
      { session: sessionId, trigger: "ai-analysis" },
    );

    broadcast({
      type: "workspace:saved",
      agentId,
      section: analysis.section,
      fileName,
      title: analysis.title,
      artifactType: analysis.type,
    });
  } catch (err) {
    console.error(`[workspace] Error analyzing output for ${agentType}:`, err);
  }
}
