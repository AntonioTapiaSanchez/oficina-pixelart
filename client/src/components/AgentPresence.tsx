import React, { useEffect, useRef, useState, useCallback } from 'react';
import { useOfficeStore, type AgentProcess } from '../store';
import AlertCorner from './AlertCorner';
import PanelPeek from './PanelPeek';
import CelebrationToast from './CelebrationToast';

// ─── Types ─────────────────────────────────────────────

interface AgentPresenceProps {
  activePanelId?: string;
  onGoToTab: (processId: string) => void;
}

interface FinishedAgent {
  processId: string;
  agentType: string;
  result: 'success' | 'failure';
  timestamp: number;
}

interface VisibleToast {
  processId: string;
  agentType: string;
  result: 'success' | 'failure';
}

interface VisiblePeek {
  processId: string;
  agentType: string;
}

// ─── Fallback Phrases ───────────────────────────────────

function getFallbackPhrase(displayName: string, title: string, situation: string): string {
  switch (situation) {
    case 'waiting_input': return `${title} necesita tu ayuda`;
    case 'working': return `${title} trabajando...`;
    case 'success': return `${title} termino!`;
    case 'failure': return `Algo salio mal...`;
    case 'peek': return `${displayName} por aqui...`;
    default: return '...';
  }
}

// ─── Panel Relevance ────────────────────────────────────

function isPanelRelevant(panelId: string, agentType: string): boolean {
  const panel = panelId.toLowerCase();
  const agent = agentType.toLowerCase();

  if (panel.startsWith('git') && agentType) {
    // git panels → agents modifying files (any working agent is relevant)
    return true;
  }
  if ((panel.startsWith('build') || panel.startsWith('test')) &&
      /test|build|run/.test(agent)) {
    return true;
  }
  if (panel.startsWith('workflow') && /workflow/.test(agent)) {
    return true;
  }
  if (panel.startsWith('monitor') && /sentry|monitor/.test(agent)) {
    return true;
  }
  return false;
}

// ─── Focus Guard ────────────────────────────────────────

function isUserTyping(): boolean {
  const tag = document.activeElement?.tagName;
  return tag === 'TEXTAREA' || tag === 'INPUT';
}

// ─── Constants ──────────────────────────────────────────

const EVAL_INTERVAL_MS = 2000;
const ALERT_ROTATION_MS = 5000;
const COOLDOWN_MS = 30000;
const MAX_OVERLAYS = 2;
const MAX_PEEKS = 2;

// ─── Component ──────────────────────────────────────────

