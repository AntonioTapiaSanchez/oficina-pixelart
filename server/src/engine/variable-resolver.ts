export function resolveVariables(
  template: string,
  variables: Record<string, string>,
  stepOutputs?: Record<string, Record<string, string>>
): string {
  return template.replace(/\{\{([\w.]+)\}\}/g, (match, key) => {
    // Simple variable: {{phone}}
    if (key in variables) return variables[key];

    // Step output: {{stepId.outputName}}
    if (stepOutputs && key.includes(".")) {
      const [stepId, outputName] = key.split(".", 2);
      if (stepOutputs[stepId]?.[outputName]) return stepOutputs[stepId][outputName];
    }

    return match;
  });
}
