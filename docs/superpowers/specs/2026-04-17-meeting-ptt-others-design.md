# Meeting — Push-to-talk para audio del sistema ("Otros")

**Fecha:** 2026-04-17
**Estado:** Propuesto
**Alcance:** UI de reunión (cliente) + módulo de captura de audio del sistema

## Motivación

La captura actual del audio del sistema (otros participantes, video, llamada) corre en modo continuo: VAD segmenta cada pausa y bufferea blobs hasta que el usuario pulsa "Procesar". Dos problemas observados en uso real:

1. Durante silencios, Whisper alucina texto (música de fondo, ruido ambiente, micro-clicks).
2. Segmentos irrelevantes (música, charla personal durante una pausa) entran al transcript y ensucian la memoria de la reunión.

El micrófono del usuario ya funciona con push-to-talk (botón "Mi voz") por las mismas razones. Este diseño extiende el mismo patrón al stream del sistema: el usuario decide cuándo capturar.

## Objetivo

Reemplazar la captura VAD-automática del stream de sistema por un botón push-to-talk independiente, paralelo al existente "Mi voz". Ambos botones pueden estar activos al mismo tiempo o cada uno por separado, según lo relevante del momento.

## Casos de uso

- **Reunión de trabajo toda relevante**: usuario activa "Mi voz" + "Otros" al entrar, pausa ambos cuando hablan de algo personal, reactiva cuando vuelven al tema.
- **El usuario explica solo**: activa "Mi voz", deja "Otros" apagado (el resto está escuchando en silencio).
- **El usuario escucha a otros exponer**: apaga "Mi voz", deja "Otros" prendido.
- **Descanso/silencio**: ambos apagados — no se captura nada, no hay alucinaciones.

## Diseño

### Arquitectura

```
┌─────────────────────────────────────────────────┐
│  MeetingWorkspace (React)                       │
│                                                 │
│  [Iniciar reunión] ──► pide displayStream       │
│                        mantiene stream vivo     │
│                        (sin grabar)             │
│                                                 │
│  [Mi voz]    PTT  ◄─► meeting-mic.ts            │
│              (micrófono del usuario)            │
│                                                 │
│  [Otros]     PTT  ◄─► meeting-system.ts  ★NEW   │
│              (audio del displayStream)          │
└─────────────────────────────────────────────────┘
```

`Iniciar reunión` queda como paso previo de permisos. Nada se graba hasta que el usuario pulsa explícitamente un botón PTT.

### Módulo nuevo: `meeting-system.ts`

Patrón idéntico a `meeting-mic.ts`. Diferencias:

- Stream de entrada = `displayStream.getAudioTracks()` del stream mantenido por `meeting-listener.ts`. **No** pide `getUserMedia` ni `getDisplayMedia` — consume el stream ya armado.
- Etiqueta del segmento enviado a `/api/companion/meeting-segment` = `"others"`.
- Estado PTT: `"idle" | "recording" | "transcribing" | "error"` (espejo de `MicPTTState`).
- Funciones exportadas: `startSystemPTT`, `stopSystemPTT`, `getSystemPTTState`.

### Simplificación de `meeting-listener.ts`

Queda como gestor del `displayStream` compartido. Se **elimina**:

- Importación de `MicVAD`.
- `buildPipeline`, `rotateRecorder`, `processNowMeeting` (ya no hay buffer del sistema que drenar).
- La estructura `Pipeline`, el array `pipelines`, y todos sus buffers.

Se **mantiene**:

- `startMeeting` → pide `getDisplayMedia({ video: true, audio: true })`, valida que haya tracks de audio, conserva el `MediaStream` en memoria y expone un getter.
- `stopMeeting` → detiene tracks, limpia stream. También debe pedir a `meeting-system.ts` y `meeting-mic.ts` que paren si están grabando (para no dejar recorders huérfanos).
- Listener de `ended` en el audio track → si el usuario cierra el share de pantalla, se llama a `stopMeeting`.
- Estados: `"idle" | "starting" | "listening" | "error"` (se quita `"processing"` — ya no hay procesamiento propio del módulo).

API nueva mínima:

```ts
export function getSystemAudioStream(): MediaStream | null;
```

`meeting-system.ts` la consume al iniciar PTT.

### UI (`MeetingWorkspace.tsx`)

**Toolbar** (cuando `meetingMode` activo), nueva disposición:

