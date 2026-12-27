import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import test from "node:test";
import assert from "node:assert/strict";

const read = file => readFileSync(new URL("../public/" + file, import.meta.url), "utf8");

test("Публичные разделы подключают окно после общей логики, прямая форма остаётся самостоятельной", () => {
  for (const page of ["index", "pricing", "providers", "radar"]) {
    const html = read(page + ".html");
    assert.match(html, /href="signup\.css\?/);
    assert.match(html, /src="shell\.js\?[^"]+"[\s\S]*src="signup\.js\?/);
  }
  assert.doesNotMatch(read("login.html"), /src="signup\.js/);
  assert.match(read("shell.js"), /href="\/skinradar-site\/login\.html\?mode=signup"/);
});

test("Перехват кликов оставляет переходы в новой вкладке, внешние ссылки и вход браузеру", () => {
  const origin = "https://systemadmin-ai.github.io";
  const signup = origin + "/skinradar-site/login.html?mode=signup";
  let listener;
  class HTMLAnchorElement {
    constructor(href) {this.href = href;}
    hasAttribute() {return false;}
    closest() {return this;}
  }
  const context = {
    URL, HTMLAnchorElement, location:{origin}, matchMedia:()=>({matches:false}),
    document:{addEventListener(type, cb) {if (type === "click") listener = cb;}},
    // Уже открытое окно должно поглотить только повторный обычный клик.
    $:selector => selector === "#signupDialog" ? {} : null
  };
  runInNewContext(read("signup.js"), context);
  assert.equal(listener, undefined);
  context.HTMLDialogElement = class {showModal() {}};
  runInNewContext(read("signup.js"), context);
  const intercepted = (href,options={}) => {
    let blocked = false;
    listener({button:0,target:new HTMLAnchorElement(href),preventDefault() {blocked=true;},...options});
    return blocked;
  };
  assert.equal(intercepted(signup),true);
  for (const key of ["ctrlKey","metaKey","shiftKey","altKey","defaultPrevented"]) {
    assert.equal(intercepted(signup,{[key]:true}),false);
  }
  assert.equal(intercepted(signup,{button:1}),false);
  assert.equal(intercepted(signup.split("?")[0]),false);
  assert.equal(intercepted(signup.replace(origin,"https://external.example")),false);
  assert.equal(intercepted(signup.replace("skinradar-site","another-project")),false);
});

test("Ссылка создания аккаунта на тарифах доступна только гостю даже при сбое проверки тарифов", async () => {
  assert.match(read("pricing.html"),/id="freeSignup" hidden/);
  for (const me of [null, {user:{pro:false}}, {user:{pro:true}}]) {
    const signup = {hidden:true};
    const nodes = {"#freeSignup":signup,"#freeNote":{},"#buyPro":{},"#proNote":{}};
    await runInNewContext(read("pricing.js"), {
      $: selector => nodes[selector],
      currentAccount: Promise.resolve(me),
      api:async()=>{throw new Error("Сбой");}
    });
    assert.equal(signup.hidden,!!me);
    assert.equal(nodes["#buyPro"].hidden,true);
  }
});
