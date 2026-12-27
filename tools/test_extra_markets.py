"""Offline tests for the two public USD-cent price feeds."""
import unittest

import extra_markets as markets


NOW = 1_800_000_000
SKIN = "StatTrak™ P250 | Wingshot (Minimal Wear)"


def listings(*items):
    return {"appid": 730, "currency": "USD", "generated_at": NOW - 60,
            "count": len(items), "items": list(items)}


def offer(cents, quantity=1):
    return {"market_hash_name": SKIN, "price_cents": cents, "quantity": quantity}


class ExtraMarketsTest(unittest.TestCase):
    def test_skinlab_uses_observation_time_and_preserves_fractional_rubles(self):
        stamp, prices = markets.parse("skinlab", {SKIN: 480}, 82.174, NOW)
        self.assertEqual(stamp, NOW)
        self.assertAlmostEqual(prices[SKIN], 394.4352)

    def test_ignore_malformed_names_and_prices(self):
        data = {SKIN: 500, "": 120, " x": 120, "<script>": 399, "a\nb": 999,
                "a" * 257: 200, "bool": True, "decimal": 99.1, "string": "55",
                "overflow": 10**400, "zero": 0, "negative": -1, "missing": None}
        self.assertEqual(markets.parse("skinlab", data, 85, NOW), (NOW, {SKIN: 425}))

    def test_tastyrock_uses_live_listings_and_lowest_in_stock_price(self):
        data = listings(offer(510), offer(480), offer(1, 0), offer(3, True),
                        offer(4, -1), offer(False), None, {"price_usd": 0.01})
        self.assertEqual(markets.parse("tastyrock", data, 85, NOW), (NOW - 60, {SKIN: 408}))
        data["generated_at"] = NOW + 20
        self.assertEqual(markets.parse("tastyrock", data, 85, NOW)[0], NOW)

    def test_reject_bad_listings_and_times(self):
        good = listings(offer(500))
        for field, value in (("appid", 440), ("currency", "EUR"), ("count", 2),
                             ("count", True), ("items", {}), ("generated_at", None),
                             ("generated_at", NOW + 301), ("generated_at", NOW - 7201)):
            with self.subTest(field=field, value=value), self.assertRaises(ValueError):
                markets.parse("tastyrock", {**good, field: value}, 85, NOW)

    def test_no_prices_or_bad_conversion_rate(self):
        for provider, data in (("unknown", {SKIN: 35}), ("skinlab", []), ("skinlab", {}),
                               ("tastyrock", listings(offer(4, 0)))):
            with self.subTest(provider=provider), self.assertRaises(ValueError):
                markets.parse(provider, data, 80, NOW)
        for rate in (None, float("inf"), float("nan"), -1, True):
            with self.subTest(rate=rate), self.assertRaises(ValueError):
                markets.parse("skinlab", {SKIN: 50}, rate, NOW)

    def test_fixed_market_links_and_escaping(self):
        self.assertEqual(markets.link("skinlab", "★ x&y?"), "https://skinlab.gg/ru/buy?q=%E2%98%85%20x%26y%3F")
        self.assertEqual(markets.link("tastyrock", "a/b (FN)"),
                         "https://tastyrock.com/projects/marketplace/items/730/a%2Fb%20%28FN%29")
        for provider, name in (("unknown", SKIN), ("tastyrock", ".."), ("skinlab", None)):
            with self.assertRaises(ValueError):
                markets.link(provider, name)
