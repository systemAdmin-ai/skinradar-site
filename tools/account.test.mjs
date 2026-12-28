import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import test from "node:test";
import assert from "node:assert/strict";

const read = file => readFileSync(new URL("../public/" + file, import.meta.url), "utf8");

function account() {
  const values = new Map(), calls = [], queue = [];
  const sessionStorage = {
    getItem: key => values.get(key),
    setItem: (key, value) => values.set(key, value),
    removeItem: key => values.delete(key)
  };
  const ctx = {
    URLSearchParams, AbortSignal, sessionStorage,
    localStorage: {getItem: () => null, removeItem: () => {}},
    document: {body:{dataset:{}}, querySelector:()=>null, addEventListener() {}},
    window: {addEventListener() {}},
    location: {search:""},
    fetch: async (url, opts) => {
      const prefix = "https://skinradar-api.notchdeck.workers.dev";
      assert(url.startsWith(prefix + "/api/"));
      calls.push({path:url.substring(prefix.length), ...opts});
      const {status = 200, json} = queue.shift();
      return {ok:status<300, status, json:async()=>json};
    }
  };
  const shell = runInNewContext(read("shell.js") +
    "\n({api,session:workerSession,accountDestination,validEmail,validSignupEmail,validPassword,registerAccount,signupDestination})", ctx);
  const post = (path, data={}) => shell.api("/api/" + path, {method:"POST", data});
  return {...shell, post, calls, queue, values, sessionStorage, location:ctx.location};
}

test("Регистрация проверяет адрес по правилам почтового сервиса, вход сохраняет совместимость", async () => {
  const {validEmail, validSignupEmail, registerAccount, calls} = account();
  for (const address of ["mail+test@example.test", "O'Neil@a-b.example", "a".repeat(64)+"@example.test"])
    assert(validSignupEmail(address));
  for (const address of ["", "mail@@example.test", "mail @example.test", "a".repeat(250)+"@foo.com",
    "a".repeat(65)+"@foo.com", "a@"+"b".repeat(64)+".test", "a..b@example.test", ".a@example.test",
    "a.@example.test", "a@-example.test", "a@example-.test", "почта@example.test", "a@foo.c"]) {
    assert(!validSignupEmail(address));
    await assert.rejects(registerAccount(address, "local synthetic password"), /адрес/);
  }
  assert.equal(calls.length, 0);
  assert(validEmail("a..b@example.test"));
});

test("Обе формы регистрации проверяют длину пароля после нормализации Unicode", () => {
  const {validPassword} = account();
  assert(!validPassword("😀".repeat(14)));
  assert(validPassword("😀".repeat(15)));
  assert(!validPassword("e\u0301".repeat(14)));
  assert(validPassword("e\u0301".repeat(128)));
  assert(!validPassword("x".repeat(129)));
});

test("При недоступном хранилище регистрация не уходит на сервер и не меняет прежний сеанс", async () => {
  for (const failure of ["blocked", "ignored", "unreadable"]) {
    const {registerAccount, sessionStorage, session, calls, values} = account();
    session.save("previous");
    const blocked = () => { throw new Error("blocked"); };
    if (failure === "unreadable") sessionStorage.getItem = blocked;
    else sessionStorage.setItem = failure === "blocked" ? blocked : () => {};
    await assert.rejects(registerAccount("test@example.test", "local synthetic password"), /Чтобы создать аккаунт/);
    assert.equal(calls.length, 0);
    assert.deepEqual([...values], [["skinradar-site.session", "previous"]]);
  }
});

test("Если браузер не сохранил сеанс после 201, пользователь узнаёт о создании аккаунта", async () => {
  for (const failure of ["blocked", "ignored"]) {
    const {registerAccount, sessionStorage, calls, values, queue} = account();
    const set = sessionStorage.setItem;
    sessionStorage.setItem = (key, value) => {
      if (key !== "skinradar-site.session") return set(key, value);
      if (failure === "blocked") throw new Error("blocked");
    };
    queue.push({status:201, json:{token:"fixture", user:{email_verified:false}}});
    const request = registerAccount("test@example.test", "local synthetic password");
    assert.equal(calls.length, 1);
    assert.equal(values.size, 0);
    await assert.rejects(request, {accountCreated:true, message:/Аккаунт создан.*войдите/});
    assert.equal(calls.length, 1);
    assert.equal(values.size, 0);
  }
});

