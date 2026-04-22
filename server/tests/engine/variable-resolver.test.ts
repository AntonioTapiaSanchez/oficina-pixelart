import { describe, it, expect } from "vitest";
import { resolveVariables } from "../../src/engine/variable-resolver.js";

describe("variable-resolver", () => {
  it("resolves simple variables", () => {
    expect(resolveVariables("Analyze {{target}}", { target: "auth module" })).toBe("Analyze auth module");
  });
  it("resolves multiple variables", () => {
    expect(resolveVariables("{{action}} the {{target}}", { action: "Fix", target: "bug" })).toBe("Fix the bug");
  });
  it("leaves unresolved as-is", () => {
    expect(resolveVariables("{{known}} and {{unknown}}", { known: "yes" })).toBe("yes and {{unknown}}");
  });
  it("handles empty variables", () => {
    expect(resolveVariables("No {{vars}}", {})).toBe("No {{vars}}");
  });
  it("handles multiline output", () => {
    const result = resolveVariables("Based on: {{report}}", { report: "Line 1\nLine 2" });
    expect(result).toContain("Line 1\nLine 2");
  });
});
