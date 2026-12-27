import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const script = readFileSync(new URL("../public/market.js",import.meta.url),"utf8");
const now = Date.parse("2026-12-26T12:30:00Z");
const at = seconds => new Date(now-seconds*1000).toISOString();
const names = ["market_csgo","waxpeer","lis_skins","csfloat"];
const ak = "AK-47 | Redline (Field-Tested)";
const awp = "AWP | Asiimov (Field-Tested)";
const m4 = "M4A1-S | Printstream (Minimal Wear)";
const image = "a".repeat(90);
const make = (name,prices,quality="plain",wear="FT",id=image) =>
  [name,name.split(" | ")[0].replace(/^Souvenir /,""),wear,quality,"weapon",id,prices];
const deal = (item_name,price,next_price,provider="market_csgo",next_provider="waxpeer") =>
  ({item_name,price,next_price,provider,next_provider,category:"weapon",wear:"FT",
    image_id:image,updated_at:at(60),url:"https://incorrect.invalid",saving_pct:99});

function fixture(rows=[make(ak,[500,800,900,1200])],offers=[deal(ak,500,800)]) {
  const sources = names.map((provider,i) => {
    const items = rows.filter(r => r[6][i]>0).length;
    return {provider,items,ttl_seconds:i===2?43200:7200,updated_at:items ? at(60) : null,
      status:items ? "fresh" : "empty"};
  });
  const snapshots = {
    "./data/deals.json":{deals:offers,pool:rows.length,sources,updated_at:at(60)},
    "./data/market.json":{version:1,rows,sources,updated_at:at(60)}
  };
  const ctx = {
    Date:class extends Date { static now(){return ctx.time;} },
    time:now,URLSearchParams,AbortSignal,
    async fetch(path,options){
      ctx.calls.push([path,options]);
      return {ok:path in snapshots,json:async()=>structuredClone(snapshots[path])};
    },
    calls:[],sources,snapshots
  };
  runInNewContext(script,ctx);
  ctx.call = async path => structuredClone(await ctx.marketApi(path));
  ctx.query = query => ctx.call("/api/radar?"+query);
  return ctx;
}

test("главная и источники запрашивают только сводку без пользовательских данных", async()=>{
  const f = fixture();
  const [result,providers] = await Promise.all([
    f.call("/api/deals?view=weapons&limit=8"),f.call("/api/providers")
  ]);
  assert.equal(f.calls.length,1);
  const [[file,init]] = f.calls;
  assert.equal(file,"./data/deals.json");
  assert.equal(init.credentials,"omit");
  assert.equal(init.referrerPolicy,"no-referrer");
  assert.equal(init.mode,"same-origin");
  assert.equal(init.redirect,"error");
  assert.equal(providers.sources.length,4);
  const [chosen] = result.deals;
  assert.equal(chosen.saving_pct,37.5);
  assert.equal(chosen.saving_rub,300);
  assert.equal(new URL(chosen.url).hostname,"market.csgo.com");
  assert.equal(result.pool,1);
  await assert.rejects(f.call("/api/me"));
  await assert.rejects(f.call("https://example.test/api/deals"));
  assert.equal(f.calls.length,1);
});

test("отбор главной и радара совпадает по порогу и двум минимальным ценам", async()=>{
  const rows = [
    make(ak,[500,800,3999,null]),make(awp,[1100,550,450]),
    make(m4,[1200,750,3500],"plain","MW"),
    make("P90 | Storm (Field-Tested)",[601,2000]), // ровно 69,95 %
    make("Glock | Missing (Field-Tested)",[600,800],"plain","FT",null),
    make("P250 | Same (Field-Tested)",[650,650,750]),
    ["Sticker | Test","","","plain","sticker",image,[500,1000]]
  ];
  const f = fixture(rows,[
    deal(ak,500,800),deal(awp,450,550),deal(m4,750,1200,"waxpeer","market_csgo"),
    deal(rows[3][0],601,2000),{...deal(rows[4][0],600,800),image_id:null},
    deal(rows[5][0],650,650),{...deal(rows[6][0],500,1000),category:"sticker"},
    deal("USP | Test (Field-Tested)",500,1300,"waxpeer","waxpeer")
  ]);
  const {deals} = await f.call("/api/deals?view=weapons&limit=8");
  const {items} = await f.query("category=weapon&min=500&sort=saving");
  const shape = x => [x.item_name,x.price,x.next_price,x.saving_pct,x.saving_rub];
  assert.deepEqual(deals.map(shape),[[m4,750,1200,37.5,450],[ak,500,800,37.5,300]]);
  assert.deepEqual(items.map(shape),deals.map(shape));
  const result = await f.query("category=weapon&min=500&max=600&sort=saving");
  assert.equal(result.total,1);
  assert.deepEqual(result.items[0].providers.map(q=>q.price),[500,800,3999]);
  assert.equal((await f.query("q=AWP&min=500&max=600")).items[0].price,550);
});