const AgentPresence: React.FC<AgentPresenceProps> = ({ activePanelId, onGoToTab }) => {
  // ─── Overlay state ─────────────────────────────────
  const [alertProcess, setAlertProcess] = useState<AgentProcess | null>(null);
  const [peeks, setPeeks] = useState<VisiblePeek[]>([]);
  const [toast, setToast] = useState<VisibleToast | null>(null);

  // ─── Phrase state (fetched async) ─────────────────
  const [alertPhrase, setAlertPhrase] = useState<string>('');
  const [toastPhrase, setToastPhrase] = useState<string>('');
  const [peekPhrases, setPeekPhrases] = useState<Record<string, string>>({});

  // ─── Refs for timers and tracking ──────────────────
  const rotationIndexRef = useRef(0);
  const lastRotationRef = useRef(0);
  const lastPeekTimeRef = useRef(0);
  const lastToastTimeRef = useRef(0);
  const prevStatusesRef = useRef<Record<string, string>>({});
  // Track dismissed alerts — cleared when agent leaves waiting_input
  const [dismissedAlerts, setDismissedAlerts] = useState<Set<string>>(new Set());

  // ─── Toast dismiss ─────────────────────────────────
  const handleToastDone = useCallback(() => {
    setToast(null);
  }, []);

  // ─── Main evaluation loop ──────────────────────────
  useEffect(() => {
    const interval = setInterval(() => {
      // Pause when tab hidden or user typing
      if (document.hidden || isUserTyping()) return;

      const { agentProcesses, personalities, fetchPhrase } = useOfficeStore.getState();
      const processes = Object.values(agentProcesses);
      const now = Date.now();

      // Track how many overlays are currently visible
      let overlayCount = 0;

      // ── 1. AlertCorner: waiting_input processes (not dismissed) ────
      const waitingProcesses = processes.filter(p => p.status === 'waiting_input' && !dismissedAlerts.has(p.id));

      if (waitingProcesses.length > 0) {
        // Rotate among waiting processes every ALERT_ROTATION_MS
        if (waitingProcesses.length > 1 && now - lastRotationRef.current >= ALERT_ROTATION_MS) {
          rotationIndexRef.current = (rotationIndexRef.current + 1) % waitingProcesses.length;
          lastRotationRef.current = now;
        }
        const idx = rotationIndexRef.current % waitingProcesses.length;
        const selectedProc = waitingProcesses[idx];
        setAlertProcess(selectedProc);
        overlayCount++;

        // Fetch phrase async — use personality title as fallback
        fetchPhrase(selectedProc.agentType, 'waiting_input').then(phrase => {
          setAlertPhrase(phrase);
        });
      } else {
        setAlertProcess(null);
        setAlertPhrase('');
        rotationIndexRef.current = 0;
      }

      // ── 2. CelebrationToast: detect transitions to done/error ────
      const prevStatuses = prevStatusesRef.current;
      const newFinished: FinishedAgent[] = [];

      for (const proc of processes) {
        const prev = prevStatuses[proc.id];
        if (prev && prev !== proc.status) {
          if (proc.status === 'done' || proc.status === 'error') {
            newFinished.push({
              processId: proc.id,
              agentType: proc.agentType,
              result: proc.status === 'done' ? 'success' : 'failure',
              timestamp: now,
            });
          }
        }
      }

      // Update previous statuses snapshot
      const currentStatuses: Record<string, string> = {};
      for (const proc of processes) {
        currentStatuses[proc.id] = proc.status;
      }
      prevStatusesRef.current = currentStatuses;

      // Clear dismissed alerts for agents that left waiting_input (so alert reappears on next wait)
      setDismissedAlerts(prev => {
        let changed = false;
        const next = new Set(prev);
        for (const id of prev) {
          const proc = agentProcesses[id];
          if (!proc || proc.status !== 'waiting_input') {
            next.delete(id);
            changed = true;
          }
        }
        return changed ? next : prev;
      });

      // Show toast for the first newly finished agent (respecting cooldown)
      if (newFinished.length > 0 && !toast && overlayCount < MAX_OVERLAYS) {
        if (now - lastToastTimeRef.current >= COOLDOWN_MS) {
          const f = newFinished[0];
          setToast({
            processId: f.processId,
            agentType: f.agentType,
            result: f.result,
          });
          lastToastTimeRef.current = now;
          overlayCount++;

          // Fetch phrase async
          const situation = f.result === 'success' ? 'success' : 'failure';
          fetchPhrase(f.agentType, situation).then(phrase => {
            setToastPhrase(phrase);
          });
        }
      }

      // ── 3. PanelPeek: show if panel relates to working agents ────
      if (activePanelId && overlayCount < MAX_OVERLAYS) {
        if (now - lastPeekTimeRef.current >= COOLDOWN_MS) {
          const workingProcesses = processes.filter(
            p => (p.status === 'processing' || p.status === 'starting') &&
                 isPanelRelevant(activePanelId, p.agentType)
          );

          if (workingProcesses.length > 0) {
            const newPeeks = workingProcesses
              .slice(0, Math.min(MAX_PEEKS, MAX_OVERLAYS - overlayCount))
              .map(p => ({ processId: p.id, agentType: p.agentType }));

            if (newPeeks.length > 0) {
              setPeeks(newPeeks);
              lastPeekTimeRef.current = now;

              // Fetch phrases for each peek async
              for (const peek of newPeeks) {
                fetchPhrase(peek.agentType, 'peek').then(phrase => {
                  setPeekPhrases(prev => ({ ...prev, [peek.processId]: phrase }));
                });
              }
            }
          } else {
            setPeeks([]);
          }
        }
      } else if (!activePanelId) {
        setPeeks([]);
      }
    }, EVAL_INTERVAL_MS);

    return () => clearInterval(interval);
  }, [activePanelId, toast, dismissedAlerts]);

  // ─── Resolve personality for a process ─────────────
  const getPersonalityForProcess = useCallback((processId: string, agentType: string) => {
    const { personalities, agents } = useOfficeStore.getState();

    // Try to find by agentType match first
    for (const [agentId, personality] of Object.entries(personalities)) {
      if (agentId === agentType || agentId.includes(agentType)) {
        return personality;
      }
    }

    // Try matching agent by type in agents map
    for (const [agentId, agent] of Object.entries(agents)) {
      if (agent.role?.includes(agentType) || agent.name?.includes(agentType)) {
        const p = personalities[agentId];
        if (p) return p;
      }
    }

    // Fallback
    return {
      displayName: agentType,
      title: agentType,
      characterKey: 'char_1',
    };
  }, []);

  // ─── Render ────────────────────────────────────────

  return (
    <div
      style={{
        position: 'absolute',
        inset: 0,
        pointerEvents: 'none',
        zIndex: 50,
      }}
    >
      {/* AlertCorner */}
      {alertProcess && (() => {
        const p = getPersonalityForProcess(alertProcess.id, alertProcess.agentType);
        return (
          <div style={{ pointerEvents: 'auto' }}>
            <AlertCorner
              agentId={alertProcess.id}
              characterKey={p.characterKey}
              displayName={p.displayName}
              phrase={alertPhrase || getFallbackPhrase(p.displayName, p.title, 'waiting_input')}
              onClick={() => {
                setDismissedAlerts(prev => new Set(prev).add(alertProcess.id));
                setAlertProcess(null);
                onGoToTab(alertProcess.id);
              }}
            />
          </div>
        );
      })()}

      {/* PanelPeek(s) */}
      {peeks.map((peek, i) => {
        const p = getPersonalityForProcess(peek.processId, peek.agentType);
        return (
          <div
            key={peek.processId}
            style={{
              pointerEvents: 'auto',
              position: 'absolute',
              bottom: 0,
              left: 8 + i * 40,
            }}
          >
            <PanelPeek
              agentId={peek.processId}
              characterKey={p.characterKey}
              displayName={p.displayName}
              phrase={peekPhrases[peek.processId] || getFallbackPhrase(p.displayName, p.title, 'peek')}
              onClick={() => onGoToTab(peek.processId)}
            />
          </div>
        );
      })}

      {/* CelebrationToast */}
      {toast && (() => {
        const p = getPersonalityForProcess(toast.processId, toast.agentType);
        const situation = toast.result === 'success' ? 'success' : 'failure';
        return (
          <div style={{ pointerEvents: 'auto' }}>
            <CelebrationToast
              agentId={toast.processId}
              characterKey={p.characterKey}
              displayName={p.displayName}
              result={toast.result}
              phrase={toastPhrase || getFallbackPhrase(p.displayName, p.title, situation)}
              onDone={handleToastDone}
            />
          </div>
        );
      })()}
    </div>
  );
};

AgentPresence.displayName = 'AgentPresence';

export default AgentPresence;