```
[Historial] [Mi voz] [Otros] [Adjuntar] [Procesar] [Limpiar] [Detener]
              ↑        ↑
              PTT mic  PTT sistema (nuevo)
```

- Botón **Otros**:
  - idle → `Volume2`, label "Otros"
  - recording → `VolumeX`, label "Parar otros", `color: var(--color-error)`, animación `companion-pulse`
  - transcribing → `Loader` + spin, label "Transcribiendo…"
- Handler `toggleSystemPTT` paralelo a `toggleMicPTT`, con su propio `systemPTTState` y `systemPTTError`.
- Ambos botones pueden estar en `recording` a la vez — son recorders independientes sobre streams distintos.
- `StatusPill` prioriza: actividad del compañero > grabación mic > grabación otros > transcribiendo cualquiera > razonamiento. La pill muestra una línea a la vez — si ambos graban, se prefiere mostrar "Grabando (mic + otros)" para no ocultar información.

**Pantalla vacía** (`!meetingMode`): texto actualizado.

Antes:
> "El compañero captura **automático** el audio del sistema (Teams, video, llamada). Tu propia voz se graba con el botón **Mi voz**…"

Después:
> "Inicia la reunión para compartir la pantalla con audio. Luego usa **Mi voz** y **Otros** como push-to-talk: activas lo que quieras capturar cuando la conversación es relevante, y lo pausas cuando deja de serlo."

### Flujo "Procesar"

`askProcess` en `MeetingWorkspace` ya no invoca `processNowMeeting` (deja de existir). Antes de llamar a `/api/companion/meeting/analyze`:

- Si `systemPTTState === "recording"` o `micPTTState === "recording"`, mostrar aviso ("Estás grabando, espera a parar antes de procesar") y no disparar análisis.
- Si alguno está en `"transcribing"`, mostrar "Espera a que termine la transcripción" y no disparar.
- En estado estable, se llama directamente a `/api/companion/meeting/analyze` como ya lo hace hoy.

### Estados de error

- Si el `displayStream` muere a mitad de una grabación de "Otros", el recorder se detiene (`onerror` o porque los tracks están `ended`), se propaga error al UI y se libera.
- Al pulsar "Detener" de la reunión mientras un PTT está activo: `stopMeeting` llama `stopSystemPTT()` y `stopMicPTT()` antes de cerrar tracks. Los blobs parciales se transcriben y se envían como segmento final (comportamiento consistente con `onstop` actual).

## Archivos afectados

| Archivo | Cambio |
|---------|--------|
| `client/src/companion-audio/meeting-system.ts` | **NUEVO** — PTT para stream de sistema |
| `client/src/companion-audio/meeting-listener.ts` | Simplificar: quitar VAD + pipelines + buffers; exponer `getSystemAudioStream` |
| `client/src/components/MeetingWorkspace.tsx` | Añadir botón "Otros", estado `systemPTTState`, guards en `askProcess`, copy del empty state |

No cambian: backend (`/api/voice/transcribe`, `/api/companion/meeting-segment`, `/api/companion/meeting/*`), `meeting-mic.ts`, `audio-queue.ts`, store de Zustand, tipos de `MeetingSegment`.

## Testing

Manual — no hay unit tests para esta capa hoy y el valor está en la UX real:

1. Iniciar reunión → verificar permiso de pantalla + audio; stream queda vivo, nada grabando.
2. Pulsar "Otros" solo → hablar en el video, parar → segmento `others` aparece en transcript.
3. Pulsar "Mi voz" solo → hablar → segmento `user`.
4. Pulsar ambos → hablar simultáneamente desde mic y video → ambos segmentos aparecen, distintos.
5. Pulsar "Detener" con un PTT en `recording` → la reunión termina limpio, el blob parcial se envía.
6. Cerrar el share de pantalla nativamente mientras "Otros" graba → error claro en UI, recorder liberado.
7. Silencio total con ambos botones apagados durante 5 min → no aparece nada en transcript (validar que el fix resuelve el problema original).

## YAGNI — descartado explícitamente

- **No** se añade selector de dispositivo ni AGC. Sigue usando el default de `getDisplayMedia`.
- **No** se implementa atajos de teclado para los PTT en esta iteración.
- **No** se graba archivo maestro de la reunión (tema separado).
- **No** se migra VAD a otro sitio — se elimina por completo del flujo de sistema; si en el futuro se quiere detección automática, será un nuevo diseño.
