# AudioCompare

Local, synchronized audio A/B comparison. Choose the best recording or processing method without restarting playback. Compare audio from recordings and videos, or assign different tracks to the left and right headphone channels.

![AudioCompare with synchronized comparison tracks](docs/demo.webp)

## Run

- Install Python 3.10+; FFmpeg/FFprobe on PATH for video extraction or unsupported audio codecs.
- On Windows, double-click `start.cmd`, or run `python server.py` and open http://127.0.0.1:8767/.
- A demo loads automatically. **Open folder** replaces the comparison with all supported media in that folder (including subfolders), sorted by filename; files are never moved or deleted. Use numbered filenames such as 01-original.flac, 02-method.flac. An optional manifest.json follows demo/manifest.json for track labels, alignment and segment boundaries. Without it, use the full timeline or select a custom range. Click **Clear all** or add individual local WAV, FLAC, MP3, M4A, MP4, MOV, WebM or MKV files via picker or drag and drop. Decoding is entirely on your computer. Unsupported video codecs are handled by local FFmpeg, not an online service.
- Play, click **Listen** (or 1–9) to switch at the same timeline position; use **L/R** buttons to compare in headphones. Shift+1–9 selects left; Alt+1–9 selects right. Space toggles playback; arrows seek; S swaps ears.
- Adjust offset (milliseconds) to align independently recorded files. Positive offsets skip leading audio; negative offsets delay it. Gain is adjustable independently, with no automatic loudness normalization. Stereo mode retains stereo; split mode folds each selected source to mono.
- Exclude rejected candidates; **Show excluded** restores them. Mark your preferred recording with ★. Excluding the current reference keeps it available for subtraction. All choices are non-destructive. Loop defaults to the full duration. Choose Opening, Strongest, Ending or 2:25–2:35 (Noise check), or drag the loop strip / edit In and Out in seconds. The four demo excerpts do not overlap. The full reference waveform and section dividers remain visible in the range selector; the detailed plots zoom to the selected range. Switching tracks changes only gains in normal and exact-difference mode, even inside a loop.
- Every small waveform compares the upper amplitude envelope against the selected reference using a common scale: white = shared peak height, amber = added, blue = reduced. The enlarged monitor shows the active recording, or L and R plus their frequency-domain difference. Spectrograms use the old music-player magma palette and a shared dB scale, with no normalization.
- **Hear difference** subtracts the reference sample-by-sample with the configured offsets and gains (no automatic normalization). In split mode each ear independently subtracts the same reference. Added-dominant and Removed-dominant isolate approximate STFT residual components by comparing energy in each time-frequency bin (up to 120 seconds per selected range; computation is asynchronous). They are complementary, not independent physically separated sources: phase changes or poor alignment can also appear as differences.
- The shared Web Audio clock schedules all decoded tracks at the same instant. Selection changes gain ramps (~8 ms) without restarting sources. Seek, pause and offset changes reschedule on the common clock.
- Memory limit: 900 MiB decoded PCM across tracks. The FFmpeg helper accepts up to 2 GiB per input and up to 30 minutes of audio. Temporary conversions are automatically removed. The server listens only on loopback. Local user recordings are never copied into the repository.

## Demo

ChrisTorng's public performance of Liszt's *La campanella*, Taipei Daan Park MRT station, 2026-04-28. The same four 10-second excerpts (opening, strongest rolling RMS window, ending, and a noise-check passage) are used in all lossless FLAC files. The demo contains the original reference and classical DSP, Demucs, UVR and DeFormer variants. The source ranges are 0–10 s, 281.1–291.1 s (strongest rolling RMS), 337.093–347.093 s, and 145–155 s (noise check, appended after the ending). All excerpts are aligned at 48 kHz stereo, 40 seconds. No loudness normalization; small reductions to avoid clipping are documented in [demo processing notes](docs/demo-processing.md). Demo recordings are shared with the performer's permission for comparison; MIT covers the source code, not unrelated media.

## Test

`npm test` runs the transport and routing unit tests (Node 20+; no packages needed).

For the optional real-browser test, install Playwright, launch the server, and run `node tests/browser.test.cjs`. Set `PLAYWRIGHT_MODULE` to an existing Playwright installation, `BROWSER_CHANNEL` to `msedge` (default) or `chrome`, and optionally `VIDEO_TEST_PATH` to a local video.

MIT source code.
