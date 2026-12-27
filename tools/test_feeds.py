"""Offline regression tests for the static public snapshot, without network or accounts."""
import gzip
import io
import json
import subprocess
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
    encoding = "gzip"

    def getheader(self, name, default):
        return self.encoding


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
            "lis_skins": [{"name": AK, "price": 9, "count": 3, "internal_price": 12}],
            "csfloat": [{"market_hash_name": AK, "min_price": 875}],
            "skinport": [{"market_hash_name": AK, "version": None, "currency": "RUB",
                          "min_price": 550, "quantity": 3, "updated_at": NOW - 110,
                          "item_page": "https://skinport.com/item/ak-47-case-hardened-field-tested"}],
            "skincash": {"currency": "USD", "count": 1, "updated_at": feeds.iso(NOW - 90),
                         "items": [{"market_hash_name": AK, "price": 10, "quantity": 3,
                                    "item_page": "https://skincash.gg/en/market/item/ak-47-case-hardened-field-tested"}]},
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

    def run_job(self, name, previous=None, skip=False, **kwargs):
        folder = self.folder / name
        with patch.object(feeds, "stream", self.fake_stream):
            feeds.generate(folder, self.catalog, self.folder / previous if previous else None, skip, **kwargs)
        return tuple(feeds.load_json(folder / file) for file in ("market.json", "deals.json", "rates.json"))

    def test_scales_sources_dates_and_catalogue(self):
        market, deals, rates = self.run_job("first")
        self.assertEqual(rates["usd_rub"], 80)
        self.assertEqual(market["version"], 1)
        self.assertEqual(market["revision"], NOW)
        self.assertEqual(deals["revision"], market["revision"])
        self.assertEqual(market["sources"], deals["sources"])
        self.assertEqual([x["provider"] for x in deals["sources"]], list(feeds.PROVIDERS))
        self.assertEqual([x["ttl_seconds"] for x in deals["sources"]], [7200] * len(feeds.PROVIDERS))
        self.assertEqual(market["rows"], [[AK, "AK-47", "FT", "plain", "weapon", IMAGE,
                                           [500,600,720,None,None,800,None,None]]])
        self.assertEqual(market["sources"][2]["updated_at"], feeds.iso(NOW))
        self.assertEqual(market["sources"][5]["updated_at"], feeds.iso(NOW - 90))
        for i in [3, 4]:
            self.assertEqual(market["sources"][i]["status"], "disabled")
            self.assertNotIn(feeds.PROVIDERS[i], self.calls)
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
        self.assertEqual(self.calls.count("lis_skins"), 2)
        self.assertEqual(self.calls.count("rates"), 1)
        self.now += 7400
        self.responses.clear()
        third, deals, _ = self.run_job("third", "second")
        self.assertEqual(third["rows"], [])
        self.assertEqual(deals["sources"][2]["status"], "stale")
        self.assertEqual(deals["sources"][1]["status"], "stale")
        self.assertEqual(deals["sources"][1]["updated_at"], feeds.iso(NOW))
        self.assertEqual(deals["deals"], [])
        self.now += 40000
        last, deals, _ = self.run_job("last", "third", skip=True)
        self.assertEqual(self.calls.count("lis_skins"), 3)
        self.assertEqual(last["rows"], [])
        self.assertEqual(deals["pool"], 0)

    def test_lis_retries_next_cycle_after_failure(self):
        del self.responses["lis_skins"]
        self.run_job("first")
        self.now += 900
        self.responses["lis_skins"] = [{"name": AK, "price": 7, "count": 12}]
        market, _, _ = self.run_job("second", "first")
        self.assertEqual(self.calls.count("lis_skins"), 2)
        self.assertEqual(market["rows"][0][6][2], 560)
        self.assertEqual(market["sources"][2]["updated_at"], feeds.iso(NOW + 900))

    def test_invalid_rate_falls_back_then_expires(self):
        self.run_job("first", skip=True)
        self.responses["rates"]["rates"]["USD"] = 0
        self.now += 90000
        _, _, rates = self.run_job("second", "first", skip=True)
        self.assertEqual(rates["updated_at"], feeds.iso(NOW))
        self.assertEqual(rates["usd_rub"], 80)
        self.now += 90000
        self.responses["market_csgo"]["time"] = self.now
        self.responses["skinport"][0]["updated_at"] = self.now
        market, _, rates = self.run_job("third", "second", enable_skinport=True)
        self.assertIsNone(rates["usd_rub"])
        self.assertEqual(market["rows"][0][6], [500,None,None,None,550,None,None,None])
        self.assertEqual(self.calls.count("skincash"), 2)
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

    def test_lis_compact_minimum_in_stock_only(self):
        data = self.responses["lis_skins"] + [
            {"name": AK, "price": 7, "count": 1},
            {"name": AK, "price": 2, "count": 0},
            {"name": AK, "price": 1, "count": True},
            {"name": AK, "internal_price": 3, "count": 2},
        ]
        self.assertEqual(feeds.parse_lis(data, 80, NOW), (NOW, {AK: 560}))
        with self.assertRaises(ValueError):
            feeds.parse_lis({"items": data}, 80, NOW)
        with patch.object(feeds.http.client, "HTTPSConnection") as conn:
            conn.return_value.getresponse.return_value = Response(gzip.compress(json.dumps(data)[:-1].encode()))
            with self.assertRaises(ValueError):
                feeds.download("lis_skins", 80)

    def test_legacy_cache_migration_and_permission_revocation(self):
        market, _, _ = self.run_job("first", enable_csfloat=True, enable_skinport=True)
        self.assertEqual(market["rows"][0][6], [500,600,720,700,550,800,None,None])
        self.responses.clear()
        second, _, _ = self.run_job("second", "first")
        self.assertEqual(second["rows"][0][6], [500,600,720,None,None,800,None,None])
        for i in [3, 4]:
            self.assertEqual(second["sources"][i]["status"], "disabled")
            self.assertIsNone(second["sources"][i]["updated_at"])
        market["sources"] = market["sources"][:4]
        market["rows"][0][6] = market["rows"][0][6][:4]
        feeds.save_json(self.folder / "first" / "market.json", market)
        third, _, _ = self.run_job("third", "first")
        self.assertEqual(third["rows"][0][6], [500,600,720,None,None,None,None,None])

    def test_skinport_stock_rubles_versions_and_links(self):
        item = self.responses["skinport"][0]
        bad = [dict(item, min_price=30, **kw) for kw in [
            {"currency":"USD"}, {"quantity":0}, {"version":"Phase 5"},
            {"updated_at":NOW-7201}, {"item_page":"https://attacker.test/"}]]
        name = "★ Talon Knife | Doppler (Minimal Wear)"
        knife = dict(item, market_hash_name=name, min_price=1000, version="Black Pearl",
                     item_page="https://skinport.com/item/talon-knife-doppler-minimal-wear+black-pearl")
        phase = dict(knife, min_price=900, version="Phase 4",
                     item_page="https://skinport.com/item/talon-knife-doppler-minimal-wear+phase-4")
        bad.append(dict(knife, min_price=10, version=None,
                        item_page="https://skinport.com/item/talon-knife-doppler-minimal-wear"))
        stamp, prices = feeds.parse_skinport([item, knife, phase, *bad], None, NOW)
        self.assertEqual(stamp, NOW - 110)
        self.assertEqual(prices, {AK:550, "★ Talon Knife | Doppler Black Pearl (Minimal Wear)":1000,
                                  "★ Talon Knife | Doppler Phase 4 (Minimal Wear)":900})

    def test_skincash_fails_closed_without_poisoning_other_providers(self):
        self.run_job("first")
        for i, bad in enumerate([{"updated_at":feeds.iso(NOW-7300)}, {"currency":"EUR"},
                                 {"count":9}, {"items":[]}]):
            self.responses["skincash"].update(bad)
            market, _, _ = self.run_job("invalid" + str(i), "first")
            self.assertEqual(market["rows"][0][6][5], 800)
            self.assertEqual(market["sources"][5]["updated_at"], feeds.iso(NOW-90))
            self.assertEqual(market["sources"][2]["status"], "fresh")
        self.assertEqual(feeds.link("skincash", "Sticker | Tom & Jerry"),
                         "https://skincash.gg/en/market/item/sticker-tom-and-jerry")

    def test_extra_markets_ranking_uses_rubles(self):
        self.responses.update(skinlab={AK:750}, tastyrock={"appid":730, "currency":"USD",
            "generated_at":NOW, "count":1, "items":[{"market_hash_name":AK, "price_cents":650,
                                                       "quantity":1}]})
        market, deals, _ = self.run_job("first")
        self.assertEqual(market["rows"][0][6][-2:], [600,520])
        self.assertEqual(deals["deals"][0]["next_provider"], "tastyrock")

    def test_skinport_brotli_request_and_decoding_limit(self):
        body = json.dumps(self.responses["skinport"]).encode()
        compressed = subprocess.check_output(
            ["node", "-e", "process.stdout.write(require('node:zlib').brotliCompressSync(require('node:fs').readFileSync(0)));"],
            input=body)
        response = Response(compressed)
        response.encoding = "br"
        with patch.object(feeds.http.client, "HTTPSConnection") as conn:
            conn.return_value.getresponse.return_value = response
            self.assertEqual(feeds.download("skinport", None), (NOW - 110, {AK:550}))
            headers = conn.return_value.request.call_args.kwargs["headers"]
            self.assertEqual(headers["Accept-Encoding"], "br")
        with self.assertRaises(subprocess.CalledProcessError):
            feeds.brotli_stream(io.BytesIO(compressed), 32, time.monotonic() + 10)

    def test_gzip_and_limits(self):
        body = json.dumps(self.responses["lis_skins"]).encode()
        with patch.object(feeds.http.client, "HTTPSConnection") as conn:
            conn.return_value.getresponse.return_value = Response(gzip.compress(body))
            stamp, values = feeds.download("lis_skins", 80)
            self.assertEqual((stamp, values), (NOW, {AK:720}))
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
