import {readFileSync} from "node:fs";
import {createContext, runInContext} from "node:vm";
import test from "node:test";
import assert from "node:assert/strict";

const read = file => readFileSync(new URL("../public/" + file, import.meta.url), "utf8");
const free = {pro:false, email_verified:true, plan_until:null};

function pricing({dialog=true, previousSession=false}={}) {
  const calls = [], redirects = [], triggers = [];
  let token = previousSession ? "test-old" : "";
  let finishInitial;
  const nodes = Object.fromEntries(
    ["buyPro","proNote","proBadge","currentFree","priceLabel","priceTerm","proNext","freeSignup","note"]
      .map(id => [id, {hidden:true, setAttribute() {}, removeAttribute() {}, focus() {}}])
  );
  const ctx = createContext({
    AbortSignal, URLSearchParams, window:{addEventListener() {}},
    document:{
      body:{dataset:{}}, addEventListener() {},
      querySelector:sel => nodes[sel.slice(1)] || null
    },
    location:{
      pathname:"/skinradar-site/pricing.html",search:"?tab=prices",hash:"",
      replace:url=>redirects.push(url)
    },
    openLoginDialog:trigger => {triggers.push(trigger); return dialog;},
    sessionStorage:{
      getItem:()=>token, setItem:(_, value)=>{token=value;}, removeItem:()=>{token="";}
    },
    fetch:async url => {
      const path = new URL(url).pathname;
      calls.push(path);
      if (path === "/api/health") return Response.json({ok:true});
      if (path === "/api/me") return new Promise(resolve=>{finishInitial=resolve;});
      assert.equal(path,"/api/billing/checkout");
      return Response.json({error:"Войдите снова"},{status:401});
    }
  });
  const shell = runInContext(read("shell.js") +
    "\n({setCurrentUser, session:workerSession, account:()=>currentAccount, initialAccount, redirectLogin})", ctx);
  const started = runInContext(read("pricing.js"),ctx);
  const login = user => {
    shell.session.save("test-current");
    shell.setCurrentUser(user);
  };
  return {nodes, calls, redirects, triggers, started, shell, login, resolveOld:()=>finishInitial(Response.json({user:free}))};
}

test("Тарифы обновляются после входа в окне. Подключение Pro требует отдельного клика", async () => {
  const {nodes,calls,redirects,triggers,started,login,shell} = pricing();
  await started;
  const btn = nodes.buyPro;
  await btn.onclick();
  assert.deepEqual(triggers,[btn]);
  assert.equal(redirects.length,0);
  login({...free,email_verified:false,email_delivery:"gmail"});
  assert.equal(btn.textContent,"Подтвердить почту");
  assert.equal(nodes.freeSignup.hidden,true);
  login(free);
  assert.equal(btn.textContent,"Попробовать бесплатно");
  assert.equal(nodes.currentFree.hidden,false);
  assert.deepEqual(calls,["/api/health"]);
  await btn.onclick();
  assert.deepEqual(calls,["/api/health","/api/billing/checkout"]);
  assert.deepEqual(triggers,[btn,btn]);
  assert.equal(await shell.account(),null);
  assert.equal(shell.session.read(),"");
  assert.equal(btn.disabled,false);
  assert.equal(btn.textContent,"Войти и попробовать");
  assert.equal(nodes.freeSignup.hidden,false);
  login({...free,pro:true});
  assert.equal(nodes.proNext.hidden,false);
  assert.equal(btn.hidden,true);
  assert.equal(redirects.length,0);
});

test("Поздний ответ начальной проверки не перезаписывает новый вход и тариф", async () => {
  const {nodes,started,shell,login,resolveOld} = pricing({previousSession:true});
  login({...free,pro:true});
  resolveOld();
  await Promise.all([started,shell.initialAccount]);
  assert.equal((await shell.account()).user.pro,true);
  assert.equal(nodes.proNext.hidden,false);
  assert.equal(nodes.buyPro.hidden,true);
});

test("Без модального окна и для защищённых страниц остаётся возврат через login.html", async () => {
  const {nodes,started,redirects,triggers,shell} = pricing({dialog:false});
  await started;
  await nodes.buyPro.onclick();
  shell.redirectLogin();
  assert.equal(triggers.length,1);
  assert.equal(redirects.length,2);
  for (const target of redirects) {
    const url = new URL(target,"https://example.test");
    assert.equal(url.pathname,"/skinradar-site/login.html");
    assert.equal(url.searchParams.get("next"),"/skinradar-site/pricing.html?tab=prices");
  }
});
