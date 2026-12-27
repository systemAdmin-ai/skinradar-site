import json
import tempfile
import unittest
from datetime import datetime, timezone, timedelta
from pathlib import Path

import history


class PriceHistory(unittest.TestCase):
    name = "★ Нож | Цвет 🌊"
    first = datetime(2026, 12, 26, 22, tzinfo=timezone.utc)

    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.previous = self.root / "empty"
        self.index = 0

    def snapshot(self, hour, price, measured=None):
        self.index += 1
        path = self.root / str(self.index)
        path.mkdir()
        now = self.first + timedelta(hours=hour)
        observed = self.first + timedelta(hours=measured) if measured is not None else now
        market = {
            "revision": int(now.timestamp()),
            "sources": [
                {"status": "fresh", "updated_at": observed.strftime("%Y-%m-%dT%H:15:00Z")},
                {"status": "stale", "updated_at": now.strftime("%Y-%m-%dT%H:00:00Z")},
            ],
            "rows": [[self.name, [price, 1]]] if price is not None else []
        }
        (path / "market.json").write_text(json.dumps(market))
        history.generate(path, self.previous, now + timedelta(minutes=30))
        self.previous = path
        shard = sum(ord(c) for c in self.name) % 64
        data = json.loads((path / "history" / f"{shard:02d}.json").read_text())
        self.assertEqual(data["revision"], market["revision"])
        return data["points"].get(self.name, [])

    def test_hourly_minimum_and_expiry(self):
        self.snapshot(0, 650)
        self.snapshot(0, 600)
        self.snapshot(0, 620)
        self.assertEqual(self.snapshot(2, 720), [
            ["2026-12-26T22:00:00Z", 600], ["2026-12-27T00:00:00Z", 720]])
        self.assertEqual(self.snapshot(24, None), [["2026-12-27T00:00:00Z", 720]])
        self.assertEqual(self.snapshot(26, None), [])

    def test_cached_data_and_gaps_do_not_create_prices(self):
        first = self.snapshot(0, 700)
        self.assertEqual(self.snapshot(1, 700, measured=0), first)
        self.assertEqual(self.snapshot(2, None), first)
        self.assertEqual(self.snapshot(3, 900)[0], first[0])
