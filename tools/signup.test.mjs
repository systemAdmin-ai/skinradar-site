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
  const poster = read("index.html").match(/src="[^"]+\/scene\/still\.png[^"]*"/);
  assert.ok(poster && read("signup.js").includes(poster[0]), "Кейс должен использовать кэш главной страницы");
  assert.match(read("shell.js"), /href="\/skinradar-site\/login\.html\?mode=signup"/);
});

test("Перехват кликов оставляет переходы в новой вкладке, внешние ссылки и другие страницы браузеру", () => {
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
  assert.equal(intercepted(signup.split("?")[0]),true);
  assert.equal(intercepted(signup.replace("mode=signup","mode=reset")),false);
  assert.equal(intercepted(signup.split("?")[0],{metaKey:true}),false);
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
      currentAccount: Promise.resolve(me), watchAccount: listener => listener(me),
      api:async()=>{throw new Error("Сбой");}
    });
    assert.equal(signup.hidden,!!me);
    assert.equal(nodes["#buyPro"].hidden,true);
  }
});

test("Обе формы реагируют на повтор кнопки, ввод и отправку с клавиатуры, учитывая уменьшение движения", () => {
  for (const page of ["index","pricing","providers","radar","login"]) {
    assert.match(read(page+".html"), /src="auth-motion\.js\?/);
  }
  const listeners = {};
  const motion = {matches:false, addEventListener(_, cb) {this.change = cb;}};
  class Element {
    effects = [];
    animate(frames) {
      const effect = {frames,cancel(){this.cancelled=true; this.oncancel();}};
      this.effects.push(effect);
      return effect;
    }
  }
  runInNewContext(read("auth-motion.js"), {
    Element, matchMedia:()=>motion, getComputedStyle:()=>({rotate:"10deg",translate:"0 -2%",scale:"1"}),
    document:{addEventListener(type, cb) {listeners[type] = cb;}}
  });

  const dial = new Element(), item = new Element(), button = new Element();
  item.matches = selector => selector === ".join-case";
  const root = {querySelector:selector => selector.includes(".join-sweep") ? dial : item};
  button.closest = () => root;
  button.matches = () => false;
  const click = () => listeners.click({target:{closest:()=>button}});
  click();
  click();
  for (const node of [dial,item,button]) {
    assert.equal(node.effects.length,2);
    assert.ok(node.effects[0].cancelled);
  }
  assert.equal(dial.effects[1].frames[0].rotate,"10deg");
  for (const node of [dial,item,button]) node.effects[1].onfinish();

  const input = {matches:()=>true, closest:()=>root, get value(){throw Error("Анимация не должна читать пароль");}};
  listeners.input({target:input});
  listeners.input({target:input});
  assert.equal(dial.effects.length,3);
  const form = {closest:()=>root,querySelector:selector => selector.includes("invalid") ? input : button};
  listeners.submit({target:form});
  listeners.submit({target:form});
  assert.equal(dial.effects.length,5);
  assert.equal(item.effects.length,5);

  motion.matches = true;
  motion.change();
  assert.ok(dial.effects.at(-1).cancelled);
  click();
  listeners.input({target:input});
  listeners.submit({target:form});
  assert.equal(dial.effects.length,5);
});
