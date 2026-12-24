"""Run the local UI with a compatible loopback-only routing server."""
import json
import os
from pathlib import Path
import socket
import subprocess
import sys
import time
import webbrowser
from threading import Thread
from urllib.request import ProxyHandler, build_opener

ROOT = Path(__file__).resolve().parents[1]
FRONTEND = ROOT / "frontend"
BACKEND = ROOT / "backend"
VITE = FRONTEND / "node_modules" / "vite" / "bin" / "vite.js"
PYTHON = BACKEND / ".venv" / ("Scripts/python.exe" if os.name == "nt" else "bin/python")
LOCAL = build_opener(ProxyHandler({}))


def compatible(origin="http://127.0.0.1:8000"):
    try:
        with LOCAL.open(origin + "/api/health", timeout=2) as response:
            data = json.load(response)
        return data.get("project") == "LifeLink" and data.get("local_api_version") == 2
    except (OSError, ValueError, TypeError, AttributeError):
        return False


def serve_api(sock):
    import uvicorn
    sys.path.insert(0, str(BACKEND))
    config = uvicorn.Config("main:app", host="127.0.0.1", port=sock.getsockname()[1])
    api = uvicorn.Server(config)
    thread = Thread(target=api.run, kwargs={"sockets": [sock]}, daemon=True)
    thread.start()
    deadline = time.monotonic() + 45
    while not api.started:
        if not thread.is_alive() or time.monotonic() >= deadline:
            sys.exit("LifeLink API failed to start. Check the error above and run setup.bat.")
        time.sleep(.1)
    return api, thread


def main():
    if PYTHON.is_file() and Path(sys.prefix).resolve() != (BACKEND / ".venv").resolve():
        return subprocess.call([str(PYTHON), str(Path(__file__).resolve()), *sys.argv[1:]])
    if not VITE.is_file():
        sys.exit("Install dependencies with setup.bat or npm ci --prefix frontend first.")
    args = sys.argv[1:]
    if "--open" in args and "--preview" not in args and compatible("http://localhost:5173"):
        webbrowser.open("http://localhost:5173/")
        return 0
    preview = "--preview" in args
    if preview:
        args.remove("--preview")
    node = os.environ.get("npm_node_execpath", "node")
    command = [node, str(VITE)]
    if preview:
        command.append("preview")
    command.extend(["--strictPort", "--port", "4173" if preview else "5173", *args])

    with socket.socket() as sock:
        api = None
        port = 8000
        reuse = False
        try:
            # Reserve the actual listener before starting Uvicorn. This avoids
            # handing Vite a port that another process claimed during startup.
            sock.bind(("127.0.0.1", port))
        except OSError:
            if compatible():
                reuse = True
                print("Using the existing LifeLink API on port 8000.", flush=True)
            else:
                sock.bind(("127.0.0.1", 0))
                port = sock.getsockname()[1]
                print("Port 8000 is busy. Leaving the existing service untouched.", flush=True)
        if not reuse:
            print(f"Starting LifeLink API at http://127.0.0.1:{port}", flush=True)
            api, thread = serve_api(sock)
        try:
            return subprocess.call(command, cwd=FRONTEND, env={**os.environ, "LIFELINK_API_PORT": str(port)})
        finally:
            if api:
                api.should_exit = True
                thread.join(timeout=5)


if __name__ == "__main__":
    try:
        sys.exit(main())
    except KeyboardInterrupt:
        pass