test("Настройки сервера имеют приоритет над совместимыми значениями для прежнего API", async () => {
  const {api, queue} = account();
  const settings = {ok:true, billing_mode:"off", trial_days:0, telegram_enabled:true};
  queue.push({json:settings}, {json:{ok:true}});
  assert.deepEqual({...await api("/api/health")}, settings);
  assert.deepEqual({...await api("/api/health")}, {ok:true, billing_mode:"demo", trial_days:7, telegram_enabled:false});
});

test("Регистрация отправляет данные в Worker без прежней сессии и принимает только успешный вход", async () => {
  const {session, registerAccount, calls, queue} = account();
  const email = "test@example.test", password = "local synthetic password";
  session.save("old");
  queue.push({json:{mfa_required:true, token:"bad", challenge:"unexpected"}});
  await assert.rejects(registerAccount(email, password));
  assert.equal(session.read(), "old");
  queue.push({status:201, json:{token:"new", user:{email_verified:false}}});
  const result = await registerAccount(email, password);
  assert.equal(result.user.email_verified, false);
  assert.equal(session.read(), "new");
  for (const req of calls) {
    assert.equal(req.path, "/api/register");
    assert.equal(req.method, "POST");
    assert.equal(req.headers.Authorization, undefined);
    assert.equal(req.redirect, "error");
    assert.deepEqual(JSON.parse(req.body), {email, password});
  }
});

test("Регистрация сохраняет только разрешённый next из ссылки, без наследования запроса текущей страницы", () => {
  const {signupDestination, location} = account();
  const unverified = {user:{email_verified:false}}, verified = {user:{email_verified:true}};
  location.search = "?next=/wishlist";
  assert.equal(signupDestination(unverified), "/skinradar-site/profile.html#security");
  assert.equal(signupDestination(verified), "/skinradar-site/cabinet.html");
  for (const [next, expected] of [
    ["/pricing", "/skinradar-site/pricing.html"],
    ["/radar?q=AK%20Redline&min=500", "/skinradar-site/radar.html?q=AK%20Redline&min=500"],
    ["//example.test", "/skinradar-site/cabinet.html"],
    ["https://example.test", "/skinradar-site/cabinet.html"]
  ]) {
    const params = new URLSearchParams({mode:"signup", next});
    assert.equal(signupDestination(verified, params), expected);
    assert.equal(signupDestination(unverified, params),
      "/skinradar-site/profile.html?next=" + encodeURIComponent(expected) + "#security");
  }
});

test("При входе с 2FA сессию создаёт только второй шаг", async () => {
  const {api,post,session,calls,queue,values} = account();
  const challenge = "demo-challenge";
  queue.push({json:{mfa_required:true, challenge}});
  const first = await post("login");
  assert.equal(first.challenge, challenge);
  assert.equal(values.size, 0);
  await assert.rejects(api("/api/me"), {status:401});
  assert.equal(calls.length, 1);
  queue.push({status:400,json:{error:"Повторите ввод."}}, {json:{token:"demo-session"}});
  await assert.rejects(post("mfa/login", {challenge,code:"invalid"}), {status:400});
  assert.equal(values.size, 0);
  await post("mfa/login", {challenge,code:"fixture"});
  assert.equal(session.read(), "demo-session");
  for (const call of calls) {
    assert.equal(call.headers.Authorization, undefined);
    assert.equal(call.credentials, "omit");
    assert.equal(call.cache, "no-store");
    assert.equal(call.redirect, "error");
    assert.equal(call.referrerPolicy, "no-referrer");
    assert(!call.path.includes(challenge));
  }
});

test("Неожиданный токен вместе с запросом второго фактора отклоняется", async () => {
  const {post,values,queue} = account();
  queue.push({json:{mfa_required:true,challenge:"demo",token:"demo-session"}});
  await assert.rejects(post("login"));
  assert.equal(values.size, 0);
});

test("Подтверждение почты, включение и отключение 2FA заменяют сессию", async () => {
  const {post,session,calls,queue} = account();
  session.save("v0");
  const steps = ["email/send","email/verify","mfa/setup","mfa/confirm","mfa/disable"];
  for (const [index, path] of steps.entries()) {
    const rotates = [1,3,4].includes(index);
    const before = session.read();
    const after = rotates ? "v"+(index+1) : before;
    queue.push({json:rotates ? {token:after} : {ok:true}});
    await post(path);
    assert.equal(session.read(), after);
    assert.equal(calls.at(-1).headers.Authorization, "Bearer " + before);
  }
  queue.push({status:400,json:{error:"Неверный код."}});
  await assert.rejects(post("mfa/setup"), {status:400});
  assert.equal(session.read(), "v5");
  queue.push({status:401,json:{error:"Войдите снова."}});
  await assert.rejects(post("email/send"), {status:401});
  assert.equal(session.read(), "");
});

