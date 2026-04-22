import { useState } from "react";
import { MessageSquare, GitBranch, ClipboardList, Bug, Settings, BarChart3, Brain, TerminalSquare, FileCode, FolderOpen, Compass, Plug, Keyboard, Send, X as XIcon, LayoutDashboard, ScrollText, Briefcase, type LucideIcon } from "lucide-react";
import "./rpg-chat.css";

type Section = "chat" | "git" | "prs" | "issues" | "workflows" | "estado" | "memoria" | "api" | "sdk" | "shortcuts" | "terminal" | "editor" | "navegacion" | "workspaces" | "asana" | "registro" | "escritorio";

const SECTIONS: Array<{ id: Section; label: string; Icon: LucideIcon }> = [
  { id: "chat", label: "Chat", Icon: MessageSquare },
  { id: "git", label: "Git", Icon: GitBranch },
  { id: "prs", label: "Pull Requests", Icon: ClipboardList },
  { id: "issues", label: "Issues", Icon: Bug },
  { id: "workflows", label: "Workflows", Icon: Settings },
  { id: "estado", label: "Estado", Icon: BarChart3 },
  { id: "memoria", label: "Memoria", Icon: Brain },
  { id: "api", label: "API Client", Icon: Send },
  { id: "terminal", label: "Terminal", Icon: TerminalSquare },
  { id: "editor", label: "Editor", Icon: FileCode },
  { id: "workspaces", label: "Workspaces", Icon: FolderOpen },
  { id: "navegacion", label: "Navegacion", Icon: Compass },
  { id: "asana", label: "Asana", Icon: LayoutDashboard },
  { id: "registro", label: "Registro Diario", Icon: ScrollText },
  { id: "escritorio", label: "Escritorio", Icon: Briefcase },
  { id: "sdk", label: "SDK Features", Icon: Plug },
  { id: "shortcuts", label: "Atajos", Icon: Keyboard },
];

interface Cap {
  title: string;
  items: string[];
}

