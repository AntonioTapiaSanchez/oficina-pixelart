# Spec: Activity Log + Asana Tab Interactivo + Johnny Workspace

**Fecha:** 2026-03-24
**Estado:** Aprobado

## Resumen

Tres sistemas interconectados que convierten a Johnny en un asistente operativo completo:

1. **Daily Activity Log** — Registro cronológico de todo lo que pasa en la oficina
2. **Asana Tab Interactivo** — Dashboard estructurado que reemplaza abrir Asana
3. **Johnny Workspace** — Escritorio dual (operativo + personal) con notas y recordatorios

## 1. Daily Activity Log

### Propósito

Archivo por día que registra toda la actividad de la oficina: agentes lanzados, reportes generados, análisis completados, cancelaciones, errores. Sirve como fuente de contexto ligera para Johnny y como historial visible para el usuario.

### Almacenamiento

```
server/data/activity/
  2026-03-24.jsonl
  2026-03-23.jsonl
  ...
```

Formato JSONL (una línea JSON por evento). Los archivos NUNCA se eliminan automáticamente — sirven como historial para detectar pendientes de días anteriores. Archivos mayores a 90 dias se pueden archivar manualmente.

### Bootstrapping

- `server/data/` se crea automaticamente al primer uso (`fs.mkdir recursive`)
- Agregar `server/data/` a `.gitignore`
- Si el directorio no existe al startup, se crea sin error

### Concurrencia

Multiples agentes pueden terminar simultaneamente. `activity-log.ts` usa un write queue interno (async mutex) para serializar escrituras al JSONL y evitar corrupcion por escrituras intercaladas.

### Esquema de Evento

```typescript
// Named "DailyLogEntry" to avoid collision with existing ActivityEvent in shared/src/types.ts
interface DailyLogEntry {
  ts: string;              // ISO 8601 timestamp
  actor: string;           // "asana-pm" | "flow-analyzer" | "cli" | "server" | "user"
  type: ActivityType;
  summary: string;         // 1-2 líneas, legible por humano y por Johnny
  detail?: unknown;        // Datos estructurados opcionales (JSON libre)
  status?: "success" | "partial" | "error" | "cancelled" | "interrupted" | "timeout";
  pending?: string[];      // Cosas que quedaron sin hacer
  originalPrompt?: string; // Para interrupciones: qué se le pidió al agente
  turnsCompleted?: number; // Para interrupciones: cuánto avanzó
  lastAction?: string;     // Para interrupciones: última acción del agente
}

type ActivityType =
  | "dispatch"       // Johnny lanzó un agente
  | "report"         // Un agente generó un reporte/resultado
  | "analysis"       // Un agente completó un análisis
  | "implementation" // Un agente implementó algo
  | "agent-cancelled"   // Agente cancelado manualmente (botón detener)
  | "agent-interrupted" // Agente interrumpido (pestaña cerrada / WS disconnect)
  | "agent-error"       // Agente crasheó
  | "agent-timeout"     // Agente excedió turns o budget
  | "decision"       // Johnny o usuario registró una decisión
  | "manual"         // Acción manual registrada
  ;
```

### Tipos de Terminación de Agente

| Tipo | Quién detecta | Cómo se registra |
|------|--------------|-----------------|
| Éxito | El agente (llama `reportActivity`) | `status: "success"` |
| Parcial | El agente (llama `reportActivity`) | `status: "partial"`, `pending: [...]` |
| Cancelado (botón detener) | Server (`stopAgent`) | `status: "cancelled"` + prompt original + último turn |
| Pestaña cerrada | Server (WS disconnect handler) | `status: "interrupted"` + prompt original + último turn |
| Error/crash | Server (catch en `runAgentQuery`) | `status: "error"` + error message |
| Timeout (turns/budget) | Server (query result check) | `status: "timeout"` + turns completados |

Para cancelaciones/interrupciones, el SERVER es quien escribe al registro porque el agente ya no puede hacerlo. El server tiene acceso a: `session.agentType`, el prompt original, el conteo de turns, y el último tool call.

### Digest para Johnny

Al inicio de cada mensaje del usuario, el server genera un resumen comprimido de las últimas horas (no el archivo completo) e inyecta al system prompt de Johnny:

