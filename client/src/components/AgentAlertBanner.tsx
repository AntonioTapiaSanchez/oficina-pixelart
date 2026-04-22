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
  const [dismissed, setDismissed] = useState<Set<string>>(new Set());
  const phraseCacheRef = useRef<Map<string, string>>(new Map());

  // Collect all waiting agents (excluding dismissed)
  const waiting: WaitingAgent[] = Object.values(agentProcesses)
    .filter((ap) => ap.status === "waiting_input" && !dismissed.has(ap.id))
    .map((ap) => {
      const knownAgent = agents[ap.agentType];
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

  // Clean stale cache + clear dismissed for agents that left waiting_input
  useEffect(() => {
    const activeIds = new Set(Object.keys(agentProcesses));
    for (const key of phraseCacheRef.current.keys()) {
      if (!activeIds.has(key)) phraseCacheRef.current.delete(key);
    }
    // Re-enable alerts for agents that left waiting_input (new cycle)
    setDismissed((prev) => {
      let changed = false;
      const next = new Set(prev);
      for (const id of prev) {
        const proc = agentProcesses[id];
        if (!proc || proc.status !== "waiting_input") {
          next.delete(id);
          changed = true;
        }
      }
      return changed ? next : prev;
    });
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

  const handleClick = () => {
    setDismissed((prev) => new Set(prev).add(current.processId));
    onGoToTab(current.processId);
  };

  return (
    <div className="rpg-alert-banner" onClick={handleClick}>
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
