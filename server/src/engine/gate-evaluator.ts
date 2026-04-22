import type { GateDef } from "@oficina/shared";

export interface CommandRunner {
  runCommand: (command: string) => Promise<{ exitCode: number; output: string }>;
}

export type GateResult =
  | { passed: true; output?: string }
  | { passed: false; output?: string }
  | { needsApproval: true; message: string };

export async function evaluateGate(gate: GateDef, runner: CommandRunner): Promise<GateResult> {
  switch (gate.type) {
    case "auto": return { passed: true };
    case "test-pass": {
      if (!gate.command) return { passed: false, output: "No command specified" };
      const result = await runner.runCommand(gate.command);
      return result.exitCode === 0
        ? { passed: true, output: result.output }
        : { passed: false, output: result.output };
    }
    case "approval": return { needsApproval: true, message: gate.message || "Approval required" };
    default: return { passed: false, output: `Unknown gate type` };
  }
}
