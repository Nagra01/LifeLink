"""Offline GPS UI regression. Build frontend first. Requires Playwright and Chrome."""
from pathlib import Path
import json
import subprocess
import sys
import time
import urllib.request
from tempfile import TemporaryDirectory

ROOT = Path(__file__).resolve().parents[1]
BASE = "http://127.0.0.1:18973"


def server(db):
    sys.path.insert(0, str(ROOT / "backend"))
    import uvicorn
    from fastapi.staticfiles import StaticFiles
    from main import app, state
    from services import inventory_service, live_flow

    inventory_service.DB_PATH = Path(db)
    live_flow.configured_key = lambda: "offline-test"

    def fixture(connection, key, point):
        graph = state["graph"]
        for edge in graph.edges.values():
            if live_flow.midpoint(edge) == point:
                return live_flow.Reading(edge.attrs["geometry"], 25, 40)
        return None

    live_flow.fetch_flow = fixture
    app.mount("/", StaticFiles(directory=ROOT / "frontend/dist", html=True))
    uvicorn.run(app, host="127.0.0.1", port=18973, log_level="warning")


def run(folder):
    from playwright.sync_api import sync_playwright, expect
    for _ in range(80):
        try:
            urllib.request.urlopen(BASE + "/api/health", timeout=2).close()
            break
        except OSError:
            time.sleep(.5)
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="chrome")
        context = browser.new_context(viewport={"width": 1400, "height": 860},
                                      permissions=["geolocation"],
                                      geolocation=dict(latitude=0, longitude=0, accuracy=850))
        page = context.new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.route("**/*", lambda route: route.continue_() if route.request.url.startswith(BASE + "/") else route.abort())
        page.set_default_timeout(45000)
        expect.set_options(timeout=45000)
        def button(name):
            return page.get_by_role("button", name=name, exact=True)
        # An old backend and storage-denied browsers previously left the screen blank.
        page.add_init_script("""Object.defineProperty(window, "localStorage", {
          get() { throw new DOMException("Storage disabled", "SecurityError") }
        });""")
        page.route("**/api/inventory", lambda route: route.fulfill(
            status=200, json={"blood_bank_id": "B01", "groups": {"O+": 40}, "items": []}))
        page.goto(BASE)
        expect(page.get_by_text("outdated hospital stock", exact=False)).to_be_visible()
        page.unroute("**/api/inventory")
        button("Retry").click()
        start = button("Start Simulated Delivery")
        expect(start).to_be_enabled()
        button("Toggle theme").click()
        button("Toggle theme").click()
        print("Startup recovery and blocked storage passed", flush=True)
        expect(start).to_be_enabled()
        page.wait_for_timeout(600)
        page.screenshot(path=str(folder / "desktop.png"))
        start.click()
        button("Pause").click()
        button("Resume").click()
        button("Cancel").click()
        expect(start).to_be_enabled()
        print("Simulation playback passed", flush=True)
        button("Live GPS").click()
        expect(page.get_by_text("No Jammu road", exact=False).first).to_be_visible()
        button("Live traffic").click()
        expect(button("Live traffic")).to_have_attribute("aria-pressed", "true")
        expect(page.get_by_text("Waiting for a route", exact=False)).to_be_visible()
        context.set_geolocation(dict(latitude=32.736008, longitude=74.854985, accuracy=850))
        expect(page.get_by_text("Approximate location", exact=False).first).to_be_visible()
        expect(page.get_by_text("segments on this route", exact=False).first).to_be_visible()
        expect(page.get_by_text("25 km/h now", exact=True)).to_be_visible()
        expect(page.get_by_text("40 km/h free flow", exact=False).first).to_be_visible()
        expect(button("Start with approximate GPS")).to_be_enabled()
        expect(button("Live traffic")).to_be_enabled()
        expect(page.locator(".ll-marker-vehicle")).to_have_count(1)
        page.screenshot(path=str(folder / "approximate.png"))
        button("Start with approximate GPS").click()
        expect(page.get_by_text("turn guidance paused", exact=False)).to_be_visible()
        expect(button("Confirm arrival")).to_be_disabled()
        expect(button("Pause")).to_have_count(0)
        expect(button("Live traffic")).to_have_attribute("aria-pressed", "true")
        context.set_geolocation(dict(latitude=32.73599, longitude=74.85512, accuracy=7))
        expect(page.get_by_text("74.85512", exact=False).first).to_be_visible()
        expect(page.get_by_text("turn guidance paused", exact=False)).to_have_count(0)
        expect(page.locator(".ll-marker-vehicle")).to_have_count(1)
        page.screenshot(path=str(folder / "active.png"))
        target = next(h for h in json.loads((ROOT / "data/hospitals.json").read_text(encoding="utf-8"))["hospitals"] if h["id"] == "H12")
        context.set_geolocation(dict(latitude=target["snap_lat"], longitude=target["snap_lon"], accuracy=6))
        expect(button("Confirm arrival")).to_be_enabled()
        button("Confirm arrival").click()
        expect(start).to_be_enabled()
        print("GPS motion and traffic passed", flush=True)
        page.set_viewport_size({"width": 390, "height": 844})
        page.wait_for_timeout(800)
        page.get_by_role("button", name="Toggle theme").click()
        page.get_by_text("Delivery completed", exact=True).first.wait_for(state="hidden")
        page.screenshot(path=str(folder / "mobile.png"))
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
        context.set_geolocation(dict(latitude=0, longitude=0, accuracy=5))
        button("Live GPS").click()
        expect(page.get_by_text("No Jammu road", exact=False).first).to_be_visible()
        expect(button("Start GPS delivery")).to_be_disabled()
        page.get_by_role("group", name="Location source").get_by_text("Simulated").click()
        expect(start).to_be_enabled()
        context.clear_permissions()
        context.grant_permissions([], origin=BASE)
        page.reload()
        expect(start).to_be_enabled()
        print("Permission for denial test", page.evaluate("async () => (await navigator.permissions.query({name:'geolocation'})).state"), flush=True)
        button("Live GPS").click()
        expect(page.get_by_text("Location denied", exact=False).first).to_be_visible(timeout=8000)
        expect(button("Start GPS delivery")).to_be_disabled()
        page.get_by_role("group", name="Location source").get_by_text("Simulated").click()
        expect(start).to_be_enabled()
        page.route("**/api/traffic/live", lambda route: route.fulfill(status=503, json={"detail": "Traffic unavailable."}))
        button("Live traffic").click()
        expect(page.get_by_text("Using simulated traffic", exact=False)).to_be_visible()
        expect(button("Live traffic")).to_have_attribute("aria-pressed", "true")
        expect(page.get_by_text("retry automatically", exact=False)).to_be_visible()
        page.get_by_role("group", name="Traffic source").get_by_text("Simulated").click()
        expect(button("Live traffic")).to_have_attribute("aria-pressed", "false")
        expect(start).to_be_enabled()
        assert not errors, errors
        browser.close()
        print("Mobile and out-of-area fallback passed")


if __name__ == "__main__":
    if len(sys.argv) > 1 and sys.argv[1] == "serve":
        server(sys.argv[2])
    else:
        with TemporaryDirectory() as tmp:
            folder = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(tmp)
            folder.mkdir(exist_ok=True)
            backend = subprocess.Popen([str(ROOT / "backend/.venv/Scripts/python.exe"), __file__,
                                        "serve", str(Path(tmp) / "stock.db")])
            try:
                run(folder)
            finally:
                backend.terminate()
                backend.wait()