const DATA: Record<Section, Cap[]> = {
  chat: [
    {
      title: "Conversacion",
      items: [
        "Enviar mensajes — Enter para enviar, Shift+Enter para nueva linea",
        "Adjuntar imagenes — pegar (Ctrl+V), arrastrar, o boton de clip",
        "Referenciar archivos — escribe @archivo.ts para incluir contexto",
        "Sugerencias de prompt — aparecen despues de cada respuesta",
        "Historial — flechas arriba/abajo para navegar mensajes anteriores",
        "Cambiar modelo — boton M para elegir Sonnet, Opus o Haiku",
      ],
    },
    {
      title: "Despacho de agentes",
      items: [
        "Claude envia tu pregunta al agente correcto automaticamente",
        "Cada agente se abre en su propia pestana",
        "Multiples agentes pueden correr en paralelo",
        "Enviar mensajes de seguimiento a un agente activo",
        "Detener un agente en cualquier momento",
      ],
    },
    {
      title: "Git desde el chat",
      items: [
        '"Cual es el estado del repo?" — ve branch y cambios',
        '"Que cambios hubo hoy?" — historial de commits',
        '"Crea un branch feature/login" — crea y cambia de branch',
        '"Busca donde se usa AuthService" — busca en el codigo',
        '"Muestra la estructura del proyecto" — arbol de archivos',
      ],
    },
    {
      title: "PRs e Issues desde el chat",
      items: [
        '"Lista las PRs abiertas" — muestra PRs con estado y reviews',
        '"Explicame que hace el PR #15" — analiza cambios y riesgos',
        '"Crea un PR con titulo Add login" — push + crear PR en GitHub',
        '"Comenta el PR explicando los ajustes" — postea comentario en GitHub',
        '"Aprueba el PR #42" — crea review de aprobacion',
        '"Crea un issue para este bug" — crea issue en GitHub',
        "Las acciones de escritura siempre piden confirmacion antes de ejecutar",
      ],
    },
    {
      title: "Checkpoints",
      items: [
        "Cada cambio de archivo crea un checkpoint automatico",
        'Boton "Volver aqui" en cada checkpoint del chat',
        "Boton de undo rapido en la barra inferior",
        "Fork de sesion para explorar alternativas sin perder estado",
      ],
    },
  ],
  git: [
    {
      title: "Staging selectivo",
      items: [
        "Archivos separados en: Staged, Changes, Untracked, Conflictos",
        "[+] para subir archivo al staging, [-] para bajar, [✕] para descartar",
        "Expandir archivo para ver diff inline con hunks",
        "[+ hunk] / [- hunk] — staging por bloque de cambios individual",
        "↑ all / ↓ all — stage o unstage de todos los archivos",
        "Commit solo con archivos en staging",
      ],
    },
    {
      title: "Resolucion de conflictos",
      items: [
        "Deteccion automatica de conflictos (UU, AA, DD, AU, UA, etc.)",
        "Aceptar actual (ours) / Aceptar entrante (theirs) / Aceptar ambos",
        "Resolver con IA — envia al chat, Claude propone solucion, espera tu aprobacion",
      ],
    },
    {
      title: "Branches",
      items: [
        "Crear nueva branch",
        "Cambiar entre branches (checkout)",
        "Mergear branches",
        "Eliminar branches",
        "Stash — guardar y recuperar cambios temporales",
        "Cambios guardados — guardar y restaurar cambios temporales con nombre descriptivo",
        "Ver archivos y diffs de cada cambio guardado",
      ],
    },
    {
      title: "Historial",
      items: [
        "Ver ultimos 30 commits con autor y fecha",
        "Expandir commit para ver archivos cambiados",
        "Click en archivo para ver diff inline (rojo/verde)",
      ],
    },
    {
      title: "Autenticacion GitHub",
      items: [
        "OAuth Device Flow — login estilo GitHub Desktop (abre navegador)",
        "Token personal (PAT) — opcion de pegar token manualmente",
        "Multi-cuenta — cambiar entre personal y trabajo por proyecto",
        "Cada proyecto recuerda que cuenta de GitHub usa",
      ],
    },
  ],
  prs: [
    {
      title: "Visualizacion",
      items: [
        "Filtrar por estado: Abiertas / Cerradas / Todas",
        "Ver titulo, autor, branch, reviews, CI status, lineas cambiadas",
        "Badge de draft, aprobado, cambios solicitados, pending",
        "Paginacion — boton Cargar mas al final de la lista",
      ],
    },
    {
      title: "Acciones",
      items: [
        "Aprobar — crear review de aprobacion",
        "Pedir cambios — review con mensaje explicando que ajustar",
        "Merge — dropdown para elegir squash, rebase o merge (con confirmacion)",
        "Copilot review — pedir revision automatica de Copilot",
        "Actualizar branch — sincronizar con base",
        "Cerrar / Reabrir PR",
      ],
    },
    {
      title: "Colaboracion",
      items: [
        "Asignados — ver y agregar personas, boton Asignarme rapido",
        "Reviewers — pedir revision a colaboradores del repo",
        "Comentarios inline — escribir y responder comentarios sin salir",
        "Crear PR — formulario con branch, base, titulo, descripcion y draft",
      ],
    },
    {
      title: "Detalle y Diffs",
      items: [
        "Expandir PR para ver descripcion completa",
        "Reviews — quien aprobo o pidio cambios",
        "Archivos cambiados con diff inline por archivo (hunks rojo/verde)",
      ],
    },
    {
      title: "Analisis con IA",
      items: [
        'Boton "Analizar con IA" abre el chat con contexto del PR',
        "Claude lee el PR completo y su diff via API de GitHub",
        "Explica que hace, archivos criticos, riesgos y sugerencias",
        "Desde el chat puedes pedir: comentar, aprobar, pedir cambios",
      ],
    },
  ],
  issues: [
    {
      title: "Visualizacion",
      items: [
        "Filtrar por estado: Abiertas / Cerradas / Todas",
        "Ver titulo, autor, labels, asignados",
        "Paginacion — boton Cargar mas",
      ],
    },
    {
      title: "Acciones",
      items: [
        "Crear issue — formulario con titulo, descripcion, labels y asignados",
        "Comentar — escribir y responder comentarios inline",
        "Asignarme — asignarse rapidamente",
        "Labels — agregar y quitar labels en issues existentes",
        "Cerrar / Reabrir issues",
      ],
    },
    {
      title: "Analisis con IA",
      items: [
        'Boton "Analizar con IA" envia el issue al chat',
        "Claude analiza el issue y sugiere como abordarlo",
        "Desde el chat puedes pedir: comentar, cerrar, crear sub-issues",
      ],
    },
  ],
  workflows: [
    {
      title: "Editor visual",
      items: [
        "Canvas con nodos arrastrables (React Flow)",
        "3 tipos: DataNode (formulario), GateNode (aprobacion), AgentNode (ejecucion)",
        "Conectar nodos con edges — deteccion automatica de ciclos",
        "Panel YAML con sincronizacion bidireccional",
        "Auto-layout para organizar nodos automaticamente",
      ],
    },
    {
      title: "Ejecucion",
      items: [
        "DataNodes se llenan automaticamente con los valores configurados",
        "Gates pausan la ejecucion para aprobacion del usuario",
        "AgentNodes lanzan agentes reales del proyecto",
        "fileOverrides: el engine modifica archivos antes y restaura despues",
        "Monitoreo en tiempo real del progreso de cada paso",
      ],
    },
    {
      title: "Gestion",
      items: [
        "Crear workflows nuevos (desde el editor o desde el chat)",
        "Editar workflows existentes",
        "Eliminar workflows",
        "Se guardan como YAML en .claude/oficina/workflows/",
      ],
    },
  ],
  estado: [
    {
      title: "Salud del proyecto",
      items: [
        "Vista por pisos: cada piso muestra sus agentes y estadisticas",
        "Estado de cada agente: idle, working, done, failed",
        "Ejecuciones del dia por agente",
        "Ultima accion realizada por cada agente",
      ],
    },
    {
      title: "Reportes",
      items: [
        "Click en un agente para ver historial completo",
        "Total de ejecuciones y ejecuciones del dia",
        "Prompt, resultado y duracion de cada ejecucion",
        "Feed de actividad reciente con timestamps",
      ],
    },
  ],
  memoria: [
    {
      title: "Conocimiento del proyecto",
      items: [
        "Archivos de memoria organizados por categoria",
        "Categorias: proyecto, decisiones, preferencias, por agente",
        "Los agentes proponen conocimiento automaticamente",
        "Cola de aprobacion — tu decides que se guarda",
      ],
    },
  ],
  api: [
    {
      title: "Cliente API (estilo Postman)",
      items: [
        "Conecta con tu cuenta de Postman via POSTMAN_API_KEY",
        "Navega colecciones, carpetas y requests en el sidebar",
        "Buscar colecciones por nombre",
        "Crear colecciones, carpetas y requests desde la interfaz",
        "Nombres de carpetas con word-wrap completo (no se cortan)",
      ],
    },
    {
      title: "Pestanas multiples",
      items: [
        "Hasta 10 pestanas abiertas simultaneamente",
        "Cada pestana conserva su request, respuesta y estado independiente",
        "Click en sidebar: activa pestana existente o abre nueva",
        "Pestanas persisten al navegar a otras secciones y al recargar",
        "Indicador de modificado (punto amarillo) cuando cambias algo",
        "Cerrar pestanas con X, la adyacente se activa automaticamente",
      ],
    },
    {
      title: "Editor de requests",
      items: [
        "Selector de metodo HTTP (GET, POST, PUT, PATCH, DELETE, OPTIONS, HEAD)",
        "URL con deteccion automatica de :pathParams",
        "Pestanas: Params, Headers, Body, Auth, Guardados",
        "Body: JSON, raw, form-urlencoded o ninguno",
        "Auth: Bearer, Basic, API Key o ninguna",
        "Variables de entorno {{variable}} con selector de environment",
        "Overrides locales de variables sin modificar el environment",
        "Warning si hay variables sin resolver antes de enviar",
      ],
    },
    {
      title: "Respuestas y visor",
      items: [
        "Status HTTP con color (2xx verde, 4xx amarillo, 5xx rojo)",
        "Tiempo de respuesta y tamano del body",
        "Body con JSON pretty-printed y pestana de Headers",
        "Boton Guardar para crear snapshots de respuestas",
      ],
    },
    {
      title: "Snapshots guardados",
      items: [
        "Guardar respuestas con nombre y descripcion (ej: 'Respuesta exitosa usuarios MX')",
        "Cada snapshot guarda: request completo + respuesta + fecha + version",
        "Pestana Guardados muestra lista con fecha/hora, version y autor",
        "Cargar snapshot en editor — restaura URL, params, headers, body, auth",
        "Deteccion de cambio de schema — warning si la estructura de respuesta cambio",
        "Versionado automatico al actualizar un snapshot existente",
      ],
    },
    {
      title: "Compartir entre companeros",
      items: [
        "Exportar todos los snapshots como archivo JSON",
        "Importar JSON de un companero — merge inteligente por fecha",
        "Resumen de import: X nuevos, X actualizados, X omitidos",
        "Misma cuenta Postman = requests coinciden automaticamente",
        "Fecha y hora visible para coordinar: 'tu snapshot es del 22 mar 3pm? el mio tambien'",
      ],
    },
    {
      title: "Auto-documentacion para agentes",
      items: [
        "Cada snapshot genera documentacion Markdown automaticamente",
        "Guardado en .claude/oficina/api-docs/ dentro del proyecto",
        "Incluye: endpoint, parametros, headers, estructura de respuesta",
        "Los agentes leen estos docs para entender los datos disponibles sin ejecutar requests",
        "Se actualiza automaticamente al guardar o actualizar snapshots",
      ],
    },
  ],
  terminal: [
    {
      title: "Terminal integrado",
      items: [
        "Ejecutar comandos sin salir de la plataforma",
        "Output con colores ANSI en tiempo real",
        "Historial de comandos con flechas arriba/abajo",
        "Detener proceso en ejecucion con boton Stop",
        "Limpiar output con boton de basura",
        "Bloqueo de comandos peligrosos (rm -rf /, sudo, etc.)",
      ],
    },
  ],
  editor: [
    {
      title: "Editor de codigo",
      items: [
        "Abrir archivos desde el Directorio o desde diffs de Git",
        "Monaco Editor con syntax highlighting y autodeteccion de lenguaje",
        "Guardar con Ctrl+S — indicador de archivo modificado",
        "Busqueda con Ctrl+F, undo/redo, indentacion automatica",
        "Se carga solo cuando lo usas (no afecta la carga inicial)",
        "Proteccion: no permite abrir archivos binarios ni mayores a 1MB",
      ],
    },
  ],
  navegacion: [
    {
      title: "Sidebar + Tab Bar",
      items: [
        "Sidebar izquierdo con iconos para secciones: Proyecto, Git, Monitor, Workflows, API, Terminal",
        "Tab bar superior solo para Chat y agentes activos",
        "Sidebar y tab bar son mutuamente excluyentes — uno activo a la vez",
        "Click en icono del sidebar muestra esa seccion, click en tab vuelve al chat",
        "Escape siempre vuelve al Chat",
        "StatusBar muestra branch actual — click para ir a Git > Branches",
      ],
    },
  ],
  workspaces: [
    {
      title: "Espacio de trabajo por agente",
      items: [
        "Cada agente tiene su propio workspace en .claude/oficina/workspaces/",
        "Secciones auto-generadas segun el rol: reports/, flows/, incidents/, notes/, etc.",
        "Artefactos con formato tipado: report, flow, incident, reference, note, pattern",
        "Vistas formateadas por tipo — no texto plano, cada tipo tiene su propio layout",
        "Explorador completo en Monitor > perfil del agente > Espacio de Trabajo",
      ],
    },
    {
      title: "Guardado progresivo",
      items: [
        "Los agentes guardan artefactos automaticamente mientras trabajan",
        "PostToolUse hooks analizan cada resultado de herramienta",
        "Reglas automaticas: resultados de tests → reports/, errores → incidents/",
        "Analisis con IA (Sonnet) para decidir si guardar artefactos no triviales",
        "Feed en tiempo real en la pestana del agente activo",
      ],
    },
    {
      title: "Dinamico y colaborativo",
      items: [
        "El agente o el usuario pueden crear nuevas secciones en cualquier momento",
        "Instrucciones del workspace se inyectan al prompt del agente automaticamente",
        "Los agentes saben que tienen su espacio y que formato usar para guardar",
        "Util para: documentar flujos, guardar reportes de test, registrar incidentes",
      ],
    },
  ],
  asana: [
    {
      title: "Dashboard Kanban",
      items: [
        "Tablero con columnas por seccion del proyecto (Backlog, Autorizadas, En Progreso, etc.)",
        "Las secciones se cargan dinamicamente desde Asana — funciona con cualquier proyecto",
        "Drag & drop tareas entre columnas — mueve en Asana automaticamente",
        "Columnas colapsables — doble clic en el header para colapsar/expandir",
        "Columnas reordenables — arrastra headers para cambiar posicion (persiste en localStorage)",
        "Boton Actualizar — carga datos directo de la API de Asana (sin agente)",
        "Datos persisten en disco — sobrevive reinicios del server",
        "Se restaura automaticamente al recargar la pagina",
      ],
    },
    {
      title: "Cards de tareas",
      items: [
        "Cada card muestra: nombre, proyecto, fecha limite con color de urgencia, assignee",
        "Expandir card (chevron) para ver: descripcion, subtareas, comentarios",
        "Click en el nombre abre vista de detalle completa",
        "Cards arrastrables entre columnas con GIDs reales de Asana",
      ],
    },
    {
      title: "Acciones directas",
      items: [
        "Completar tarea — marca como done en Asana y refresca dashboard",
        "Mover seccion — selector con secciones reales del proyecto",
        "Comentar — agregar comentario en Asana desde la card expandida",
        "Analizar con equipo — envia la tarea al chat para que los agentes la trabajen",
      ],
    },
    {
      title: "Asistente PM — Niobe",
      items: [
        "Analisis inteligente — identifica riesgos, tareas estancadas, bloqueos",
        "Recomendaciones — prioriza trabajo por urgencia, impacto y dependencias",
        "Gestion — crea tareas, mueve entre secciones, asigna, comenta, actualiza fechas",
        "Cruce de datos — relaciona tareas de Asana con branches y commits",
        "Deteccion proactiva — tareas abandonadas, sin fecha, trabajo sin registrar",
        "Secciones descubiertas dinamicamente via API (no hardcodeadas)",
      ],
    },
    {
      title: "Configuracion",
      items: [
        "Requiere variable de entorno ASANA_ACCESS_TOKEN",
        "Token personal desde https://app.asana.com/0/my-apps",
        "Sin token: las funciones de Asana se deshabilitan gracefully",
      ],
    },
  ],
  registro: [
    {
      title: "Daily Activity Log",
      items: [
        "Archivo JSONL por dia en server/data/activity/ — un evento por linea",
        "Registra: despachos de agentes, completaciones, cancelaciones, errores, timeouts",
        "El server auto-registra terminaciones de agentes (cancel, error, crash)",
        "Los agentes registran su propio trabajo via reportActivity MCP tool",
        "Archivos nunca se eliminan — sirven como historial de referencia",
      ],
    },
    {
      title: "Digest para el chat principal",
      items: [
        "Se inyecta al system prompt del chat principal en cada mensaje",
        "Resumen compacto de las ultimas 8 horas (maximo 20 entradas)",
        "Incluye pendientes del dia anterior para dar continuidad",
        "El chat principal usa el digest para hacer recomendaciones informadas",
      ],
    },
    {
      title: "Vista en Monitor > Registro",
      items: [
        "Timeline cronologico de toda la actividad de la oficina",
        "Badges de status con color (success verde, partial amarillo, error rojo)",
        "Actualizaciones en tiempo real via WebSocket",
      ],
    },
    {
      title: "Vista en Asana > Registro",
      items: [
        "Timeline filtrado solo por actividad de Niobe (asana-pm)",
        "Muestra cuando genero reportes, si fue cancelada, errores",
      ],
    },
  ],
  escritorio: [
    {
      title: "Notas",
      items: [
        "Notas operativas (ops) — el chat principal las crea automaticamente",
        "Notas del usuario — dictadas por el usuario ('anota que...')",
        "Almacenadas en server/data/johnny/ops/ y user/",
        "El chat principal dice 'anota' y usa el MCP tool addNote",
      ],
    },
    {
      title: "Recordatorios",
      items: [
        "Crear via chat: 'recuerdame el viernes revisar los fixes'",
        "Fecha y hora de activacion (triggerAt)",
        "Check cada 5 minutos en el server para detectar vencidos",
        "Se muestran en el contexto del chat principal cuando vencen",
      ],
    },
    {
      title: "Decisiones pendientes",
      items: [
        "Se registran cuando algo necesita resolucion",
        "Trackeadas hasta que se resuelven explicitamente",
        "Muestran dias abiertos para priorizar",
      ],
    },
    {
      title: "Listas",
      items: [
        "Checklists creados por el usuario con items done/not-done",
        "Crear via chat: 'crea una lista con los pasos para deploy'",
      ],
    },
    {
      title: "Vista en Monitor > Escritorio",
      items: [
        "Pestanas internas: Notas, Recordatorios, Decisiones, Listas",
        "Badges auto (operativo) y usuario para diferenciar origen",
        "Vista de solo lectura — acciones van por el chat",
      ],
    },
  ],
  sdk: [
    {
      title: "Features activas del SDK",
      items: [
        "Hooks — ver que herramienta va a usar Claude antes de ejecutarla",
        "Progress summaries — resumen periodico de que hace cada agente",
        "File checkpointing — rewind a cualquier punto de la conversacion",
        "Fork session — explorar alternativas sin perder el estado",
        "outputFormat — respuestas JSON estructuradas para workflows",
        "Elicitation — MCP servers pueden pedir input al usuario",
        "Plugins — extensible con plugins locales del proyecto",
        "Adaptive thinking — Claude decide cuando y cuanto razonar",
        "Prompt suggestions — sugerencias de seguimiento automaticas",
        "Fallback model — cambia a Sonnet si el modelo principal falla",
      ],
    },
    {
      title: "MCP Tools disponibles (19)",
      items: [
        "Office: getOfficeAgents, getActiveSessions, getProjectInfo, notifyUser",
        "Memory: getProjectMemory, proposeMemory",
        "Workflows: listWorkflows, getWorkflow, createWorkflow",
        "PRs: listPullRequests, getPullRequest, getPullRequestDiff, createPullRequest",
        "Git: getGitStatus, getGitLog, gitCreateBranch, gitCheckout",
        "Code: searchCode, getFileTree",
        "PRs migrados de gh CLI a GitHub REST API (con fallback)",
      ],
    },
  ],
  shortcuts: [
    {
      title: "Navegacion",
      items: [
        "Ctrl+1 — Proyecto (Directorio + Editor)",
        "Ctrl+2 — Git",
        "Ctrl+3 — Monitor (Agentes + Memoria)",
        "Ctrl+4 — Workflows",
        "Ctrl+5 — API",
        "Ctrl+` — Terminal",
        "Escape — Ir al Chat",
        "Ctrl+Tab — Ciclar tabs de agentes",
        "Ctrl+Shift+Tab — Ciclar hacia atras",
        "Ctrl+L — Limpiar chat y detener CLI",
        "Ctrl+S — Guardar archivo (en el editor)",
      ],
    },
    {
      title: "Chat",
      items: [
        "Enter — Enviar mensaje",
        "Shift+Enter — Nueva linea",
        "Flechas arriba/abajo — Historial de mensajes",
        "@ + texto — Buscar archivos del proyecto",
        "Ctrl+V — Pegar imagen del portapapeles",
      ],
    },
  ],
};

