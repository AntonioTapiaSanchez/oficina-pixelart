# Oficina Pixelart — Todo lo que puedes hacer

## Desde el Chat (Tab Chat)

### Conversacion
- Enviar mensajes a Claude con Enter, nueva linea con Shift+Enter
- Adjuntar imagenes: pegar (Ctrl+V), arrastrar, o boton clip
- Referenciar archivos del proyecto con `@archivo.ts`
- Ver sugerencias de prompts despues de cada respuesta
- Historial de mensajes con flechas arriba/abajo
- Cambiar de modelo (M button) — Sonnet, Opus, Haiku

### Agentes
- Claude despacha automaticamente al agente correcto segun tu pregunta
- Cada agente se abre en su propia pestana
- Puedes tener multiples agentes corriendo en paralelo
- Enviar mensajes de seguimiento a un agente activo
- Detener un agente en cualquier momento
- Ver archivos modificados y leidos por cada agente

### Git desde el chat
- "Cual es el estado del repo?" → usa `getGitStatus`
- "Que cambios hubo hoy?" → usa `getGitLog`
- "Crea un branch feature/login" → usa `gitCreateBranch`
- "Cambia al branch develop" → usa `gitCheckout`
- "Busca donde se usa AuthService" → usa `searchCode`
- "Muestra la estructura del proyecto" → usa `getFileTree`

### Pull Requests desde el chat
- "Lista las PRs abiertas" → usa `listPullRequests`
- "Explicame que hace el PR #15" → usa `getPullRequest` + `getPullRequestDiff`
- "Que riesgos hay en el PR #23?" → analiza diff completo
- "Crea un PR con titulo 'Add login'" → usa `createPullRequest` (push + PR)

### Workflows desde el chat
- "Crea un workflow para correr E2E tests" → Claude explora el proyecto, pregunta, y crea el YAML
- "Lista los workflows disponibles" → usa `listWorkflows`
- "Muestra el workflow de recarga" → usa `getWorkflow`

### Memoria desde el chat
- "Que sabes del proyecto?" → usa `getProjectMemory`
- Agentes proponen conocimiento automaticamente → llega a la cola de revision

### Checkpoints y rewind
- Cada cambio de archivos crea un checkpoint
- Boton "Volver aqui" en cada checkpoint del chat
- Boton de undo rapido en la barra inferior (con conteo)

### Sesiones
- Nueva conversacion con boton +
- Retomar sesiones anteriores
- Fork de sesion para explorar alternativas (`POST /api/cli/fork`)

---

## Desde Git (Tab Git)

### Estado
- Ver branch actual y archivos modificados
- Hacer commit con mensaje
- Revertir todos los cambios

### Branches
- Crear nueva branch
- Cambiar entre branches (checkout)
- Mergear branches
- Eliminar branches
- Stash (guardar/recuperar cambios temporales)

### Historial
- Ver ultimos 30 commits
- Expandir commit → ver archivos cambiados
- Click en archivo → ver diff inline (rojo/verde)

### Pull Requests
- Filtrar: Abiertas / Cerradas / Todas
- Ver detalle: titulo, autor, branch, reviews, CI status, +/- lineas
- Expandir PR → descripcion, reviews, comentarios, archivos
- Click en archivo → diff inline
- Boton "Analizar con IA" → abre el chat con prompt pre-llenado

---

## Desde Estado (Tab Estado)

### Salud del proyecto
- Vista por pisos: cada piso muestra sus agentes y estadisticas
- Estado de cada agente: idle, working, done, failed
- Ejecuciones del dia por agente
- Ultima accion de cada agente

### Reportes individuales
- Click en agente → historial completo de ejecuciones
- Total de ejecuciones, ejecuciones del dia
- Prompt, resultado y duracion de cada ejecucion

### Actividad reciente
- Feed de acciones: quien hizo que y cuando
- Exitos y errores marcados con iconos

---

## Desde Directorio (Tab Directorio)

- Agentes organizados por piso/departamento
- Estado visual de cada agente (icono + etiqueta)
- Boton para lanzar agente con prompt personalizado
- Boton para ver reporte del agente
- Feed de actividad reciente

---

## Desde Workflows (Tab Workflows)

### Editor visual
- Canvas React Flow con nodos arrastrables
- Tres tipos de nodo: Data (formulario), Gate (aprobacion), Agent (ejecucion)
- Conectar nodos con edges (deteccion de ciclos)
- Panel YAML con sync bidireccional
- Auto-layout con dagre

### Ejecucion
- Ejecutar workflow → DataNodes se llenan automaticamente
- Gates pausan para aprobacion del usuario
- AgentNodes lanzan agentes reales del proyecto
- fileOverrides: el engine modifica archivos antes de lanzar y restaura despues
- Monitoreo en tiempo real del progreso

### Gestion
- Crear, editar, eliminar workflows
- Guardar como YAML en `.claude/oficina/workflows/`

---

## Desde Memoria (Tab Memoria)

- Ver archivos de memoria del proyecto (conocimiento acumulado)
- Cola de propuestas de aprendizaje de los agentes
- Aprobar o rechazar propuestas
- Categorias: proyecto, decisiones, preferencias, por agente

---

## Desde Build (Tab Build)

- Correr tests con filtro de archivo
- Ver output en tiempo real
- Status: passing / failing / running
- Correr build del proyecto
- Detener proceso en ejecucion

---

## Visualizacion (Building Pixel Art)

- Edificio estilo Terraria con pisos por departamento
- Agentes como sprites animados que se mueven entre pisos
- Lobby (PB) para agentes idle
- Cada agente tiene personalidad visual unica
- Toggle para mostrar/ocultar ciudad

---

## Features del SDK habilitadas

| Feature | Que te da |
|---------|-----------|
| Hooks | Ver que herramienta va a usar Claude antes de ejecutarla |
| Progress summaries | Resumen periodico de que esta haciendo un agente |
| File checkpointing | Rewind a cualquier punto de la conversacion |
| Fork session | Explorar alternativas sin perder el estado |
| outputFormat | Respuestas JSON estructuradas para workflows |
| Elicitation | MCP servers pueden pedir input al usuario |
| Plugins | Extensible con plugins locales |

---

## Atajos de teclado

| Atajo | Accion |
|-------|--------|
| Ctrl+1/2/3/4 | Cambiar tab principal |
| Ctrl+L | Limpiar chat |
| Ctrl+Tab | Ciclar tabs de agentes |
| Escape | Ir al Chat |
| Enter | Enviar mensaje |
| Shift+Enter | Nueva linea |
| Flechas | Historial de mensajes |
