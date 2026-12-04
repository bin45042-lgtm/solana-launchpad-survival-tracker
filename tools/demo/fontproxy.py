"""Serve Google Fonts and token logos to headless Chromium through Python's HTTP stack
(useful in sandboxes where the browser cannot reach fonts.googleapis.com or
assets.geckoterminal.com directly)."""
import urllib.request

_cache = {}
UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36"


def _handler(route):
    url = route.request.url
    try:
        if url not in _cache:
            r = urllib.request.urlopen(urllib.request.Request(url, headers={"user-agent": UA}), timeout=30)
            _cache[url] = (r.read(), r.headers.get("content-type", "application/octet-stream"))
        body, ct = _cache[url]
        route.fulfill(status=200, body=body, headers={"content-type": ct, "access-control-allow-origin": "*"})
    except Exception:
        route.continue_()


def install(page):
    page.route("https://fonts.googleapis.com/**", _handler)
    page.route("https://fonts.gstatic.com/**", _handler)
    page.route("https://assets.geckoterminal.com/**", _handler)
    page.route("https://coin-images.coingecko.com/**", _handler)
