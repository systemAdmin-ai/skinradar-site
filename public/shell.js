// На GitHub Pages каталог доступен без авторизации. Ключ сессии отправляется
// только в действующий Worker и только для операций с личным кабинетом.
const API = "https://skinradar-api.notchdeck.workers.dev";
// Встроенный предпросмотр не читает пользовательские сеансы и не меняет их.
const framedSite = window.top !== window.self;
const workerSession = (() => {
  const name = "skinradar-site.session";
  function read() {
    if (framedSite) return "";
    try {
      const current = sessionStorage.getItem(name);
      if (current) return current;
      // При первом посещении сохраняем прежний вход из прошлой версии.
      const prev = localStorage.getItem("sr_token");
      if (prev) {
        sessionStorage.setItem(name, prev);
        localStorage.removeItem("sr_token");
      }
      return prev || "";
    } catch { return ""; }
  }
  function canStore() {
    // Проверяем запись до создания аккаунта, не меняя существующий сеанс.
    const probe = name + ".check";
    try {
      sessionStorage.setItem(probe, "1");
      try { return sessionStorage.getItem(probe) === "1"; }
      finally { sessionStorage.removeItem(probe); }
    } catch { return false; }
  }
  function save(value, registered = false) {
    if (!value || typeof value !== "string") throw new Error("Сервис не подтвердил вход.");
    try {
      sessionStorage.setItem(name, value);
      if (sessionStorage.getItem(name) !== value) throw new Error();
    } catch {
      if (registered) throw Object.assign(
        new Error("Аккаунт создан. Разрешите браузеру хранить данные сайта и войдите с указанным паролем."),
        {accountCreated:true}
      );
      throw new Error("Разрешите хранение данных сайта для входа.");
    }
    try { localStorage.removeItem("sr_token"); } catch {}
  }
  function clear() {
    try { sessionStorage.removeItem(name); } catch {}
    try { localStorage.removeItem("sr_token"); } catch {}
  }
  return {read,save,clear,canStore};
})();

async function api(path, { method = "GET", data, auth = true } = {}) {
  if (method === "GET" && /^\/api\/(?:deals|radar|history|providers)(?:\?|$)/.test(path)) {
    return marketApi(path);
  }
  if (framedSite) {
    if (method === "GET" && path === "/api/me") return null;
    throw new Error("Управление аккаунтом недоступно в предпросмотре.");
  }
  if (path === "/api/logout" && method === "POST") {
    workerSession.clear();
    return {ok:true};
  }
  const signIn = ["/api/login", "/api/register", "/api/mfa/login"];
  const rotate = ["/api/email/verify", "/api/mfa/confirm", "/api/mfa/disable"];
  const recovery = ["/api/password/forgot", "/api/password/reset"];
  const login = method === "POST" && signIn.includes(path);
  const registering = method === "POST" && path === "/api/register";
  if (registering && globalThis.SkinRadarSite?.registrationOpen === false)
    throw new Error("Регистрация временно закрыта. Попробуйте позже.");
  if (registering && !workerSession.canStore()) {
    throw new Error("Чтобы создать аккаунт, разрешите браузеру хранить данные сайта и попробуйте снова.");
  }
  const recover = method === "POST" && recovery.includes(path);
  const routes = {
    GET: ["/api/health","/api/me","/api/wishlist","/api/alerts"],
    POST: [...signIn, ...rotate, ...recovery, "/api/email/send", "/api/mfa/setup", "/api/wishlist", "/api/billing/checkout"]
  };
  if (!routes[method]?.includes(path) && !(method === "DELETE" && /^\/api\/wishlist\/\d+$/.test(path))) {
    throw new Error("Недоступная операция.");
  }
  const privateRoute = !login && !recover && path !== "/api/health";
  const token = auth && privateRoute ? workerSession.read() : "";
  if (privateRoute && !token) throw Object.assign(new Error("Войдите в аккаунт."), {status:401});
  const headers = {};
  if (data) headers["Content-Type"]="application/json";
  if (token) headers.Authorization = "Bearer " + token;
  let res;
  try {
    res = await fetch(API + path, {
      method, headers, credentials:"omit", mode:"cors", redirect:"error", cache:"no-store",
      referrerPolicy:"no-referrer",
      signal:AbortSignal.timeout(["/api/email/send","/api/password/forgot"].includes(path) ? 30000 : 12000),
      body:data ? JSON.stringify(data) : undefined
    });
  } catch (cause) {
    throw Object.assign(new Error("Не удалось связаться с сервисом аккаунтов. Попробуйте позже.",{cause}),{offline:true});
  }
  const result = await res.json().catch(()=>null);
  if (!res.ok) {
    if (res.status===401 && token && token===workerSession.read()) workerSession.clear();
    const changePassword = path === "/api/password/reset" && res.status === 400 && result?.change_password === true;
    throw Object.assign(new Error(result?.error || "Ошибка сервиса аккаунтов."), {status:res.status, changePassword});
  }
  if (!result) throw new Error("Пустой ответ сервиса аккаунтов.");
  // Восстановление пароля не создаёт сессию даже после второго фактора.
  if (recover) {
    if (!result.token && !result.challenge) {
      if (result.ok === true && !result.mfa_required) return {ok:true};
      if (path === "/api/password/reset" && result.mfa_required === true && !result.ok && !data?.factor) {
        return {mfa_required:true};
      }
    }
    throw new Error("Не удалось подтвердить смену пароля. Попробуйте ещё раз.");
  }
  // Запрос второго фактора не создаёт сессию. Идентификатор шага остаётся в замыкании login.js.
  if (result.mfa_required) {
    if (path !== "/api/login" || !result.challenge || typeof result.challenge !== "string" || result.token) {
      throw new Error("Не удалось начать подтверждение входа. Попробуйте снова.");
    }
    return result;
  }
  if (login) workerSession.save(result.token, registering && res.status === 201);
  if (method === "POST" && rotate.includes(path)) {
    // Поздний ответ после выхода не должен открывать старый аккаунт заново.
    if (workerSession.read() !== token) throw new Error("Сеанс изменился. Обновите страницу.");
    workerSession.save(result.token);
  }
  if (path === "/api/health" && result.ok) {
    return {billing_mode:"demo", trial_days:7, telegram_enabled:false, ...result};
  }
  return result;
}

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];



