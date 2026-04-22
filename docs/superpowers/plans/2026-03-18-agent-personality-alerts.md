# Agent Personality Alerts Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** When an agent process enters `waiting_input`, show an immersive, personality-driven notification banner in MainPanel and a pulsing badge on the tab — so the user knows which agent needs attention and hears the agent's "voice."

**Architecture:** New shared module `agent-phrases.ts` holds pre-written phrases per agent per state. A new `AgentAlertBanner` React component renders above the tab content in MainPanel, cycling through waiting agents with their personality phrases. Tab badges pulse red when waiting.

**Tech Stack:** TypeScript, React, CSS (rpg-chat.css), shared workspace

---

### Task 1: Create agent-phrases.ts in shared

**Files:**
- Create: `shared/src/agent-phrases.ts`
- Modify: `shared/src/index.ts` (add export)

- [ ] **Step 1: Create the phrases module**

```ts
// shared/src/agent-phrases.ts

export type PhraseState = "waiting_input" | "done" | "failed";

const AGENT_PHRASES: Record<string, Record<PhraseState, string[]>> = {
  "flow-analyzer": {
    waiting_input: [
      "Hmm... encontre algo sospechoso. Necesito tu opinion.",
      "Tengo una pista, pero necesito que confirmes algo.",
      "Ven a ver esto... algo no cuadra.",
      "Hay un patron raro aqui. ¿Me ayudas?",
    ],
    done: [
      "Caso cerrado. Todo documentado.",
      "Investigacion completa. Sin cabos sueltos.",
    ],
    failed: [
      "La pista se enfrio... algo salio mal.",
      "Necesito refuerzos. Esto se complico.",
    ],
  },
  "flow-docs": {
    waiting_input: [
      "Disculpa, ¿podrias revisar esto que escribi?",
      "Tengo una duda sobre como documentar esto.",
      "¿Sabias que...? Bueno, primero necesito tu input.",
      "Prepare un borrador. ¿Le das un vistazo?",
    ],
    done: [
      "Listo, todo quedo bien explicadito.",
      "Documentacion al dia. Un placer.",
    ],
    failed: [
      "Ay no... se me borro todo. Perdon.",
      "Hubo un error en mis notas...",
    ],
  },
  "fiado-creation-agent": {
    waiting_input: [
      "¡Oye! Tengo los planos listos. ¿Los apruebas?",
      "¡Ya quiero construir! Solo necesito tu OK.",
      "Mira lo que diseñe. ¿Le damos?",
      "¡Tengo energia para construir! Solo dime que si.",
    ],
    done: [
      "¡LISTO! Otra obra maestra terminada.",
      "¡Boom! Construido y funcionando.",
    ],
    failed: [
      "Se me cayó... literalmente. Algo fallo.",
      "Los planos estaban mal. Hay que repensar.",
    ],
  },
  "fiado-refactoring-agent": {
    waiting_input: [
      "Encontre codigo desordenado. ¿Lo limpio?",
      "Esto necesita arreglo. ¿Apruebas el cambio?",
      "Tengo un plan para mejorar esto. ¿Revisas?",
      "Hay una forma mas limpia de hacer esto...",
    ],
    done: [
      "Codigo impecable. Como debe ser.",
      "Refactoring completo. SOLID aplicado.",
    ],
    failed: [
      "El refactor rompio algo. Hay que revertir.",
      "Hmm... esto era mas complejo de lo que pense.",
    ],
  },
  "test-generator": {
    waiting_input: [
      "¡Eureka! ...bueno, casi. Necesito que valides algo.",
      "Tengo la formula del test perfecto. ¿La revisas?",
      "Mis calculos indican que necesito tu confirmacion.",
      "¿Podrias revisar esta hipotesis?",
    ],
    done: [
      "Experimento exitoso. Tests generados.",
      "La ciencia ha triunfado. Cobertura aumentada.",
    ],
    failed: [
      "Falsa alarma... el experimento fallo.",
      "Los resultados no son los esperados...",
    ],
  },
  "test-runner": {
    waiting_input: [
      "¡EY! ¡Necesito que me respondas YA!",
      "¿¿Hola?? ¡No me dejes en visto!",
      "¡VAMOS! Estoy listo pero te necesito.",
      "⚡ ¡Rapido! ¡Que pierdo el ritmo!",
    ],
    done: [
      "¡BOOM! Nuevo record personal.",
      "¡Termine! ¿Hay mas? ¡Quiero mas!",
    ],
    failed: [
      "¡Me tropece! Algo exploto...",
      "Error a toda velocidad. Auch.",
    ],
  },
  "test-debugger": {
    waiting_input: [
      "Algo no huele bien... necesito que vengas.",
      "Encontre algo turbio en los logs.",
      "Tengo un sospechoso pero necesito tu veredicto.",
      "Esto es mas oscuro de lo que pense...",
    ],
    done: [
      "Bug neutralizado. El caso esta cerrado.",
      "Lo atrape. Era justo donde sospechaba.",
    ],
    failed: [
      "El bug me gano esta vez...",
      "Se escapo. Necesitamos otro enfoque.",
    ],
  },
  "sentry-error-analyst": {
    waiting_input: [
      "ALERTA: Input humano requerido. Prioridad alta.",
      "Anomalia detectada. Esperando instrucciones.",
      "EJECUTANDO: solicitar_ayuda.exe... *beep boop*",
      "Mi analisis requiere validacion humana.",
    ],
    done: [
      "Tarea completada. Eficiencia: optima.",
      "REPORTE: Error resuelto. Volviendo a modo espera.",
    ],
    failed: [
      "ERROR CRITICO: No computo. Necesito reinicio.",
      "Fallo inesperado. Mis circuitos no entienden.",
    ],
  },
};

const GENERIC_PHRASES: Record<PhraseState, string[]> = {
  waiting_input: [
    "Necesito tu ayuda con algo.",
    "¿Puedes revisar esto?",
    "Esperando tu respuesta...",
  ],
  done: [
    "Trabajo completado.",
    "Listo.",
  ],
  failed: [
    "Algo salio mal.",
    "Hubo un error.",
  ],
};

export function getAgentPhrase(agentId: string, state: PhraseState): string {
  const phrases = AGENT_PHRASES[agentId]?.[state] || GENERIC_PHRASES[state];
  return phrases[Math.floor(Math.random() * phrases.length)];
}

export function getAgentPhrases(agentId: string, state: PhraseState): string[] {
  return AGENT_PHRASES[agentId]?.[state] || GENERIC_PHRASES[state];
}
```

