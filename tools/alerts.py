"""Compact index of the radar's RUB prices for the Cloudflare wishlist scanner."""
import argparse
import json
from itertools import groupby
from pathlib import Path


def line(value):
    return (json.dumps(value, ensure_ascii=False, allow_nan=False, separators=(",", ":")) + "\n").encode()


def generate(directory):
    market = json.loads((directory / "market.json").read_bytes())
    sources = market["sources"]
    if market["version"] != 1 or not sources or market.get("currency", "RUB") != "RUB":
        raise ValueError("unexpected market format")
    # JS string comparison uses UTF-16 code units. Keep case variants together:
    # "volt" and "VOLT" can be different stickers and must never share prices.
    def key(row):
        return row[0].lower().encode("utf-16-be")

    body = bytearray()
    for _, group in groupby(sorted(market["rows"], key=key), key=key):
        rows = []
        for row in group:
            if not row[0] or len(row[6]) != len(sources):
                raise ValueError("inconsistent market row")
            rows.append([row[0], row[6]])
        body.extend(line(rows))
    header = {"version": 1, "revision": market["revision"], "currency": "RUB",
              "sources": sources, "bytes": len(body)}
    with (directory / "alerts.jsonl").open("wb") as stream:
        stream.write(line(header))
        stream.write(body)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, required=True)
    generate(parser.parse_args().output)
