import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import test from "node:test";
import {runInNewContext} from "node:vm";

const read = file => readFileSync(new URL("../public/" + file, import.meta.url), "utf8");
const email = "test@example.test";
const next = "/skinradar-site/wishlist.html";

// Use the login markup, session handling and routing. No browser, timers or network.
function login({verified = false, delivery = "gmail", mfa = false, search = "?next=/wishlist"} = {}) {
  const html = read("login.html") + read("login.js");
  const fields = {}, calls = [], redirects = [];
  const querySelectorAll = sel => sel.split(",").map(s => fields[s.trim().slice(1)]).filter(Boolean);
  for (const [tag, name, id] of html.matchAll(/<(\w+)[^<>]*\bid=["']([^"']+)["'][^<>]*>/g)) {
    if (id === "topbar") continue;
    fields[id] = {
      hidden: /\shidden\b/.test(tag), disabled: /\sdisabled\b/.test(tag), dataset: {}, value: "",
      tagName: name.toUpperCase(), classList: {add() {}, remove() {}, toggle() {}, contains: () => false}, querySelectorAll,
      addEventListener(type, fn) { this["on" + type] = fn; },
      focus() {}, reset() {}, setAttribute() {}, removeAttribute() {}
    };
  }
  Object.assign(fields.loginForm, {email:{value:email.toUpperCase()}, password:{value:"local synthetic password"}});
  const document = {insertAdjacentHTML() {}, body:{dataset:{}}, addEventListener() {}, querySelectorAll,
    querySelector: sel => sel === ".auth-content" ? document : fields[sel.slice(1)]};
  let token = "";
  const ctx = {
    document, URLSearchParams, AbortSignal, window:{addEventListener() {}}, addEventListener() {},
    setInterval: () => 1, clearInterval() {},
    location:{search, replace: path => redirects.push(path)},
    sessionStorage:{getItem: () => token, setItem: (_, v) => {token = v;}, removeItem: () => {token = "";} },
    fetch: async (url, opts) => {
      const path = new URL(url).pathname;
      calls.push(path);
      const user = {email, email_verified:verified, email_delivery:delivery};
      if (mfa && path === "/api/login") return Response.json({mfa_required:true, challenge:"test"});
      if (path === "/api/email/send") return Response.json({ok:true});
      if (path === "/api/email/verify") {
        return JSON.parse(opts.body).code === "01234567"
          ? Response.json({token:"renewed", user:{...user, email_verified:true}})
          : Response.json({error:"Неверный код."}, {status:400});
      }
      return Response.json({token:"initial", user});
    }
  };
  for (const [, file] of html.matchAll(/<script\s+src=["']([^"'?]+\.js)/g)) {
    if (file !== "theme.js") runInNewContext(read(file), ctx, {filename:file});
  }
  async function act(field, event = "click") {
    assert(!field.disabled && !field.hidden);
    return field["on" + event]({preventDefault() {}});
  }
  return {fields, calls, redirects, act, submit: () => act(fields.loginForm, "submit")};
}

test("После входа можно подтвердить почту без перехода в профиль и автоматической отправки", async () => {
  const {fields, calls, redirects, act, submit} = login();
  await submit();
  assert.equal(fields.emailPrompt.hidden, false);
  assert.equal(fields.kvEmail.textContent, email);
  assert.deepEqual(calls, ["/api/login"]);
  const sending = act(fields.sendEmailCode);
  assert(fields.skipEmail.disabled && fields.sendEmailCode.disabled);
  await sending;
  assert(fields.sendEmailCode.disabled);
  fields.emailCode.value = "123";
  await act(fields.emailForm, "submit");
  assert.deepEqual(calls, ["/api/login", "/api/email/send"]);
  fields.emailCode.value = "12345678";
  await act(fields.emailForm, "submit");
  assert(fields.emailNote.textContent);
  assert.deepEqual(redirects, []);
  fields.emailCode.value = "01234567";
  await act(fields.emailForm, "submit");
  assert.deepEqual(calls, ["/api/login", "/api/email/send", "/api/email/verify", "/api/email/verify"]);
  assert.deepEqual(redirects, [next]);
});

for (const verified of [false, true]) {
  test("Проверка почты только после 2FA, почта " + (verified ? "подтверждена" : "не подтверждена"), async () => {
    const {fields, calls, redirects, act, submit} = login({mfa:true, verified});
    await submit();
    assert(fields.emailPrompt.hidden && !fields.challengeForm.hidden);
    assert.deepEqual(redirects, []);
    fields.loginCode.value = "123456";
    await act(fields.challengeForm, "submit");
    assert.equal(fields.emailPrompt.hidden, verified);
    if (!verified) {
      assert.deepEqual(redirects, []);
      await act(fields.skipEmail);
    }
    assert.deepEqual(redirects, [next]);
    assert.deepEqual(calls, ["/api/login", "/api/mfa/login"]);
  });
}

test("Пропуск игнорирует внешний next. Ввести имеющийся код можно без нового письма", async () => {
  const {fields, calls, redirects, act, submit} = login({search:"?next=//example.test"});
  await submit();
  await act(fields.haveEmailCode);
  assert.equal(fields.emailForm.hidden, false);
  await act(fields.skipEmail);
  assert.deepEqual(redirects, ["/skinradar-site/cabinet.html"]);
  assert.deepEqual(calls, ["/api/login"]);
});

test("Подтверждённая почта и отключённая доставка ведут сразу в next, регистрация в профиль", async () => {
  for (const [options, path, target] of [
    [{verified:true}, "/api/login", next],
    [{delivery:"disabled"}, "/api/login", next],
    [{search:"?mode=signup"}, "/api/register", "/skinradar-site/profile.html#security"]
  ]) {
    const {fields, calls, redirects, submit} = login(options);
    await submit();
    assert.deepEqual(calls, [path]);
    assert(fields.emailPrompt.hidden);
    assert.deepEqual(redirects, [target]);
  }
});
