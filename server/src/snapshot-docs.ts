import { writeFile, mkdir } from "fs/promises";
import { join } from "path";
import { getState } from "./state.js";
import type { SavedSnapshot, ApiRequest } from "@oficina/shared";

const DOCS_BASE = ".claude/oficina/api-docs";

function sanitizeName(name: string): string {
  return name.replace(/[/\\:*?"<>|]/g, "-").replace(/\s+/g, "-").toLowerCase();
}

function extractResponseStructure(body: string, indent = 0): string {
  try {
    const parsed = JSON.parse(body);
    return describeValue(parsed, indent);
  } catch {
    return `${" ".repeat(indent)}_raw text response_`;
  }
}

function describeValue(val: unknown, indent: number): string {
  const pad = " ".repeat(indent);
  if (val === null) return `${pad}null`;
  if (Array.isArray(val)) {
    if (val.length === 0) return `${pad}(empty array)`;
    return `${pad}(array)\n${describeValue(val[0], indent + 2)}`;
  }
  if (typeof val === "object") {
    const obj = val as Record<string, unknown>;
    return Object.entries(obj)
      .map(([k, v]) => {
        const type = Array.isArray(v) ? "array" : v === null ? "null" : typeof v;
        if (type === "object" || type === "array") {
          return `${pad}- \`${k}\` (${type})\n${describeValue(v, indent + 2)}`;
        }
        return `${pad}- \`${k}\` (${type})`;
      })
      .join("\n");
  }
  return `${pad}(${typeof val})`;
}

function buildParamsTable(req: ApiRequest): string {
  if (req.params.length === 0) return "_Sin parametros_";
  const pathParams = new Set((req.url.match(/:(\w+)/g) || []).map((m) => m.slice(1)));
  const rows = req.params
    .filter((p) => p.key)
    .map((p) => {
      const loc = pathParams.has(p.key) ? "path" : "query";
      const required = loc === "path" ? "si" : "no";
      return `| ${p.key} | ${loc} | ${required} | \`${p.value || ""}\` |`;
    });
  return `| Nombre | Ubicacion | Requerido | Ejemplo |\n|--------|-----------|-----------|--------|\n${rows.join("\n")}`;
}

function buildHeadersTable(req: ApiRequest): string {
  const headers = req.headers.filter((h) => h.key && h.enabled);
  if (headers.length === 0) return "_Sin headers adicionales_";
  const rows = headers.map((h) => `| ${h.key} | \`${h.value}\` |`);
  return `| Header | Valor |\n|--------|-------|\n${rows.join("\n")}`;
}

export async function generateSnapshotDoc(snapshot: SavedSnapshot): Promise<void> {
  const state = getState();
  if (!state) return;
  const projectPath = state.path;

  const collectionName = sanitizeName(snapshot.collectionUid);
  const requestName = sanitizeName(snapshot.request.name);
  const fileName = `${snapshot.requestId.slice(0, 8)}-${requestName}.md`;
  const dir = join(projectPath, DOCS_BASE, collectionName);
  await mkdir(dir, { recursive: true });

  const req = snapshot.request;
  const authType = req.auth.type === "none" ? "Ninguna" :
    req.auth.type === "bearer" ? "Bearer Token" :
    req.auth.type === "basic" ? "Basic Auth" : "API Key";

  const content = `# ${req.method.toUpperCase()} ${req.url}

## Endpoint
- **Metodo:** ${req.method.toUpperCase()}
- **URL:** ${req.url}
- **Autenticacion:** ${authType}

## Parametros
${buildParamsTable(req)}

## Headers
${buildHeadersTable(req)}

## Respuesta (${snapshot.response.status} ${snapshot.response.statusText})
### Estructura
${extractResponseStructure(snapshot.response.body)}

### Guardado: "${snapshot.name}"
> Version ${snapshot.version} — ${snapshot.updatedAt}${snapshot.updatedBy ? ` por ${snapshot.updatedBy}` : ""}

---
_Generado automaticamente por Oficina Pixelart_
`;

  await writeFile(join(dir, fileName), content, "utf-8");
}
