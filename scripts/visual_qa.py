"""Autonomous Playwright visual QA script for LifeLink.

Starts FastAPI + Vite in-process, verifies zero JS/API errors, exercises core
interactive controls across Desktop (1440x900) and Mobile (390x844), and saves
screenshots to a local, git-ignored folder for visual inspection.
"""
import os
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
SHOT_DIR = ROOT / "artifacts" / "visual-qa"
SHOT_DIR.mkdir(parents=True, exist_ok=True)


def wait_http(url: str, timeout_s: float = 30.0) -> None:
    t0 = time.time()
    while time.time() - t0 < timeout_s:
        try:
            with urllib.request.urlopen(url, timeout=2) as r:
                if r.status == 200:
                    return
        except Exception:
            time.sleep(0.5)
    raise RuntimeError(f"Timed out waiting for {url}")


def main() -> None:
    backend = subprocess.Popen(
        [sys.executable, "-m", "uvicorn", "main:app", "--host", "127.0.0.1", "--port", "8000"],
        cwd=str(ROOT / "backend"),
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    frontend = subprocess.Popen(
        "npm run dev -- --host 127.0.0.1 --port 5173",
        cwd=str(ROOT / "frontend"),
        shell=True,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )

    console_errors = []
    page_errors = []
    api_failures = []

    try:
        print("Waiting for FastAPI backend (port 8000)...")
        wait_http("http://127.0.0.1:8000/api/health", 35)
        print("Waiting for Vite frontend (port 5173)...")
        wait_http("http://127.0.0.1:5173", 30)

        with sync_playwright() as p:
            browser = None
            for ch in ("chrome", "msedge", None):
                try:
                    browser = p.chromium.launch(channel=ch) if ch else p.chromium.launch()
                    print(f"Launched browser (channel={ch or 'bundled'})")
                    break
                except Exception as e:
                    print(f"Browser channel={ch} unavailable: {e}")
            if browser is None:
                raise RuntimeError("No Chromium/Chrome/Edge browser available for Playwright.")

            # --- DESKTOP 1440x900 ---
            ctx = browser.new_context(viewport={"width": 1440, "height": 900}, device_scale_factor=1)
            page = ctx.new_page()
            page.on(
                "console",
                lambda msg: console_errors.append(msg.text)
                if msg.type == "error" and "tile" not in msg.text.lower()
                else None,
            )
            page.on("pageerror", lambda err: page_errors.append(str(err)))
            page.on(
                "response",
                lambda res: api_failures.append(f"{res.status} {res.url}")
                if "/api/" in res.url and res.status >= 400
                else None,
            )

            page.goto("http://127.0.0.1:5173", wait_until="networkidle", timeout=45000)
            page.wait_for_timeout(2500)
            page.screenshot(path=str(SHOT_DIR / "qa_desktop_dispatch.png"))
            print("Saved qa_desktop_dispatch.png")

            # Test Satellite Hybrid toggle
            page.get_by_role("button", name="hybrid", exact=True).click()
            page.wait_for_timeout(1800)
            page.screenshot(path=str(SHOT_DIR / "qa_desktop_hybrid.png"))
            print("Saved qa_desktop_hybrid.png")

            # Switch back to standard, test Compare button & Start Delivery animation
            page.get_by_role("button", name="standard", exact=True).click()
            page.get_by_role("button", name="Compare").click()
            page.wait_for_timeout(1200)
            page.get_by_role("button", name="Start Simulated Delivery").click()
            page.wait_for_timeout(1800)
            page.screenshot(path=str(SHOT_DIR / "qa_desktop_active_delivery.png"))
            print("Saved qa_desktop_active_delivery.png")
            # Cancel delivery to keep clean inventory
            page.get_by_role("button", name="Cancel").click()
            page.wait_for_timeout(500)

            # Dark Mode Dispatch
            page.get_by_label("Toggle theme").click()
            page.wait_for_timeout(600)
            page.screenshot(path=str(SHOT_DIR / "qa_desktop_dark.png"))
            print("Saved qa_desktop_dark.png")
            page.get_by_label("Toggle theme").click()
            page.wait_for_timeout(300)

            # Algorithm Lab (step forward ~10 steps to show active relaxation)
            page.get_by_role("button", name="Algorithm Lab").click()
            page.wait_for_timeout(1200)
            for _ in range(10):
                page.get_by_title("Next Step (Right Arrow)").click()
            page.wait_for_timeout(400)
            page.screenshot(path=str(SHOT_DIR / "qa_desktop_algorithm.png"))
            print("Saved qa_desktop_algorithm.png")

            # Analytics Dashboard
            page.get_by_role("button", name="Analytics").click()
            page.wait_for_selector("text=Distance-Based Dijkstra", timeout=45000)
            page.wait_for_timeout(1200)
            page.screenshot(path=str(SHOT_DIR / "qa_desktop_analytics.png"))
            print("Saved qa_desktop_analytics.png")

            # Route Resilience
            page.get_by_role("button", name="Route Resilience").click()
            page.wait_for_selector("text=Primary ETA", timeout=45000)
            page.wait_for_timeout(1200)
            page.screenshot(path=str(SHOT_DIR / "qa_desktop_resilience.png"))
            print("Saved qa_desktop_resilience.png")

            # Inventory & History & About smoke check
            page.get_by_role("button", name="Blood Inventory").click()
            page.wait_for_timeout(500)
            page.get_by_role("button", name="Delivery History").click()
            page.wait_for_timeout(500)
            page.get_by_role("button", name="About Project").click()
            page.wait_for_timeout(500)

            ctx.close()

            # --- MOBILE 390x844 ---
            mctx = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=1)
            mpage = mctx.new_page()
            mpage.goto("http://127.0.0.1:5173", wait_until="networkidle", timeout=45000)
            mpage.wait_for_selector("text=Destination Hospital (15 verified)", timeout=30000)
            mpage.wait_for_timeout(1500)
            mpage.screenshot(path=str(SHOT_DIR / "qa_mobile_dispatch.png"))
            print("Saved qa_mobile_dispatch.png")
            mctx.close()

            browser.close()

        print("\n=== QA REPORT ===")
        print(f"Console Errors : {len(console_errors)}")
        for e in console_errors:
            print("  CONSOLE ERR:", e)
        print(f"Page Errors    : {len(page_errors)}")
        for e in page_errors:
            print("  PAGE ERR:", e)
        print(f"API Failures   : {len(api_failures)}")
        for e in api_failures:
            print("  API FAIL:", e)

        if page_errors or api_failures:
            sys.exit(1)
    finally:
        backend.terminate()
        frontend.terminate()
        try:
            subprocess.run(["taskkill", "/F", "/T", "/PID", str(frontend.pid)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        except Exception:
            pass


if __name__ == "__main__":
    main()
