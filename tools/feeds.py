#!/usr/bin/env python3
"""Build a public SkinRadar snapshot. Only public price lists and catalogue IDs are read."""
from __future__ import annotations

import argparse
import gzip
import http.client
import io
import json
import re
import ssl
import subprocess
import sys
import time
import zlib
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import quote, urlsplit

import extra_markets

# These are positional in market.json v1. Append new providers and keep disabled slots.
PROVIDERS = ("market_csgo", "waxpeer", "lis_skins", "csfloat", "skinport", "skincash",
             "skinlab", "tastyrock")
USD_PROVIDERS = frozenset(("waxpeer", "lis_skins", "csfloat", "skincash", *extra_markets.URLS))
TTL = dict.fromkeys(PROVIDERS, 7200)
URLS = {
    "market_csgo": "https://market.csgo.com/api/v2/prices/RUB.json",
    "waxpeer": "https://api.waxpeer.com/v1/prices?game=csgo&minified=1",
    "lis_skins": "https://lis-skins.com/market_export_json/csgo.json",
    "csfloat": "https://csfloat.com/api/v1/listings/price-list",
    "skinport": "https://api.skinport.com/v1/items?app_id=730&currency=RUB",
    "skincash": "https://api.skincash.gg/v1/prices",
    **extra_markets.URLS,
    "rates": "https://open.er-api.com/v6/latest/RUB",
}
MIN_ITEMS = dict.fromkeys(PROVIDERS, 500)
MIN_ITEMS.update(lis_skins=3000, skinport=3000, skincash=3000, tastyrock=1)
PHASE = re.compile(r"Doppler (Phase [1-4]|Black Pearl|Emerald|Ruby|Sapphire) \(")
USER_AGENT = "SkinRadar/1.0 (+https://github.com/systemAdmin-ai/skinradar-site)"
FEED_ERRORS = (ValueError, TypeError, ArithmeticError, EOFError, OSError, zlib.error,
               http.client.HTTPException, RecursionError, subprocess.SubprocessError)
WEARS = {"Factory New": "FN", "Minimal Wear": "MW", "Field-Tested": "FT",
         "Well-Worn": "WW", "Battle-Scarred": "BS"}
FACTIONS = {"swat", "fbi", "fbi swat", "fbi hrt", "fbi sniper", "the professionals",
            "elite crew", "nswc seal", "seal frogman", "usaf tacp", "tacp cavalry",
            "sas", "nz sas", "nzsas", "ksk", "gendarmerie nationale", "phoenix",
            "sabre", "sabre footsoldier", "guerrilla warfare", "brazilian 1st battalion"}


def classify(name):
    low = name.lower()
    quality = "stattrak" if "stattrak" in low else "souvenir" if "souvenir" in low else "plain"
    wear = next((code for label, code in WEARS.items() if label.lower() in low), "")
    weapon = name.split(" | ", 1)[0]
    for prefix in ("★ ", "StatTrak™ ", "Souvenir ", "StatTrak "):
        weapon = weapon.removeprefix(prefix)
    if low.startswith("sticker"):
        category = "sticker"
    elif "graffiti" in low[:24]:
        category = "graffiti"
    elif name.startswith("★"):
        category = "gloves" if "gloves" in low or "hand wraps" in low else "knife"
    elif (low.startswith(("case", "container", "package", "capsule", "autograph capsule"))
          or low.endswith(" case") or " case (" in low):
        category = "container"
    elif any(k in low for k in ("patch |", "music kit", "pin |", "key |", "pass |", "medal", "charm |")):
        category = "other"
    elif " | " in name:
        category = "agent" if low.rsplit(" | ", 1)[1].strip() in FACTIONS else "weapon"
    else:
        category = "other"
    return weapon.strip() if category in ("weapon", "gloves", "knife") else "", wear, quality, category


def slug(name):
    return re.sub("[^a-z0-9]+", "-", name.lower()).strip("-")


