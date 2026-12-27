# Demo processing notes

All files are from the same recording of the performer's own public piano performance, not separate performances. The first three cuts are identical in each file and chronological; the fourth is the source interval 145–155 seconds (2:25–2:35), appended after the ending. The original first 30 seconds are sample-exact. The original recording was not modified.

RMS changes (dB relative to the original) in the first 7 seconds, last 2 seconds, and strongest 10-second excerpt. More negative is quieter, not necessarily better: these segments can contain both desired piano and environmental sound. These figures are not SNR or listening judgments.

| File | Version | Opening | Ending | Strongest |
|---|---|---:|---:|---:|
| 02 | High-pass 35 Hz | 0 | 0 | 0 |
| 03 | FFT denoise | -3.50 | -8.22 | -0.72 |
| 04 | Wavelet | -8.04 | -12.05 | -1.98 |
| 05 | Wiener | -1.25 | -3.17 | -0.15 |
| 06 | Demucs 6-stem piano | -2.14 | -13.99 | -1.47 |
| 07 | 70% Demucs piano + 30% original | -1.74 | -8.44 | -1.05 |
| 08 | Original minus 85% Demucs vocals | -0.01 | -3.24 | -0.01 |
| 09 | Noise-profile Wiener | -2.57 | -4.23 | -0.27 |
| 10 | Demucs 4-stem Other | -0.30 | -14.30 | -0.28 |
| 11 | Demucs Other + Bass | -0.30 | -14.25 | -0.28 |
| 12 | Demucs 6-stem Piano + Guitar + Bass + Other | -1.83 | -14.66 | -0.22 |
| 13 | UVR DeNoise-Lite (No Noise) | -1.79 | -16.00 | -0.09 |
| 14 | DeFormer S Piano | -1.41 | -13.03 | 0.00 |
| 15 | DeFormer S pitched stems | +0.68 | -11.76 | +0.03 |
| 16 | DeFormer M Piano | -1.36 | -12.11 | 0.00 |
| 17 | DeFormer M pitched stems | -1.23 | -9.57 | +0.02 |
| 18 | UVR MDX-Net Inst HQ1 | -1.21 | -0.30 | -0.32 |

- Both DeFormer pitched-stem mixes sum bass, piano, acoustic guitar, electric guitar, wind, pitched percussion, keys, sitar and strings; drums, vocals and SFX are excluded.
- Clipping protection (whole 30-second excerpt only): 12 −0.66 dB, 15 −0.01 dB and 17 −0.04 dB. All other variants retain processing gain. UVR DeNoise-Lite resampling required 69 samples of end padding (1.44 ms).
- Model files and private source videos are not distributed here. The audio excerpts are shared for noncommercial listening comparison, not model weights or licenses.

## Model credits

