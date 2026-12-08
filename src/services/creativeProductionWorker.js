"use strict";
/**
 * GARUDA Creative Production Worker (GARUDA-ECI-002)
 * AGPL-3.0 Compliant: Uses GARUDA-owned local FFmpeg pipeline instead of merging OpenMontage AGPL code.
 * Renders real MP4 from a structured script and verifies output via ffprobe.
 */
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { execFile } = require("child_process");

function runExec(cmd, args, timeoutMs = 60000) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { timeout: timeoutMs, windowsHide: true }, (err, stdout, stderr) => {
      if (err) return reject(new Error(`${cmd} failed: ${err.message} ${stderr || ""}`.trim()));
      resolve({ stdout: String(stdout || ""), stderr: String(stderr || "") });
    });
  });
}

function escapeDrawtext(s) {
  return String(s || "").replace(/\\/g, "\\\\").replace(/:/g, "\\:").replace(/'/g, "\\'");
}

async function renderScriptToMp4({
  title = "GARUDA OS CREATIVE ENGINE",
  subtitle = "Sovereign Local FFmpeg Production",
  outputPath = path.resolve(__dirname, "..", "..", "data", "creative-assets", "eci002_test_render.mp4"),
  durationSec = 5,
  width = 1280,
  height = 720
} = {}) {
  const outAbs = path.resolve(outputPath);
  fs.mkdirSync(path.dirname(outAbs), { recursive: true });

  const t0 = Date.now();
  const safeTitle = escapeDrawtext(title);
  const safeSub = escapeDrawtext(subtitle);
  const vf = [
    `drawbox=x=40:y=40:w=${width - 80}:h=${height - 80}:color=0xd4af37@0.35:t=3`,
    `drawtext=text='${safeTitle}':fontcolor=0xfef08a:fontsize=46:x=(w-text_w)/2:y=(h-text_h)/2-30`,
    `drawtext=text='${safeSub}':fontcolor=0xe2e8f0:fontsize=24:x=(w-text_w)/2:y=(h-text_h)/2+36`,
    `fade=t=in:st=0:d=0.5,fade=t=out:st=${Math.max(0.5, durationSec - 0.5)}:d=0.5`
  ].join(",");

  await runExec("ffmpeg", [
    "-y",
    "-f", "lavfi", "-i", `color=c=0x030712:s=${width}x${height}:d=${durationSec}:r=30`,
    "-f", "lavfi", "-i", `sine=frequency=440:sample_rate=44100:duration=${durationSec}`,
    "-vf", vf,
    "-af", `volume=0.08,afade=t=in:st=0:d=0.5,afade=t=out:st=${Math.max(0.5, durationSec - 0.5)}:d=0.5`,
    "-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "ultrafast",
    "-c:a", "aac", "-b:a", "128k", "-shortest",
    outAbs
  ]);
  const renderTimeMs = Date.now() - t0;

  const probe = await runExec("ffprobe", [
    "-v", "error", "-show_entries", "format=duration,size:stream=codec_type,codec_name,width,height",
    "-of", "json", outAbs
  ]);
  const meta = JSON.parse(probe.stdout);
  const videoStream = (meta.streams || []).find((s) => s.codec_type === "video") || {};
  const audioStream = (meta.streams || []).find((s) => s.codec_type === "audio") || {};
  const sha256 = crypto.createHash("sha256").update(fs.readFileSync(outAbs)).digest("hex");

  return {
    outputPath: outAbs,
    renderTimeMs,
    durationSec: Number(Number((meta.format && meta.format.duration) || 0).toFixed(2)),
    sizeBytes: Number((meta.format && meta.format.size) || fs.statSync(outAbs).size),
    videoCodec: videoStream.codec_name || null,
    audioCodec: audioStream.codec_name || null,
    width: videoStream.width || 0,
    height: videoStream.height || 0,
    sha256
  };
}

module.exports = { renderScriptToMp4 };
