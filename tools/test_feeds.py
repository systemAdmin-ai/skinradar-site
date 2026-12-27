"""Offline regression tests for the static public snapshot, without network or accounts."""
import gzip
import io
import json
import tempfile
import time
import unittest
from contextlib import contextmanager
from pathlib import Path
from unittest.mock import patch

import feeds


NOW = 1_800_000_000
AK = "AK-47 | Case Hardened (Field-Tested)"
AWP = "AWP | Asiimov (Field-Tested)"
M4 = "M4A1-S | Printstream (Minimal Wear)"
IMAGE = "test_image_id_1234567890"


class Response(io.BytesIO):
    status = 200
    length = None

    def getheader(self, name, default):
        return "gzip"


class Snapshots(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.folder = Path(tmp.name)
        self.catalog = self.folder / "catalog"
        self.catalog.mkdir()
        feeds.save_json(self.catalog / "skins.json", {
            "images": [IMAGE], "index": {AK: 0, AWP: 0}, "examples": [AWP]})
        feeds.save_json(self.catalog / "items.json", {M4: IMAGE, "Bogus": "https://example.test"})
        self.responses = {
            "rates": {"time_last_update_unix": NOW, "base_code": "RUB",
                      "result": "success", "rates": {"USD": .0125}},
            "market_csgo": {"time": NOW - 15, "success": True, "currency": "RUB",
                            "items": [{"market_hash_name": AK, "price": "500"}]},
            "waxpeer": {"items": [{"name": AK, "min": 10000}, {"name": AK, "min": 7500}]},
            "lis_skins": {"last_update": NOW - 4000, "status": "success",
                          "items": [{"id": 123, "name": AK, "price": 9}]},
            "csfloat": [{"market_hash_name": AK, "min_price": 875}],
        }
        self.calls = []
        self.now = NOW
        self.enterContext(patch.object(time, "time", lambda: self.now))
        self.enterContext(patch.dict(feeds.MIN_ITEMS, dict.fromkeys(feeds.PROVIDERS, 1)))
        self.enterContext(patch.object(feeds.http.client, "HTTPSConnection", side_effect=AssertionError))

    @contextmanager
    def fake_stream(self, provider):
        self.calls.append(provider)
        if provider not in self.responses:
            raise OSError("offline")
        yield io.StringIO(json.dumps(self.responses[provider]))

    def run_job(self, name, previous=None, skip=False):
        folder = self.folder / name
        with patch.object(feeds, "stream", self.fake_stream):
            feeds.generate(folder, self.catalog, self.folder / previous if previous else None, skip)
        return tuple(feeds.load_json(folder / file) for file in ("market.json", "deals.json", "rates.json"))

    def test_scales_sources_dates_and_catalogue(self):
        market, deals, rates = self.run_job("first")
        self.assertEqual(rates["usd_rub"], 80)
        self.assertEqual(market["version"], 1)
        self.assertEqual(market["revision"], NOW)
        self.assertEqual(deals["revision"], market["revision"])
        self.assertEqual(market["sources"], deals["sources"])
        self.assertEqual([x["provider"] for x in deals["sources"]], list(feeds.PROVIDERS))
        self.assertEqual([x["ttl_seconds"] for x in deals["sources"]], [7200,7200,43200,7200])
        self.assertEqual(market["rows"], [[AK, "AK-47", "FT", "plain", "weapon", IMAGE,
                                           [500,600,720,700]]])
        self.assertEqual(market["sources"][2]["updated_at"], feeds.iso(NOW - 4000))
        self.assertEqual(deals["pool"], 1)
        entry, = deals["deals"]
        self.assertEqual(entry["updated_at"], feeds.iso(NOW - 15))
        self.assertEqual(entry["next_provider"], "waxpeer")
        self.assertEqual(entry["saving_pct"], 16.67)
        self.assertEqual(entry["saving_rub"], 100)
        self.assertNotIn("Bogus", feeds.catalogue(self.catalog)[0])

    def test_partial_failure_age_skip_lis_and_ttl(self):
        first, _, _ = self.run_job("first")
        self.now += 800
        del self.responses["waxpeer"]
        second, _, _ = self.run_job("second", "first")
        self.assertEqual(second["revision"], NOW + 800)
        self.assertEqual(first["sources"][1], second["sources"][1])
        self.assertEqual(first["rows"], second["rows"])
        self.assertEqual(self.calls.count("lis_skins"), 1)
        self.assertEqual(self.calls.count("rates"), 1)
        self.now += 7400
        self.responses.clear()
        third, deals, _ = self.run_job("third", "second")
        self.assertEqual(third["rows"][0][6], [None, None, 720, None])
        self.assertEqual(deals["sources"][1]["status"], "stale")
        self.assertEqual(deals["sources"][1]["updated_at"], feeds.iso(NOW))
        self.assertEqual(deals["deals"], [])
        self.now += 40000
        last, deals, _ = self.run_job("last", "third", skip=True)
        self.assertEqual(self.calls.count("lis_skins"), 1)
        self.assertEqual(last["rows"], [])
        self.assertEqual(deals["pool"], 0)

    def test_no_lis_retry_for_six_hours_after_failure(self):
        del self.responses["lis_skins"]
        self.run_job("first")
        self.now += 21599
        self.run_job("second", "first")
        self.assertEqual(self.calls.count("lis_skins"), 1)
        self.now += 1
        self.run_job("third", "second")
        self.assertEqual(self.calls.count("lis_skins"), 2)

    def test_invalid_rate_falls_back_then_expires(self):
        self.run_job("first", skip=True)
        self.responses["rates"]["rates"]["USD"] = 0
        self.now += 90000
        _, _, rates = self.run_job("second", "first", skip=True)
        self.assertEqual(rates["updated_at"], feeds.iso(NOW))
        self.assertEqual(rates["usd_rub"], 80)
        self.now += 90000
        self.responses["market_csgo"]["time"] = self.now
        market, _, rates = self.run_job("third", "second")
        self.assertIsNone(rates["usd_rub"])
        self.assertEqual(market["rows"][0][6], [500,None,None,None])
        self.assertEqual(self.calls.count("csfloat"), 2)
        self.assertNotIn("lis_skins", self.calls)

    def test_market_dates_and_prices_cannot_move_backwards(self):
        self.run_job("first")
        for i, dt in enumerate((-100, -7201, +301)):
            self.responses["market_csgo"]["time"] = NOW + dt
            self.responses["market_csgo"]["items"][0]["price"] = 100
            market, _, _ = self.run_job(f"bad{i}", "first")
            self.assertEqual(market["rows"][0][6][0], 500)
            self.assertEqual(market["sources"][0]["updated_at"], feeds.iso(NOW - 15))
        self.responses["market_csgo"]["time"] = NOW
        self.responses["market_csgo"]["items"] = [{"market_hash_name": AK, "price": p}
                                                  for p in (False, None, "NaN", -1, 0, "inf", "a")]
        market, _, _ = self.run_job("broken", "first")
        self.assertEqual(market["sources"][0]["updated_at"], feeds.iso(NOW - 15))

    def test_strict_streaming_lis_completion_and_publication_time(self):
        data = self.responses["lis_skins"]
        data["items"] += [{"id": n, "name": AK, "price": 7 + n, "nested": {"id": 4}}
                          for n in range(120)]
        body = json.dumps(data)
        stamp, prices = feeds.parse_lis(io.StringIO(body), 80, NOW, chunk=128)
        self.assertEqual(stamp, NOW - 4000)
        self.assertEqual(prices, {AK: 560})
        for malformed in (body[:-1], body[:-10], body + "x", body.replace("success", "failed")):
            with self.assertRaises(ValueError):
                feeds.parse_lis(io.StringIO(malformed), 80, NOW, chunk=128)
        with self.assertRaises(ValueError):
            feeds.parse_lis(io.StringIO(body), 80, NOW + 43200)

    def test_gzip_and_limits(self):
        body = json.dumps(self.responses["lis_skins"]).encode()
        with patch.object(feeds.http.client, "HTTPSConnection") as conn:
            conn.return_value.getresponse.return_value = Response(gzip.compress(body))
            stamp, values = feeds.download("lis_skins", 80)
            self.assertEqual((stamp, values), (NOW - 4000, {AK:720}))
        with self.assertRaises(ValueError):
            feeds.Limited(io.BytesIO(body), 20, time.monotonic() + 1).read()
        with self.assertRaises(TimeoutError):
            feeds.Limited(io.BytesIO(body), 2048, time.monotonic() - 1).read()

    def deals(self, rows):
        stamps = dict.fromkeys(feeds.PROVIDERS, NOW)
        prices = {p: {} for p in feeds.PROVIDERS}
        for name, amounts in rows.items():
            for p, price in zip(feeds.PROVIDERS, amounts):
                prices[p][name] = price
        return feeds.build(stamps, prices, dict.fromkeys(rows, IMAGE), {AWP}, NOW)[1]["deals"]

    def test_comparison_filters_ties_limit_and_order(self):
        names = {f"AK-47 | Finish {i} (Field-Tested)": [500 + i, 1000] for i in range(10)}
        result = self.deals(names)
        self.assertEqual([d["item_name"] for d in result], list(names)[:8])
        self.assertEqual(self.deals({AK:[450,550,1100], M4:[500,500,700], AWP:[601,2000]}), [])
        result = self.deals({M4:[500, 700, 30000, 700], AK:[800, 1000], AWP:[1600,2000],
                             "Sticker | Phoenix":[505,1050], "★ Karambit | Fade (Factory New)":[500,1000]})
        self.assertEqual([d["item_name"] for d in result], [M4, AWP, AK])
        self.assertEqual(result[0]["next_provider"], "csfloat")
        self.assertEqual(result[0]["price_max"], 700)
        self.assertTrue(result[1]["image_example"])

    def test_classification_and_links(self):
        self.assertEqual(feeds.classify("Soldier | SWAT")[-1], "agent")
        self.assertEqual(feeds.classify("★ Hand Wraps | Leather (Well-Worn)")[-1], "gloves")
        self.assertEqual(feeds.classify("Souvenir " + AK), ("AK-47", "FT", "souvenir", "weapon"))
        self.assertEqual(feeds.classify("Revolution Case")[-1], "container")
        self.assertIn("market_hash_name=AK-47%20%7C", feeds.link("csfloat", AK))
        self.assertEqual(feeds.link("waxpeer", "StatTrak™ " + AWP),
                         "https://waxpeer.com/ru/stattrak-awp-asiimov-field-tested/item")


if __name__ == "__main__":
    unittest.main()
