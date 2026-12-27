import {readFileSync, readdirSync, existsSync} from "node:fs";
import {runInNewContext,Script} from "node:vm";
import {resolve} from "node:path";
import assert from "node:assert/strict";

const root = resolve(process.argv[2] || "public");
const read = file=>readFileSync(resolve(root,file),"utf8");
const pages = readdirSync(root).filter(name=>name.endsWith(".html"));
assert.equal(pages.length,8);
for(const page of pages) {
  const html=read(page);
  assert(!/<iframe\b|\bon(?:click|load|error)\s*=/i.test(html));
  assert(html.includes('Content-Security-Policy'));
  for(const [,value] of html.matchAll(/(?:href|src|action)="([^"]+)"/g)) {
    const url=new URL(value,'https://systemadmin-ai.github.io/skinradar-site/'+page);
    if(url.hostname!=='systemadmin-ai.github.io') {assert.equal(url.protocol,"https:");continue;}
    assert(url.pathname.startsWith("/skinradar-site/"),value);
    assert(existsSync(resolve(root,url.pathname.slice('/skinradar-site/'.length) || 'index.html')),value);
  }
}
for(const file of readdirSync(root).filter(name=>name.endsWith(".js"))) new Script(read(file),{filename:file});
const context={URL,URLSearchParams,Date,AbortSignal,fetch:async(path)=>{
  const [file]=path.split("?");
  assert(/^\.\/data\/(deals|market|history\/\d{2})\.json$/.test(file));
  return {ok:true,json:async()=>JSON.parse(read(file))};
}};
runInNewContext(read("market.js"),context);
const result=await context.marketApi('/api/deals?view=weapons&limit=8');
const ranking=await context.marketApi('/api/radar?category=weapon&min=500&sort=saving&limit=8');
assert.equal(result.snapshot,ranking.snapshot,"Inconsistent deals and radar snapshots");
if(result.revision) {
  const market = JSON.parse(read("data/market.json"));
  const alerts = readFileSync(resolve(root,"data/alerts.jsonl"));
  const split = alerts.indexOf(10);
  const header = JSON.parse(alerts.subarray(0,split).toString());
  assert.equal(header.revision,result.revision,"Inconsistent alert index revision");
  assert.equal(header.currency,"RUB");
  assert.equal(header.bytes,alerts.length-split-1);
  assert.deepEqual(header.sources,market.sources);
  assert.deepEqual(header.sources,JSON.parse(read("data/deals.json")).sources);
  assert(!result.sources.some(s=>s.provider==="csfloat"),"CSFloat collection is paused");
  const byName = new Map(market.rows.map(row=>[row[0],row[6]]));
  for (const line of alerts.subarray(split+1).toString().trimEnd().split("\n")) {
    for (const [name,prices] of JSON.parse(line)) {
      assert.deepEqual(prices,byName.get(name),"Inconsistent alert prices");
      byName.delete(name);
    }
  }
  assert.equal(byName.size,0,"Missing alert prices");
  for(let i=0;i<64;i++){
    const file="data/history/"+String(i).padStart(2,"0")+".json";
    assert.equal(JSON.parse(read(file)).revision,result.revision,"Inconsistent "+file);
  }
}
assert(result.pool>0,"No active feeds. Keep the last deployment.");
assert(result.deals.length>0,"No comparable offers. Keep the last deployment.");
const compare=rows=>JSON.stringify(rows.map(r=>[r.item_name,r.price,r.provider,r.next_provider,r.next_price,r.saving_pct]));
assert.equal(compare(result.deals),compare(ranking.items));
for(const entry of result.deals) {
  assert(entry.price>=500 && entry.next_price>entry.price && entry.category==="weapon");
  assert(entry.provider!==entry.next_provider && entry.image_id);
  const history=await context.marketApi('/api/history?item_name='+encodeURIComponent(entry.item_name));
  assert(history.points.length>0 && history.points.length<=24);
}
console.log("Checked",pages.length,"pages and",result.deals.length,"ranked deals from",result.pool,"items");