test("Ответ после выхода не восстанавливает завершённую сессию", async () => {
  const {post,session,queue} = account();
  session.save("old");
  queue.push({json:{token:"late"}});
  const pending = post("email/verify");
  await post("logout");
  await assert.rejects(pending);
  assert.equal(session.read(), "");
});

test("После проверки возврат возможен только на известные страницы SkinRadar", () => {
  const {location,accountDestination} = account();
  for (const value of ["//example.test", "https://example.test", "/login", "/profile/../"]) {
    location.search = "?next=" + encodeURIComponent(value);
    assert.equal(accountDestination(), "/skinradar-site/cabinet.html");
  }
  location.search = "?next=%2Fpricing";
  assert.equal(accountDestination(), "/skinradar-site/pricing.html");
});

test("Генератор QR работает без DOM и сети, адрес в разметку не записывается", () => {
  const matrix = runInNewContext(read("qr-encoder.js") + "\nencodeQrMatrix", {});
  const image = matrix("otpauth://totp/SkinRadar%3Atest?secret=EXAMPLE&issuer=SkinRadar");
  assert(image.length>=21 && image.length<=177);
  assert(image.every(row => row.length === image.length && row.every(v=>typeof v==="boolean")));
  assert(!read("profile.html").includes("otpauth:"));
  assert(!read("security.js").includes("fetch("));
});

test("Восстановление пароля доступно без сессии и не создаёт её", async () => {
  const {post,values,calls,queue} = account();
  const data = {email:"user@example.test", code:"00000000", password:"synthetic example password"};
  queue.push({json:{ok:true}}, {json:{mfa_required:true}}, {json:{ok:true}});
  assert.equal((await post("password/forgot", {email:data.email})).ok, true);
  assert.equal((await post("password/reset", data)).mfa_required, true);
  assert.equal((await post("password/reset", {...data, factor:"000000"})).ok, true);
  assert.equal(values.size,0);
  assert.deepEqual(calls.map(c=>c.path), ["/api/password/forgot","/api/password/reset","/api/password/reset"]);
  for (const call of calls) {
    assert.equal(call.method,"POST");
    assert.equal(call.credentials,"omit");
    assert.equal(call.redirect,"error");
    assert.equal(call.referrerPolicy,"no-referrer");
    assert.equal(call.cache,"no-store");
    assert.equal(call.headers.Authorization,undefined);
  }
  assert.deepEqual(JSON.parse(calls[0].body), {email:data.email});
  assert.deepEqual(JSON.parse(calls[1].body), data);
  assert.deepEqual(JSON.parse(calls[2].body), {...data,factor:"000000"});
});

test("Восстановление не отправляет имеющийся токен и отклоняет неожиданный ответ", async () => {
  const {post,session,calls,queue} = account();
  session.save("existing");
  for (const [method, json, data] of [
    ["forgot", {mfa_required:true}],
    ["reset", {ok:true,token:"unexpected"}],
    ["reset", {ok:true,mfa_required:true}],
    ["reset", {mfa_required:true}, {factor:"submitted"}],
    ["reset", {}]
  ]) {
    queue.push({json});
    await assert.rejects(post("password/"+method, data));
    assert.equal(calls.at(-1).headers.Authorization, undefined);
    assert.equal(session.read(),"existing");
  }
  for (const status of [400,429]) {
    queue.push({status, json:{error:"Повторите позже."}});
    await assert.rejects(post("password/reset"),{status});
    assert.equal(session.read(),"existing");
  }
  queue.push({status:400, json:{error:"Укажите другой пароль.", change_password:true}});
  await assert.rejects(post("password/reset"),{status:400,changePassword:true});
});

test("Коды и новый пароль не попадают в URL через HTML-формы", () => {
  const html = read("login.html");
  assert(html.includes("form-action 'none'"));
  for (const form of ["forgotForm", "resetForm", "resetFactorForm"]) {
    const markup = read("login.js").split('<form id="' + form + '"')[1].split('</form>')[0];
    assert.match(markup,/method="post"/);
    assert(!markup.includes('name='));
  }
  assert(!/\b(?:localStorage|sessionStorage|console)\b/.test(read("login.js")));
});