const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const PROV_LABEL = {
  market_csgo: "Market.CSGO", waxpeer: "Waxpeer", lis_skins: "LIS-SKINS",
  skinport: "Skinport", skincash: "SkinCash", skinlab: "SkinLab", tastyrock: "TastyRock",
  csfloat: "CSFloat", steammarket: "Steam", dmarket: "DMarket",
};
const providerLabel = (key) => Object.hasOwn(PROV_LABEL, key) ? PROV_LABEL[key] : key;

// SQLite отдаёт UTC без суффикса. Время с явным смещением уже однозначно.
function quoteDate(ts) {
  if (!ts) return null;
  const raw = String(ts).trim().replace(" ", "T");
  const date = new Date(/[zZ]|[+-]\d{2}:?\d{2}$/.test(raw) ? raw : raw + "Z");
  return Number.isNaN(+date) ? null : date;
}

const timeFormat = new Intl.DateTimeFormat("ru-RU", {
  day:"2-digit", month:"2-digit", hour:"2-digit", minute:"2-digit"
});
function stamp(ts) {
  const d = quoteDate(ts);
  return d ? timeFormat.format(d) : "время неизвестно";
}
function quoteTime(ts) {
  const d = quoteDate(ts);
  if (!d) return '<small class="quote-time">Время неизвестно</small>';
  return `<time class="quote-time" datetime="${d.toISOString()}" title="Местное время">${timeFormat.format(d)}</time>`;
}
function sourceSummary(sources) {
  const n = sources.filter(s => s.status === "fresh").length;
  return sources.length ? `${n} из ${sources.length}` : "—";
}
function coverageHint(coverage) {
  if (!coverage?.total || coverage.with_price == null) return "";
  return "Цены Steam для " + coverage.with_price.toLocaleString("ru-RU") + " из " +
    coverage.total.toLocaleString("ru-RU") + " предметов";
}

// Пропуск цены нельзя превращать в нулевое предложение.
const validNumber = v => v != null && String(v).trim() !== "" && Number.isFinite(Number(v));
const money = v => moneyIn(v, "RUB");
const pct = v => validNumber(v) ? Number(v).toLocaleString("ru-RU", {maximumFractionDigits:1}) + " %" : "—";
const CUR_SIGN = { RUB: "₽", USD: "$", EUR: "€", UAH: "₴", KZT: "₸", CNY: "¥" };
function moneyIn(v, code = "RUB") {
  if (!validNumber(v)) return "—";
  const sign = Object.hasOwn(CUR_SIGN, code) ? CUR_SIGN[code] : "";
  return Number(v).toLocaleString("ru-RU", {maximumFractionDigits:2}) + " " + sign;
}

