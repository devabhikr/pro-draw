@echo off
setlocal
title ProDraw PC voice - setup
set "HOME_DIR=%LOCALAPPDATA%\ProDrawVoice"
echo.
echo   ProDraw PC voice - setup
echo   ------------------------
echo   This installs a free voice maker called Chatterbox on this PC.
echo   It needs internet and about 8 GB of free space. It can take 15 to 40 minutes.
echo   Leave this window open until it says DONE.
echo.
pause

if not exist "%HOME_DIR%" mkdir "%HOME_DIR%"

rem ---- 1. Python 3.11 ----
set "PY="
if exist "%LOCALAPPDATA%\Programs\Python\Python311\python.exe" set "PY=%LOCALAPPDATA%\Programs\Python\Python311\python.exe"
if not defined PY (
  py -3.11 -c "print(1)" >nul 2>&1 && set "PY=py -3.11"
)
if not defined PY (
  echo [1/4] Installing Python 3.11 ...
  winget install -e --id Python.Python.3.11 --scope user --accept-package-agreements --accept-source-agreements
  if exist "%LOCALAPPDATA%\Programs\Python\Python311\python.exe" set "PY=%LOCALAPPDATA%\Programs\Python\Python311\python.exe"
)
if not defined PY (
  echo.
  echo   Could not install Python by itself.
  echo   Please install Python 3.11 from https://www.python.org/downloads/release/python-3119/
  echo   then run this setup again.
  pause
  exit /b 1
)
echo [1/4] Python is ready.

rem ---- 2. Its own little Python space ----
if not exist "%HOME_DIR%\venv\Scripts\python.exe" (
  if "%PY%"=="py -3.11" (py -3.11 -m venv "%HOME_DIR%\venv") else ("%PY%" -m venv "%HOME_DIR%\venv")
)
set "VPY=%HOME_DIR%\venv\Scripts\python.exe"
if not exist "%VPY%" (
  echo   Could not make the Python space. Please send a photo of this window.
  pause
  exit /b 1
)
echo [2/4] Python space is ready.

rem ---- 3. Chatterbox, CPU version ----
echo [3/4] Installing Chatterbox. This is the long part ...
"%VPY%" -m pip install --upgrade pip
call :pipi torch==2.6.0 torchaudio==2.6.0
call :pipi chatterbox-tts==0.1.7
"%VPY%" -c "import chatterbox.mtl_tts" >nul 2>&1
if errorlevel 1 (
  echo.
  echo   Chatterbox did not install. Just run this setup again: it goes on from where it stopped.
  echo   If it fails again, please send a photo of this window.
  pause
  exit /b 1
)

rem ---- 4. The voice helper and its Start button ----
powershell -NoProfile -Command "$t=[IO.File]::ReadAllText('%~f0'); $m='#'+'##PRODRAW-PYTHON###'; $i=$t.IndexOf($m); [IO.File]::WriteAllText('%HOME_DIR%\prodraw_voice.py', $t.Substring($i+$m.Length).TrimStart())"
(
  echo @echo off
  echo title ProDraw PC voice - keep this window open
  echo set PYTHONUTF8=1
  echo "%VPY%" "%HOME_DIR%\prodraw_voice.py" %%*
  echo pause
) > "%HOME_DIR%\Start ProDraw Voice.bat"
for /f "usebackq delims=" %%d in (`powershell -NoProfile -Command "[Environment]::GetFolderPath('Desktop')"`) do set "DESK=%%d"
if defined DESK copy /y "%HOME_DIR%\Start ProDraw Voice.bat" "%DESK%\Start ProDraw Voice.bat" >nul
echo [4/4] Voice helper is ready.
echo.
echo   DONE!
echo   A "Start ProDraw Voice" button is now on your Desktop.
echo   It starts now. The first start downloads the voice model, about 3 GB, once.
echo   Then in ProDraw: Story voice, Voice: "PC voice", Make voices.
echo.
start "ProDraw PC voice" "%HOME_DIR%\Start ProDraw Voice.bat"
pause
exit /b 0

rem ---- pip install, tried again when a file is busy (antivirus scanning it) ----
:pipi
set /a TRY=0
:pipi_again
set /a TRY+=1
"%VPY%" -m pip install --no-cache-dir %*
if not errorlevel 1 exit /b 0
if %TRY% GEQ 5 exit /b 1
echo.
echo   A file was busy, maybe the antivirus was checking it. Trying again in 15 seconds - try %TRY% of 5 ...
timeout /t 15 /nobreak >nul
goto pipi_again

###PRODRAW-PYTHON###
"""
ProDraw PC voice: a small voice helper that runs on your own computer.

It uses Chatterbox (free, MIT licence, by Resemble AI) to make very human
story voices in English or Hindi, in your own voice from a 10 second clip.
ProDraw (in the browser) sends each story line here and gets the sound back.

Start:   python prodraw_voice.py            (then leave this window open)
Test:    open http://127.0.0.1:7861/health in your browser

Only this computer can use it (it listens on 127.0.0.1 only), and only the
ProDraw app may call it. The first start downloads the voice model (about 3 GB)
once; after that it works offline. It runs on the CPU (works on any PC; a
short line takes some seconds). Newer NVIDIA cards (GTX 900 / RTX or newer)
can use  --device cuda  after installing the CUDA build of PyTorch.
"""