export function CapabilitiesPanel({ onClose }: { onClose: () => void }) {
  const [active, setActive] = useState<Section>("chat");

  return (
    <div style={overlay} onClick={onClose}>
      <div style={modal} onClick={(e) => e.stopPropagation()}>
        {/* Header */}
        <div style={header}>
          <span style={{ color: "var(--color-accent)", fontSize: "var(--font-size-md)", letterSpacing: 2 }}>CAPACIDADES DE LA PLATAFORMA</span>
          <button onClick={onClose} style={closeBtn}><XIcon size={16} /></button>
        </div>

        <div style={{ display: "flex", flex: 1, overflow: "hidden" }}>
          {/* Sidebar */}
          <div style={sidebar}>
            {SECTIONS.map((s) => (
              <button
                key={s.id}
                onClick={() => setActive(s.id)}
                style={{
                  ...sidebarBtn,
                  background: active === s.id ? "var(--color-bg-element)" : "transparent",
                  color: active === s.id ? "var(--color-text-primary)" : "var(--color-text-muted)",
                  borderLeft: active === s.id ? "3px solid var(--color-accent)" : "3px solid transparent",
                }}
              >
                <s.Icon size={16} />
                <span>{s.label}</span>
              </button>
            ))}
          </div>

          {/* Content */}
          <div style={content}>
            {DATA[active].map((cap, i) => (
              <div key={i} style={{ marginBottom: 20 }}>
                <h3 style={capTitle}>{cap.title}</h3>
                <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                  {cap.items.map((item, j) => (
                    <div key={j} style={capItem}>
                      <span style={{ color: "var(--color-accent)", flexShrink: 0 }}>{"›"}</span>
                      <span>{item}</span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

// ─── Styles ──────────────────────────────────────────────

const overlay: React.CSSProperties = {
  position: "fixed",
  inset: 0,
  background: "rgba(0,0,0,0.6)",
  zIndex: 100,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
};

const modal: React.CSSProperties = {
  width: "85vw",
  maxWidth: 900,
  height: "80vh",
  background: "var(--color-bg-base)",
  border: "1px solid var(--color-border-subtle)",
  borderRadius: 8,
  display: "flex",
  flexDirection: "column",
  overflow: "hidden",
  boxShadow: "0 20px 60px rgba(0,0,0,0.5)",
};

const header: React.CSSProperties = {
  display: "flex",
  justifyContent: "space-between",
  alignItems: "center",
  padding: "14px 20px",
  borderBottom: "1px solid rgba(255,255,255,0.08)",
  flexShrink: 0,
};

const closeBtn: React.CSSProperties = {
  background: "none",
  border: "none",
  color: "var(--color-text-muted)",
  fontSize: "var(--font-size-md)",
  cursor: "pointer",
  fontFamily: "inherit",
  padding: "4px 8px",
};

const sidebar: React.CSSProperties = {
  width: 200,
  borderRight: "1px solid rgba(255,255,255,0.08)",
  overflowY: "auto",
  flexShrink: 0,
  padding: "8px 0",
};

const sidebarBtn: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 10,
  width: "100%",
  padding: "10px 14px",
  border: "none",
  cursor: "pointer",
  fontSize: "var(--font-size-sm)",
  textAlign: "left",
  transition: "all 0.1s",
};

const content: React.CSSProperties = {
  flex: 1,
  overflowY: "auto",
  padding: "16px 24px",
};

const capTitle: React.CSSProperties = {
  color: "var(--color-text-primary)",
  fontSize: "var(--font-size-base)",
  letterSpacing: 1,
  marginBottom: 10,
  paddingBottom: 6,
  borderBottom: "1px solid rgba(255,255,255,0.06)",
};

const capItem: React.CSSProperties = {
  display: "flex",
  gap: 10,
  fontSize: "var(--font-size-sm)",
  lineHeight: 1.8,
  color: "var(--color-text-secondary)",
};
