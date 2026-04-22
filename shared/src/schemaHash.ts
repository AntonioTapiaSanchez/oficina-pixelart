/**
 * Extract JSON structure (keys + types) and compute djb2 hash.
 * Used to detect when an API response schema changes.
 */

export function extractStructure(value: unknown, depth = 0, maxDepth = 10): string {
  if (depth > maxDepth) return "...";
  if (value === null) return "null";
  if (Array.isArray(value)) {
    if (value.length === 0) return "[]";
    return `[${extractStructure(value[0], depth + 1, maxDepth)}]`;
  }
  const t = typeof value;
  if (t !== "object") return t;
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  const fields = keys.map((k) => `${k}:${extractStructure(obj[k], depth + 1, maxDepth)}`);
  return `{${fields.join(",")}}`;
}

export function djb2Hash(str: string): string {
  let hash = 5381;
  for (let i = 0; i < str.length; i++) {
    hash = ((hash << 5) + hash + str.charCodeAt(i)) >>> 0;
  }
  return hash.toString(36);
}

export function computeSchemaHash(responseBody: string): string {
  try {
    const parsed = JSON.parse(responseBody);
    const structure = extractStructure(parsed);
    return djb2Hash(structure);
  } catch {
    return djb2Hash("raw:non-json");
  }
}