from __future__ import annotations

import argparse
import base64
import hashlib
import io
import json
import math
import os
import re
import struct
import sys
import tempfile
import threading
import time
import wave
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

VERSION = 1
PORT = 7861
LANGS = {"en": "English", "hi": "Hindi"}
# Web pages that may use the helper: the ProDraw site and local test copies.
ALLOWED_ORIGINS = re.compile(r"^(https://devabhikr\.github\.io|https?://(localhost|127\.0\.0\.1|\[::1\])(:\d+)?)$")
SENTENCE_GAP = 0.35
DOTS_GAP = 0.6
MAX_TEXT = 600
MAX_REF_BYTES = 12 * 1024 * 1024


try:
    sys.stdout.reconfigure(errors="replace")  # Hindi text in a Windows window
except Exception:  # noqa: BLE001
    pass


def log(*a):
    print(time.strftime("%H:%M:%S"), *a, flush=True)


def sentences(text: str) -> list[tuple[str, float]]:
    """The text in sentences, each with the pause after it (a longer one after '...')."""
    text = re.sub(r"\s+", " ", text).strip()
    out: list[tuple[str, float]] = []
    for part in re.findall(r"[^.!?।…]+(?:\.{2,}|…|[.!?।]+)?[\"'”’)]*|[.!?।…]+", text):
        t = part.strip()
        if not re.search(r"\w", t):
            if out and re.search(r"\.{2,}|…", t):
                out[-1] = (out[-1][0], DOTS_GAP)
            continue
        dots = re.search(r"(\.{2,}|…)[\"'”’)]*$", t)
        out.append((t, DOTS_GAP if dots else SENTENCE_GAP))
    return out


def wav_bytes(samples, rate: int) -> bytes:
    """16-bit mono WAV file."""
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(rate)
        w.writeframes(b"".join(struct.pack("<h", int(max(-1.0, min(1.0, float(x))) * 32767)) for x in samples))
    return buf.getvalue()


def trim_quiet(x, rate: int):
    """Cuts the quiet bits at the start and end."""
    import numpy as np

    if not len(x):
        return x
    peak = float(np.abs(x).max())
    if peak <= 0:
        return x[:0]
    loud = np.nonzero(np.abs(x) >= peak * 0.02)[0]
    keep = int(rate * 0.04)
    return x[max(0, loud[0] - keep) : min(len(x), loud[-1] + 1 + keep)]


def join(parts, rate: int):
    """Sentences joined with their pauses, with soft edges."""
    import numpy as np

    fade = max(1, int(rate * 0.01))
    chunks = [np.zeros(int(rate * 0.05), dtype=np.float32)]
    for i, (x, gap) in enumerate(parts):
        x = x.astype(np.float32).copy()
        n = len(x)
        if n:
            ramp = np.minimum(1.0, np.minimum(np.arange(n) / fade, (n - 1 - np.arange(n)) / fade))
            x *= ramp
        chunks.append(x)
        if i < len(parts) - 1:
            chunks.append(np.zeros(int(rate * gap), dtype=np.float32))
    chunks.append(np.zeros(int(rate * 0.12), dtype=np.float32))
    return np.concatenate(chunks)


class FakeVoice:
    """For tests without the big model: a hum per word."""

    sr = 24000
    device = "test"

    def say(self, text: str, lang: str, ref: str | None, expressive: float):
        import numpy as np

        words = max(1, len(text.split()))
        t = np.arange(int(self.sr * 0.3 * words)) / self.sr
        return (0.3 * np.sin(2 * math.pi * (180 + 20 * (len(ref or "") % 7)) * t)).astype(np.float32)


class Chatterbox:
    def __init__(self, device: str):
        import torch
        from chatterbox.mtl_tts import ChatterboxMultilingualTTS

        if device == "auto":
            device = "cuda" if torch.cuda.is_available() else "cpu"
        self.device = device
        log(f"Loading the voice model on {device.upper()} (the first time it downloads about 3 GB)...")
        self.model = ChatterboxMultilingualTTS.from_pretrained(device=device)
        self.sr = self.model.sr
        self.builtin = self.model.conds
        self.ref = None
        log("Voice model ready.")

    def say(self, text: str, lang: str, ref: str | None, expressive: float):
        import torch

        if ref and (ref, expressive) != self.ref:
            self.model.prepare_conditionals(ref, exaggeration=expressive)
            self.ref = (ref, expressive)
        elif not ref and self.ref is not None:
            # Back to the built-in voice.
            self.model.conds = self.builtin
            self.ref = None
        with torch.inference_mode():
            wav = self.model.generate(text, language_id=lang, exaggeration=expressive, cfg_weight=0.5, temperature=0.8)
        return wav.squeeze(0).cpu().numpy()


