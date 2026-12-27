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
- Every small waveform compares the upper amplitude envelope against the selected reference using a common scale: white = shared peak height, amber = added, blue = reduced. The enlarged monitor stays on screen while the track list scrolls. **Difference only** centers the signed peak-envelope difference around zero (amber above = louder, blue below = quieter), omitting the shared height. It is a peak-envelope comparison rather than the sign of the residual audio samples. The enlarged monitor shows the active recording, or L and R plus their frequency-domain difference. The mel-frequency axis and pointer frequency readout identify cutoff frequencies. Spectrograms use the old music-player magma palette and a shared dB scale, with no normalization.
- **Hear difference** subtracts the reference sample-by-sample with the configured offsets and gains (unity gain by default). **Normalize** measures the actual residual of the selected playback range and brings its peak to −1 dBFS; use the gain slider for intermediate boost. One gain is shared by both ears, never separately normalized. If the selected residual already exceeds that peak, the boost is limited to attenuation. The gain is recalculated after alignment, level, source channel, reference, selection or loop changes. For long local collections only the selected/reference audio is scanned in bounded blocks, not preloaded. In split mode each ear independently subtracts the same reference. Added-dominant and Removed-dominant isolate approximate STFT residual components by comparing energy in each time-frequency bin (up to 120 seconds per selected range; computation is asynchronous). They are complementary, not independent physically separated sources: phase changes or poor alignment can also appear as differences.
- The shared Web Audio clock schedules all decoded tracks at the same instant. Selection changes gain ramps (~8 ms) without restarting sources. Seek, pause and offset changes reschedule on the common clock.
- **Source channel** selects the original left, right, or mono mix for every recording. Stereo A/B keeps both channels by default; Split L/R uses a mono mix by default. Selecting Source R only compares the original right channel in both ears, rather than folding it into a mix.
- Memory limit for ordinary file imports: 900 MiB decoded PCM across tracks. The FFmpeg helper accepts up to 2 GiB per input and up to 30 minutes of audio. Temporary conversions are automatically removed. The server listens only on loopback. Local user recordings are never copied into the repository.

## Full-length local collections

The **Full recordings** button opens an optional prepared local collection; `?collection=1&channel=right` opens it in original-right-channel listening mode. A collection keeps the complete recordings on disk, with overview waveforms and source-time loop presets. No audio is copied to this repository or sent to an external service.

1. Put aligned 48 kHz stereo FLAC or WAV files in a local folder. `local-media/full-comparison` is the default and is Git-ignored.
2. With Python 3.10+ and NumPy installed, run `python prepare_collection.py local-media/full-comparison --template demo/manifest.json` (or omit the template to discover all local recordings; a template can supply labels and source-time loop ranges).
3. Start `python server.py --collection PATH` for another prepared folder, or `python server.py` for the default. Open **Full recordings**, or select that prepared folder in the file picker.

![Full-length local comparison with source-right channel focus](docs/full-collection.webp)

A small sample-exact audio window is fetched from the loopback decoder for every candidate. Short loops are native Web Audio loops; longer playback queues synchronized blocks in advance and releases old buffers. The common clock and gain switching preserve exact timing, including the exact-residual audition. The processing gain recorded in local metadata is clipping protection, not automatic loudness normalization. For long-range detail the precomputed spectrum is the stereo-mix overview; short-range spectra reflect the selected source channel. No redundant CI artifacts are used.

## Local low-pass comparison

To test the cutoff on an existing local full comparison, install NumPy and SciPy, with FFmpeg and FFprobe on PATH. Run `python prepare_lowpass_comparison.py local-media/full-comparison local-media/m-piano-cutoff`. This creates a separate ten-track comparison: original, M Piano, and gentle/steep filter variants at 8, 9, 10 and 12 kHz. It preserves the source-time markers and does not overwrite existing output or change the input audio. Run `python server.py --port 8770 --collection local-media/m-piano-cutoff`, then open http://127.0.0.1:8770/?collection=1.

## Demo

ChrisTorng's public performance of Liszt's *La campanella*, Taipei Daan Park MRT station, 2026-04-28. The same four 10-second excerpts (opening, strongest rolling RMS window, ending, and a noise-check passage) are used in all lossless FLAC files. The demo contains the original reference and classical DSP, Demucs, UVR and DeFormer variants. The source ranges are 0–10 s, 281.1–291.1 s (strongest rolling RMS), 337.093–347.093 s, and 145–155 s (noise check, appended after the ending). All excerpts are aligned at 48 kHz stereo, 40 seconds. No loudness normalization; small reductions to avoid clipping are documented in [demo processing notes](docs/demo-processing.md). Demo recordings are shared with the performer's permission for comparison; MIT covers the source code, not unrelated media.

## Test

`npm test` runs the transport and routing unit tests (Node 20+; no packages needed).

For the optional real-browser test, install Playwright, launch the server, and run `node tests/browser.test.cjs`. Set `PLAYWRIGHT_MODULE` to an existing Playwright installation, `BROWSER_CHANNEL` to `msedge` (default) or `chrome`, and optionally `VIDEO_TEST_PATH` to a local video.

For streaming browser regression tests, start a prepared test collection with the two 25-second constant-PCM fixture files (`tests/make-stream-fixture.py`), launch `server.py --port 8769 --collection PATH`, then run `node tests/stream-browser.test.cjs`. It verifies sample-exact range responses, native looping, stereo and source-channel focus, and uninterrupted audio across a 10-second streaming block boundary. With the same fixture server, `node tests/monitor-browser.test.cjs` covers signed waveforms, actual mel-frequency pointer readout, residual peak normalization, sticky monitor scrolling, and mobile overflow. Set `BROWSER_EXECUTABLE` to a local Chromium executable if needed.

MIT source code.