- [ ] **Step 2: Export from shared index**

Add to `shared/src/index.ts`:
```ts
export { getAgentPhrase, getAgentPhrases, type PhraseState } from "./agent-phrases.js";
```

- [ ] **Step 3: Build shared to verify**

Run: `npm run build -w shared`
Expected: Clean build, no errors

- [ ] **Step 4: Commit**

```bash
git add shared/src/agent-phrases.ts shared/src/index.ts
git commit -m "feat: add personality-driven agent phrases for alerts"
```

---

### Task 2: Add AgentAlertBanner component

**Files:**
- Create: `client/src/components/AgentAlertBanner.tsx`

- [ ] **Step 1: Create the banner component**

```tsx
// client/src/components/AgentAlertBanner.tsx
import { useState, useEffect, useRef } from "react";
import { useOfficeStore } from "../store";
import { getAgentPhrase } from "@oficina/shared";
import "./rpg-chat.css";

interface WaitingAgent {
  processId: string;
  agentType: string;
  agentName: string;
  phrase: string;
}

interface AgentAlertBannerProps {
  onGoToTab: (processId: string) => void;
}

export function AgentAlertBanner({ onGoToTab }: AgentAlertBannerProps) {
  const agentProcesses = useOfficeStore((s) => s.agentProcesses);
  const agents = useOfficeStore((s) => s.agents);
  const [currentIndex, setCurrentIndex] = useState(0);
  const phraseCacheRef = useRef<Map<string, string>>(new Map());

  // Collect all waiting agents
  const waiting: WaitingAgent[] = Object.values(agentProcesses)
    .filter((ap) => ap.status === "waiting_input")
    .map((ap) => {
      const knownAgent = agents[ap.agentType];
      // Cache phrase per process so it doesn't change on every render
      if (!phraseCacheRef.current.has(ap.id)) {
        phraseCacheRef.current.set(ap.id, getAgentPhrase(ap.agentType, "waiting_input"));
      }
      return {
        processId: ap.id,
        agentType: ap.agentType,
        agentName: knownAgent?.name || ap.agentType,
        phrase: phraseCacheRef.current.get(ap.id)!,
      };
    });

  // Clean stale cache entries
  useEffect(() => {
    const activeIds = new Set(Object.keys(agentProcesses));
    for (const key of phraseCacheRef.current.keys()) {
      if (!activeIds.has(key)) phraseCacheRef.current.delete(key);
    }
  }, [agentProcesses]);

  // Cycle through waiting agents every 5 seconds
  useEffect(() => {
    if (waiting.length <= 1) { setCurrentIndex(0); return; }
    const interval = setInterval(() => {
      setCurrentIndex((i) => (i + 1) % waiting.length);
    }, 5000);
    return () => clearInterval(interval);
  }, [waiting.length]);

  if (waiting.length === 0) return null;

  const current = waiting[currentIndex % waiting.length];
  if (!current) return null;

  return (
    <div className="rpg-alert-banner" onClick={() => onGoToTab(current.processId)}>
      <div className="rpg-alert-badge">!</div>
      <div className="rpg-alert-content">
        <span className="rpg-alert-name">{current.agentName}</span>
        <span className="rpg-alert-phrase">"{current.phrase}"</span>
      </div>
      <div className="rpg-alert-action">IR AL CHAT</div>
      {waiting.length > 1 && (
        <div className="rpg-alert-count">{waiting.length} esperando</div>
      )}
    </div>
  );
}
```

