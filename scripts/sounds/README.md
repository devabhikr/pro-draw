# How the ready-made sounds were made

`public/sounds/music`, `public/sounds/fx` and `public/sounds/voice` were made once, on a PC, with these scripts.
They are not run when the app builds.

- `music.py` and `fun_sounds.py` use the sampler from [Lemo-Opuscar](https://github.com/lemomo-ai/lemo-opuscar) (MIT code).
  Only CC0 instrument recordings are used (VSCO 2 CE and VCSL by Versilian Studios), so the sounds are free for any use with no credit needed.
  The music box is made by maths (`pluck.py`).
  Setup: clone Lemo-Opuscar to `/tmp/lemo/repo`, make its `.venv` with `requirements.txt` + `numba`, then `sh tools/fetch.sh instruments vcsl` and `sh tools/fetch.sh instruments vsco2ce`.
- `more_music.py` makes the second set of tunes (ukulele, sitar, bhangra, beach, fast, sneaky, kalimba, piano): our own melodies, played by FluidSynth with the FluidR3 GM instruments (MIT licence, Frank Wen). It writes the MP3 files itself.
- `voice_clips.py` uses Kokoro (Apache 2.0) through `kokoro-onnx`, with `kokoro-v1.0.int8.onnx` and `voices-v1.0.bin` from the kokoro-onnx GitHub release. Voices: `af_heart` (English), `hf_alpha` (Hindi).

Each script writes WAV files to `/tmp/out/...`; they were turned into MP3 with ffmpeg (music 128k, fun sounds 112k, voice 64k mono).
After changing a sound, update its length in `src/services/audio/soundFiles.ts` and the list in `public/sw.js`.
