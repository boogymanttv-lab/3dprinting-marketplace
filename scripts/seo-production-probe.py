"""Read-only public HTML/HTTP checks. No analytics, credentials or browser emulation."""
from concurrent.futures import ThreadPoolExecutor
from html.parser import HTMLParser
from urllib.request import Request, urlopen
from urllib.error import HTTPError, URLError
from time import monotonic
import json

BASE = "https://www.3dprintingbg.com"
PATHS = [
    "/", "/stores", "/blog/10-idei-za-3d-printirani-podaratsi",
    "/blog/pla-ili-petg-koy-filament-da-izbera", "/stores/kurocosplaybg-mrri",
    "/stores/teddyshop-xy2f", "/stores/velium-lab-t3v0", "/stores/deniprint3d-742c",
    "/listings/d911e47b-9dc0-4804-9864-c6e8765fe444",
    "/category/uslugi", "/grad/varna", "/robots.txt", "/sitemap.xml",
    "/61ddc33f7e56330fc0930120c7e56cb0.txt",
]

class Head(HTMLParser):
    def __init__(self):
        super().__init__()
        self.description = ""
        self.canonical = ""
        self.robots = ""
        self.schemas = []
    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == "meta" and a.get("name", "").lower() == "description":
            self.description = a.get("content", "")
        if tag == "meta" and a.get("name", "").lower() == "robots":
            self.robots = a.get("content", "")
        if tag == "link" and a.get("rel") == "canonical":
            self.canonical = a.get("href", "")
        if tag == "script" and a.get("type") == "application/ld+json":
            self.schemas.append(True)

def check(path):
    start = monotonic()
    try:
        try:
            response = urlopen(Request(BASE + path, headers={"User-Agent": "3DPrintingBG-SEO-Check/1.0"}), timeout=25)
        except HTTPError as error:
            response = error
        with response:
            body = response.read().decode("utf-8", errors="replace")
            parser = Head()
            parser.feed(body)
            return {"path": path, "status": response.status, "final": response.url,
                    "canonical": parser.canonical, "robots": parser.robots,
                    "description_length": len(parser.description), "jsonld": len(parser.schemas),
                    "bytes": len(body.encode("utf-8")), "seconds": round(monotonic() - start, 2)}
    except (URLError, TimeoutError, OSError) as error:
        return {"path": path, "error": type(error).__name__}

if __name__ == "__main__":
    with ThreadPoolExecutor(max_workers=5) as pool:
        print(json.dumps(list(pool.map(check, PATHS)), ensure_ascii=True, indent=2))
