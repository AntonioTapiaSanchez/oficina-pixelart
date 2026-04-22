export function resolveVariables(
  input: string,
  envValues: Record<string, string>,
  localOverrides?: Record<string, string>,
): string {
  const merged = { ...envValues, ...localOverrides };
  return input.replace(/\{\{(\w+)\}\}/g, (match, key) => {
    return key in merged ? merged[key] : match;
  });
}

export function resolveRequestVariables(
  request: { url: string; headers: Record<string, string>; body: string | null },
  envValues: Record<string, string>,
  localOverrides?: Record<string, string>,
): { url: string; headers: Record<string, string>; body: string | null } {
  const resolvedHeaders: Record<string, string> = {};
  for (const [k, v] of Object.entries(request.headers)) {
    resolvedHeaders[resolveVariables(k, envValues, localOverrides)] =
      resolveVariables(v, envValues, localOverrides);
  }
  return {
    url: resolveVariables(request.url, envValues, localOverrides),
    headers: resolvedHeaders,
    body: request.body ? resolveVariables(request.body, envValues, localOverrides) : null,
  };
}