function externalLink(url, html, classes = "") {
  if (!/^https:\/\//i.test(url)) return html;
  return `<a class="${classes}" href="${esc(url)}" target="_blank" rel="noopener noreferrer">${html}</a>`;
}

function steamCell(it) {
  const url = "https://steamcommunity.com/market/listings/730/" + encodeURIComponent(it.item_name);
  return externalLink(url,"Проверить ↗","steam-link");
}

/* ── шапка ── */
const NAV = [
  ["/skinradar-site/", "Главная", "M3 10 12 3l9 7v11h-6v-8H9v8H3Z"],
  ["/skinradar-site/radar.html", "Радар", "M21.5 10a9.7 9.7 0 1 1-8-7.6M17 12a5 5 0 1 1-5-5m0 5 8-8"],
  ["/skinradar-site/providers.html", "Площадки", "M3 5h7v6H3zM14 5h7v6h-7zM3 15h7v5H3zM14 15h7v5h-7z"],
  ["/skinradar-site/pricing.html", "Тарифы", "m3 7 5-4h8l5 4-9 14Zm0 0h18m-9 14L8 7l4-4 4 4-4 14"],
  ["/skinradar-site/cabinet.html", "Кабинет", "M3 3h7v10H3zM14 3h7v5h-7zM14 12h7v9h-7zM3 17h7v4H3z"],
  ["/skinradar-site/wishlist.html", "Вишлист", "M12 21S2 15 2 8a5.4 5.4 0 0 1 10-2.7A5.4 5.4 0 0 1 22 8c0 7-10 13-10 13Z"],
  ["/skinradar-site/profile.html", "Профиль", "M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM4 21a8 7 0 0 1 16 0Z"],
];
function uiGlyph(path, size=20) {
  return `<svg width="${size}" height="${size}" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="${path}"/></svg>`;
}

// Авторские силуэты, без привязки к оформлению конкретного лота.
// Все контуры и повороты заданы локально. Название влияет только на выбор из списка.
const ITEM_PLATES = [
  [/^AK(?:[- ]?47)?\b/i, 10,
    "M3 32h6v1h6v-8h3l3 8h7l-4-7h4l4 4h16l4-3h4v2h20l5 4h9l5-2h19l2 3v18h-5l-20-10h-8l-1 3 6 14-9 2-7-15h-9l-3-3h-5q-1 13-15 22l-8-10q11-5 12-15H32l-3-3H9v1H3Z M36 32h13v2H36Z M57 33h14v2H57Z M60 40h10v4h-8Z M50 45q-2 7-10 13l2 2q8-6 10-15Z"],
  [/^M4A1|^M4[- ]?S\b/i, 8,
    "M2 32h23v2h5v-8h3l4 5h16l4-3h3v-4h18l3 3v3h4v3h13l4-4h14v21h-5l-11-8H84l-2 3 5 14-9 2-5-14h-9l-1 9-11-1 2-14H37l-4-3h-8v2H2Z M64 27h11l1 3H64Z M38 34h13v2H38Z M66 40h7v4h-8Z M103 37h8v6Z"],
  [/^M4|^Galil\b/i, 10,
    "M4 33h8v1h10v-9h3l5 6h19l3-3h5l3-6h18l2 3v4h3v3h14l4-3h14v20h-5l-12-8H83l-2 3 6 15-10 2-5-15h-9l-4 14-11-3 5-16h-5l-3-2H28l-4-2H12v1H4Z M63 25h12l1 4H61Z M31 33h4v3h-4Z M38 33h4v3h-4Z M45 33h4v3h-4Z M65 39h7v4h-8Z M104 36h7v7Z"],
  [/^AWP\b/i, 10,
    "M3 35h8v1h26v-3h16v-6h-6l-7 3h-4V17h4l7 3h15v-4h6v4h11v-2h9v11h-9v-2h-4v5h12l4 3h7v-4h13v-2h5v24h-5v-3H96l-5-4-1 11h-9l1-12H71v8H60v-9H43l-6-4H11v1H3Z M58 27v6h12v-6Z M50 36h17v2H50Z M74 38h9v4h-8Z M90 38q6-4 10 2v3h-7Z M105 36h5v3h-5Z"],
  [/^SSG|^SCAR|^G3SG/i, 10,
    "M3 34h8v1h24v-4h20v-4h-5l-4 2h-6V18h6l4 2h10v-3h6v3h16v-2h5v10h-6v-1h-6v4h9v3h12l14-4h6v20h-6l-13-6H84l3 12-8 2-5-14H63l-1 9-10-1 1-10H38l-4-3H11v1H3Z M60 27h10v4H60Z M66 38h8v4h-8Z M99 39l11-5v9Z M39 34h11v2H39Z"],
  [/^AUG|^FAMAS\b/i, 8,
    "M6 33h8v1h13v-4h12l5-8h25l2 5h-3v3h17l6-3h22v24h-12l-12-6H77l-2 14-10-2 3-13h-7l-3 12h-8l1-5Q35 55 38 40h-4l-3 10-6-2 2-10H14v1H6Z M48 25l-4 5h17l3-5Z M42 40q-3 10 10 8l2-8Z M82 33h18v3H82Z"],
  [/^SG[- ]?55|^SG\b/i, 8,
    "M3 32h8v1h13v-7h3l3 4h19l5-4h2v-3l-7 1v-9l7 2h9v-2h6v2h8v8l-7-2v4h10l4 5h10l8-3h12v19h-5L95 39H82l4 15-8 3-6-14h-8l-6-3q-1 12-11 20l-8-7q9-6 10-14H31l-4-2H11v1H3Z M61 23v4h6v-4Z M98 35l12-2v10Z M34 32h12v2H34Z M61 37h10v4h-8Z"],
  [/^Desert Eagle|^Deagle\b/i, 9,
    "M15 20h6v-3h4v3h48v-3h8v3l5-2 2 4-6 6 1 4 5 1-2 5-4 1 13 22-4 3H73L63 43H48l-4-7H27l-4-4h-8Z M19 26h41v2H19Z M68 23h3l-3 6h-3Z M74 23h3l-3 6h-3Z M49 35l2 5h10l-3-5h-3l1 3-3-1-1-2Z M73 42l8 15h3l-8-15Z"],
  [/^Glock/i, 9,
    "M22 18h6v-3h4v3h38v-2h7v2h3v12l5 2-2 4h-6l11 25-2 3H68L58 42H42l-4-8H22Z M26 27h28v2H26Z M65 21h2v5h-2Z M70 21h2v5h-2Z M43 34l2 5h12l-2-5h-3l1 4-3-1-1-3Z M66 40l8 18h5l-8-18Z"],
  [/^USP|^Silenced pistol/i, 8,
    "M5 24h34v3h5v-5h3v-3h4v3h35v-3h6v5l5-1-2 5-4 3v3l4 2-2 3-6 1 10 22-16 2-10-20H59l-4-7H44v-6h-5v3H5Z M48 29h26v2H48Z M81 24h3l-2 5h-3Z M87 24h3l-2 5h-3Z M60 36l1 5h9l-2-5h-3l1 3h-2l-1-3Z M76 41h3l7 16h-3Z"],
  [/^R8|^Revolver\b/i, 7,
    "M15 22h7l3-4h4v4h17l5-6h19l4 4 8-3-1 6-4 4 4 6 9 2q7 13 8 25l-18 5-11-22H52l-5-7H16Z M21 27h23v2H21Z M53 21h14v3H53Z M53 27h14v3H53Z M53 35l2 5h12l-3-5h-3v3h-2l-1-3Z"],
  [/^Tec|^CZ75/i, 8,
    "M11 23h8v-4h4v4h28v-4h5v4h19l3-3h6v11l5 3-4 4h-7l7 20-14 3-8-20H53l-1 20-12-1 2-23H28l-4-3H11Z M16 27h4v3h-4Z M23 27h4v3h-4Z M30 27h4v3h-4Z M37 27h4v3h-4Z M54 34v4h8l-2-4Z"],
  [/^P250|^P2000|^Five|^Dual|^Pistol/i, 9,
    "M22 20h3l2-3h4v3h37v-3h7v4l6-2 1 4-6 6 2 3 6 1-1 4-5 1 10 23-17 2-10-20H44l-5-7H27l-5-5Z M26 27h24v2H26Z M62 22h3l-3 6h-3Z M68 22h3l-3 6h-3Z M44 34q1 7 15 6l-2-6h-4l1 4-3-1-1-3Z M67 40h3l8 16h-3Z"],
  [/^P90/i, 7,
    "M7 35h11v-5h14l5-8h24l10 5h35l6 5v21H66l-5-7-14 1-7 7-16-2-5-11H7Z M40 26l-3 4h24l-5-4Z M68 32h32v3H68Z M27 39q6-5 13 0l-4 9-7-1Z M47 37h16l-5 6H46Z M66 41q13-7 13 7H69Z"],
  [/^MP5|^UMP|^PP[- ]?Bizon/i, 8,
    "M4 31h20v-3h5v2h16v-3h22v-3h6v6h11l12-5h14v21h-6l-10-6H79l5 16-11 3-7-15h-9l-4-4q0 12-9 22l-9-6q8-10 7-15H27l-3-2H4Z M30 33h12v2H30Z M53 31h12v2H53Z M55 38h10v4h-7Z M87 35l16-6h3v12l-10-6Z"],
  [/^MAC[- ]?10/i, 7,
    "M13 25h11v-3h5v3h37v-3h5v5h5v3h27l4 3v16h-5V34H76v6h-9l-2 9h-3v18H51V49h-4v-6H34l-4-6h-6v-4H13Z M36 35l2 5h9v-5h-4l1 3h-3l-1-3Z M41 28h20v2H41Z"],
  [/^MP|^SMG|^ПП\b/i, 7,
    "M10 28h12v-5h5v2h24v-3h22v4h4v3h27l4-4h4v20h-8v-9H76l-4 4 1 11H61l-1 14h-9l1-16-4-6H37l-3-5h-3l-1 12h-7l-1-16H10Z M29 29h15v2H29Z M37 36l2 4h10l-1-4Z M60 26h10v2H60Z"],
  [/^Nova|^XM1014|^Shotgun/i, 10,
    "M4 31h7v-3h3v3h58l8 4h8l6-3h20v19h-7L87 41l-5 5-4-2h-9l-5-5H53l-3 3H29l-4-3H9v-4H4Z M31 35h3v4h-3Z M37 35h3v4h-3Z M43 35h3v4h-3Z M70 38l2 3h7l-2-3Z"],
  [/^Sawed-Off|^MAG[- ]?7/i, 10,
    "M9 29h8v-4h3v4h42l5-3h12v3l14 7-1 5-4 1 15 12-10 5-21-16H60l-3-5H44l-3 4H24l-3-4H10Z M25 34h15v3H25Z M62 36v4h8l-2-4Z"],
  [/^M249|^Negev/i, 6,
    "M3 32h8v1h15v-7h4v4h17v-6h5v-5h17l5 4v5h9v4h11l10-4h11v21h-6l-14-9H83l4 13-9 2-5-12h-7v13H44V40H31l-3-3H11v1H3Z M55 22h11l4 6H55Z M33 32h9v3h-9Z M65 37h7v4h-7Z M49 42h12v2H49Z"],
  [/Karambit|Talon|Керамбит/i, -8,
    "M8 63Q7 19 50 21l8-5 5 5q16-2 28 3a14 14 0 1 1-1 20q-4-7-10-3-5-7-11-3-6-6-11-2l-4 6-7-5Q21 39 8 63Z M16 49Q30 30 48 32v2Q28 35 16 49Z M100 26a8 8 0 1 0 .1 0Z M62 26l20 3-1 3-19-3Z"],
  [/Butterfly|Балисонг/i, -14,
    "M3 25q9 7 28 5l20-4 10 5 4-6q28-6 44-1l6 7-7 3q-25-3-45 3l8 3q20-4 41 2l2 7q-20-4-40-1l-11 3-8-7-7-4Q16 49 3 25Z M21 36q11 3 26-2l2 2q-15 6-28 0Z M70 28h7v3h-7Z M83 26h8v3h-8Z M97 26h7v3h-7Z M72 42h7v3h-7Z M86 41h7v3h-7Z M99 43h7v2h-7Z"],
  [/Shadow Daggers/i, -12,
    "M20 58 36 15l13 42-11-3v6l10 1v6H20v-6l12-1v-6Z M30 47l6-20-2 21Z M70 58l16-43 13 42-11-3v6l10 1v6H70v-6l12-1v-6Z M80 47l6-20-2 21Z"],
  [/Bayonet|Штык/i, 10,
    "M3 32q12 4 25-2h10l4 4 3-4 4 4 3-4 4 4 3-4h5v-8h6v9h37l7 4v11l-7 3H70v8h-6v-8H32Q14 46 3 32Z M18 38h16v4H24Z M75 36h5v7h-5Z M85 36h5v7h-5Z M95 36h5v7h-5Z"],
  [/Knife|Kukri|Daggers|^Нож/i, 13,
    "M4 28q17 8 31 5l23-4 5-6 5 7 35-2 10 4v13l-9 4-10-4-11 4-9-2-7 6-7-5H31Q12 43 4 28Z M17 37l40 6-24 1Z M73 34h27v3H73Z M103 38a3 3 0 1 0 .1 0Z"],
  [/Gloves|Hand Wraps|Перчатки/i, -6,
    "M21 57 9 38q-3-6 4-6l10 7-5-22q0-5 6-4l6 17-2-21q2-5 7-2l3 22 2-17q4-5 7 0l-1 19 5-11q5-2 6 3l-5 25-6 11-2 12H23Z M24 43l18-3-2 9-12 1Z M26 60h14v4H26Z M73 60l-9-18-3-18q2-5 7-2l4 10-1-17q3-5 7-1l2 15 3-18q5-4 7 2l-1 18 5-14q6-2 7 4l-5 21 9-6q6-1 5 6L97 60v10H75Z M77 43h17l-3 9-13-2Z M79 60h13v4H79Z"],
  [/^(?:Sticker|Patch|Наклейка)(?:\s*\||$)/i, -10,
    "M60 7a33 33 0 1 0 8 65l25-25A33 33 0 0 0 60 7Z M59 18l6 13 14 2-10 10 2 6-10 4-15 6 3-16-10-10 14-2Z M68 64Q65 47 85 48Z"],
  [/^Music Kit|Музыка/i, 0,
    "M39 18 88 8v43a13 10 0 1 1-7-9V26l-35 7v26a13 10 0 1 1-7-9Z"],
  [/^Graffiti|^Sealed Graffiti|Граффити/i, 11,
    "M53 8h14v9l12 9v43H41V26l12-9Z M47 31h26v3H47Z M50 53l13-14-2 9h9L56 61l2-8Z M24 7l20 5-21 1Z M28 20l16-5-12 9Z"],
  [/^Charm|^Pin|Medal|^Collectible/i, 0,
    "M60 4a11 11 0 0 1 9 18l19 15-7 26-21 12-21-12-7-26 19-15A11 11 0 0 1 60 4Z M60 9a5 5 0 1 1-.1 0Z M60 30l5 11 12 1-9 8 2 12-10-6-10 6 2-12-9-8 12-1Z"],
  [/Case Key|^Key\b/i, -15,
    "M11 40a20 20 0 0 1 38-7h53v15h-9v8h-9v-8h-9v6h-9v-7H49a20 20 0 0 1-38-7Z M29 32a8 8 0 1 0 .1 0Z M55 37h39v3H55Z"],
  [/Case\b|Capsule|Package|Collection|Container|Box\b|Кейс|Контейнер/i, 0,
    "M18 22h23l6-9h26l6 9h23l6 6v32l-6 6H18l-6-6V28Z M49 22h22l-2-4H51Z M17 35h8v4h-8Z M34 35h52v4H34Z M95 35h8v4h-8Z M27 29h5v16h-5Z M88 29h5v16h-5Z M40 48h40v3H40Z M40 56h40v3H40Z"],
  [/Agent|FBI|SWAT|SEAL|Gendarmerie|Guerrilla|Агент/i, 0,
    "M58 6q18 0 18 16v14l-7 11 5 4 19 6 5 15H20l4-15 20-6 5-5-8-11V22Q41 6 58 6Z M45 23h26l-2 6H48Z M44 54l15 11 13-11-6 13H52Z"],
];
const ITEM_MISC = "M60 7 98 28v29L60 75 22 57V28Z M60 14 33 29l27 13 27-13Z M29 35v18l27 13V49Z M91 35 64 49v17l27-13Z";

function skinIcon(itemName) {
  const name = String(itemName).trim().replace(/^(?:★\s*|StatTrak™?\s+|Souvenir\s+)+/i, "");
  const [, angle, path] = ITEM_PLATES.find(([pattern]) => pattern.test(name)) || [null, 0, ITEM_MISC];
  return `<svg class="skin-icon" aria-hidden="true" width="60" height="44" viewBox="0 0 120 80" fill="currentColor" fill-rule="evenodd"><path transform="rotate(${angle} 60 40)" d="${path}"/></svg>`;
}

// Фотографии из каталога Steam. Ссылка не содержит поискового запроса или данных аккаунта.
function skinImage(name, large=false, imageId) {
  const fallback = skinIcon(name);
  if (typeof imageId !== "string" || !/^[a-zA-Z0-9_-]{20,512}$/.test(imageId)) return fallback;
  const size = large ? "512fx384f" : "192fx144f";
  const url = "https://community.akamai.steamstatic.com/economy/image/" + imageId + "/" + size;
  return `<span class="skin-photo" aria-hidden="true" title="Изображение из каталога Steam">
    ${fallback}<img src="${url}" width="${large?512:192}" height="${large?384:144}" alt=""
     referrerpolicy="no-referrer" loading="${large?"eager":"lazy"}" decoding="async">
  </span>`;
}

function photoState(event) {
  const img = event.target;
  if (!(img instanceof HTMLImageElement) || !img.parentElement?.classList.contains("skin-photo")) return;
  if (event.type === "load" && img.naturalWidth) img.parentElement.classList.add("loaded");
  else {
    img.parentElement.classList.remove("loaded");
    img.remove();
  }
}
document.addEventListener("load", photoState, true);
document.addEventListener("error", photoState, true);

function navItem([href,label,icon], active, side=false) {
  const selected = href===active;
  const privateLink = NAV.slice(4).some(([url]) => url === href);
  return `<a href="${href}"${privateLink ? " data-account-nav" : ""} class="${selected?'active':''}"${selected?' aria-current="page"':''}>${side ? uiGlyph(icon,18) : ""}${label}</a>`;
}
let menuListeners;
function renderTop(active = "", me = null) {
  const host = $("#topbar");
  if (!host) return;
  menuListeners?.abort();
  menuListeners = new AbortController();
  const {signal} = menuListeners;
  const authed = Boolean(me?.user);
  const main = $("main");
  if (main && !main.id) main.id = "content";
  const nav = authed ? NAV : NAV.slice(0,4);
  host.className = "top";
  host.innerHTML = `
    <a class="skip-link" href="#${main?.id || "top"}">Перейти к содержимому</a>
    <div class="top-inner">
      <a class="logo" href="/skinradar-site/" translate="no"><svg width="37" height="37" aria-hidden="true" viewBox="0 0 42 42" fill="none">
 <path d="M37.6 15a17.6 17.6 0 1 1-10-10.4M30.6 20a9.7 9.7 0 1 1-9-8.7" stroke="currentColor" stroke-width="3.5"/>
 <path d="m21 21 15-15" stroke="var(--accent)" stroke-width="3.5"/>
 <circle cx="21" cy="21" r="3.8" fill="var(--accent)"/><circle cx="35" cy="7" r="3.4" fill="var(--accent)"/>
</svg><span>Skin<b>Radar</b></span></a>
      <button type="button" class="ghost menu-toggle" aria-label="Меню" aria-controls="primaryNav" aria-expanded="false">
        ${uiGlyph("M3 6h18M3 12h18M3 18h18")}
      </button>
      <nav class="mainnav" id="primaryNav" aria-label="Основная навигация">
        ${nav.map(entry=>navItem(entry,active)).join("")}
        ${authed ? "" : '<a class="mobile-signup" href="/skinradar-site/login.html?mode=signup">Создать аккаунт</a>'}
      </nav>
      <div class="top-actions">
        <button id="themeToggle" class="ghost theme-toggle" type="button" aria-label="Тёмная тема" aria-pressed="false" hidden>
          <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path class="moon" d="M21 12.8A9 9 0 1 1 11.2 3 7 7 0 0 0 21 12.8Z"/>
            <g class="sun"><circle cx="12" cy="12" r="4.3"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42"/></g>
          </svg>
        </button>
        ${authed
          ? `<a href="/skinradar-site/profile.html" class="user-link"><span class="visually-hidden">Мой профиль</span><span class="avatar" aria-hidden="true">${esc(me.user.email?.charAt(0).toUpperCase())}</span><span class="who" id="whoami"></span></a><button type="button" class="ghost" id="logout" aria-label="Выйти" title="Выйти">${uiGlyph("M10 4H4v16h6m-1-8h12m-5-5 5 5-5 5",18)}<span>Выйти</span></button>`
          : `<a class="ghost btn-like" href="/skinradar-site/login.html">Войти</a>
             <a class="primary btn-like" href="/skinradar-site/login.html?mode=signup">Создать аккаунт</a>`}
      </div>
    </div>`;
  if (typeof bindThemeToggle === "function") bindThemeToggle($("#themeToggle", host));
  const toggle = $(".menu-toggle", host);
  function showNav(open) {
    toggle.setAttribute("aria-expanded", String(open));
    host.classList.toggle("menu-open", open);
  }
  matchMedia("(min-width:1100px)").addEventListener("change",()=>showNav(false),{signal});
  toggle.addEventListener("click", () => showNav(!host.classList.contains("menu-open")));
  host.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && host.classList.contains("menu-open")) {
      showNav(false);
      toggle.focus();
    }
  },{signal});
  const closeOutside = (event) => {
    if (!host.contains(event.target) && host.classList.contains("menu-open")) showNav(false);
  };
  document.addEventListener("pointerdown", closeOutside, {signal});
  document.addEventListener("focusin", closeOutside, {signal});
  $("#logout")?.addEventListener("click", logout);
  const who = $("#whoami");
  if (who) who.textContent = me?.user?.email || "";
  globalThis.SkinRadarSite?.navigation();
}

