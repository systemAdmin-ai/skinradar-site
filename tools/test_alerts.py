import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

import alerts


class AlertIndexTest(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.directory = Path(tmp.name)
        self.market = {
            "version": 1, "revision": 1800000000,
            "sources": [{"provider": "waxpeer"}, {"provider": "csfloat", "status": "disabled"}],
            "rows": [[name, "", "", "", "", "unused-image", [i + 500.15, None]]
                     for i, name in enumerate(["\uf000", "VOLT", "★ Керамбит", "volt", "😀", "AK-47"])],
        }

    def generate(self):
        (self.directory / "market.json").write_text(json.dumps(self.market))
        alerts.generate(self.directory)
        return (self.directory / "alerts.jsonl").read_bytes()

    def test_exact_prices_order_and_variant_groups(self):
        header, body = self.generate().split(b"\n", 1)
        self.assertEqual(json.loads(header), {
            "version": 1, "revision": 1800000000, "currency": "RUB",
            "sources": self.market["sources"], "bytes": len(body)})
        self.assertNotIn(b"unused-image", body)
        groups = [json.loads(row) for row in body.splitlines()]
        self.assertEqual([g[0][0] for g in groups], ["AK-47", "VOLT", "★ Керамбит", "😀", "\uf000"])
        self.assertEqual(groups[1], [["VOLT", [501.15, None]], ["volt", [503.15, None]]])

    def test_inconsistent_columns_and_currency_fail_build(self):
        self.market["currency"] = "USD"
        with self.assertRaises(ValueError):
            self.generate()
        self.market["currency"] = "RUB"
        self.market["rows"][0][6].append(20)
        with self.assertRaises(ValueError):
            self.generate()
