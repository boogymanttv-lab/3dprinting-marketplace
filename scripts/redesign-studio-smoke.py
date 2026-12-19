"""Local-only Studio UI smoke test. Start scripts/redesign-preview.py --serve first."""
import json
import subprocess
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright

APP = "http://127.0.0.1:3210"
glb = subprocess.check_output(["node", "--input-type=module", "-e",
    "import {cubeGlb} from './tests/fixtures/studio-cube.mjs'; process.stdout.write(cubeGlb())"])
generation = {"id":"g1","project":"p1","state":"succeeded","status":"SUCCEEDED","progress":100,"files":["glb"],"created":"2026-12-19"}
config = {"tiers":[{"id":"standard","label":"Standard","price":1000},{"id":"premium","label":"Premium","price":2000}],"purchases":[],"generations":[generation]}

def handle(route):
    req = route.request
    url = urlparse(req.url)
    if url.hostname != "127.0.0.1" or req.method not in ("GET", "HEAD", "OPTIONS"):
        return route.abort()
    path = url.path
    data = None
    if path == "/api/studio/generations": data = config
    elif path == "/api/studio/projects": data = {"projects":[{"id":"p1","title":"Тестов модел","ext":None,"state":"ready","description":"","mode":"text"}]}
    elif path == "/api/studio/generations/g1": data = {"generation":generation}
    elif path == "/api/studio/generations/g1/file": data = {"url":APP + "/synthetic.glb"}
    elif path == "/synthetic.glb": return route.fulfill(status=200, content_type="model/gltf-binary", body=glb)
    if data is not None: return route.fulfill(status=200, content_type="application/json", body=json.dumps(data))
    return route.continue_()

with sync_playwright() as pw:
    browser = pw.chromium.launch(args=["--enable-webgl", "--use-gl=angle", "--use-angle=swiftshader"])
    for width, height in [(1440,900),(390,844)]:
        context = browser.new_context(viewport={"width":width,"height":height})
        context.add_init_script("localStorage.setItem('3dprintingbg:analytics-consent:v1','denied');")
        context.add_cookies([{"name":"printingbg_privacy_v1","value":"00","url":APP}])
        context.route("**/*", handle)
        page = context.new_page()
        page.goto(APP + "/studio", wait_until="domcontentloaded", timeout=90000)
        page.get_by_text("Тестов модел").wait_for(timeout=30000)
        page.get_by_role("button", name="Изображение към 3D").click()
        assert page.locator('input[type="file"]').is_visible()
        page.get_by_role("button", name="Текст към 3D").click()
        page.get_by_role("radio", name="Premium").check()
        page.get_by_placeholder("Опиши формата и детайлите на модела…").fill("Тестов модел")
        assert page.get_by_role("button", name="Продължи към плащане").is_disabled()
        page.get_by_role("checkbox", name="Съгласен съм").check()
        assert page.get_by_role("button", name="Продължи към плащане").is_enabled()
        page.get_by_role("button", name="Преглед", exact=True).click()
        page.locator("canvas").wait_for(timeout=60000)
        assert page.get_by_role("button", name="Цял екран").is_enabled()
        page.get_by_role("button", name="Цял екран").click()
        page.keyboard.press("Escape")
        text = page.locator("#main").inner_text()
        assert "Meshy" not in text and "кредити" not in text.lower()
        assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth")
        print(f"PASS {width}x{height}: modes, tier, consent, viewer, no overflow")
        context.close()
    browser.close()
