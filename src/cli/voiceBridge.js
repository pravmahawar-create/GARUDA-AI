/**
 * 🦅 GARUDA CLI — VOICE COMMAND BRIDGE (PHASE P3)
 *
 * Supports:
 * 1. Audio-file & microphone Speech-to-Text (Groq Whisper `whisper-large-v3-turbo` when GROQ_API_KEY
 *    is configured, with Windows `System.Speech.Recognition` fallback).
 * 2. Command routing through `dispatchCommand` -> `runAgentTurn`.
 * 3. Text-to-Speech summary via Windows `SAPI.SpVoice`.
 * 4. Cleanly injectable dependencies for deterministic unit testing.
 */

const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");

function stripForSpeech(text) {
  return String(text || "")
    .replace(/\x1b\[[0-9;]*m/g, "") // strip ANSI
    .replace(/[*_`#>]/g, " ")       // strip markdown markers
    .replace(/https?:\/\/\S+/g, "link")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 600);
}

class VoiceBridge {
  constructor(options = {}) {
    this.platform = options.platform || process.platform;
    this.fetchFn = options.fetchFn || global.fetch;
    this.execFileFn = options.execFileFn || ((file, args, opts) => execFileSync(file, args, {
      encoding: "utf8",
      timeout: 30000,
      windowsHide: true,
      ...opts
    }));
    this.dispatchCommandFn = options.dispatchCommandFn || null;
    this.runAgentTurnFn = options.runAgentTurnFn || null;
    this.groqApiKey = options.groqApiKey !== undefined ? options.groqApiKey : process.env.GROQ_API_KEY;
    this.onLog = typeof options.onLog === "function" ? options.onLog : () => {};
    this.tempDir = options.tempDir || path.join(os.tmpdir(), "garuda-voice");
  }

  async transcribeWithGroq(audioFilePath) {
    const apiKey = this.groqApiKey || process.env.GROQ_API_KEY;
    if (!apiKey) {
      throw new Error("GROQ_API_KEY not configured");
    }
    if (!fs.existsSync(audioFilePath)) {
      throw new Error(`Audio file not found: ${audioFilePath}`);
    }
    const audioBuf = fs.readFileSync(audioFilePath);
    const form = new FormData();
    const ext = path.extname(audioFilePath).toLowerCase() || ".wav";
    const mime = ext === ".mp3" ? "audio/mpeg" : (ext === ".webm" ? "audio/webm" : "audio/wav");
    form.append("file", new Blob([audioBuf], { type: mime }), path.basename(audioFilePath));
    form.append("model", "whisper-large-v3-turbo");
    form.append("response_format", "json");

    const res = await this.fetchFn("https://api.groq.com/openai/v1/audio/transcriptions", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}` },
      body: form,
      signal: AbortSignal.timeout(25000)
    });
    if (!res.ok) {
      const errText = typeof res.text === "function" ? await res.text().catch(() => "") : "";
      throw new Error(`Groq Whisper HTTP ${res.status}: ${errText || res.statusText}`);
    }
    const data = await res.json();
    return {
      success: true,
      provider: "groq-whisper",
      model: "whisper-large-v3-turbo",
      text: String(data?.text || "").trim()
    };
  }

  transcribeWithWindowsSpeech(audioFilePath = null, options = {}) {
    if (this.platform !== "win32") {
      return {
        success: false,
        provider: "windows-speech",
        error: "Windows System.Speech.Recognition is only available on win32."
      };
    }

    const timeoutSec = Math.max(3, Math.min(Number(options.timeoutSec) || 8, 25));
    const psScript = audioFilePath
      ? [
          "Add-Type -AssemblyName System.Speech;",
          "$r = New-Object System.Speech.Recognition.SpeechRecognitionEngine;",
          "$r.LoadGrammar((New-Object System.Speech.Recognition.DictationGrammar));",
          "$r.SetInputToWaveFile($env:GARUDA_AUDIO_PATH);",
          "$res = $r.Recognize();",
          "if ($res) { Write-Output $res.Text } else { Write-Output '' }"
        ].join(" ")
      : [
          "Add-Type -AssemblyName System.Speech;",
          "$r = New-Object System.Speech.Recognition.SpeechRecognitionEngine;",
          "$r.LoadGrammar((New-Object System.Speech.Recognition.DictationGrammar));",
          "$r.SetInputToDefaultAudioDevice();",
          `$res = $r.Recognize([TimeSpan]::FromSeconds(${timeoutSec}));`,
          "if ($res) { Write-Output $res.Text } else { Write-Output '' }"
        ].join(" ");

    try {
      const text = String(this.execFileFn("powershell", ["-NoProfile", "-NonInteractive", "-Command", psScript], {
        timeout: (timeoutSec + 10) * 1000,
        env: { ...process.env, GARUDA_AUDIO_PATH: audioFilePath || "" }
      }) || "").trim();

      return {
        success: Boolean(text),
        provider: "windows-speech",
        model: "System.Speech.Recognition",
        text,
        ...(text ? {} : { error: "No speech recognized" })
      };
    } catch (err) {
      return {
        success: false,
        provider: "windows-speech",
        error: err.message
      };
    }
  }

  async transcribeAudioFile(audioFilePath, options = {}) {
    if (!audioFilePath || !fs.existsSync(audioFilePath)) {
      return { success: false, error: `Audio file not found: ${audioFilePath}` };
    }
    const apiKey = this.groqApiKey || process.env.GROQ_API_KEY;
    if (apiKey) {
      try {
        return await this.transcribeWithGroq(audioFilePath);
      } catch (err) {
        this.onLog(`⚠️ Groq Whisper failed (${err.message}); falling back to Windows Speech.`);
      }
    }
    return this.transcribeWithWindowsSpeech(audioFilePath, options);
  }

  async captureAndTranscribe(options = {}) {
    return this.transcribeWithWindowsSpeech(null, options);
  }

  speak(text, options = {}) {
    const clean = stripForSpeech(text);
    if (!clean) {
      return { success: false, skipped: true, reason: "Empty text for TTS" };
    }
    if (this.platform !== "win32") {
      return { success: false, skipped: true, reason: "Windows SAPI.SpVoice is only available on win32" };
    }
    try {
      const rate = Number.isFinite(Number(options.rate)) ? Number(options.rate) : 1;
      const psScript = [
        "$v = New-Object -ComObject SAPI.SpVoice;",
        `$v.Rate = ${Math.max(-10, Math.min(10, rate))};`,
        "$null = $v.Speak($env:GARUDA_TTS_TEXT);"
      ].join(" ");
      this.execFileFn("powershell", ["-NoProfile", "-NonInteractive", "-Command", psScript], {
        timeout: 20000,
        env: { ...process.env, GARUDA_TTS_TEXT: clean }
      });
      return { success: true, engine: "SAPI.SpVoice", spokenText: clean };
    } catch (err) {
      return { success: false, engine: "SAPI.SpVoice", error: err.message };
    }
  }

  async processVoiceCommand(params = {}) {
    const conversationHistory = Array.isArray(params.conversationHistory) ? params.conversationHistory : [];
    let sttResult;

    if (params.text && String(params.text).trim()) {
      sttResult = { success: true, provider: "direct-text", text: String(params.text).trim() };
    } else if (params.audioPath) {
      sttResult = await this.transcribeAudioFile(params.audioPath, params);
    } else {
      sttResult = await this.captureAndTranscribe(params);
    }

    if (!sttResult.success || !sttResult.text) {
      return {
        success: false,
        stage: "STT",
        stt: sttResult,
        error: sttResult.error || "Could not transcribe voice command."
      };
    }

    const transcript = sttResult.text;
    let route = "agent";
    let responseText = "";
    let executed = false;

    if (typeof this.dispatchCommandFn === "function") {
      const dispatched = this.dispatchCommandFn(transcript);
      if (dispatched) {
        route = "dispatch";
        if (dispatched.type === "print") {
          responseText = dispatched.output;
          executed = true;
        } else {
          return {
            success: false,
            executed: false,
            status: "NOT_IMPLEMENTED",
            transcript,
            stt: sttResult,
            route,
            error: `Voice execution for local command type '${dispatched.type}' is not implemented.`,
            response: `Local command '${dispatched.type}' is not supported via voice bridge yet.`,
            tts: { skipped: true }
          };
        }
      }
    }

    if (!executed) {
      if (typeof this.runAgentTurnFn === "function") {
        route = "agent";
        responseText = await this.runAgentTurnFn(transcript, conversationHistory, this.onLog, params.agentOptions || {});
        executed = true;
      } else {
        return {
          success: false,
          executed: false,
          status: "QUEUED_UNSUPPORTED",
          transcript,
          stt: sttResult,
          route,
          error: "No agent executor is configured on VoiceBridge.",
          response: `Transcribed (not executed): ${transcript}`,
          tts: { skipped: true }
        };
      }
    }

    let tts = { skipped: true };
    if (params.speakResponse !== false) {
      tts = this.speak(responseText, params);
    }

    return {
      success: true,
      executed,
      status: "EXECUTED",
      transcript,
      stt: sttResult,
      route,
      response: responseText,
      tts
    };
  }
}

module.exports = {
  VoiceBridge,
  stripForSpeech
};
