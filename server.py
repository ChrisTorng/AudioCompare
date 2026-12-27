#!/usr/bin/env python3
"""Loopback-only static server and optional local FFmpeg decoder."""
import argparse
import http.server
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import json
from threading import BoundedSemaphore
import webbrowser
from urllib.parse import unquote, urlsplit, parse_qs

ROOT = Path(__file__).resolve().parent
LIMIT = 2 * 1024**3
MAX_AUDIO = 30 * 60
PUBLIC = {"index.html", "style.css", "app.js", "engine.js", "visuals.js", "difference.js", "stream-engine.js", "collection.js"}
PCM_RATE = 48000
CHUNK_LIMIT = 20 * PCM_RATE
DECODE_GATE = BoundedSemaphore(4)
COLLECTION = ROOT / "local-media" / "full-comparison"
class Handler(http.server.SimpleHTTPRequestHandler):
    protocol_version = "HTTP/1.0"
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)
    def translate_path(self, path):
        return str(ROOT / unquote(urlsplit(path).path).lstrip("/"))
    def allowed(self):
        p = unquote(urlsplit(self.path).path).lstrip("/") or "index.html"
        target = (ROOT / p).resolve()
        if p in PUBLIC:
            return target.is_file() and target.parent == ROOT
        demo = (ROOT / "demo").resolve()
        return p.startswith("demo/") and target.is_relative_to(demo) and target.is_file() and target.suffix.lower() in {".json", ".flac", ".wav"}
    def do_GET(self):
        if urlsplit(self.path).path.startswith("/api/collection/"):
            return self.serve_collection()
        if not self.allowed():
            return self.send_error(404)
        if urlsplit(self.path).path == "/":
            self.path = "/index.html"
        super().do_GET()
    def serve_collection(self):
        # Explicit folder only, manifest allowlist, no arbitrary paths or URLs.
        if self.headers.get("X-AudioCompare") != "1":
            return self.send_error(403, "Local app only")
        parsed = urlsplit(self.path)
        try:
            folder = COLLECTION.resolve()
            manifest_path = folder / "manifest.json"
            manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
            tracks = manifest["tracks"]
            if not isinstance(tracks, list) or not tracks:
                raise ValueError("Empty collection")
            if parsed.path == "/api/collection/manifest":
                return self.send_bytes(json.dumps(manifest).encode("utf-8"), "application/json")
            q = parse_qs(parsed.query)
            if "file" in q:
                track = next((x for x in tracks if x.get("file") == q["file"][0]), None)
                if track is None:
                    return self.send_error(404, "Unknown collection file")
            else:
                index = int(q["track"][0])
                if index < 0 or index >= len(tracks):
                    return self.send_error(400, "Invalid track")
                track = tracks[index]
            def local(name, extensions):
                if not isinstance(name, str) or Path(name).name != name or Path(name).suffix.lower() not in extensions:
                    raise ValueError("Invalid file")
                f = (folder / name).resolve()
                if not f.is_relative_to(folder) or not f.is_file():
                    raise FileNotFoundError(name)
                return f
            if parsed.path == "/api/collection/spectrum":
                path = local(track["spectrum"], {".bin"})
                if path.stat().st_size != 560 * 112 * 4:
                    raise ValueError("Invalid overview spectrum")
                return self.send_bytes(path.read_bytes(), "application/octet-stream")
            if parsed.path != "/api/collection/chunk":
                return self.send_error(404)
            source = local(track["file"], {".wav", ".flac"})
            start, frames = int(q["start"][0]), int(q["frames"][0])
            length = int(track["frames"])
            if start < 0 or not 0 < frames <= CHUNK_LIMIT or start + frames > length:
                return self.send_error(400, "Invalid sample range")
            ffmpeg = shutil.which("ffmpeg")
            if not ffmpeg:
                return self.send_error(503, "FFmpeg required")
            with DECODE_GATE:
                result = subprocess.run([ffmpeg, "-nostdin", "-hide_banner", "-v", "error",
                    "-protocol_whitelist", "file,pipe", "-ss", f"{start/PCM_RATE:.12f}",
                    "-i", str(source), "-map", "0:a:0", "-vn", "-ac", "2", "-ar", str(PCM_RATE),
                    "-af", f"atrim=end_sample={frames}", "-c:a", "pcm_f32le", "-f", "f32le", "pipe:1"],
                    capture_output=True, timeout=60)
            if result.returncode or len(result.stdout) != frames*8:
                return self.send_error(422, "Audio range decode failed")
            return self.send_bytes(result.stdout, "application/octet-stream")
        except (FileNotFoundError, KeyError):
            return self.send_error(404, "Collection not prepared")
        except (ValueError, OSError, subprocess.TimeoutExpired):
            return self.send_error(400, "Invalid collection request")
    def send_bytes(self, data, mime):
        self.send_response(200)
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        try:
            self.wfile.write(data)
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
            pass
    def do_HEAD(self):
        if not self.allowed():
            return self.send_error(404)
        if urlsplit(self.path).path == "/":
            self.path = "/index.html"
        super().do_HEAD()
    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        super().end_headers()
    def do_POST(self):
        self.close_connection = True
        port = self.server.server_port
        if (self.path != "/api/decode" or self.headers.get("X-AudioCompare") != "1"
                or self.headers.get("Origin") not in {f"http://127.0.0.1:{port}", f"http://localhost:{port}"}):
            return self.send_error(403, "Local app only")
        ffmpeg, ffprobe = shutil.which("ffmpeg"), shutil.which("ffprobe")
        if not ffmpeg or not ffprobe:
            return self.send_error(503, "Install FFmpeg and FFprobe for video or unsupported audio")
        try:
            size = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            return self.send_error(400)
        if not 0 < size <= LIMIT:
            return self.send_error(413, "File limit: 2 GiB")
        try:
            with tempfile.TemporaryDirectory(prefix="audiocompare-") as folder:
                src, out = Path(folder) / "input", Path(folder) / "audio.wav"
                with src.open("wb") as f:
                    remaining = size
                    while remaining:
                        chunk = self.rfile.read(min(1024*1024, remaining))
                        if not chunk:
                            return self.send_error(400, "Incomplete file")
                        f.write(chunk)
                        remaining -= len(chunk)
                # Never use file-supplied options or URL protocols. Only local input and pipes.
                probe = subprocess.run([ffprobe, "-v", "error", "-protocol_whitelist", "file,pipe",
                    "-show_entries", "format=duration", "-of", "default=nw=1:nk=1", str(src)],
                    capture_output=True, text=True, timeout=30)
                try:
                    duration = float(probe.stdout.strip())
                except ValueError:
                    duration = None
                if duration is not None and duration > MAX_AUDIO:
                    return self.send_error(413, "Audio limit: 30 minutes per track")
                result = subprocess.run([ffmpeg, "-nostdin", "-hide_banner", "-v", "error",
                    "-protocol_whitelist", "file,pipe", "-i", str(src), "-map", "0:a:0",
                    "-vn", "-ac", "2", "-ar", "48000", "-c:a", "pcm_s16le", "-t", str(MAX_AUDIO+1), str(out)],
                    capture_output=True, timeout=600)
                if result.returncode or not out.is_file():
                    return self.send_error(422, "No decodable audio stream")
                if out.stat().st_size > MAX_AUDIO*48000*4+4096:
                    return self.send_error(413, "Audio limit: 30 minutes per track")
                self.send_response(200)
                self.send_header("Content-Type", "audio/wav")
                self.send_header("Content-Length", str(out.stat().st_size))
                self.end_headers()
                with out.open("rb") as f:
                    shutil.copyfileobj(f, self.wfile)
        except (BrokenPipeError, ConnectionResetError):
            pass
        except (subprocess.TimeoutExpired, OSError):
            self.send_error(500, "Local decode failed or timed out")
def main():
    global COLLECTION
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=8767)
    parser.add_argument("--collection", type=Path, default=COLLECTION, help="Prepared local full-recording folder")
    parser.add_argument("--open", action="store_true", help="Open the default browser")
    args = parser.parse_args()
    COLLECTION = args.collection.resolve()
    with http.server.ThreadingHTTPServer(("127.0.0.1", args.port), Handler) as server:
        print(f"AudioCompare: http://127.0.0.1:{server.server_port}/", flush=True)
        if args.open:
            webbrowser.open(f"http://127.0.0.1:{server.server_port}/")
        server.serve_forever()
if __name__ == "__main__":
    main()
