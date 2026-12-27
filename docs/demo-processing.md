# Demo processing notes

All files are from the same recording of the performer's own public piano performance, not separate performances. The three cuts are identical in each file, in chronological order. The original recording was not modified.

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