async function logout() {
  try {
    await api("/api/logout", {method:"POST", data:{}});
    location.replace("/skinradar-site/");
  } catch (ex) { alert("Не удалось выйти. " + ex.message); }
}

/* Защита страницы: без валидного токена — на /login с возвратом назад. */
async function requireAuth(request = api("/api/me")) {
  try {
    return await request;
  } catch (ex) {
    if (ex.status === 401) { return redirectLogin(); }
    throw ex;
  }
}

function redirectLogin(trigger) {
  if (trigger && typeof openLoginDialog === "function" && openLoginDialog(trigger)) return null;
  const section = location.pathname === "/skinradar-site/profile.html" && location.hash === "#security" ? "#security" : "";
  const back = encodeURIComponent(location.pathname + location.search + section);
  location.replace(`/skinradar-site/login.html?next=${back}`);
  return null;
}

function note(msg, kind = "err") {
  const box = $("#note");
  if (!box) return;
  box.textContent = msg || "";
  box.className = msg ? `note ${kind}` : "note";
}

/* Боковое меню внутренних страниц. */
function renderSidenav(active = "") {
  const host = $("#sidenav");
  if (!host) return;
  host.className = "sidenav";
  document.body.classList.add("has-sidenav");
  const help = [
    ["/skinradar-site/#features","Как выбрать лот","M4 5c4-2 6-1 8 0 2-1 4-2 8 0v15c-4-2-6-1-8 0-2-1-4-2-8 0zM12 5v15"],
    ["/skinradar-site/#faqTitle","Вопросы","M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM9 9a3 3 0 1 1 4 3c-1 .4-1 1-1 2m0 3v.2"]
  ];
  host.innerHTML = [...NAV.slice(4),...help].map(entry=>navItem(entry,active,true)).join("");
}

