#!/usr/bin/env python3
"""Create a separate aligned cutoff comparison from existing local recordings.
Requires numpy, scipy, ffmpeg and ffprobe. Source files are never modified.
"""
import argparse
import json
import shutil
import subprocess
import tempfile
from pathlib import Path

import numpy as np
from scipy.signal import firwin2, oaconvolve, freqz
from prepare_collection import decode, prepare, RATE

CUTOFFS = (8000, 9000, 10000, 12000)
# Pass-through, raised-cosine rolloff in amplitude, fully blocked.
WIDTHS = {"gentle": 4000, "steep": 400}
TAPS = 1025
MAX_PCM = 1 - 2**-23

def kernel(cutoff, width):
    lo, hi = cutoff-width/2, cutoff+width/2
    if not 0 < lo < hi < RATE/2:
        raise ValueError("Invalid cutoff and transition band")
    f = np.linspace(lo, hi, 65)
    response = .5+.5*np.cos(np.linspace(0, np.pi, len(f)))
    return firwin2(TAPS, np.r_[0, f, RATE/2], np.r_[1, response, 0], fs=RATE)

def filter_audio(audio, taps):
    # Reflect at ends to avoid invented silences. Symmetric convolution and
    # centered crop remove constant filter latency, so A/B stays aligned.
    half = len(taps)//2
    out = np.empty_like(audio, dtype=np.float32)
    for channel in range(audio.shape[1]):
        x = np.pad(audio[:, channel], half, mode="reflect")
        out[:, channel] = oaconvolve(x, taps.astype(np.float32), mode="valid")
    return out

def write_flac(path, audio):
    peak = float(np.max(np.abs(audio)))
    gain = min(1., MAX_PCM / max(1e-30, peak))
    if gain < 1: audio *= gain
    subprocess.run(["ffmpeg","-nostdin","-v","error","-n","-f","f32le",
                    "-ar",str(RATE),"-ac","2","-i","pipe:0","-c:a","flac",
                    "-sample_fmt","s32","-bits_per_raw_sample","24",str(path)],
                   input=audio.astype("<f4",copy=False).tobytes(),check=True)
    path.with_suffix(".json").write_text(json.dumps({"gain_db":20*np.log10(gain)}),encoding="utf-8")
    return gain

def resolve_track(source, manifest, prefix):
    matches = [x for x in manifest["tracks"] if x["file"].startswith(prefix)]
    if len(matches)!=1: raise ValueError(f"Expected exactly one manifest track starting {prefix!r}")
    row = matches[0]
    path = (source/row["file"]).resolve()
    if path.parent != source or not path.is_file(): raise ValueError("Invalid source track")
    return row,path

def run(source, output, reference_prefix="01", base_prefix="16"):
    source,output=source.resolve(),output.resolve()
    if output.exists(): raise FileExistsError(f"Output already exists: {output}")
    manifest=json.loads((source/"manifest.json").read_text(encoding="utf-8"))
    ref,refpath=resolve_track(source,manifest,reference_prefix)
    base,basepath=resolve_track(source,manifest,base_prefix)
    if refpath==basepath or ref["frames"]!=base["frames"]: raise ValueError("Two aligned reference tracks required")
    audio=decode(basepath)
    if len(audio)!=base["frames"]: raise ValueError("Source frame count differs from manifest")
    output.parent.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory(prefix=".cutoff-comparison-",dir=output.parent) as tmp:
        root=Path(tmp); staged=root/"collection"; staged.mkdir()
        items=[]; metrics=[]
        for index,(row,path) in enumerate(((ref,refpath),(base,basepath)),1):
            name=f"{index:02d}-{path.stem}{path.suffix}"
            dest=staged/name
            shutil.copyfile(path,dest)
            if "processingGainDb" in row:
                dest.with_suffix(".json").write_text(json.dumps({"gain_db":row["processingGainDb"]}),encoding="utf-8")
            items.append({"file":name,"label":row["label"]})
        for cutoff in CUTOFFS:
            for mode,width in WIDTHS.items():
                label=f"M Piano · {cutoff/1000:g} kHz {mode} ({(cutoff-width/2)/1000:g}–{(cutoff+width/2)/1000:g} kHz transition)"
                name=f"{len(items)+1:02d}-m-piano-lowpass-{cutoff}-{mode}.flac"
                taps=kernel(cutoff,width)
                result=filter_audio(audio,taps)
                gain=write_flac(staged/name,result)
                residual=result-audio
                rms=float(np.sqrt(np.mean(residual.astype(np.float64)**2)))
                metrics.append({"file":name,"cutoff_hz":cutoff,"transition_hz":width,"gain_db":float(20*np.log10(gain)),
                                "difference_rms_dbfs":float(20*np.log10(max(rms,1e-15)))})
                del result,residual
                items.append({"file":name,"label":label})
                print(label,flush=True)
        template=root/"template.json"
        template.write_text(json.dumps({"tracks":items,"markers":manifest.get("markers",[]),"expectedTracks":len(items)}),encoding="utf-8")
        prepare(staged,template)
        (staged/"filter-metrics.json").write_text(json.dumps(metrics,indent=2),encoding="utf-8")
        staged.rename(output)
    print(f"Ready: {output}",flush=True)

if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("source",type=Path,help="Prepared local collection containing original and M Piano")
    p.add_argument("output",type=Path,help="New output collection (must not exist)")
    p.add_argument("--reference-prefix",default="01")
    p.add_argument("--base-prefix",default="16")
    a=p.parse_args();run(a.source,a.output,a.reference_prefix,a.base_prefix)
