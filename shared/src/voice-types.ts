export interface VoiceConfig {
  globalEnabled: boolean;
  perChat: Record<string, boolean>;
  volume: number;
  speed: number;
  pushToTalkKey: string;
}

export interface VoiceSpeechMeta {
  type: "voice:speech-meta";
  speechId: string;
  agentId: string;
  chatId: string;
  text: string;
  duration: number;
  priority: "approval" | "error" | "completion" | "explanation";
}

export interface VoiceTranscription {
  type: "voice:transcription";
  text: string;
  confidence: number;
  lang: string;
}

export interface VoiceAudioEnd {
  type: "voice:audio-end";
  targetChat: string;
}

export interface VoiceSpeechSkip {
  type: "voice:speech-skip";
  agentId: string;
}

export type VoiceWSEvent =
  | VoiceSpeechMeta
  | VoiceTranscription
  | VoiceAudioEnd
  | VoiceSpeechSkip;

export const DEFAULT_VOICE_CONFIG: VoiceConfig = {
  globalEnabled: false,
  perChat: {},
  volume: 0.8,
  speed: 1.0,
  pushToTalkKey: "Ctrl+Space",
};
