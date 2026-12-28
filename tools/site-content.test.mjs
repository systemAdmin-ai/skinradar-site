import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const read = file => readFileSync(new URL("../public/" + file, import.meta.url), "utf8");
const worker = "https://skinradar-api.notchdeck.workers.dev";
const pages = ["home","radar","providers","pricing","cabinet","wishlist","profile","login"];

function demo() {
  return {
    brand:"SkinRadar", footer:"Footer", banner:"", accent:"pine", registrationOpen:false,
    trialOpen:true, trialDays:14, searchButton:"Найти", searchPlaceholder:"Запрос",
    pages:Object.fromEntries(pages.map(id=>[id,{title:id,description:id,heading:id,lead:""}])),
    nav:pages.slice(0,-1).map(id=>({id,label:id,visible:true})),
    sections:["partners","deals","features","pricing","faq"].map(id=>({id,title:id,button:id,text:id,visible:true})),
    steps:[{title:"Заголовок",text:"Описание"}], faq:[{question:"Вопрос",answer:"Ответ"}]
  };
}

function fixture({frame=false, search="", page="radar"}={}) {
  const events={}, calls=[], messages=[];
  const listen = (type,fn) => {events[type]=fn;};
  const parent = {postMessage:(event,target)=>messages.push([event.type,target])};
  const window = {parent,top:parent,self:frame?{}:parent,addEventListener:listen};
  const heading = {textContent:"Радар"};
  const targets = {
    "main h1":heading, 'meta[name="description"]':{}, ".foot > span":{}
  };
  const ctx = {
    window,location:{search}, URLSearchParams, AbortSignal,
    document:{
      title:"Default",documentElement:{dataset:{}},addEventListener:listen,
      body:{dataset:{page:"/skinradar-site/"+page+".html"}},
      querySelector:sel=>targets[sel]||null,querySelectorAll:()=>[]
    },
    sessionStorage:{getItem:()=>{throw Error("No session");}},
    fetch:async (url,options)=>{
      calls.push({url,options});
      return Response.json(ctx.snapshot);
    },
    snapshot:{revision:1,content:demo()}
  };
  const shell=runInNewContext(read("shell.js")+"\n({api,initialAccount})",ctx);
  runInNewContext(read("site-content.js"),ctx);
  return {ctx,calls,messages,events,parent,shell,heading};
}

test("Все страницы получают опубликованные настройки без передачи токена", async () => {
  for (const id of pages) {
    const file = (id==="home"?"index":id)+".html";
    assert.match(read(file), /shell\.js\?[^"]+"[\s\S]*site-content\.js\?/);
    assert.match(read(file), /site-content\.css\?/);
  }
  const {ctx,calls,events,heading}=fixture();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(calls.length,1);
  assert.equal(calls[0].url,worker+"/api/site");
  assert.equal(calls[0].options.credentials,"omit");
  assert.equal(calls[0].options.redirect,"error");
  assert.equal(calls[0].options.headers,undefined);
  assert.equal(heading.textContent,"radar");
  assert.equal(ctx.SkinRadarSite.registrationOpen,false);
  ctx.snapshot.content.pages.radar.heading="Новая версия";
  ctx.snapshot.revision++;
  await events.visibilitychange();
  assert.equal(heading.textContent,"Новая версия");
  ctx.snapshot.content.pages.radar.heading="Ошибка";
  ctx.snapshot.revision++;
  ctx.snapshot.content.sections.push({id:"custom-"+crypto.randomUUID(),visible:true,title:"Блок",
    text:"Описание",button:"Кнопка",target:"https://example.test/"});
  await events.focus();
  assert.equal(heading.textContent,"Новая версия");
  ctx.snapshot={revision:1,content:demo()};
  await events.focus();
  assert.equal(heading.textContent,"Новая версия");
});

test("Черновик доступен только во фрейме редактора и не обращается к аккаунту",async()=>{
  const {calls,events,heading,parent,messages,shell}=fixture({frame:true,search:"?studio=preview"});
  assert.deepEqual(messages,[["skinradar:ready",worker]]);
  const content=demo();
  content.pages.radar.heading="<html>";
  const event={origin:worker,source:parent,data:{type:"skinradar:preview",content}};
  events.message({...event,source:{}});
  events.message({...event,origin:worker+".example.test"});
  events.message({...event,data:{type:"skinradar:preview",content:{}}});
  assert.equal(messages.length,1);
  assert.equal(heading.textContent,"Радар");
  events.message(event);
  assert.equal(heading.textContent,"<html>");
  assert.deepEqual(messages[1],["skinradar:applied",worker]);
  assert.equal(await shell.initialAccount,null);
  await assert.rejects(shell.api("/api/login",{method:"POST"}),/предпросмотр/);
  assert.equal(calls.length,0);
  assert.equal(fixture({search:"?studio=preview"}).events.message,undefined);
  assert.equal(fixture({frame:true,search:"?studio=preview",page:"profile"}).events.message,undefined);
  assert.equal(fixture({frame:true}).events.message,undefined);
});

test("Предпросмотр тарифа отражает число дней и отключение пробного доступа",async()=>{
  const nodes=Object.fromEntries(["buyPro","proNote","proBadge","currentFree","priceLabel","priceTerm","proNext","freeSignup"].map(id=>["#"+id,{}]));
  let update;
  const ctx={$:sel=>nodes[sel],watchAccount:fn=>fn(null),
    SkinRadarSite:{preview:true,subscribe:fn=>{update=fn;}}};
  await runInNewContext(read("pricing.js"),ctx);
  for (const [days,label] of [[1,"день"],[12,"дней"],[21,"день"],[23,"дня"],[30,"дней"]]) {
    update({trialDays:days,trialOpen:true});
    assert.equal(nodes["#priceTerm"].textContent,"на "+days+" "+label);
  }
  update({trialDays:3,trialOpen:false});
  assert.equal(nodes["#buyPro"].hidden,true);
  assert.match(nodes["#proNote"].textContent,/закрыто/);
});