class Helper:
    def __init__(self, voice, folder: str):
        self.voice = voice
        self.folder = folder
        self.lock = threading.Lock()

    def ref_file(self, data_url: str | None) -> str | None:
        """Saves your voice clip once (by its content) and gives its file."""
        if not data_url:
            return None
        head, _, b64 = data_url.partition(",")
        raw = base64.b64decode(b64)
        if len(raw) > MAX_REF_BYTES:
            raise ValueError("The voice clip is too big. Use about 10 seconds.")
        ext = ".wav" if "wav" in head else ".ogg" if "ogg" in head else ".mp3" if "mpeg" in head or "mp3" in head else ".bin"
        path = os.path.join(self.folder, hashlib.sha1(raw).hexdigest()[:16] + ext)
        if not os.path.exists(path):
            with open(path, "wb") as f:
                f.write(raw)
        return path

    def speak(self, text: str, lang: str, ref: str | None, expressive: float) -> bytes:
        rate = self.voice.sr
        parts = []
        with self.lock:
            for s, gap in sentences(text):
                # The voices read the Hindi full stop better as a normal one.
                x = self.voice.say(s.replace("।", "."), lang, ref, expressive)
                x = trim_quiet(x, rate)
                if len(x):
                    parts.append((x, gap))
        return wav_bytes(join(parts, rate), rate)


def make_handler(helper: Helper):
    class Handler(BaseHTTPRequestHandler):
        server_version = "ProDrawVoice/1"

        def log_message(self, fmt, *args):
            pass

        def cors(self):
            origin = self.headers.get("Origin", "")
            if ALLOWED_ORIGINS.match(origin):
                self.send_header("Access-Control-Allow-Origin", origin)
                self.send_header("Vary", "Origin")
                self.send_header("Access-Control-Allow-Headers", "content-type")
                self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
                # Lets a web page reach this computer (Chrome asks for this).
                self.send_header("Access-Control-Allow-Private-Network", "true")

        def reply(self, code: int, body: bytes, ctype: str):
            self.send_response(code)
            self.cors()
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def json(self, code: int, obj):
            self.reply(code, json.dumps(obj).encode(), "application/json")

        def allowed(self) -> bool:
            origin = self.headers.get("Origin")
            return origin is None or bool(ALLOWED_ORIGINS.match(origin))

        def do_OPTIONS(self):
            self.send_response(204 if self.allowed() else 403)
            self.cors()
            self.send_header("Content-Length", "0")
            self.end_headers()

        def do_GET(self):
            if self.path.split("?")[0] == "/health":
                return self.json(200, {"ok": True, "app": "prodraw-voice", "version": VERSION, "device": helper.voice.device, "langs": list(LANGS)})
            self.json(404, {"error": "Not found"})

        def do_POST(self):
            if self.path.split("?")[0] != "/speak":
                return self.json(404, {"error": "Not found"})
            if not self.allowed():
                return self.json(403, {"error": "Only the ProDraw app can use this voice helper."})
            try:
                n = int(self.headers.get("Content-Length", "0"))
                if n > MAX_REF_BYTES * 2:
                    return self.json(413, {"error": "Too big."})
                req = json.loads(self.rfile.read(n) or b"{}")
                text = str(req.get("text", "")).strip()[:MAX_TEXT]
                lang = str(req.get("lang", "en"))
                if lang not in LANGS:
                    return self.json(400, {"error": f"Language must be one of {', '.join(LANGS)}."})
                if not text:
                    return self.json(400, {"error": "No text."})
                expressive = max(0.25, min(1.5, float(req.get("expressive", 0.5))))
                ref = helper.ref_file(req.get("ref"))
                t0 = time.time()
                body = helper.speak(text, lang, ref, expressive)
                log(f"Made {lang} voice in {time.time() - t0:.1f}s: {text[:60]}")
                self.reply(200, body, "audio/wav")
            except Exception as e:  # noqa: BLE001 - tell the app what went wrong
                log("Error:", e)
                self.json(500, {"error": str(e)})

    return Handler


def main():
    ap = argparse.ArgumentParser(description="ProDraw PC voice helper (Chatterbox)")
    ap.add_argument("--port", type=int, default=PORT)
    ap.add_argument("--device", default="cpu", help="cpu (default), cuda (new NVIDIA cards only) or auto")
    ap.add_argument("--fake", action="store_true", help="test mode without the voice model")
    args = ap.parse_args()
    folder = os.path.join(tempfile.gettempdir(), "prodraw-voice-clips")
    os.makedirs(folder, exist_ok=True)
    voice = FakeVoice() if args.fake else Chatterbox(args.device)
    helper = Helper(voice, folder)
    server = ThreadingHTTPServer(("127.0.0.1", args.port), make_handler(helper))
    log(f"ProDraw PC voice is ready on http://127.0.0.1:{args.port}  (keep this window open; close it to stop)")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    sys.exit(main())
