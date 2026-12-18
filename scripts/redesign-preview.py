"""Read-only, local-only UI preview. Requires Python Playwright and installed Chromium.

Run python scripts/redesign-preview.py --serve for an interactive preview, or
without arguments to capture desktop/mobile screenshots. No production credentials
are used. Fixture rows exist solely in this test process.
"""
import argparse
import base64
import json
import os
from pathlib import Path
import shutil
import subprocess
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parents[1]
APP = "http://127.0.0.1:3210"
DB = "http://127.0.0.1:3211"
USER_ID = "00000000-0000-4000-8000-000000000001"
SHOP_ID = "00000000-0000-4000-8000-000000000002"
CATEGORIES = [
    {"id": f"00000000-0000-4000-8000-{i+10:012}", "name": name, "slug": slug,
     "parent_id": None, "sort_order": i, "icon": None}
    for i, (name, slug) in enumerate([
        ("Принтери", "printers"), ("Филамент", "filament"), ("Смола (Resin)", "resin"),
        ("Принтирани изделия", "printirati-izdeliq"), ("Аксесоари", "aksesoari"),
        ("Резервни части", "parts"), ("Услуги", "uslugi")])
]
SHOP = {"id": SHOP_ID, "slug": "test-preview", "name": "Тестова работилница",
        "owner_id": USER_ID, "city": "София", "description": "Локални данни за проверка на интерфейса.",
        "logo_url": None, "banner_url": None, "rating": 0, "review_count": 0,
        "total_sales": 0, "is_active": True, "created_at": "2026-01-01T10:00:00Z",
        "verified_at": None, "top_at": None, "stripe_connect_charges_enabled": False,
        "plan_id": "free", "plan": {"name": "Free", "max_listings": 10}}
LISTINGS = []
for i, (title, asset, category, price) in enumerate([
    ("Тестов решетъчен модел", "lattice", 3, 18),
    ("Тестов механичен детайл", "gear", 5, 24),
    ("Тестова ролка филамент", "filament", 1, 21),
    ("Тестов CAD модел", "layers", 3, 16),
    ("Тестов настолен принтер", "printer", 0, 199),
    ("Тестова смола", "resin", 2, 28),
]):
    LISTINGS.append({"id": f"00000000-0000-4000-8000-{i+100:012}", "shop_id": SHOP_ID,
        "category_id": CATEGORIES[category]["id"], "title": title,
        "description": "Примерен запис за локална визуална проверка.",
        "price": price, "currency": "EUR", "quantity": 5, "condition": "new",
        "material": "pla", "images": [f"/marketplace/{asset}.webp"], "tags": [],
        "city": "София", "is_active": True, "is_featured": False, "is_request_order": False,
        "promo_rank": 0, "view_count": 0, "created_at": "2026-01-01T10:00:00Z",
        "updated_at": "2026-01-01T10:00:00Z", "shop": SHOP,
        "category": CATEGORIES[category], "moderation_status": "active"})
LISTINGS[0]["images"].append("/marketplace/layers.webp")
USER = {"id": USER_ID, "aud": "authenticated", "role": "authenticated",
        "email": "preview@example.test", "app_metadata": {}, "user_metadata": {},
        "created_at": "2026-01-01T10:00:00Z"}
PROFILE = {"id": USER_ID, "full_name": "Тестов профил", "role": "super_admin", "is_deactivated": False}

def session_cookie():
    def enc(value):
        return base64.urlsafe_b64encode(json.dumps(value, separators=(",", ":")).encode()).decode().rstrip("=")
    token = enc({"alg": "HS256", "typ": "JWT"}) + "." + enc({
        "sub": USER_ID, "aud": "authenticated", "role": "authenticated", "exp": int(time.time()) + 86400
    }) + ".localtest"
    return "base64-" + enc({"access_token": token, "refresh_token": "local-test",
                             "token_type": "bearer", "expires_in": 86400,
                             "expires_at": int(time.time()) + 86400, "user": USER})

