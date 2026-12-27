"""Read-only public CS2 prices from SkinLab and TastyRock."""
from urllib.parse import quote


URLS = {
    "skinlab": "https://skinlab.gg/api/v1/prices",
    # /prices/730 is the Steam wallet price, not a TastyRock listing.
    "tastyrock": "https://tastyrock.com/api/public/listings/730",
}


def _valid_name(name):
    return (isinstance(name, str) and 0 < len(name) <= 256 and name.isprintable()
            and name.strip() == name and name not in (".", "..")
            and "<" not in name and ">" not in name)


def link(provider, name):
    """Build links from known hosts, ignoring any link supplied in a price feed."""
    if not _valid_name(name):
        raise ValueError("invalid market name")
    key = quote(name, safe="")
    if provider == "skinlab":
        return f"https://skinlab.gg/ru/buy?q={key}"
    if provider == "tastyrock":
        return f"https://tastyrock.com/projects/marketplace/items/730/{key}"
    raise ValueError("unknown price source")


def _listings(items):
    for item in items:
        if not isinstance(item, dict):
            continue
        quantity = item.get("quantity")
        if type(quantity) is int and quantity > 0:
            yield item.get("market_hash_name"), item.get("price_cents")


def parse(provider, data, rate, now):
    """Return observation time and unrounded RUB prices. Both APIs quote USD cents."""
    if not isinstance(data, dict) or type(now) is not int or now <= 0:
        raise ValueError("invalid price feed or time")
    if type(rate) not in (float, int) or not 1 < rate < 1000:
        raise ValueError("invalid USD/RUB")

    if provider == "skinlab":
        # SkinLab exposes a flat name-to-cents map with no source timestamp.
        stamp = now
        offers = data.items()
    elif provider == "tastyrock":
        items = data.get("items")
        stamp = data.get("generated_at")
        if (data.get("appid") != 730 or data.get("currency") != "USD"
                or not isinstance(items, list) or type(data.get("count")) is not int
                or data["count"] != len(items)):
            raise ValueError("invalid TastyRock listings")
        if type(stamp) is not int or stamp <= 0 or not -300 <= now - stamp <= 7200:
            raise ValueError("invalid or stale TastyRock timestamp")
        stamp = min(now, stamp)
        offers = _listings(items)
    else:
        raise ValueError("unknown price source")

    prices = {}
    for name, cents in offers:
        if not _valid_name(name) or type(cents) is not int or not 0 < cents <= 100_000_000_000:
            continue
        rubles = cents * rate / 100
        if rubles <= 1_000_000_000 and (name not in prices or rubles < prices[name]):
            prices[name] = rubles
    if not prices:
        raise ValueError("empty or invalid price feed")
    return stamp, prices
