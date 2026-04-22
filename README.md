# Oficina Pixelart

App de escritorio que visualiza agentes de Claude Code como personajes pixel-art en un edificio animado estilo Terraria. Conecta a cualquier directorio de proyecto, descubre agentes y muestra su actividad en tiempo real.

---

## Requisitos del Sistema

### Obligatorio

- **Node.js** 20+ — `brew install node` o [nodejs.org](https://nodejs.org)
- **Rust** 1.77+ — Solo necesario para desarrollo (compilar Tauri). No se necesita para usar la app instalada.
  ```bash
  curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh
  ```

### Opcional

- **cloudflared** — Para acceso remoto desde celular/tablet: `brew install cloudflared`
- **GitHub CLI** (`gh`) — Alternativa para autenticacion GitHub sin token manual: `brew install gh && gh auth login`

---

## Variables de Entorno

La app necesita ciertas API keys para funcionar. La configuracion cambia segun como ejecutes la app.

### Modo Desarrollo (`npm run dev`)

Agregar las variables al archivo `~/.zshrc` (o `~/.bashrc`):

```bash
# Obligatorio — API de Anthropic para frases de agentes
export ANTHROPIC_API_KEY="sk-ant-..."

# Opcional — Integracion con GitHub (PRs, issues, cuentas)
export GITHUB_TOKEN="ghp_..."

# Opcional — Integracion con Postman (colecciones, APIs, workspaces)
export POSTMAN_API_KEY="PMAK-..."

# Opcional — Integracion con Asana (gestion de tareas, proyectos)
export ASANA_ACCESS_TOKEN="1/123456..."
```

Aplicar cambios: `source ~/.zshrc`

### App de Escritorio (descargada desde GitHub Releases)

> **Importante:** Las apps de macOS lanzadas desde Finder/Launchpad **no leen** `~/.zshrc`. Las variables deben configurarse a nivel del sistema con `launchctl`.

#### Configuracion rapida (sesion actual)

```bash
launchctl setenv ANTHROPIC_API_KEY "sk-ant-..."
launchctl setenv GITHUB_TOKEN "ghp_..."
launchctl setenv POSTMAN_API_KEY "PMAK-..."
launchctl setenv ASANA_ACCESS_TOKEN "1/123456..."
```

Despues de ejecutar estos comandos, **cerrar y reabrir** la app para que tome las variables.

#### Configuracion persistente (sobrevive reinicios)

Crear un Launch Agent en `~/Library/LaunchAgents/com.oficina.env.plist`:

```xml
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN"
  "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>Label</key>
    <string>com.oficina.env</string>
    <key>ProgramArguments</key>
    <array>
        <string>/bin/sh</string>
        <string>-c</string>
        <string>
          /bin/launchctl setenv ANTHROPIC_API_KEY "sk-ant-..."
          /bin/launchctl setenv GITHUB_TOKEN "ghp_..."
          /bin/launchctl setenv POSTMAN_API_KEY "PMAK-..."
          /bin/launchctl setenv ASANA_ACCESS_TOKEN "1/123456..."
        </string>
    </array>
    <key>RunAtLoad</key>
    <true/>
</dict>
</plist>
```

Cargar el Launch Agent:

```bash
launchctl load ~/Library/LaunchAgents/com.oficina.env.plist
```

### Resumen de variables

| Variable | Obligatoria | Proposito | Donde obtenerla |
|----------|-------------|-----------|-----------------|
| `ANTHROPIC_API_KEY` | Si | Genera frases contextuales para los agentes | [console.anthropic.com](https://console.anthropic.com) |
| `GITHUB_TOKEN` | No | Panel de GitHub (PRs, issues, cuentas) | [github.com/settings/tokens](https://github.com/settings/tokens) |
| `POSTMAN_API_KEY` | No | Panel de API (colecciones, workspaces) | [postman.com/settings/me/api-keys](https://go.postman.co/settings/me/api-keys) |
| `ASANA_ACCESS_TOKEN` | No | Panel de Asana (tareas, proyectos, PM) | [app.asana.com/0/developer-console](https://app.asana.com/0/developer-console) |
| `GITHUB_CLIENT_ID` | No | OAuth app propia (si no usas token directo) | GitHub Developer Settings |

> **Nota:** La autenticacion con GitHub tiene 3 metodos en orden de prioridad:
> 1. Cuenta almacenada en la app (via panel GitHub)
> 2. Variable `GITHUB_TOKEN`
> 3. GitHub CLI (`gh auth token`)

---

## Instalacion

### Opcion 1: App de Escritorio (Recomendado)

1. Ir a [GitHub Releases](../../releases) y descargar el instalador de tu plataforma:

   | Plataforma     | Archivo                          |
   |----------------|----------------------------------|
   | macOS (ARM)    | `.dmg` (Apple Silicon)           |
   | macOS (Intel)  | `.dmg` (x86_64)                  |
   | Windows        | `.msi` y `.exe`                  |
   | Linux          | `.deb` y `.AppImage`             |

2. Instalar y abrir la app
3. Seleccionar la carpeta de tu proyecto
4. La app lee automaticamente las API keys de tu shell

> **macOS:** Si al abrir la app dice que "esta danada", ejecutar en terminal:
> ```bash
> xattr -cr "/Applications/Oficina Pixelart.app"
> ```

### Opcion 2: Modo Desarrollo

```bash
git clone https://github.com/santiagosagu/oficina-pixelart.git
cd oficina-pixelart
npm install
npm run dev
# Abrir http://localhost:5173
```

Para correr como ventana nativa (Tauri) en desarrollo:

```bash
npx tauri dev
```

---

## Acceso Remoto (Celular/Tablet)

1. Instalar cloudflared: `brew install cloudflared`
2. En la app, hacer click en el boton de antena en la toolbar
3. Escanear el QR code con el celular
4. El dispositivo remoto usa automaticamente el tema dark-minimal optimizado para movil

---

## Integracion con Asana

La app incluye un panel de Asana manejado por el agente **Niobe** (asana-pm). Para habilitarlo:

1. Crear un Personal Access Token en [Asana Developer Console](https://app.asana.com/0/developer-console)
2. Configurar la variable de entorno `ASANA_ACCESS_TOKEN` (ver seccion Variables de Entorno)
3. En la app, abrir la tab **Asana** en el sidebar (icono de clipboard)
4. Pedirle a Johnny en el chat que analice una tarea: *"analiza la tarea de Asana GID-123"*

Niobe puede:
- Consultar proyectos, secciones y tareas
- Analizar tareas con contexto de PM (prioridad, dependencias, approach)
- Recomendar que agentes deberian trabajar en cada tarea
- Crear subtareas y comentarios

El GID de una tarea se encuentra en la URL de Asana: `app.asana.com/0/project/TASK_GID`

---

## Crear Nueva Version (Release)

Los ejecutables se generan automaticamente con GitHub Actions.

1. Actualizar la version en `src-tauri/tauri.conf.json`:
   ```json
   "version": "0.2.0"
   ```

2. Commit y push:
   ```bash
   git add -A
   git commit -m "chore: bump version to v0.2.0"
   git push
   ```

3. Crear y subir el tag (esto dispara el build):
   ```bash
   git tag v0.2.0
   git push origin v0.2.0
   ```

4. Esperar ~15 minutos. Ver progreso en [GitHub Actions](https://github.com/santiagosagu/oficina-pixelart/actions).

5. Descargar instaladores desde [Releases](https://github.com/santiagosagu/oficina-pixelart/releases).

---

## Tech Stack

| Tecnologia | Version | Proposito |
|-----------|---------|---------|
| TypeScript | 5.7+ | Lenguaje para todos los paquetes |
| Pixi.js | 8.6+ | Motor de renderizado 2D (canvas) |
| React | 19+ | UI chrome (toolbar, panels) |
| Zustand | 5+ | Estado del cliente |
| Express | 5+ | Servidor API |
| ws | 8+ | Servidor WebSocket |
| Vite | 6+ | Dev server y bundler |
| Tauri | 2.10+ | App de escritorio |
| Edge TTS | — | Voces de agentes (gratis, sin API key) |

---

## Arquitectura

```
oficina-pixelart/
  shared/src/        # Tipos y constantes (compartido entre server y client)
  server/src/        # Express + WS + Chokidar (puerto 4800)
  client/src/        # Vite + React + Pixi.js (puerto 5173)
    components/      # Componentes React (Toolbar, Panels, StatusBar)
    pixi/            # Escena Pixi.js, sprites, fondo, posiciones
    store.ts         # Zustand store con persist
    ws-client.ts     # Cliente WebSocket con auto-reconnect
  client/public/
    sprites/         # Spritesheets de personajes y tiles
  src-tauri/         # Configuracion y codigo Rust de Tauri
```

Monorepo con npm workspaces: `shared`, `server`, `client`. Siempre compilar shared primero.
