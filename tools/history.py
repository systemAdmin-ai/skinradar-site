"""One real minimum per UTC hour. Keep at most one day, split by item name."""
import argparse
import json
from datetime import datetime, timezone, timedelta
from pathlib import Path
from math import isfinite

BUCKETS = 64

def bucket(name):
    return sum(map(ord, name)) % BUCKETS

def generate(directory, previous, now=None):
    now = (now or datetime.now(timezone.utc)).replace(minute=0, second=0, microsecond=0)
    fmt = "%Y-%m-%dT%H:00:00Z"
    hours = {(now - timedelta(hours=i)).strftime(fmt) for i in range(24)}
    market = json.loads((directory / 'market.json').read_text())
    stamps = [s.get("updated_at") if s["status"]=="fresh" else None for s in market["sources"]]
    result = directory / "history"
    result.mkdir(exist_ok=True)
    by_bucket = [{} for _ in range(BUCKETS)]
    for name, *_, prices in market["rows"]:
        observed = [(price, stamp) for price, stamp in zip(prices, stamps) if price and stamp]
        if not observed:
            continue
        low, _ = min(observed)
        # Reusing a cached feed must never fabricate a new observation.
        measured = max(stamp for price, stamp in observed if price == low)
        hour = measured[:13] + ":00:00Z"
        if hour in hours:
            by_bucket[bucket(name)][name] = (hour, low)

    for idx, items in enumerate(by_bucket):
        filename = f"{idx:02d}.json"
        path = previous / 'history' / filename
        saved = {}
        if path.is_file():
            saved = json.loads(path.read_text()).get("points", {})
        points = {}
        for name, observations in saved.items():
            series = {t: v for t, v in observations if t in hours and isfinite(v) and v > 0}
            if series:
                points[name] = series
        for name, (hour, price) in items.items():
            series = points.setdefault(name, {})
            series[hour] = min(price, series.get(hour, price))
        points = {name: sorted(series.items()) for name, series in points.items()}
        shard = {"revision": market["revision"], "points": points}
        (result / filename).write_text(json.dumps(shard,ensure_ascii=False,separators=(',',':')))

if __name__ == '__main__':
    args = argparse.ArgumentParser()
    args.add_argument('--output', type=Path, required=True)
    args.add_argument('--previous', type=Path, required=True)
    opt = args.parse_args()
    generate(opt.output, opt.previous)