- [Demucs](https://github.com/facebookresearch/demucs): htdemucs and htdemucs_6s.
- [Ultimate Vocal Remover](https://github.com/Anjok07/ultimatevocalremovergui), [official UVR model repository](https://github.com/TRvlvr/model_repo/releases/tag/all_public_uvr_models): UVR-DeNoise-Lite.pth, run using [pymss](https://github.com/pymss-project/pymss).
- [DeFormer](https://github.com/facebookresearch/DeFormer) S and M, version 1.0.0 (revision 479901744958475bca09d0c1e52ae088752fb056). See the upstream license, including the CC BY-NC 4.0 model terms.

- UVR MDX-Net Inst HQ1 uses the official [UVR-MDX-NET-Inst_HQ_1.onnx](https://github.com/TRvlvr/model_repo/releases/download/all_public_uvr_models/UVR-MDX-NET-Inst_HQ_1.onnx), with official model settings (FFT 6144, dim_f 3072, dim_t 256), CUDA ONNX Runtime and 25% overlap. The primary instrumental output receives no secondary-stem compensation. All strongest-excerpt cross-correlations against the original had zero-sample lag for variants 10–18.

## Noise-check passage (2:25–2:35)

The fourth excerpt uses the exact same time window for every method. DeFormer M Piano is cropped from the complete processed recording (0.119 dB clipping protection applied to the full recording), not a new isolated inference. Other methods use the same original settings; the new DeFormer S pitched-stems segment needed 0.76 dB attenuation to avoid clipping. The first 30 seconds of every file are unchanged.

The 8–16 kHz half-second attenuation span measures change in processed-vs-original energy, not subjective audio quality. High variation can indicate time-varying noise suppression or gating, but some high frequencies are also desirable piano overtones. In this passage the actual M Piano output ranges from about -27 to -1 dB, so the background may seem to reappear. The corresponding AAC audio after remux correlates 0.999996 with the aligned lossless FLAC, making encoding an unlikely explanation.

| Variant | RMS change (dB) | Waveform correlation | 1–4 kHz change (dB) | 8–16 kHz half-second min to max (dB) |
|---|---:|---:|---:|---:|
| 01-original | +0.00 | 1.000000 | +0.00 | +0.00 to +0.00 |
| 02-highpass | -0.00 | 0.997436 | -0.00 | +0.00 to +0.00 |
| 03-fft | -1.28 | 0.982458 | -0.65 | -9.16 to -4.27 |
| 04-wavelet | -1.87 | 0.894640 | -0.88 | -12.05 to -7.12 |
| 05-wiener | -0.21 | 0.993863 | -0.13 | -8.63 to -4.16 |
| 06-demucs6-piano | -0.28 | 0.997854 | -0.37 | -14.92 to +2.23 |
| 07-demucs6-piano-hybrid | -0.20 | 0.998969 | -0.26 | -9.62 to -0.39 |
| 08-demucs4-vocal-reduce | +0.00 | 1.000000 | +0.00 | -0.03 to -0.02 |
| 09-profile-wiener | -0.29 | 0.991193 | -0.17 | -7.99 to -4.46 |
| 10-demucs4-other | -0.26 | 0.999973 | -0.25 | -0.23 to +0.90 |
| 11-demucs4-other-bass | -0.26 | 0.999973 | -0.26 | -0.21 to +1.07 |
| 12-demucs6-instrumental | -0.94 | 0.997881 | -1.03 | -15.33 to +1.53 |
| 13-uvr-denoise-lite | -0.29 | 0.989082 | -0.20 | -45.02 to -10.90 |
| 14-deformer-s-piano | -0.05 | 0.999060 | -0.02 | -6.06 to -0.27 |
| 15-deformer-s-instrumental | +0.10 | 0.990053 | +0.04 | -6.37 to -0.82 |
| 16-deformer-m-piano | -0.20 | 0.998344 | -0.16 | -27.17 to -1.07 |
| 17-deformer-m-instrumental | +0.10 | 0.997917 | +0.12 | -19.23 to -0.88 |
| 18-uvr-mdx-hq1 | -0.34 | 0.998690 | -0.34 | -2.73 to -0.84 |

The same M model run over an independent 18-second context reproduced the full-render half-second attenuation to 0.01 dB. This is consistent with model behavior, not a long-context seam. S Piano is the less aggressive candidate: it retains the 1–4 kHz band, has a much smaller high-frequency attenuation span, and preserves the earlier strong-piano excerpt. These are measurements rather than listening ratings.

## Right-channel and repeatability check

The final ten seconds in the 40-second demo are from the complete M Piano lossless render, with only approximately 5 ms edge fades and 16-bit quantization. The central samples match that full render to quantization accuracy. The aligned video AAC differs minimally from the lossless result (correlation 0.999996); a candidate brief right-channel high-frequency transient around source time 152.325 s is already present in the original recording. It is not evidence of a new AAC transient.

Two independent runs of the entire DeFormer M recording produced byte-identical FLAC files, with all 16,660,480 samples per channel identical. Two independent 18-second context runs were also sample-identical to each other, and the central 10 seconds agreed with the complete render to below -141 dBFS residual. An exact 10-second run without surrounding context differed significantly in high-frequency attenuation. Arbitrarily chopping the recording is therefore not a recommended workaround.

The local full-length collection additionally contains the aligned decoded AAC from the processed video for direct comparison. Use Source R only to compare the original right channel, or Stereo / split mix for the original stereo or the usual folded-channel split. The four loop presets reference the original performance times; the full audio files are not distributed in the repository.
