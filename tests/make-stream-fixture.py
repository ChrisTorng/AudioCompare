"""Create two synthetic constant-PCM recordings and an aligned loop manifest."""
import argparse,json,struct,wave
from pathlib import Path
p=argparse.ArgumentParser();p.add_argument("folder",type=Path);args=p.parse_args()
folder=args.folder;folder.mkdir(parents=True,exist_ok=True)
for name,a,b in [("01-original.wav",1000,3000),("02-variant.wav",5000,7000)]:
    file=folder/name
    if file.exists():raise FileExistsError(file)
    with wave.open(str(file),"wb") as w:
        w.setnchannels(2);w.setsampwidth(2);w.setframerate(48000);w.writeframes(struct.pack("<hh",a,b)*48000*25)
m={"tracks":[{"file":"01-original.wav","label":"Original"},{"file":"02-variant.wav","label":"Variant"}],"markers":[{"time":0,"end":2,"label":"Opening"},{"time":12,"end":14,"label":"Middle"},{"time":23,"end":25,"label":"Ending"}]}
(folder/"template.json").write_text(json.dumps(m),encoding="utf-8")