```
## Registro de hoy (resumen)
[08:15] asana-pm: reporte OK — 16 tareas, 6 vencidas
[09:00] flow-analyzer: análisis VPN — success, 3 archivos relevantes
[09:30] flow-analyzer: cancelado en turn 8 — pendiente: auth-middleware.ts
```

El digest se genera llamando `getActivityDigest(hours=8)` que filtra y formatea las entradas mas recientes. Maximo 20 entradas o 30 lineas — lo que sea menor. Dias muy activos se truncan con "[+N eventos mas]".

### Pendientes Cross-Day

Al inicio de una nueva sesión, Johnny también revisa el día anterior buscando eventos con `status: "partial" | "cancelled" | "interrupted"` o con `pending: [...]` no vacío. Esto le permite preguntar: "Ayer quedó pendiente el análisis de VPN, ¿lo retomamos?"

### MCP Tools

```typescript
// Escribir al registro del día
reportActivity(params: {
  summary: string;
  detail?: unknown;
  status?: string;
  pending?: string[];
}): { ok: true }

// Leer resumen comprimido
getActivityDigest(params: {
  hours?: number;   // default 8
  date?: string;    // default hoy, formato YYYY-MM-DD
}): { digest: string }

// Leer log completo de un día
getActivityLog(params: {
  date?: string;    // default hoy
}): { events: DailyLogEntry[] }
```

El campo `actor` en `reportActivity` se infiere automaticamente del agente que hace la llamada (via `session.agentType`). No es necesario pasarlo como parametro.

### Notificación a Johnny

Cuando se escribe una entrada al registro, el server emite un evento WebSocket:

```typescript
broadcast({ type: "activity:new-entry", entry: DailyLogEntry })
```

El chat principal (CLI) intercepta este evento. Si el entry viene de un agente terminando (`type` es `report`, `agent-cancelled`, `agent-error`, etc.), Johnny recibe una notificación en su contexto y puede informar al usuario o tomar acción (re-lanzar, programar seguimiento, etc.).

### Vista en Monitor/Estado

El tab de Monitor incluye una sección "Registro del Día" que muestra el timeline de actividad en formato cronológico. Cada entrada muestra:
- Timestamp
- Actor (ícono del agente o "server")
- Summary
- Badge de status (success verde, partial amarillo, error/cancelled rojo)

---

## 2. Asana Tab Interactivo

### Propósito

Reemplazar la necesidad de abrir Asana. Dashboard estructurado con datos JSON (no markdown), detalle de tareas al clic, y registro de actividad de Niobe.

### Datos Estructurados

Niobe ya no solo escribe markdown — también llama `setAsanaData` para enviar datos estructurados al tab.

```typescript
interface AsanaData {
  user: { name: string; gid: string };
  tasks: AsanaTask[];
  teamSummary: Array<{ name: string; total: number; overdue: number }>;
  updatedAt: number;
}

interface AsanaTask {
  gid: string;
  name: string;
  project: string;
  section: string;
  assignee: string;
  assigneeGid: string;
  dueOn: string | null;
  urgency: "overdue" | "this_week" | "on_time" | "no_date";
  notes?: string;          // Descripcion (cargada on-demand en detalle)
  subtasks?: AsanaTask[];  // Subtareas (cargadas on-demand)
}

interface AsanaTaskDetail {
  gid: string;
  notes: string;
  subtasks: AsanaTask[];
  comments: Array<{ gid: string; text: string; createdBy: string; createdAt: string }>;
  loadedAt: number;       // Timestamp de cache — se re-pide si > 10 min
}
```

### Vistas del Tab

Tres sub-tabs internos:

#### Vista 1: Dashboard (default)

- **Header:** Contadores — `16 pendientes | 6 🔴 vencidas | 0 ✅ hoy`
- **Tus Tareas:** Cards agrupadas por urgencia (🔴 🟡 🟢 ⚪), clicables
- **Equipo:** Sección colapsable con tabla resumen por persona (nombre, total, vencidas)
- **Footer:** Timestamp última actualización + botón "Actualizar" (lanza asana-pm)

