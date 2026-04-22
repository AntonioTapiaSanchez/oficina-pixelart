let audioContext: AudioContext | null = null;
let currentSource: AudioBufferSourceNode | null = null;
let unlocked = false;

function getAudioContext(): AudioContext {
  // Recreate if closed or stuck after another app (Teams, etc.) took over audio
  if (audioContext && audioContext.state === "closed") {
    audioContext = null;
    unlocked = false;
  }
  if (!audioContext) audioContext = new AudioContext();
  return audioContext;
}

/**
 * Mobile browsers require a user gesture before AudioContext can play.
 * Call this once on the first tap/click anywhere in the app.
 */
export function unlockAudioContext(): void {
  if (unlocked) return;
  const ctx = getAudioContext();
  if (ctx.state === "suspended") {
    ctx.resume().then(() => { unlocked = true; });
  } else {
    unlocked = true;
  }
}

export async function playAudio(buffer: ArrayBuffer, volume: number, speed: number, onEnd: () => void): Promise<void> {
  let ctx = getAudioContext();
  if (ctx.state === "suspended") {
    try { await ctx.resume(); } catch {
      // Context unrecoverable — recreate it
      audioContext = null;
      unlocked = false;
      ctx = getAudioContext();
    }
  }

  const audioBuffer = await ctx.decodeAudioData(buffer.slice(0));
  const source = ctx.createBufferSource();
  const gainNode = ctx.createGain();

  source.buffer = audioBuffer;
  source.playbackRate.value = speed;
  gainNode.gain.value = volume;

  source.connect(gainNode);
  gainNode.connect(ctx.destination);

  currentSource = source;
  source.onended = () => {
    currentSource = null;
    onEnd();
  };
  source.start(0);
}

export function stopCurrentPlayback(): void {
  if (currentSource) {
    try { currentSource.stop(); } catch {}
    currentSource = null;
  }
}

export function isPlaying(): boolean {
  return currentSource !== null;
}
