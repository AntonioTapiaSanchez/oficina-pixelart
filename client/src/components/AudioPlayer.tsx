import { useEffect, useRef } from "react";
import { useOfficeStore } from "../store";
import { playAudio, stopCurrentPlayback } from "../audio/audio-queue";

export function AudioPlayer() {
  const queue = useOfficeStore((s) => s.voiceQueue);
  const config = useOfficeStore((s) => s.voiceConfig);
  const speaking = useOfficeStore((s) => s.voiceSpeaking);
  const dequeue = useOfficeStore((s) => s.dequeueVoice);
  const setSpeaking = useOfficeStore((s) => s.setVoiceSpeaking);
  const isProcessing = useRef(false);

  useEffect(() => {
    if (isProcessing.current || queue.length === 0) return;
    const item = queue[0];

    // Check if voice is enabled for this chat (per-chat overrides global)
    const chatEnabled = item.chatId in config.perChat
      ? config.perChat[item.chatId]
      : config.globalEnabled;

    if (!chatEnabled) {
      // Voice disabled — skip this item silently
      dequeue();
      return;
    }

    if (!item.audio) {
      // Subtitle-only (no audio) — show text for a few seconds
      setSpeaking(item.agentId);
      const timer = setTimeout(() => {
        setSpeaking(null);
        dequeue();
      }, Math.max(item.duration * 1000, 3000));
      return () => clearTimeout(timer);
    }

    // Play audio from server (MP3 via Edge TTS)
    isProcessing.current = true;
    setSpeaking(item.agentId);

    playAudio(item.audio, config.volume, config.speed, () => {
      isProcessing.current = false;
      setSpeaking(null);
      dequeue();
    }).catch(() => {
      isProcessing.current = false;
      setSpeaking(null);
      dequeue();
    });
  }, [queue, config.volume, config.speed, config.globalEnabled, config.perChat, dequeue, setSpeaking]);

  // Stop playback immediately when voice is toggled off mid-speech
  useEffect(() => {
    if (!speaking || queue.length === 0) return;
    const current = queue[0];
    const chatEnabled = current.chatId in config.perChat
      ? config.perChat[current.chatId]
      : config.globalEnabled;
    if (!chatEnabled) {
      stopCurrentPlayback();
      isProcessing.current = false;
      setSpeaking(null);
      dequeue();
    }
  }, [config.globalEnabled, config.perChat]);

  if (!speaking || queue.length === 0) return null;

  const current = queue[0];
  return (
    <div style={{
      position: "fixed", bottom: 80, left: "50%", transform: "translateX(-50%)",
      background: "rgba(0,0,0,0.85)", color: "#fff", padding: "8px 16px",
      borderRadius: 8, maxWidth: "80%", fontSize: 14, textAlign: "center",
      zIndex: 9999, display: "flex", alignItems: "center", gap: 12,
    }}>
      <span>{current.text}</span>
      <button
        onClick={() => {
          stopCurrentPlayback();
          isProcessing.current = false;
          setSpeaking(null);
          dequeue();
        }}
        style={{ background: "none", border: "none", color: "#fff", cursor: "pointer", fontSize: 16 }}
        title="Saltar"
      >⏭</button>
    </div>
  );
}
