import { useOfficeStore } from "../store";

export function SubtitleOverlay() {
  const speaking = useOfficeStore((s) => s.voiceSpeaking);
  const queue = useOfficeStore((s) => s.voiceQueue);
  if (!speaking || queue.length === 0) return null;
  const current = queue[0];

  return (
    <div style={{
      position: "fixed", bottom: 140, left: "50%", transform: "translateX(-50%)",
      background: "rgba(0,0,0,0.7)", color: "#fff", padding: "6px 14px",
      borderRadius: 6, maxWidth: "70%", fontSize: 12, textAlign: "center",
      zIndex: 9998, pointerEvents: "none",
    }}>
      {current.text}
    </div>
  );
}
