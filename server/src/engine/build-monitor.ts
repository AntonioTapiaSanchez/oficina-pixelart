import { spawn, type ChildProcess } from "child_process";
import { isCommandAllowed, DEFAULT_WHITELIST } from "./command-runner.js";

export type BuildState = "unknown" | "running" | "passing" | "failing";
export interface BuildStatus { test: BuildState; build: BuildState; }
export type OutputCallback = (line: string) => void;
export type StatusCallback = (status: BuildStatus) => void;

export class BuildMonitor {
  private status: BuildStatus = { test: "unknown", build: "unknown" };
  private activeProcess: ChildProcess | null = null;

  getStatus(): BuildStatus { return { ...this.status }; }
  setTestResult(passed: boolean): void { this.status.test = passed ? "passing" : "failing"; }
  setBuildResult(passed: boolean): void { this.status.build = passed ? "passing" : "failing"; }
  setRunning(type: "test" | "build"): void { this.status[type] = "running"; }

  async runCommand(
    command: string, cwd: string, whitelist: string[],
    onOutput: OutputCallback, onStatus: StatusCallback, type: "test" | "build",
  ): Promise<{ exitCode: number }> {
    if (!isCommandAllowed(command, whitelist)) {
      onOutput(`Error: command not allowed: "${command}"`);
      return { exitCode: -1 };
    }
    this.setRunning(type);
    onStatus(this.getStatus());
    return new Promise((resolve) => {
      const proc = spawn("sh", ["-c", command], { cwd, stdio: ["pipe", "pipe", "pipe"] });
      this.activeProcess = proc;
      proc.stdout?.on("data", (chunk: Buffer) => {
        for (const line of chunk.toString().split("\n")) { if (line.trim()) onOutput(line); }
      });
      proc.stderr?.on("data", (chunk: Buffer) => {
        for (const line of chunk.toString().split("\n")) { if (line.trim()) onOutput(line); }
      });
      proc.on("close", (code) => {
        this.activeProcess = null;
        const exitCode = code ?? 1;
        if (type === "test") this.setTestResult(exitCode === 0);
        else this.setBuildResult(exitCode === 0);
        onStatus(this.getStatus());
        resolve({ exitCode });
      });
      proc.on("error", (err) => {
        this.activeProcess = null;
        onOutput(`Error: ${err.message}`);
        if (type === "test") this.setTestResult(false);
        else this.setBuildResult(false);
        onStatus(this.getStatus());
        resolve({ exitCode: 1 });
      });
    });
  }

  stop(): void {
    if (this.activeProcess) { this.activeProcess.kill("SIGTERM"); this.activeProcess = null; }
  }
}

// Re-export for convenience
export { DEFAULT_WHITELIST };
