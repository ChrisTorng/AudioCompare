# AudioCompare

Local, synchronized audio A/B comparison. Choose the best recording or processing method without restarting playback. Compare audio from recordings and videos, or assign different tracks to the left and right headphone channels.

![AudioCompare with nine synchronized comparison tracks](docs/demo.webp)

## Run

- Install Python 3.10+; FFmpeg/FFprobe on PATH for video extraction or unsupported audio codecs.
- On Windows, double-click `start.cmd`, or run `python server.py` and open http://127.0.0.1:8767/.
- A demo loads automatically; click **Clear all** to start a new comparison. Add more local WAV, FLAC, MP3, M4A, MP4, MOV, WebM or MKV files via picker or drag and drop. Decoding is entirely on your computer. Unsupported video codecs are handled by local FFmpeg, not an online service.
- Play, click **Listen** (or 1–9) to switch at the same timeline position; use **L/R** buttons to compare in headphones. Shift+1–9 selects left; Alt+1–9 selects right. Space toggles playback; arrows seek; S swaps ears.
- Adjust offset (milliseconds) to align independently recorded files. Positive offsets skip leading audio; negative offsets delay it. Gain is adjustable independently, with no automatic loudness normalization. Stereo mode retains stereo; split mode folds each selected source to mono.
- Loop defaults to the full duration. Choose Opening, Strongest or Ending, or drag the loop strip / edit In and Out in seconds. The three demo excerpts do not overlap. Switching tracks changes only gains, even inside a loop.
- Every small waveform compares the upper amplitude envelope against the selected reference using a common scale: white = shared peak height, amber = added, blue = reduced. The enlarged monitor shows the active recording, or L and R plus their frequency-domain difference. Spectrograms use the old music-player magma palette and a shared dB scale, with no normalization.
- The shared Web Audio clock schedules all decoded tracks at the same instant. Selection changes gain ramps (~8 ms) without restarting sources. Seek, pause and offset changes reschedule on the common clock.
- Memory limit: 900 MiB decoded PCM across tracks. The FFmpeg helper accepts up to 2 GiB per input and up to 30 minutes of audio. Temporary conversions are automatically removed. The server listens only on loopback. Local user recordings are never copied into the repository.

## Demo

ChrisTorng's public performance of Liszt's *La campanella*, Taipei Daan Park MRT station, 2026-04-28. The same three 10-second excerpts (opening, ending, strongest rolling RMS window) are used in all nine lossless FLAC files. The demo has independent original, FFT, wavelet, Wiener and Demucs processing variants. No per-track normalization. Demo recordings are shared with the performer's permission for comparison; MIT covers the source code, not unrelated media.

## Test

`npm test` runs the transport and routing unit tests (Node 20+; no packages needed).

For the optional real-browser test, install Playwright, launch the server, and run `node tests/browser.test.cjs`. Set `PLAYWRIGHT_MODULE` to an existing Playwright installation, `BROWSER_CHANNEL` to `msedge` (default) or `chrome`, and optionally `VIDEO_TEST_PATH` to a local video.

MIT source code.