class Fixture(BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass
    def reply(self, value, status=200, count=None):
        data = json.dumps(value, ensure_ascii=False).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Headers", "*")
        self.send_header("Access-Control-Allow-Methods", "GET,HEAD,POST,OPTIONS")
        if count is not None:
            self.send_header("Content-Range", f"0-{max(0, count-1)}/{count}" if count else "*/0")
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(data)
    def do_OPTIONS(self):
        self.reply({})
    def do_HEAD(self):
        self.do_GET()
    def do_POST(self):
        path = urlparse(self.path).path
        if path == "/rest/v1/rpc/read_own_profile_settings":
            return self.reply({"role": "super_admin"})
        if path in ("/rest/v1/rpc/marketing_campaign_audience", "/rest/v1/rpc/marketing_campaign_history"):
            return self.reply([])
        if path == "/rest/v1/rpc/growth_my_referral":
            return self.reply({"code": None, "registrations": 0})
        if path in ("/rest/v1/rpc/growth_new_listings", "/rest/v1/rpc/growth_recommendations"):
            return self.reply([])
        if path == "/rest/v1/rpc/plan_transition_preview":
            return self.reply(None)
        self.reply({"error": "Read-only preview"}, 403)
    def do_GET(self):
        parsed = urlparse(self.path)
        if parsed.path in ("/preview-login", "/preview-logout"):
            self.send_response(303)
            self.send_header("Location", APP + ("/dashboard" if parsed.path == "/preview-login" else "/"))
            value = session_cookie() if parsed.path == "/preview-login" else ""
            age = "86400" if value else "0"
            self.send_header("Set-Cookie", f"sb-127-auth-token={value}; Path=/; Max-Age={age}; SameSite=Lax")
            self.end_headers()
            return
        if parsed.path == "/auth/v1/user":
            return self.reply(USER)
        if parsed.path == "/auth/v1/admin/users":
            return self.reply({"users": [USER], "aud": "authenticated"})
        if not parsed.path.startswith("/rest/v1/"):
            return self.reply({})
        table = parsed.path.rsplit("/", 1)[-1]
        rows = list({
            "categories": CATEGORIES, "listings": LISTINGS, "shops": [SHOP],
            "shops_public": [SHOP], "my_shop": [SHOP], "profiles": [PROFILE],
        }.get(table, []))
        query = parse_qs(parsed.query)
        for key, values in query.items():
            value = values[0]
            if key in ("select", "order", "limit", "offset", "on_conflict"):
                continue
            if value.startswith("eq."):
                expected = value[3:]
                if key == "shop.is_active":
                    continue
                rows = [r for r in rows if str(r.get(key, "")).lower() == expected.lower()]
            elif value.startswith("neq."):
                rows = [r for r in rows if str(r.get(key, "")) != value[4:]]
            elif value == "is.null":
                rows = [r for r in rows if r.get(key) is None]
            elif value.startswith("in.("):
                allowed = value[4:-1].split(",")
                rows = [r for r in rows if str(r.get(key, "")) in allowed]
            elif value.startswith("ilike."):
                needle = value[6:].strip("%").lower()
                rows = [r for r in rows if needle in str(r.get(key, "")).lower()]
        count = len(rows)
        offset = int(query.get("offset", ["0"])[0])
        limit = int(query.get("limit", [str(count or 1)])[0])
        rows = rows[offset:offset+limit]
        if "application/vnd.pgrst.object+json" in self.headers.get("Accept", ""):
            if len(rows) == 1:
                return self.reply(rows[0], count=count)
            return self.reply({"code": "PGRST116", "message": "No single row"}, 406, count)
        return self.reply(rows, count=count)

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--serve", action="store_true")
    parser.add_argument("--build", action="store_true")
    parser.add_argument("--interactions-only", action="store_true")
    args = parser.parse_args()
    server = ThreadingHTTPServer(("127.0.0.1", 3211), Fixture)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    env = {k: os.environ[k] for k in ("PATH", "SystemRoot", "USERPROFILE", "TEMP", "TMP", "APPDATA", "LOCALAPPDATA") if k in os.environ}
    env.update({"NEXT_PUBLIC_SUPABASE_URL": DB, "NEXT_PUBLIC_SUPABASE_ANON_KEY": "local-test-key",
                "SUPABASE_SERVICE_ROLE_KEY": "local-test-key", "NEXT_PUBLIC_APP_URL": APP,
                "STRIPE_MODE": "sandbox", "NEXT_TELEMETRY_DISABLED": "1"})
    if not args.build:
        # Exercise the optional screens using local fixtures only.
        env.update({"PRINTINGBG_MANUFACTURING": "on", "PRINTINGBG_ADS": "on"})
    node = shutil.which("node")
    if args.build:
        try:
            subprocess.run([node, "node_modules/next/dist/bin/next", "build"], cwd=ROOT, env=env, check=True)
        finally:
            server.shutdown()
        return
    log = (ROOT / ".next" / "redesign-preview.log")
    log.parent.mkdir(exist_ok=True)
    with log.open("w", encoding="utf-8") as output:
        proc = subprocess.Popen([node, "node_modules/next/dist/bin/next", "dev", "--hostname", "127.0.0.1", "--port", "3210"],
                                cwd=ROOT, env=env, stdout=output, stderr=subprocess.STDOUT)
        try:
            for _ in range(120):
                if proc.poll() is not None:
                    raise RuntimeError(f"Next exited. See {log}")
                try:
                    with urlopen(APP, timeout=15):
                        break
                except Exception:
                    time.sleep(1)
            else:
                raise RuntimeError(f"Preview did not start. See {log}")
            print(f"Local fixture preview: {APP}", flush=True)
            if args.serve:
                print(f"Local fixture session: {DB}/preview-login", flush=True)
                print("Read-only fixture data. Ctrl+C to stop.", flush=True)
                while proc.poll() is None:
                    time.sleep(1)
                return
            from playwright.sync_api import sync_playwright
            out = ROOT / "docs" / "redesign-preview"
            out.mkdir(parents=True, exist_ok=True)
            public = [("/", "home"), ("/listings", "catalog"), ("/category/filament", "category"),
                      ("/listings/00000000-0000-4000-8000-000000000100", "listing"),
                      ("/stores", "stores"), ("/stores/test-preview", "store"),
                      ("/custom", "custom"), ("/studio", "studio"), ("/login", "login"), ("/cart", "cart"), ("/requests", "requests"),
                      ("/plans", "plans"), ("/help", "help"), ("/register", "register"),
                      ("/guides", "guides"), ("/search?q=PLA", "search")]
            private = [("/account", "account"), ("/dashboard", "maker"), ("/admin", "admin"), ("/messages", "messages"),
                       ("/dashboard/listings", "maker-listings"), ("/dashboard/orders", "maker-orders"),
                       ("/dashboard/settings", "maker-settings"), ("/account/requests", "account-requests"),
                       ("/account/privacy", "account-privacy"), ("/admin/email", "admin-email"),
                       ("/admin/listings", "admin-listings"), ("/admin/orders", "admin-orders"),
                       ("/favorites", "favorites"), ("/account/growth", "account-growth"),
                       ("/account/notifications", "notifications"), ("/dashboard/listings/new", "listing-new"),
                       ("/dashboard/requests", "maker-requests"), ("/dashboard/production", "production"),
                       ("/dashboard/subscription", "subscription"), ("/dashboard/stats", "stats"),
                       ("/dashboard/invoices", "invoices"), ("/dashboard/payments", "payments"),
                       ("/dashboard/ads", "maker-ads"), ("/dashboard/complaints", "complaints"),
                       ("/admin/users", "admin-users"), ("/admin/shops", "admin-shops"),
                       ("/admin/plans", "admin-plans"), ("/admin/ads", "admin-ads"),
                       ("/admin/billing", "admin-billing"), ("/admin/operations", "admin-operations"),
                       ("/requests/new", "request-new")]
            failures = []
            with sync_playwright() as pw:
                browser = pw.chromium.launch()
                for width, height, size in [(1440, 900, "desktop"), (390, 844, "mobile")]:
                    context = browser.new_context(viewport={"width": width, "height": height}, device_scale_factor=1)
                    context.add_init_script("localStorage.setItem('3dprintingbg:analytics-consent:v1', 'denied');")
                    context.add_cookies([{"name": "printingbg_privacy_v1", "value": "00", "url": APP}])
                    context.route("**/*", lambda route: route.continue_() if
                        urlparse(route.request.url).hostname in ("127.0.0.1", "localhost") and
                        (route.request.method in ("GET", "HEAD", "OPTIONS") or urlparse(route.request.url).path in ("/rest/v1/rpc/read_own_profile_settings", "/api/admin/email-preview"))
                        else route.abort())
                    page = context.new_page()
                    for path, name in ([] if args.interactions_only else public):
                        try:
                            response = page.goto(APP + path, wait_until="domcontentloaded", timeout=90000)
                            page.add_style_tag(content="nextjs-portal { display: none !important; }")
                            page.evaluate("document.fonts.ready")
                            page.wait_for_timeout(700)
                            if response and response.status >= 400:
                                failures.append(f"{size} {path}: HTTP {response.status}")
                            overflow = page.evaluate("document.documentElement.scrollWidth > window.innerWidth + 1")
                            if overflow:
                                failures.append(f"{size} {path}: horizontal overflow")
                            page.screenshot(path=str(out / f"{size}-{name}.png"), animations="disabled")
                            print(f"Rendered {size} {path}", flush=True)
                        except Exception as exc:
                            failures.append(f"{size} {path}: {exc}")
                    context.add_cookies([{"name": "sb-127-auth-token", "value": session_cookie(), "url": APP}])
                    for path, name in ([] if args.interactions_only else private):
                        try:
                            response = page.goto(APP + path, wait_until="domcontentloaded", timeout=90000)
                            page.add_style_tag(content="nextjs-portal { display: none !important; }")
                            page.evaluate("document.fonts.ready")
                            page.wait_for_timeout(700)
                            if response and response.status >= 400 or "/login" in page.url:
                                failures.append(f"{size} {path}: auth or HTTP failure")
                            if page.evaluate("document.documentElement.scrollWidth > window.innerWidth + 1"):
                                failures.append(f"{size} {path}: horizontal overflow")
                            page.screenshot(path=str(out / f"{size}-{name}.png"), animations="disabled")
                            print(f"Rendered {size} {path}", flush=True)
                        except Exception as exc:
                            failures.append(f"{size} {path}: {exc}")
                    try:
                        page.goto(APP + "/listings/00000000-0000-4000-8000-000000000100")
                        page.get_by_role("button", name="Увеличи снимката").click()
                        dialog = page.get_by_role("dialog", name="Преглед на снимката")
                        dialog.wait_for(state="visible")
                        page.keyboard.press("ArrowRight")
                        assert dialog.get_by_text("2 / 2").is_visible()
                        page.keyboard.press("Escape")
                        dialog.wait_for(state="hidden")
                        page.goto(APP + "/listings")
                        if size == "mobile":
                            page.get_by_role("button", name="Филтри").click()
                        page.locator('form[aria-label="Филтри на каталога"]:visible select[name="category"]').select_option("filament")
                        page.get_by_role("button", name="Покажи резултатите").click()
                        page.wait_for_url("**/*category=filament*")
                        page.goto(APP + "/admin/email")
                        page.locator('.email-visual[data-loaded="true"]').wait_for(state="visible", timeout=60000)
                        page.add_style_tag(content="nextjs-portal { display: none !important; }")
                        page.get_by_role("button", name="Преглед", exact=True).first.click()
                        page.locator('iframe[title="Преглед на имейла"]').first.wait_for(state="visible", timeout=60000)
                        page.screenshot(path=str(out / f"{size}-email-preview.png"), animations="disabled")
                        cart = [{"listingId": LISTINGS[0]["id"], "title": LISTINGS[0]["title"], "price": 18,
                                 "currency": "EUR", "image": LISTINGS[0]["images"][0], "shopId": SHOP_ID,
                                 "shopName": SHOP["name"], "maxQty": 5, "qty": 1}]
                        page.goto(APP + "/cart")
                        page.evaluate("(items) => localStorage.setItem('cart-items', JSON.stringify(items))", cart)
                        page.reload()
                        page.add_style_tag(content="nextjs-portal { display: none !important; }")
                        page.get_by_text("Доставка и контакт").wait_for(state="visible")
                        page.get_by_role("button", name="Увеличи количеството").click()
                        page.get_by_role("button", name="Намали количеството").click()
                        if page.evaluate("document.documentElement.scrollWidth > window.innerWidth + 1"):
                            failures.append(f"{size} populated cart: horizontal overflow")
                        page.screenshot(path=str(out / f"{size}-checkout.png"), animations="disabled", full_page=True)
                        page.evaluate("localStorage.removeItem('cart-items')")
                        print(f"Verified {size} gallery, filters and email preview", flush=True)
                    except Exception as exc:
                        failures.append(f"{size} interaction: {exc}")
                    context.close()
                for width in (() if args.interactions_only else (360, 768, 1920)):
                    context = browser.new_context(viewport={"width": width, "height": 900})
                    context.route("**/*", lambda route: route.continue_() if
                        urlparse(route.request.url).hostname in ("127.0.0.1", "localhost") and
                        (route.request.method in ("GET", "HEAD", "OPTIONS") or
                         urlparse(route.request.url).path in ("/rest/v1/rpc/read_own_profile_settings", "/api/admin/email-preview"))
                        else route.abort())
                    context.add_cookies([{"name": "sb-127-auth-token", "value": session_cookie(), "url": APP}])
                    page = context.new_page()
                    for path in ("/", "/listings", "/dashboard", "/admin/email"):
                        try:
                            page.goto(APP + path, wait_until="domcontentloaded", timeout=90000)
                            page.wait_for_timeout(300)
                            if page.evaluate("document.documentElement.scrollWidth > window.innerWidth + 1"):
                                failures.append(f"{width} {path}: horizontal overflow")
                        except Exception as exc:
                            failures.append(f"{width} {path}: {exc}")
                    context.close()
                browser.close()
            result_file = "interaction-results.json" if args.interactions_only else "results.json"
            (out / result_file).write_text(json.dumps({"failures": failures}, indent=2), encoding="utf-8")
            print(json.dumps({"failures": failures}), flush=True)
            if failures:
                raise SystemExit(1)
        finally:
            proc.terminate()
            try:
                proc.wait(timeout=10)
            except subprocess.TimeoutExpired:
                proc.kill()
            server.shutdown()

if __name__ == "__main__":
    main()
