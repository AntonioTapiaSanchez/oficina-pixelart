import { useRef, useState, useCallback } from "react";
import { useOfficeStore } from "../store";
import { Mic, MicOff, Loader } from "lucide-react";

// Check if native SpeechRecognition API exists (may still fail at runtime with "network" error)
const hasSpeechRecognitionAPI = typeof window !== "undefined" &&
  !!(window.SpeechRecognition || (window as any).webkitSpeechRecognition);

// Track if native SR actually works — starts true, flips to false on first "network" error
let nativeSRWorks = hasSpeechRecognitionAPI;

export function PushToTalk({ className, onTranscript }: { className?: string; onTranscript?: (text: string) => void }) {
  const config = useOfficeStore((s) => s.voiceConfig);
  const setChatDraft = useOfficeStore((s) => s.setChatDraft);
  const [listening, setListening] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const recognitionRef = useRef<SpeechRecognition | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const emitText = useCallback((text: string) => {
    if (onTranscript) {
      onTranscript(text);
    } else {
      setChatDraft(text);
    }
  }, [onTranscript, setChatDraft]);

  // ─── Native SpeechRecognition path (iPad, Safari) ───
  const startNative = () => {
    const SR = window.SpeechRecognition || (window as any).webkitSpeechRecognition;
    setError(null);
    const recognition = new SR();
    recognition.lang = "es-CO";
    recognition.interimResults = true;
    recognition.continuous = false;
    recognition.maxAlternatives = 1;

    recognition.onstart = () => setListening(true);
    recognition.onresult = (event: SpeechRecognitionEvent) => {
      let transcript = "";
      for (let i = 0; i < event.results.length; i++) {
        transcript += event.results[i][0].transcript;
      }
      if (transcript.trim()) emitText(transcript.trim());
    };
    recognition.onerror = (event: SpeechRecognitionErrorEvent) => {
      console.error("[ptt] Native SR error:", event.error);
      setListening(false);
      recognitionRef.current = null;

      if (event.error === "network" || event.error === "service-not-allowed") {
        // Native SR doesn't actually work (Tauri/Chrome on Mac) — fall back to Whisper
        nativeSRWorks = false;
        console.log("[ptt] Native SR unavailable, switching to Whisper fallback");
        startWhisper();
        return;
      }
      if (event.error === "not-allowed") {
        setError("Permiso de microfono denegado");
      } else {
        setError(`Error: ${event.error}`);
      }
    };
    recognition.onend = () => {
      setListening(false);
      recognitionRef.current = null;
    };

    recognitionRef.current = recognition;
    try {
      recognition.start();
    } catch {
      setError("No se pudo iniciar el microfono");
    }
  };

  const stopNative = () => {
    recognitionRef.current?.stop();
    recognitionRef.current = null;
    setListening(false);
  };

  // ─── Whisper fallback path (Tauri on Mac, any WKWebView) ───
  const startWhisper = async () => {
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      const recorder = new MediaRecorder(stream, {
        mimeType: MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
          ? "audio/webm;codecs=opus"
          : "audio/webm",
      });
      const chunks: Blob[] = [];

      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.push(e.data);
      };

      recorder.onstop = async () => {
        // Stop mic stream
        stream.getTracks().forEach((t) => t.stop());
        streamRef.current = null;

        if (chunks.length === 0) return;

        setTranscribing(true);
        try {
          const blob = new Blob(chunks, { type: recorder.mimeType });
          const formData = new FormData();
          formData.append("audio", blob, "recording.webm");

          const res = await fetch("/api/voice/transcribe", {
            method: "POST",
            body: formData,
          });
          const data = await res.json();
          if (data.text?.trim()) {
            emitText(data.text.trim());
          } else if (data.error) {
            setError(data.error);
          }
        } catch (err) {
          console.error("[ptt-whisper]", err);
          setError("Error al transcribir");
        } finally {
          setTranscribing(false);
        }
      };

      recorder.onerror = () => {
        stream.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
        setListening(false);
        setError("Error de grabacion");
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setListening(true);
    } catch (err) {
      console.error("[ptt-whisper]", err);
      if ((err as DOMException).name === "NotAllowedError") {
        setError("Permiso de microfono denegado");
      } else {
        setError("No se pudo acceder al microfono");
      }
    }
  };

  const stopWhisper = () => {
    if (mediaRecorderRef.current?.state === "recording") {
      mediaRecorderRef.current.stop();
    }
    mediaRecorderRef.current = null;
    setListening(false);
  };

  // ─── Toggle ───
  const toggle = () => {
    if (listening) {
      nativeSRWorks ? stopNative() : stopWhisper();
      return;
    }
    nativeSRWorks ? startNative() : startWhisper();
  };

  if (!config.globalEnabled) return null;

  return (
    <>
      <button
        onClick={toggle}
        disabled={transcribing}
        className={className}
        style={{
          color: listening ? "var(--color-error)" : transcribing ? "var(--color-warning)" : undefined,
          animation: listening ? "ptt-pulse 1.5s infinite" : "none",
          position: "relative",
        }}
        title={
          transcribing ? "Transcribiendo..."
          : listening ? "Click para parar"
          : nativeSRWorks ? "Dictar con voz" : "Dictar con voz (Whisper)"
        }
      >
        {transcribing ? <Loader size={14} style={{ animation: "spin 1s linear infinite" }} />
          : listening ? <MicOff size={14} />
          : <Mic size={14} />}
        {error && (
          <div style={{
            position: "absolute",
            bottom: "calc(100% + 4px)",
            right: 0,
            background: "var(--color-bg-element)",
            color: "var(--color-error)",
            padding: "4px 8px",
            borderRadius: "var(--radius-sm)",
            fontSize: "var(--font-size-xs)",
            maxWidth: 200,
            whiteSpace: "nowrap",
            border: "1px solid var(--color-border-subtle)",
            zIndex: 10,
          }}>
            {error}
          </div>
        )}
      </button>
      <style>{`
        @keyframes ptt-pulse {
          0%, 100% { opacity: 1; }
          50% { opacity: 0.5; }
        }
        @keyframes spin {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }
      `}</style>
    </>
  );
}
