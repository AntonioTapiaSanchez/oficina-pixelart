import { Router } from "express";
import multer from "multer";
import { startTunnel, stopTunnel, getTunnelStatus } from "./tunnel-manager.js";
import { getVoiceConfig, updateVoiceConfig } from "./voice-manager.js";
import { isTTSAvailable } from "./tts-client.js";
import { isSTTAvailable, transcribeWav } from "./stt-handler.js";
import QRCode from "qrcode";
import { SERVER_PORT } from "@oficina/shared";
import { localhostOnly } from "./auth-middleware.js";

export function createVoiceRoutes(): Router {
  const router = Router();

  router.get("/api/auth/role", (_req, res) => {
    res.redirect("/auth/status");
  });

  router.get("/api/voice/config", (_req, res) => {
    res.json(getVoiceConfig());
  });

  router.put("/api/voice/config", (req, res) => {
    updateVoiceConfig(req.body);
    res.json(getVoiceConfig());
  });

  router.get("/api/voice/status", async (_req, res) => {
    res.json({
      ttsAvailable: await isTTSAvailable(),
      sttAvailable: isSTTAvailable(),
    });
  });

  // ─── STT: transcribe uploaded audio via Whisper ───
  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });

  router.post("/api/voice/transcribe", upload.single("audio"), async (req, res) => {
    if (!isSTTAvailable()) {
      res.status(503).json({ error: "STT not available" });
      return;
    }
    const file = req.file;
    if (!file) {
      res.status(400).json({ error: "No audio file" });
      return;
    }

    try {
      // MediaRecorder sends webm/opus or ogg — convert to WAV PCM via ffmpeg
      const { execFile } = await import("node:child_process");
      const { promisify } = await import("node:util");
      const { writeFileSync, unlinkSync, existsSync } = await import("node:fs");
      const { join } = await import("node:path");
      const { tmpdir } = await import("node:os");
      const execFileAsync = promisify(execFile);

      console.log(`[stt] Received audio: ${file.size} bytes, mime: ${file.mimetype}`);

      const inputPath = join(tmpdir(), `oficina-stt-in-${Date.now()}.webm`);
      const outputPath = join(tmpdir(), `oficina-stt-out-${Date.now()}.wav`);
      writeFileSync(inputPath, file.buffer);

      // Convert to 16kHz mono PCM WAV (Whisper format)
      try {
        const { stderr } = await execFileAsync("ffmpeg", [
          "-i", inputPath, "-ar", "16000", "-ac", "1", "-sample_fmt", "s16",
          "-y", outputPath,
        ], { timeout: 15000 });
        if (stderr) console.log("[stt] ffmpeg:", stderr.slice(0, 200));
      } catch (ffErr: any) {
        console.error("[stt] ffmpeg failed:", ffErr.stderr?.slice(0, 300) || ffErr.message);
        try { unlinkSync(inputPath); } catch {}
        res.status(500).json({ error: "Audio conversion failed" });
        return;
      }

      if (!existsSync(outputPath)) {
        console.error("[stt] ffmpeg produced no output");
        try { unlinkSync(inputPath); } catch {}
        res.status(500).json({ error: "Audio conversion produced no output" });
        return;
      }

      const { statSync } = await import("node:fs");
      const wavSize = statSync(outputPath).size;
      console.log(`[stt] WAV converted: ${wavSize} bytes`);

      // Cleanup input file
      try { unlinkSync(inputPath); } catch {}

      if (wavSize < 200) {
        try { unlinkSync(outputPath); } catch {}
        res.json({ text: "", lang: "es" });
        return;
      }

      // transcribeWav takes the WAV path directly and cleans it up
      const result = await transcribeWav(outputPath);
      console.log(`[stt] Result: "${result.text}"`);
      res.json({ text: result.text, lang: result.lang });
    } catch (err) {
      console.error("[stt] Transcription failed:", err);
      res.status(500).json({ error: "Transcription failed" });
    }
  });

  router.post("/api/tunnel/start", localhostOnly, async (_req, res) => {
    try {
      const result = await startTunnel(SERVER_PORT);
      res.json(result);
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  router.post("/api/tunnel/stop", localhostOnly, (_req, res) => {
    stopTunnel();
    res.json({ stopped: true });
  });

  router.get("/api/tunnel/status", (_req, res) => {
    res.json(getTunnelStatus());
  });

  router.get("/api/tunnel/qr", async (_req, res) => {
    const { url } = getTunnelStatus();
    if (!url) {
      res.status(404).json({ error: "No tunnel active" });
      return;
    }
    try {
      const png = await QRCode.toBuffer(url, { width: 256, margin: 2 });
      res.type("image/png").send(png);
    } catch {
      res.status(500).json({ error: "QR generation failed" });
    }
  });

  return router;
}
