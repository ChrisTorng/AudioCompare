#!/usr/bin/env python3
"""Prepare a local collection of aligned 48k stereo FLAC/WAVs, without changing audio."""
import argparse
import json
import subprocess
from pathlib import Path
import numpy as np

RATE=48000;N=2048;W=560;H=112;BINS=1800
WIN=.5-.5*np.cos(2*np.pi*np.arange(N)/(N-1))
mel=2595*np.log10(1+20000/700)
edges=np.rint(700*(10**(np.linspace(0,mel,H+1)/2595)-1)*N/RATE).astype(int)
ranges=[(max(0,min(N//2-1,a)),max(1,min(N//2,max(a+1,b)))) for a,b in zip(edges,edges[1:])]

def decode(file):
    p=subprocess.run(["ffprobe","-v","error","-select_streams","a:0","-show_entries","stream=sample_rate,channels","-of","json",str(file)],capture_output=True,check=True)
    s=json.loads(p.stdout)["streams"][0]
    if int(s["sample_rate"])!=RATE or s["channels"]!=2:
        raise ValueError(f"{file.name}: convert to 48 kHz stereo FLAC/WAV first")
    raw=subprocess.check_output(["ffmpeg","-nostdin","-v","error","-protocol_whitelist","file,pipe","-i",str(file),"-map","0:a:0","-f","f32le","-c:a","pcm_f32le","pipe:1"])
    audio=np.frombuffer(raw,dtype="<f4").reshape(-1,2)
    if not len(audio):raise ValueError(f"{file.name}: no samples")
    return audio

def metadata(audio):
    length=len(audio)
    bounds=np.linspace(0,length,BINS+1).astype(np.int64)
    peaks=[float(np.max(np.abs(audio[a:max(a+1,b)]))) if a<length else 0 for a,b in zip(bounds,bounds[1:])]
    centers=np.rint((np.arange(W)+.5)*length/W).astype(np.int64)
    idx=centers[:,None]+np.arange(N)[None,:]-N//2
    good=(idx>=0)&(idx<length);safe=np.clip(idx,0,length-1)
    samples=audio[safe].mean(axis=2)*good*WIN
    fft=np.fft.rfft(samples,axis=1)
    power=np.abs(fft)**2*(4/N)**2
    spec=np.empty((H,W),dtype="<f4")
    for i,(a,b) in enumerate(ranges):
        spec[H-1-i,:]=np.maximum(-120,10*np.log10(np.max(power[:,a:b],axis=1)+1e-12))
    return [round(x,6) for x in peaks],spec

def prepare(folder,template=None):
    folder=folder.resolve()
    if template:
        t=json.loads(template.read_text(encoding="utf-8"))
        items=t["tracks"]
        expected=t.get("expectedTracks",len(items))
        markers=[dict(label=m.get("fullLabel",m["label"]),time=m.get("sourceStart",m["time"]),end=m.get("sourceEnd",m["end"])) for m in t.get("markers",[])]
    else:
        items=[dict(file=x.name,label=x.stem) for x in sorted(folder.iterdir()) if x.suffix.lower() in {".wav",".flac"}]
        markers=[]
        expected=len(items)
    if not items:raise ValueError("No audio tracks")
    old={}
    manifest=folder/"manifest.json"
    if manifest.exists():
        try:old={x["file"]:x for x in json.loads(manifest.read_text(encoding="utf-8"))["tracks"]}
        except (ValueError,KeyError):pass
    tracks=[]
    for item in items:
        f=(folder/item["file"]).resolve()
        if not f.is_relative_to(folder) or f.parent!=folder or not f.is_file():raise FileNotFoundError(f)
        st=f.stat();prev=old.get(f.name,{})
        sig=[st.st_size,st.st_mtime_ns]
        sidecar=f.name+".spectrum.bin"
        if prev.get("fingerprint")==sig and (folder/sidecar).is_file() and prev.get("peaks"):
            track=prev.copy();track["label"]=item.get("label",f.stem);print("Cached",f.name,flush=True)
        else:
            audio=decode(f);peaks,spec=metadata(audio);frames=len(audio)
            (folder/sidecar).write_bytes(spec.tobytes())
            track={"file":f.name,"label":item.get("label",f.stem),"frames":frames,"peaks":peaks,"spectrum":sidecar,"fingerprint":sig}
            del audio,spec
            print(f.name,frames,flush=True)
        gain_file=f.with_suffix(".json")
        if gain_file.exists():
            try:track["processingGainDb"]=round(float(json.loads(gain_file.read_text(encoding="utf-8"))["gain_db"]),4)
            except (ValueError,KeyError):pass
        tracks.append(track)
    maxdur=max(x["frames"] for x in tracks)/RATE
    if template and len({x["frames"] for x in tracks})!=1:raise ValueError("Aligned comparison tracks must have equal duration")
    markers=[m for m in markers if 0<=m["time"]<m["end"]<=maxdur+.01]
    for m in markers:m["end"]=min(m["end"],maxdur)
    result={"title":"Full recordings","streaming":True,"expectedTracks":expected,"sampleRate":RATE,"markers":markers,"tracks":tracks}
    temp=folder/"manifest.json.tmp";temp.write_text(json.dumps(result,ensure_ascii=False,separators=(",",":"))+"\n",encoding="utf-8");temp.replace(manifest)
    print(f"Prepared {len(tracks)} tracks, {maxdur:.3f} seconds")
if __name__=="__main__":
    ap=argparse.ArgumentParser(description=__doc__);ap.add_argument("folder",type=Path);ap.add_argument("--template",type=Path);args=ap.parse_args();prepare(args.folder,args.template)