Cada task card muestra: nombre, proyecto (badge), sección, fecha límite, indicador de urgencia.

#### Vista 2: Detalle de Tarea

Se abre al hacer clic en una tarea del dashboard.

- **Breadcrumb:** `Dashboard > Nombre Tarea`
- **Info:** Nombre, proyecto, sección, assignee, fecha límite
- **Descripción:** `notes` de Asana (cargada on-demand via `asana_get_task`)
- **Subtareas:** Lista (cargadas on-demand)
- **Comentarios:** Últimos 5 (cargados on-demand via `asana_get_task_stories`)
- **Acción:** Botón "Analizar con equipo" → envía mensaje a Johnny: "Enfoquémonos en la tarea [nombre]"
- **Navegación:** Botón "← Volver" al dashboard

Los datos de detalle se obtienen via una ruta REST directa en el server (`GET /api/asana/task/:gid`) que llama a la API de Asana con el token configurado — NO lanza un agente completo. Esto es rapido (~1s) vs un dispatch de agente (~30s). El resultado se cachea en el store por 10 minutos.

#### Vista 3: Registro Niobe

Timeline de actividad de Niobe, filtrado del Daily Activity Log (`actor: "asana-pm"`).
- Cada entrada: timestamp + summary + status badge
- Permite ver historial de reportes y acciones de Niobe

### Store (Zustand)

```typescript
// Nuevos campos en OfficeStore
asanaData: AsanaData | null;
asanaTaskDetail: Record<string, AsanaTaskDetail>;  // cache gid -> detail
asanaActiveView: "dashboard" | "detail" | "log";
asanaSelectedTask: string | null;  // gid de tarea seleccionada
setAsanaData: (data: AsanaData) => void;
setAsanaTaskDetail: (gid: string, detail: AsanaTaskDetail) => void;
setAsanaActiveView: (view: string) => void;
setAsanaSelectedTask: (gid: string | null) => void;
```

### MCP Tool

```typescript
// Actualizar datos estructurados del tab
setAsanaData(params: {
  data: AsanaData;
}): { ok: true }
```

Se registra como tool en el office MCP server. Al ejecutarse:
1. Guarda en memoria del server
2. Emite broadcast WebSocket: `{ type: "asana:data", payload: AsanaData }`
3. Cliente captura en `ws-client.ts` y actualiza el store

### Auto-refresh

- Al conectar proyecto → se lanza asana-pm automáticamente para refresh inicial
- Al cambiar tarea enfocada (clic en detalle) → se piden datos frescos de esa tarea
- El dashboard general es bajo demanda (botón o chat)

### Prompt de asana-pm (actualización)

Se agrega instrucción al final del prompt de asana-pm:

```
## Output
Después de generar el reporte en texto, SIEMPRE llama las herramientas:
1. setAsanaData() — con los datos estructurados de tareas
2. reportActivity() — con el resumen de lo que hiciste

Esto actualiza el tablero de Asana y el registro del día.
```

---

## 3. Johnny Workspace (Escritorio del Gerente)

### Propósito

Darle a Johnny persistencia propia: notas operativas que él gestiona, y notas/recordatorios personales que el usuario le dicta. Johnny tiene acceso a ambos espacios.

### Almacenamiento

```
server/data/johnny/
  ops/                    # Operativo — Johnny gestiona automáticamente
    notes.jsonl
    reminders.jsonl
    decisions.jsonl
  user/                   # Personal — el usuario dicta
    notes.jsonl
    reminders.jsonl
    lists.jsonl
```

### Esquemas

```typescript
interface JohnnyNote {
  id: string;           // uuid corto
  ts: string;           // ISO 8601
  text: string;
  source: "auto" | "user";  // quién la creó
  tags?: string[];      // categorización libre
}

interface JohnnyReminder {
  id: string;
  ts: string;           // cuándo se creó
  triggerAt: string;    // cuándo recordar (ISO 8601)
  text: string;
  source: "auto" | "user";
  resolved: boolean;
  resolvedAt?: string;
}

interface JohnnyDecision {
  id: string;
  ts: string;
  text: string;         // qué se necesita decidir
  context?: string;     // por qué surgió
  resolved: boolean;
  resolution?: string;  // qué se decidió
  resolvedAt?: string;
}

interface JohnnyList {
  id: string;
  ts: string;
  title: string;
  items: Array<{ text: string; done: boolean }>;
}
```