test("поиск, точный вариант, фильтры, фасеты и пагинация", async()=>{
  const f = fixture([make(ak,[900,600]),make("Souvenir "+ak,[800,790],"souvenir"),
    make(awp,[700,null,1100]),make(m4,[1000,1200],"plain","MW")]);
  const all = await f.query("q=ak47+%7C+red");
  assert.equal(all.total,2);
  assert.equal((await f.query("q="+encodeURIComponent(ak)+"&exact=1")).total,1);
  assert.equal((await f.query("q=red&quality=souvenir")).items[0].quality,"souvenir");
  assert.equal((await f.query("wear=MW")).items[0].item_name,m4);
  const page = await f.query("weapon=AK-47&provider=market_csgo&sort=price_desc&offset=1&limit=1");
  assert.equal(page.total,2);
  assert.equal(page.items[0].price,800);
  assert.equal(page.items[0].providers.length,1);
  assert.equal(page.facets.weapon.length,3);
  assert.equal(page.facets.provider.length,2);
  assert.equal((await f.query("sort=spread")).items[0].item_name,awp);
  assert.equal((await f.query("sort=name")).items[0].item_name,ak);
  assert.equal((await f.query("sort=price_asc")).items[0].price,600);
  assert.equal(f.calls.length,1);
  assert.equal(f.calls[0][0],"./data/market.json");
});

test("срок актуальности пересчитывается даже из памяти, LIS остаётся дольше", async()=>{
  const f = fixture();
  f.sources[0].updated_at = at(7199);
  f.sources[3].updated_at = at(-800);
  f.sources[1].ttl_seconds = 90;
  assert.equal((await f.query("")).items[0].providers.length,3);
  f.time += 2000;
  assert.equal((await f.query("")).items[0].price,800);
  assert.equal(f.calls.length,1);
  assert.equal((await f.call("/api/deals")).deals.length,0);
  f.time += 30000;
  assert.equal((await f.query("")).items[0].provider,"lis_skins");
  assert.equal((await f.query("sort=saving")).total,0);
  f.time += 43200000;
  assert.equal((await f.query("")).total,0);
  assert.equal((await f.call("/api/deals")).pool,0);
});

test("адреса четырёх площадок экранируют имя из каталога", async()=>{
  const name = "★ StatTrak™ Karambit | Fade / # ? & (Factory New)";
  const f = fixture([make(name,[520,540,560,580])]);
  const [market,wax,lis,cs] = (await f.query("")).items[0].providers.map(q=>new URL(q.url));
  assert.equal(market.hostname,"market.csgo.com");
  assert.equal(decodeURIComponent(market.pathname),"/ru/"+name);
  assert.equal(wax.href,"https://waxpeer.com/ru/stattrak-karambit-fade-factory-new/item");
  assert.equal(lis.searchParams.get("search"),name);
  assert.equal(cs.searchParams.get("market_hash_name"),name);
  assert.equal(cs.searchParams.get("sort_by"),"lowest_price");
});

test("история запрашивает один из 64 файлов по кодовым точкам Unicode и убирает некорректные точки", async()=>{
  const f = fixture();
  const name = "AWP | 🔥";
  const file = "./data/history/09.json";
  f.snapshots[file] = {points:{[name]:[[at(10),640],[at(3600),710],[at(3600),690],
    [at(0),0],[at(-1),90],[at(90000),75],["unknown",150]]}};
  const result = await f.call("/api/history?item_name="+encodeURIComponent(name));
  assert.deepEqual(result.points,[{at:at(3600),price:690},{at:at(10),price:640}]);
  assert.equal(f.calls.length,1);
  assert.equal(f.calls[0][0],file);
  await assert.rejects(f.call("/api/history?item_name="));
  assert.equal(f.calls.length,1);
});

test("ошибки чтения и несовместимая версия не остаются в кэше", async()=>{
  const f = fixture();
  const path = "./data/market.json";
  const good = f.snapshots[path];
  delete f.snapshots[path];
  await assert.rejects(f.query(""));
  f.snapshots[path] = {...good,version:2};
  await assert.rejects(f.query(""));
  f.snapshots[path] = good;
  assert.equal((await f.query("")).total,1);
  assert.equal(f.calls.length,3);
});
