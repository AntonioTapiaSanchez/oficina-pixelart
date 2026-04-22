import { spawn } from "child_process";
import type { CommandRunner } from "./gate-evaluator.js";

export const DEFAULT_WHITELIST = [
  "npm test", "npm run test", "npm run build", "npm run lint",
  "npx vitest", "npx tsc",
  "git add", "git commit", "git checkout", "git stash", "git branch", "git merge",
];

export function isCommandAllowed(command: string, whitelist: string[]): boolean {
  return whitelist.some((prefix) => command.startsWith(prefix));
}

export function createCommandRunner(cwd: string, whitelist: string[] = DEFAULT_WHITELIST): CommandRunner {
  return {
    async runCommand(command: string) {
      if (!isCommandAllowed(command, whitelist)) {
        return { exitCode: -1, output: `Command not allowed: "${command}"` };
      }
      return new Promise((resolve) => {
        const proc = spawn("sh", ["-c", command], { cwd, stdio: ["pipe", "pipe", "pipe"] });
        let stdout = "";
        let stderr = "";
        proc.stdout?.on("data", (chunk: Buffer) => { stdout += chunk.toString(); });
        proc.stderr?.on("data", (chunk: Buffer) => { stderr += chunk.toString(); });
        proc.on("close", (code) => {
          resolve({ exitCode: code ?? 1, output: (stdout + stderr).slice(-4000) });
        });
        proc.on("error", (err) => {
          resolve({ exitCode: 1, output: err.message });
        });
        setTimeout(() => { proc.kill("SIGTERM"); }, 300_000);
      });
    },
  };
}