### Diferencia Operativo vs Personal

| Aspecto | Operativo (`ops/`) | Personal (`user/`) |
|---------|-------------------|-------------------|
| Quién crea | Johnny automáticamente | El usuario le dicta |
| Propósito | Gestión interna de la oficina | Ideas, listas, notas del usuario |
| Ejemplo nota | "El agente X falló 2 veces en esta tarea" | "Futura feature: tutorial de onboarding" |
| Ejemplo reminder | "Relanzar análisis VPN pendiente" | "Viernes revisar fixes de Carlos" |
| Ejemplo decision | "Pendiente: elegir enfoque remesas" | N/A (decisiones son siempre operativas) |
| Ejemplo list | N/A | "Pasos para deploy a producción: 1..." |
| Limpieza | Johnny resuelve y archiva cuando ya no aplican | Solo el usuario elimina |
| Visibilidad | Johnny las consulta, usuario puede verlas | Ambos ven y consultan |

### MCP Tools

```typescript
// Notas
addNote(params: { text: string; space: "ops" | "user"; tags?: string[] }): { id: string }
getNotes(params: { space?: "ops" | "user" }): { notes: JohnnyNote[] }
deleteNote(params: { id: string }): { ok: true }

// Recordatorios
addReminder(params: { text: string; triggerAt: string; space: "ops" | "user" }): { id: string }
getReminders(params: { space?: "ops" | "user"; activeOnly?: boolean }): { reminders: JohnnyReminder[] }
resolveReminder(params: { id: string }): { ok: true }

// Decisiones pendientes
addPendingDecision(params: { text: string; context?: string }): { id: string }
getPendingDecisions(): { decisions: JohnnyDecision[] }
resolveDecision(params: { id: string; resolution: string }): { ok: true }

// Listas del usuario
addList(params: { title: string; items: string[] }): { id: string }
getLists(): { lists: JohnnyList[] }
updateList(params: { id: string; items: Array<{ text: string; done: boolean }> }): { ok: true }
deleteList(params: { id: string }): { ok: true }

// Lectura combinada (para inyección a system prompt)
getWorkspaceSummary(): { summary: string }
```

### Mecanismo de Recordatorios

Los recordatorios se verifican en dos momentos:
1. **Al construir el system prompt de Johnny** (cada mensaje del usuario): `getWorkspaceSummary()` revisa `triggerAt <= now` y marca los activos
2. **Check periodico en el server**: cada 5 minutos, revisa recordatorios pendientes y emite `johnny:reminder-due` via WebSocket si hay alguno vencido

Los recordatorios vencidos aparecen destacados en la inyeccion de contexto de Johnny para que los mencione proactivamente.

### Inyección a Johnny

Al inicio de cada conversación, se inyecta el resumen del workspace:

```
## Tu escritorio
📌 Notas ops: "Eduardo se encarga de PCI este trimestre"
📌 Notas usuario: "Futura feature: tutorial onboarding con acompañamiento"
⏰ Recordatorio (hoy): Revisar fixes de Carlos
❓ Decisión pendiente: Enfoque de remesas UNITELLER (desde 2026-03-22)
📋 Lista: "Pasos deploy producción" (3/5 items completados)
```

### Vista en UI

En el tab de Monitor/Estado se agrega sección "Escritorio Johnny":
- Sub-pestañas: Notas | Recordatorios | Decisiones | Listas
- Separación visual entre operativas (badge "auto") y personales (badge "usuario")
- Los recordatorios vencidos aparecen destacados
- Las decisiones pendientes muestran días abiertos

---

## 4. Flujo de Interconexión

### Ciclo completo de un agente