- [ ] **Step 2: Verify file created (no build yet — CSS missing)**

Read back the file to confirm it's correct.

- [ ] **Step 3: Commit**

```bash
git add client/src/components/AgentAlertBanner.tsx
git commit -m "feat: add AgentAlertBanner component with personality phrases"
```

---

### Task 3: Add CSS styles for banner and badge

**Files:**
- Modify: `client/src/components/rpg-chat.css`

- [ ] **Step 1: Add banner and badge CSS at end of rpg-chat.css**

```css
/* ─── Agent Alert Banner ──────────────────────────── */

.rpg-alert-banner {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 6px 12px;
  cursor: pointer;
  border: 10px solid transparent;
  border-image: url("/sprites/ui/panelInset_brown.png") 10 fill stretch;
  image-rendering: pixelated;
  animation: rpg-alert-slide 0.3s ease-out;
  transition: transform 0.1s ease;
  margin: 4px 6px;
}

.rpg-alert-banner:hover {
  transform: translateY(-1px);
}

@keyframes rpg-alert-slide {
  from { opacity: 0; transform: translateY(-10px); }
  to { opacity: 1; transform: translateY(0); }
}

.rpg-alert-badge {
  width: 22px;
  height: 22px;
  background: #8b3a3a;
  color: #fff;
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 12px;
  font-weight: bold;
  flex-shrink: 0;
  animation: rpg-alert-pulse 1.5s ease-in-out infinite;
}

@keyframes rpg-alert-pulse {
  0%, 100% { transform: scale(1); box-shadow: 0 0 0 0 rgba(139, 58, 58, 0.4); }
  50% { transform: scale(1.1); box-shadow: 0 0 0 6px rgba(139, 58, 58, 0); }
}

.rpg-alert-content {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.rpg-alert-name {
  color: #1a1008;
  font-size: 11px;
  font-weight: bold;
}

.rpg-alert-phrase {
  color: #3a2510;
  font-size: 10px;
  font-style: italic;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.rpg-alert-action {
  color: #fff;
  font-size: 9px;
  padding: 3px 8px;
  background: #8b4513;
  border-radius: 3px;
  flex-shrink: 0;
  letter-spacing: 1px;
}

.rpg-alert-count {
  color: #8b3a3a;
  font-size: 9px;
  flex-shrink: 0;
}

/* ─── Tab Badge (pulsing red dot) ─────────────────── */

.rpg-tab-badge {
  position: absolute;
  top: -3px;
  right: -3px;
  width: 10px;
  height: 10px;
  background: #8b3a3a;
  border-radius: 50%;
  animation: rpg-alert-pulse 1.5s ease-in-out infinite;
  pointer-events: none;
}
```

- [ ] **Step 2: Build client to check CSS is valid**

Run: `npm run build -w client`
Expected: Builds successfully

- [ ] **Step 3: Commit**

```bash
git add client/src/components/rpg-chat.css
git commit -m "feat: add CSS for agent alert banner and tab badge"
```

---

### Task 4: Wire banner and badge into MainPanel

**Files:**
- Modify: `client/src/components/MainPanel.tsx`

- [ ] **Step 1: Add import for AgentAlertBanner**

At the top of MainPanel.tsx, add:
```ts
import { AgentAlertBanner } from "./AgentAlertBanner";
```

- [ ] **Step 2: Insert AgentAlertBanner above tab content area**

Find the comment `{/* Tab content */}` (around line 150). Insert the banner BEFORE it:
```tsx
      {/* Agent personality alert banner */}
      <AgentAlertBanner onGoToTab={(processId) => setActiveTab(processId)} />

      {/* Tab content */}
```

- [ ] **Step 3: Add pulsing badge to waiting_input tabs**

Find the agent process tab buttons section (around line 119-147). Replace the `TabButton` for agent processes to include a badge. Change the `<div key={ap.id}>` wrapper to include `position: "relative"`:

```tsx
{Object.values(agentProcesses).map((ap) => {
  const knownAgent = agents[ap.agentType];
  const label = knownAgent?.name || ap.agentType;
  const color = ap.status === "done" ? "#4a7a4a" : ap.status === "error" ? "#8b3a3a" : ap.status === "waiting_input" ? "#8b4513" : "#2e6b4a";
  const dot = ap.status === "done" ? "✓" : ap.status === "error" ? "✗" : ap.status === "waiting_input" ? "?" : "●";
  return (
    <div key={ap.id} style={{ display: "flex", alignItems: "stretch", position: "relative" }}>
      <TabButton
        label={label}
        active={effectiveTab === ap.id}
        onClick={() => handleTabClick(ap.id)}
        color={color}
        dot={dot}
      />
      {ap.status === "waiting_input" && effectiveTab !== ap.id && (
        <div className="rpg-tab-badge" />
      )}
      <button
        onClick={async (e) => {
          e.stopPropagation();
          await fetch(`http://localhost:${SERVER_PORT}/api/agents/${ap.id}/stop`, { method: "POST" });
          removeProcess(ap.id);
          if (effectiveTab === ap.id) setActiveTab("chat");
        }}
        style={closeTabBtn}
        title="Cerrar pestaña"
      >
        x
      </button>
    </div>
  );
})}
```

The key changes are:
1. Added `position: "relative"` to the wrapper div
2. Added `{ap.status === "waiting_input" && effectiveTab !== ap.id && <div className="rpg-tab-badge" />}` — shows badge only when waiting AND user is NOT already on that tab

- [ ] **Step 4: Build and verify**

Run: `npm run build -w client`
Expected: Clean build

- [ ] **Step 5: Commit**

```bash
git add client/src/components/MainPanel.tsx
git commit -m "feat: wire agent alert banner and tab badge into MainPanel"
```

---

### Task 5: Use personality phrase in AgentTab waiting message

**Files:**
- Modify: `client/src/components/AgentTab.tsx`

- [ ] **Step 1: Import getAgentPhrase**

Add at top of AgentTab.tsx:
```ts
import { getAgentPhrase } from "@oficina/shared";
```

- [ ] **Step 2: Store phrase when entering waiting_input**

Inside the `agent-tab:result` handler (around line 58-74), when `data.waitingInput` is true, use the agent's personality phrase instead of the generic "Esperando tu respuesta...":

Replace:
```ts
if (data.waitingInput) {
  updateStatus(agentProcessId, "waiting_input");
  appendMsg(agentProcessId, {
    role: "system", content: "Esperando tu respuesta...", timestamp: Date.now(),
  });
}
```

With:
```ts
if (data.waitingInput) {
  updateStatus(agentProcessId, "waiting_input");
  appendMsg(agentProcessId, {
    role: "system",
    content: getAgentPhrase(agentType, "waiting_input"),
    timestamp: Date.now(),
  });
}
```

- [ ] **Step 3: Update the waiting indicator in the messages area**

Replace the static waiting text (around line 169-173):
```tsx
{status === "waiting_input" && !streaming && (
  <div className="rpg-waiting">
    <span className="rpg-waiting-dot">?</span> {agentName} espera tu respuesta
  </div>
)}
```

With personality-aware text:
```tsx
{status === "waiting_input" && !streaming && (
  <div className="rpg-waiting">
    <span className="rpg-waiting-dot">?</span> {agentName} necesita tu atencion
  </div>
)}
```

- [ ] **Step 4: Build and verify**

Run: `npm run build -w shared && npm run build -w client`
Expected: Clean build

- [ ] **Step 5: Run server tests to verify nothing broke**

Run: `npm test -w server`
Expected: 6/6 passing

- [ ] **Step 6: Commit**

```bash
git add client/src/components/AgentTab.tsx
git commit -m "feat: use personality phrases in AgentTab waiting messages"
```

---

### Task 6: Final integration test

- [ ] **Step 1: Full build**

Run: `npm run build`
Expected: shared and client build successfully (server has pre-existing type errors unrelated to this feature)

- [ ] **Step 2: Manual smoke test checklist**

Start dev server (`npm run dev`) and verify:
1. Launch an agent process from the UI
2. When agent enters `waiting_input`:
   - Banner appears above tab content with agent name + personality phrase + "IR AL CHAT" button
   - Tab shows pulsing red badge (only when not on that tab)
   - Chat shows personality phrase instead of generic "Esperando tu respuesta..."
3. Click banner → switches to that agent's tab
4. Badge disappears when you're on the waiting tab
5. Multiple waiting agents → banner cycles every 5s, shows "{N} esperando" counter
6. Respond to agent → banner and badge disappear

- [ ] **Step 3: Final commit with all changes**

If any fixes were needed during smoke test, commit them.