def link(provider, name):
    key = quote(name, safe="")
    if provider == "waxpeer":
        return f"https://waxpeer.com/ru/{slug(name)}/item"
    if provider == "lis_skins":
        return f"https://lis-skins.com/market/csgo/?search={key}"
    if provider == "csfloat":
        return f"https://csfloat.com/search?market_hash_name={key}&sort_by=lowest_price"
    if provider == "skinport":
        phase = PHASE.search(name)
        suffix = "+" + slug(phase[1]) if phase else ""
        return "https://skinport.com/item/" + slug(PHASE.sub("Doppler (", name)) + suffix
    if provider == "skincash":
        return "https://skincash.gg/en/market/item/" + slug(name.replace("&", " and "))
    if provider in extra_markets.URLS:
        return extra_markets.link(provider, name)
    if provider == "market_csgo":
        return f"https://market.csgo.com/ru/{key}"
    raise ValueError("unrecognized market")


def iso(stamp):
    return datetime.fromtimestamp(stamp, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ") if stamp else None


def epoch(value):
    if not isinstance(value, str) or not value.endswith("Z"):
        return 0
    try:
        return int(datetime.fromisoformat(value[:-1] + "+00:00").timestamp())
    except (ValueError, OverflowError, OSError):
        return 0


def checked_timestamp(stamp, now, ttl):
    stamp = int(stamp or 0)
    if not -300 <= now - stamp <= ttl:
        raise ValueError("invalid or stale timestamp")
    return min(now, stamp)


class Limited(io.RawIOBase):
    """Bound wire and inflated bytes separately. Check wall time even on a trickling response."""
    def __init__(self, source, limit, deadline):
        self.read_chunk = getattr(source, "read1", source.read)
        self.left, self.deadline = limit, deadline

    def readable(self):
        return True

    def readinto(self, dest):
        if time.monotonic() > self.deadline:
            raise TimeoutError("feed deadline")
        data = self.read_chunk(min(len(dest), self.left + 1))
        self.left -= len(data)
        if self.left < 0:
            raise ValueError("feed too large")
        dest[:len(data)] = data
        return len(data)


def brotli_stream(wire, max_size, deadline):
    """Use the CI's Node runtime for Skinport's mandatory Brotli encoding."""
    data = wire.read()
    # Never interpolate data or remote metadata into the command. Bound the inflated
    # bytes in the decoder itself, before capturing the output in the parent.
    code = (
        "const input = require('node:fs').readFileSync(0);"
        "process.stdout.write(require('node:zlib').brotliDecompressSync(input, "
        "{maxOutputLength:Number(process.argv[1])}));"
    )
    result = subprocess.run(["node", "-e", code, str(max_size)], input=data, check=True,
                            stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                            timeout=max(0.1, deadline - time.monotonic()))
    return io.BytesIO(result.stdout)


@contextmanager
def stream(provider):
    # Fixed HTTPS hosts, no environment credentials, cookies or HTTP redirects.
    url = urlsplit(URLS[provider])
    max_size = 32 << 20
    deadline = time.monotonic() + 55
    encoding = "br" if provider == "skinport" else "gzip"
    context = ssl.create_default_context()
    if sys.platform == "darwin" and Path("/etc/ssl/cert.pem").is_file():
        context.load_verify_locations("/etc/ssl/cert.pem")
    conn = http.client.HTTPSConnection(url.hostname, timeout=30, context=context)
    try:
        conn.request("GET", url.path + ("?" + url.query if url.query else ""),
                     headers={"User-Agent": USER_AGENT, "Accept-Encoding": encoding,
                              "Accept": "application/json"})
        with conn.getresponse() as res:
            if res.status != 200:
                raise ValueError(f"HTTP {res.status}")
            enc = res.getheader("Content-Encoding", "").lower()
            if enc not in (encoding, "identity", ""):
                raise ValueError("unknown content encoding")
            if res.length is not None and res.length > max_size:
                raise ValueError("response too large")
            with io.BufferedReader(Limited(res, max_size, deadline), 65536) as wire:
                if enc == "br":
                    raw = brotli_stream(wire, max_size, deadline)
                else:
                    raw = gzip.GzipFile(fileobj=wire) if wire.peek(2)[:2] == b"\x1f\x8b" else wire
                with io.TextIOWrapper(io.BufferedReader(Limited(raw, max_size, deadline), 65536),
                                      encoding="utf-8-sig") as text:
                    yield text
                    if res.length:
                        raise ValueError("truncated HTTP response")
    finally:
        conn.close()


def load_json(path, default=None):
    if not path.exists():
        return default
    if path.stat().st_size > 64 << 20:
        raise ValueError(f"{path.name} too large")
    return json.loads(path.read_text(encoding="utf-8"))


def save_json(path, content):
    tmp = path.with_suffix(".tmp")
    with tmp.open("w", encoding="utf-8") as file:
        json.dump(content, file, ensure_ascii=False, allow_nan=False, separators=(",", ":"))
        file.write("\n")
    tmp.replace(path)


def exchange(previous, now):
    stamp = epoch(previous.get("updated_at"))
    amount = previous.get("usd_rub")
    valid = (isinstance(amount, (int, float)) and 1 < amount < 1000 and 0 <= now - stamp <= 172800)
    if valid and now - stamp < 86400:
        return amount, stamp
    try:
        with stream("rates") as source:
            data = json.load(source)
        if (not isinstance(data, dict) or data.get("base_code") != "RUB"
                or data.get("result") != "success" or not isinstance(data.get("rates"), dict)):
            raise ValueError("unexpected currency feed")
        updated = checked_timestamp(data.get("time_last_update_unix"), now, 172800)
        rate = 1 / float(data["rates"].get("USD"))
        if not 1 < rate < 1000 or (valid and updated < stamp):
            raise ValueError("invalid USD/RUB")
        return rate, updated
    except FEED_ERRORS as exc:
        print(f"USD/RUB: {type(exc).__name__}, using only unexpired cache", file=sys.stderr)
        return (amount, stamp) if valid else (None, 0)


def valid_name(name):
    return (isinstance(name, str) and 0 < len(name) <= 256 and name.isprintable()
            and name.strip() == name and "<" not in name and ">" not in name)


def minimum(prices, name, amount, multiplier):
    if not valid_name(name) or isinstance(amount, bool):
        return
    try:
        price = float(amount) * multiplier
    except (ValueError, TypeError, OverflowError):
        return
    if 0 < price <= 1_000_000_000 and (name not in prices or price < prices[name]):
        prices[name] = price


def in_stock(count):
    return type(count) is int and count > 0


def parse_lis(data, rate, now):
    """Compact inventory exposes price in USD and stock per name, no publication date."""
    if not isinstance(data, list):
        raise ValueError("unexpected LIS inventory")
    prices = {}
    for item in data:
        if isinstance(item, dict) and in_stock(item.get("count")):
            minimum(prices, item.get("name"), item.get("price"), rate)
    return now, prices


def parse_skincash(data, rate, now):
    if (not isinstance(data, dict) or data.get("currency") != "USD"
            or not isinstance(data.get("items"), list) or data.get("count") != len(data["items"])):
        raise ValueError("unexpected SkinCash inventory")
    stamp = checked_timestamp(epoch(data.get("updated_at")), now, TTL["skincash"])
    prices = {}
    for item in data["items"]:
        if not isinstance(item, dict) or not in_stock(item.get("quantity")):
            continue
        name = item.get("market_hash_name")
        if valid_name(name) and item.get("item_page") == link("skincash", name):
            minimum(prices, name, item.get("price"), rate)
    return stamp, prices


def parse_skinport(data, rate, now):
    if not isinstance(data, list):
        raise ValueError("unexpected Skinport inventory")
    stamp, prices = now, {}
    for item in data:
        if (not isinstance(item, dict) or item.get("currency") != "RUB"
                or not in_stock(item.get("quantity"))):
            continue
        name = item.get("market_hash_name")
        if not valid_name(name):
            continue
        # A phase-bearing name must never be compared to an unspecified Doppler.
        version = item.get("version")
        if version is not None:
            if not isinstance(version, str) or "Doppler (" not in name:
                continue
            name = name.replace("Doppler (", f"Doppler {version} (", 1)
            if not PHASE.search(name) or not valid_name(name):
                continue
        elif "Doppler (" in name:
            continue
        if item.get("item_page") != link("skinport", name):
            continue
        observed = item.get("updated_at")
        if type(observed) is not int or not -300 <= now - observed <= TTL["skinport"]:
            continue
        minimum(prices, name, item.get("min_price"), 1)
        if name in prices:
            stamp = min(stamp, observed)
    return stamp, prices


PARSERS = {"lis_skins": parse_lis, "skincash": parse_skincash, "skinport": parse_skinport}


def download(provider, rate):
    with stream(provider) as source:
        data = json.load(source)
    now = stamp = int(time.time())
    if provider in PARSERS:
        stamp, prices = PARSERS[provider](data, rate, now)
    elif provider in extra_markets.URLS:
        stamp, prices = extra_markets.parse(provider, data, rate, now)
    else:
        prices = {}
        if provider == "csfloat":
            items, field, price, multiplier = data, "market_hash_name", "min_price", rate / 100
        elif provider == "market_csgo":
            if not isinstance(data, dict) or data.get("currency") != "RUB" or data.get("success") is not True:
                raise ValueError("unexpected RUB feed")
            stamp = checked_timestamp(data.get("time"), now, TTL[provider])
            items, field, price, multiplier = data.get("items"), "market_hash_name", "price", 1
        elif provider == "waxpeer":
            if not isinstance(data, dict) or data.get("success") is False:
                raise ValueError("unexpected Waxpeer feed")
            items, field, price, multiplier = data.get("items"), "name", "min", rate / 1000
        else:
            raise ValueError("unknown provider")
        if not isinstance(items, list):
            raise ValueError("missing items")
        for item in items:
            if isinstance(item, dict):
                minimum(prices, item.get(field), item.get(price), multiplier)
    stamp = checked_timestamp(stamp, now, TTL[provider])
    prices = {n: round(v, 2) for n, v in prices.items()
              if valid_name(n) and 3 <= round(v, 2) <= 1_000_000_000}
    if len(prices) < MIN_ITEMS[provider]:
        raise ValueError("incomplete price list")
    return stamp, prices


def catalogue(folder):
    skins = load_json(folder / "skins.json")
    items = load_json(folder / "items.json")
    if not isinstance(skins, dict) or not isinstance(items, dict):
        raise ValueError("catalogue files are required")
    images = dict(items)
    for name, index in skins["index"].items():
        images[name] = skins["images"][index]
    return ({n: value for n, value in images.items()
             if isinstance(value, str) and re.fullmatch(r"[A-Za-z0-9_-]{20,512}", value)},
            set(skins.get("examples", [])))


def previous_quotes(market, now, disabled=()):
    stamps = {p: 0 for p in PROVIDERS}
    prices = {p: {} for p in PROVIDERS}
    if not market:
        return stamps, prices
    # Older caches only contain the first four providers. Map each price by source
    # ID instead of shifting columns, and never revive a disabled provider.
    previous = [s["provider"] for s in market["sources"]]
    if (market.get("version") != 1 or len(set(previous)) != len(previous)
            or not set(previous).issubset(PROVIDERS)):
        raise ValueError("incompatible previous snapshot")
    for s in market["sources"]:
        stamp = epoch(s["updated_at"])
        if s["provider"] not in disabled and s["status"] == "fresh" and 0 < stamp <= now:
            stamps[s["provider"]] = stamp
    for row in market["rows"]:
        if len(row) != 7 or len(row[6]) != len(previous) or not valid_name(row[0]):
            raise ValueError("invalid previous row")
        for p, price in zip(previous, row[6]):
            if (stamps[p] and now - stamps[p] <= TTL[p] and type(price) in (float, int)
                    and 3 <= price <= 1_000_000_000):
                prices[p][row[0]] = price
    return stamps, prices


def build(stamps, prices, images, examples, now, disabled=()):
    rows, ranked = [], []
    counts = dict.fromkeys(PROVIDERS, 0)
    active = [p for p in PROVIDERS if p not in disabled and 0 <= now - stamps[p] <= TTL[p] and prices[p]]
    names = set().union(*(prices[p] for p in active))
    for name in sorted(names):
        offers = sorted((prices[p][name], p) for p in active if name in prices[p])
        low, best = offers[0]
        offers = [(v, p) for v, p in offers if v <= low * 8]
        for _, p in offers:
            counts[p] += 1
        values = {p: v for v, p in offers}
        weapon, wear, quality, category = classify(name)
        rows.append([name, weapon, wear, quality, category, images.get(name),
                     [values.get(p) for p in PROVIDERS]])
        if (len(offers) < 2 or low < 500 or category != "weapon" or name not in images
                or not wear or not name.endswith(")")):
            continue
        second, other = offers[1]
        # Compare integer kopecks, matching SQL ROUND(..., 1) < 70 at the boundary.
        hi, lo = round(second * 100), round(low * 100)
        if hi <= lo or (hi - lo) * 10000 >= 6995 * hi:
            continue
        maximum = offers[-1][0]
        deal = {
            "item_name": name, "price": low, "provider": best, "url": link(best, name),
            "updated_at": iso(stamps[best]), "category": category, "weapon": weapon,
            "wear": wear, "quality": quality, "price_max": maximum,
            "spread": round((maximum - low) * 100 / maximum, 1),
            "next_price": second, "next_provider": other, "saving_rub": (hi - lo) / 100,
            "saving_pct": ((hi - lo) * 20000 + hi) // (hi * 2) / 100,
            "steam": None, "image_id": images[name],
        }
        if name in examples:
            deal["image_example"] = True
        ranked.append(((lo / hi, lo - hi, name), deal))
    sources = [{"provider": p, "updated_at": None if p in disabled else iso(stamps[p]), "ttl_seconds": TTL[p],
                "items": counts[p], "status": "disabled" if p in disabled else
                "fresh" if counts[p] else "stale" if stamps[p] else "empty"}
               for p in PROVIDERS]
    updated = iso(max((stamps[p] for p in active if counts[p]), default=0))
    # Revision identifies a published snapshot. Source timestamps still determine freshness.
    market = {"version": 1, "revision": now, "updated_at": updated, "sources": sources, "rows": rows}
    deals = {"pool": len(rows), "revision": now, "sources": sources, "updated_at": updated, "currency": "RUB",
             "steam_coverage": {"total": len(rows), "with_price": 0, "percent": 0.0},
             "with_steam": 0, "deals": [item for _, item in sorted(ranked)[:8]]}
    return market, deals


def generate(output: Path, catalog: Path, previous: Path | None = None, skip_lis=False,
             enable_skinport=False, enable_csfloat=False):
    previous = previous or output
    output.mkdir(parents=True, exist_ok=True)
    images, examples = catalogue(catalog)
    now = int(time.time())
    disabled = set()
    if not enable_skinport:
        disabled.add("skinport")
    if not enable_csfloat:
        disabled.add("csfloat")
    stamps, prices = previous_quotes(load_json(previous / "market.json"), now, disabled)
    cache = load_json(previous / "rates.json", {})
    rate, updated = exchange(cache, now)
    save_json(output / "rates.json", {"usd_rub": rate, "updated_at": iso(updated)})
    for provider in PROVIDERS:
        if provider in disabled or (provider in USD_PROVIDERS and not rate):
            continue
        if provider == "lis_skins" and skip_lis:
            continue
        try:
            stamp, fresh = download(provider, rate)
            if stamp >= stamps[provider]:
                stamps[provider], prices[provider] = stamp, fresh
                print(f"{provider}: {len(fresh)} @ {iso(stamp)}", flush=True)
        except FEED_ERRORS as exc:
            print(f"{provider}: {type(exc).__name__}, keeping last good timestamp", file=sys.stderr)
    market, deals = build(stamps, prices, images, examples, int(time.time()), disabled)
    save_json(output / "market.json", market)
    save_json(output / "deals.json", deals)
    print(f"Fresh market names: {deals['pool']}, deals: {len(deals['deals'])}", flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--catalog", type=Path, required=True)
    parser.add_argument("--previous", type=Path)
    parser.add_argument("--skip-lis", action="store_true")
    parser.add_argument("--enable-skinport", action="store_true")
    parser.add_argument("--enable-csfloat", action="store_true")
    generate(**vars(parser.parse_args()))
