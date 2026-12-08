import ctypes
import json
import os
import sys
import time
from faster_whisper import WhisperModel

def get_peak_rss_mb():
    if os.name == "nt":
        class PROCESS_MEMORY_COUNTERS(ctypes.Structure):
            _fields_ = [
                ("cb", ctypes.c_ulong),
                ("PageFaultCount", ctypes.c_ulong),
                ("PeakWorkingSetSize", ctypes.c_size_t),
                ("WorkingSetSize", ctypes.c_size_t),
                ("QuotaPeakPagedPoolUsage", ctypes.c_size_t),
                ("QuotaPagedPoolUsage", ctypes.c_size_t),
                ("QuotaPeakNonPagedPoolUsage", ctypes.c_size_t),
                ("QuotaNonPagedPoolUsage", ctypes.c_size_t),
                ("PagefileUsage", ctypes.c_size_t),
                ("PeakPagefileUsage", ctypes.c_size_t),
            ]
        counters = PROCESS_MEMORY_COUNTERS()
        counters.cb = ctypes.sizeof(PROCESS_MEMORY_COUNTERS)
        handle = ctypes.windll.kernel32.GetCurrentProcess()
        if ctypes.windll.psapi.GetProcessMemoryInfo(handle, ctypes.byref(counters), counters.cb):
            return round(counters.PeakWorkingSetSize / (1024 * 1024), 2)
    return None

def main():
    if len(sys.argv) < 2:
        print(json.dumps({"error": "audio_path required"}))
        sys.exit(1)
    audio_path = sys.argv[1]
    language = sys.argv[2] if len(sys.argv) > 2 and sys.argv[2] != "auto" else None
    model_size = sys.argv[3] if len(sys.argv) > 3 else os.environ.get("GARUDA_WHISPER_MODEL", "tiny")

    t0 = time.perf_counter()
    model = WhisperModel(model_size, device="cpu", compute_type="int8")
    segments, info = model.transcribe(audio_path, language=language, beam_size=1)
    text_parts = [seg.text.strip() for seg in segments if seg.text.strip()]
    transcript = " ".join(text_parts)
    elapsed_ms = round((time.perf_counter() - t0) * 1000, 2)

    print(json.dumps({
        "engine": "faster-whisper",
        "model": model_size,
        "language": info.language,
        "languageProbability": round(float(info.language_probability), 4),
        "durationSec": round(float(info.duration), 2),
        "latencyMs": elapsed_ms,
        "peakRssMb": get_peak_rss_mb(),
        "transcript": transcript
    }, ensure_ascii=False))

if __name__ == "__main__":
    main()