```
1. Usuario pide algo al chat principal
2. Johnny registra dispatch en Daily Log
3. Johnny lanza al agente especializado
4. Agente trabaja (herramientas MCP)
5a. Agente termina OK:
    → Llama reportActivity() con summary + status
    → Si es asana-pm: también llama setAsanaData()
    → Server emite "activity:new-entry"
    → Johnny recibe notificación, informa al usuario
5b. Agente es cancelado/interrumpido:
    → Server detecta terminación anormal
    → Server escribe al Daily Log con contexto (prompt, turns, última acción)
    → Server emite "activity:new-entry"
    → Johnny recibe, pregunta: "¿Relanzar o dejar pendiente?"
6. Si queda pendiente → Johnny lo anota en ops/decisions.jsonl
7. En próxima sesión → Johnny lee pendientes y pregunta si retomar
```

### Context injection a Johnny (system prompt)

```
## Registro de hoy (últimas 8h)
[08:15] asana-pm: reporte OK — 16 tareas, 6 vencidas
[09:00] flow-analyzer: cancelado turn 8 — pendiente: auth-middleware.ts

## Datos Asana (refresh 08:15)
16 pendientes, 6 vencidas. Más urgente: Remediación Vulnerabilidades (24d)

## Tu escritorio
📌 "Eduardo maneja PCI este trimestre"
⏰ Hoy: Revisar fixes Carlos
❓ Pendiente: Enfoque remesas UNITELLER (2d)
```

Esto le da contexto completo en ~15 líneas sin cargar conversaciones enteras.

---

## 5. Archivos a Crear/Modificar

### Nuevos archivos

| Archivo | Propósito |
|---------|-----------|
| `shared/src/activity.ts` | Tipos: `DailyLogEntry`, `ActivityType` |
| `shared/src/johnny-workspace.ts` | Tipos: `JohnnyNote`, `JohnnyReminder`, `JohnnyDecision`, `JohnnyList` |
| `shared/src/asana-types.ts` | Tipos: `AsanaData`, `AsanaTask`, `AsanaTaskDetail` |
| `server/src/activity-log.ts` | Lógica: escribir/leer/digest del daily log |
| `server/src/johnny-workspace.ts` | Lógica: CRUD de notas/reminders/decisions/lists |
| `client/src/components/AsanaDashboard.tsx` | Vista dashboard del tab Asana |
| `client/src/components/AsanaTaskDetail.tsx` | Vista detalle de tarea |
| `client/src/components/AsanaLog.tsx` | Vista registro de Niobe |
| `client/src/components/JohnnyWorkspace.tsx` | Vista escritorio de Johnny en Monitor |
| `client/src/components/ActivityTimeline.tsx` | Vista registro del día en Monitor |

### Archivos a modificar

| Archivo | Cambio |
|---------|--------|
| `server/src/mcp-tools.ts` | Agregar tools: `reportActivity`, `getActivityDigest`, `getActivityLog`, `setAsanaData`, `addNote`, `addReminder`, `addPendingDecision`, `getWorkspaceSummary`, `addList`, etc. |
| `server/src/agent-process.ts` | Escribir al log en cancelación/interrupción/error/timeout. Inyectar digest + workspace summary al system prompt de Johnny. |
| `server/src/cli.ts` | Inyectar activity digest + workspace summary al system prompt del chat principal |
| `client/src/store.ts` | Agregar: `asanaData`, `asanaTaskDetail`, `asanaActiveView`, `asanaSelectedTask`, `activityLog`, `johnnyWorkspace` |
| `client/src/ws-client.ts` | Manejar eventos: `asana:data`, `activity:new-entry`, `johnny:workspace-update` |
| `client/src/components/AsanaPanel.tsx` | Reescribir: router de vistas (dashboard/detail/log) |
| `client/src/components/MonitorPanel.tsx` | Agregar tabs: "Registro del Día" + "Escritorio Johnny" |
| `server/src/built-in-agents/asana-pm.md` | Agregar instrucciones para llamar `setAsanaData` + `reportActivity` |
| `server/src/routes.ts` | Exponer endpoints REST: activity log, workspace, `GET /api/asana/task/:gid` (detalle directo) |
| `shared/src/types.ts` | Agregar nuevos eventos WSEvent: `asana:data`, `activity:new-entry`, `johnny:workspace-update`, `johnny:reminder-due` |
| `shared/src/index.ts` | Exportar nuevos modulos: `activity.ts`, `johnny-workspace.ts`, `asana-types.ts` |
| `.gitignore` | Agregar `server/data/` |