const initialAccount = api("/api/me");
let currentAccount = initialAccount.catch(() => null);
const accountListeners = new Set();
function watchAccount(listener) {
  accountListeners.add(listener);
  const pending = currentAccount;
  pending.then(me => {
    // Вход мог завершиться раньше первоначальной проверки сессии.
    if (pending === currentAccount) listener(me);
  });
}
function setCurrentUser(user) {
  const me = user ? {user} : null;
  currentAccount = Promise.resolve(me);
  for (const listener of accountListeners) listener(me);
}
watchAccount(me => renderTop(document.body.dataset.page || "", me));
window.addEventListener("pageshow", e => { if (e.persisted) location.reload(); });
renderSidenav(document.body.dataset.page || "");

const validEmail = email => email.length <= 254 && /^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(email);
// Почтовый контракт Worker (src/mail.mjs). Не ограничиваем вход в старые аккаунты.
function validSignupEmail(address) {
  if (typeof address !== "string" || address.length > 254 || /[^\x21-\x7e]/.test(address)) return false;
  const [local, domain, extra] = address.split("@");
  if (extra !== undefined || !domain || !local || local.length > 64 ||
      !/^[a-z0-9_+.%'-]+$/i.test(local) || /(^\.|\.\.|\.$)/.test(local)) return false;
  return /\.[a-z]{2,63}$/i.test(domain) &&
    domain.split(".").every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label));
}
const validPassword = password => {
  const length = Array.from(password.normalize()).length;
  return length >= 15 && length <= 128;
};

async function registerAccount(email, password) {
  if (!validSignupEmail(email)) throw new Error("Проверьте адрес электронной почты.");
  return api("/api/register", {method:"POST", data:{email, password}, auth:false});
}

// Разрешаем возвращение только к известным страницам этого проекта.
function accountDestination(params = new URLSearchParams(location.search)) {
  const next = params.get("next") || "";
  const match = /^\/(?:skinradar-site\/)?(radar|profile|pricing|wishlist|cabinet)(?:\.html)?([?#].*)?$/.exec(next);
  return match ? "/skinradar-site/"+match[1]+".html"+(match[2]||"") : "/skinradar-site/cabinet.html";
}

function signupDestination(result, params = new URLSearchParams()) {
  const next = accountDestination(params);
  if (result.user?.email_verified !== false) return next;
  const back = params.has("next") ? "?next=" + encodeURIComponent(next) : "";
  return "/skinradar-site/profile.html" + back + "#security";
}
