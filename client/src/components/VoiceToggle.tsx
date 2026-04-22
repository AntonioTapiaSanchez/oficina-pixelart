import { useOfficeStore } from "../store";
import { sendVoiceEnable } from "../ws-client";
import { Volume2, VolumeX } from "lucide-react";

export function VoiceToggleGlobal() {
  const config = useOfficeStore((s) => s.voiceConfig);
  const setConfig = useOfficeStore((s) => s.setVoiceConfig);
  const theme = useOfficeStore((s) => s.theme);
  const btnClass = theme === "pixelart" ? "rpg-btn-grey" : "dm-btn";

  const toggle = () => {
    const newEnabled = !config.globalEnabled;
    const update = { globalEnabled: newEnabled };
    setConfig(update);
    sendVoiceEnable(newEnabled);

    // Sync config to server via REST (reliable, doesn't depend on WS state)
    fetch(`/api/voice/config`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(update),
    }).catch((err) => console.error("[voice] Failed to sync config:", err));
  };

  return (
    <button className={btnClass} onClick={toggle} title={config.globalEnabled ? "Voz: ON" : "Voz: OFF"}>
      {config.globalEnabled ? <Volume2 size={14} /> : <VolumeX size={14} />}
    </button>
  );
}

export function VoiceToggleChat({ chatId }: { chatId: string }) {
  const config = useOfficeStore((s) => s.voiceConfig);
  const toggleChat = useOfficeStore((s) => s.toggleVoiceForChat);
  const theme = useOfficeStore((s) => s.theme);
  const btnClass = theme === "pixelart" ? "rpg-btn-square-brown" : "dm-btn dm-btn-sm";

  const isEnabled = chatId in config.perChat
    ? config.perChat[chatId]
    : config.globalEnabled;

  return (
    <button
      onClick={() => toggleChat(chatId)}
      className={btnClass}
      title={isEnabled ? "Silenciar este agente" : "Activar voz"}
      style={{ color: isEnabled ? "var(--color-accent)" : "var(--color-text-muted)" }}
    >
      {isEnabled ? <Volume2 size={14} /> : <VolumeX size={14} />}
    </button>
  );
}
