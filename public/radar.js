/* SkinRadar — радар: фильтры, выдача, постраничная догрузка. */

const el = {
  q: $("#fq"), cat: $("#fcat"), weapon: $("#fweapon"), wear: $("#fwear"),
  quality: $("#fquality"), provider: $("#fprovider"), min: $("#fmin"), max: $("#fmax"),
  sort: $("#fsort"), body: $("#radarBody"), more: $("#more"), shown: $("#shown"),
  total: $("#total"), pool: $("#poolNote"), empty: $("#emptyHint"),
};

const CAT_LABEL = {
  weapon: "оружие", knife: "нож", gloves: "перчатки", sticker: "наклейка",
  graffiti: "граффити", agent: "агент", container: "кейс", other: "прочее",
};
const nouns = new Intl.PluralRules("ru");
const PAGE = 50;
const results = new Map();
let requestId = 0;
const state = { offset: 0, total: 0, rendered: 0, busy: false };

function readUrl() {
  const p = new URLSearchParams(location.search);
  el.q.value = p.get("q") || "";
  state.exact = p.get("exact")==="1" ? el.q.value : "";
  el.cat.value = p.get("category") || "";
  el.wear.value = p.get("wear") || "";
  el.min.value = p.get("min") || "";
  el.max.value = p.get("max") || "";
  el.sort.value = p.get("sort") || "price_asc";
  for (const select of [el.cat, el.wear, el.sort]) if (select.selectedIndex === -1) select.selectedIndex = 0;
  setChip(el.quality, "q", p.get("quality") || "");
  // До первого снимка набор площадок неизвестен. Сохраняем фильтр из ссылки.
  state.initialProviders = p.get("provider") || "";
  el.weapon.dataset.want = p.get("weapon") || "";
}

function collect() {
  const params = new URLSearchParams();
  const put = (k, v) => { if (v) params.set(k, v); };
  put("q", el.q.value.trim());
  if (state.exact && el.q.value===state.exact) put("exact","1");
  put("category", el.cat.value);
  put("weapon", el.weapon.dataset.want || el.weapon.value);
  put("wear", el.wear.value);
  put("quality", activeChip(el.quality, "q"));
  const provs = $$("#fprovider .chip.active").map((c) => c.dataset.p);
  if (state.initialProviders) params.set("provider",state.initialProviders);
  else if (provs.length && provs.length < $$("#fprovider .chip").length) params.set("provider", provs.join(","));
  put("min", el.min.value);
  put("max", el.max.value);
  if (el.sort.value !== "price_asc") params.set("sort", el.sort.value);
  return params;
}

function activeChip(host, key) {
  return $(`[data-${key}].active`, host)?.dataset[key] || "";
}

function setChip(host, key, value) {
  const choices = $$(`[data-${key}]`, host);
  if (!choices.some(b => b.dataset[key] === value)) value = "";
  choices.forEach((b) => b.classList.toggle("active", b.dataset[key] === value));
}

function needsReview(it) {
  return (it.saving_pct ?? it.spread) >= 70 || (it.providers.length === 1 && it.price >= 1000000);
}

// Совпадающие цены на шкале отмечаем одной точкой.
function quoteRange(quotes, spread) {
  if (quotes.length < 2) return '<span class="muted">Одна цена</span>';
  const low = quotes[0].price, high = quotes.at(-1).price;
  const markers = new Set(quotes.map(q => high > low ? (100 * (q.price - low) / (high - low)).toFixed(2) : "0"));
  const tooltip = quotes.map(q => providerLabel(q.provider) + " · " + money(q.price)).join("\n");
  return `<div class="price-span" title="${esc(tooltip)}">
    <strong>${pct(spread)}</strong> <small>до ${money(high)}</small>
    <div aria-hidden="true" class="price-line">${[...markers].map(left => `<i style="left:${left}%"></i>`).join("")}</div>
  </div>`;
}

function rowHtml(it) {
  const quotes = [...it.providers].sort((a, b) => a.price - b.price);
  const title = it.item_name.replace(/ \((Factory New|Minimal Wear|Field-Tested|Well-Worn|Battle-Scarred)\)$/, "");
  const wear = it.item_name.slice(title.length).trim().slice(1,-1);
  const meta = [CAT_LABEL[it.category] || it.category];
  if (wear || it.wear) meta.push(wear || it.wear);
  const art = skinImage(it.item_name, false, it.image_id);
  const saving = Number.isFinite(it.saving_pct);
  const diff = saving ? `<div class="price-span"><strong>${pct(it.saving_pct)} · ${money(it.saving_rub)}</strong>
      <small>${esc(providerLabel(it.next_provider))} · ${money(it.next_price)}</small></div>`
    : quoteRange(quotes, it.spread);
  return `
    <tr data-name="${esc(it.item_name)}">
      <td><button class="item-link" data-open aria-haspopup="dialog">
        ${art}<span>${esc(title)}<small>${esc(meta.join(" · "))}</small></span></button></td>
      <td class="num quote-best"><b>${money(it.price)}</b><div class="prov">${esc(providerLabel(it.provider))}</div>${quoteTime(it.updated_at)}</td>
      <td class="quote-span" data-label="${saving ? "Разница цен" : "Разброс цен"}">${diff}${needsReview(it) ? '<small class="quote-warning">Проверьте лот</small>' : ""}</td>
      <td class="num steam">${steamCell(it)}</td>
      <td class="num quote-action">
        <button class="ghost mini" data-open aria-haspopup="dialog">${quotes.length > 1 ? "Сравнить" : "Подробнее"}
          <svg width="15" height="15" viewBox="0 0 16 16" stroke="currentColor" fill="none" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 3.5 4.5 4.5-4.5 4.5"/></svg>
        </button>
      </td>
    </tr>`;
}

function updateFilterCount() {
  const count = [...collect().keys()].filter(k => k !== "q" && k !== "sort" && k !== "exact").length;
  $("#filterCount").hidden = !count;
  $("#filterCount").textContent = count;
}

// При пересортировке ищем кнопку по предмету, а не по номеру строки.
function rowFocus(control) {
  const row = control?.closest("tr");
  if (!row || !el.body.contains(row)) return null;
  return {name:row.dataset.name, index:$$("button,a",row).indexOf(control)};
}
function restoreRow(key) {
  if (!key) return;
  const row = [...el.body.rows].find(r=>r.dataset.name===key.name);
  const next = row && $$("button,a",row)[key.index];
  (next || el.body.closest(".table-wrap")).focus({preventScroll:true});
}

async function load(reset = true, refresh = false, live = false) {
  if (live && (state.busy || collect().toString() !== state.query)) return false;
  clearTimeout(timer);
  $$(".chip").forEach(c => c.setAttribute("aria-pressed", c.classList.contains("active")));
  if (state.busy && !reset) return;
  updateFilterCount();
  const reversed = el.min.value && el.max.value && +el.min.value > +el.max.value;
  const invalid = !el.min.validity.valid || !el.max.validity.valid;
  for (const input of [el.min, el.max]) {
    input.setAttribute("aria-invalid", String(Boolean(reversed) || !input.validity.valid));
  }
  if (invalid || reversed) {
    requestId++;
    state.busy = false;
    el.body.removeAttribute("aria-busy");
    $("#warm").disabled = false;
    el.more.hidden = true;
    el.body.innerHTML = '<tr><td colspan="5" class="muted">Уточните диапазон цен.</td></tr>';
    el.total.textContent = el.shown.textContent = "0";
    setMore(true);
    if (document.activeElement === $("#apply")) {
      (el.min.validity.valid && !reversed ? el.max : el.min).focus();
    }
    return note(invalid ? "Укажите цену в рублях и копейках. Верхняя граница должна быть больше нуля."
      : "Минимальная цена не может превышать максимальную.");
  }
  const comparison = $("#differenceHeading");
  const bySaving = el.sort.value === "saving";
  comparison.textContent = bySaving ? "Разница цен" : "Разброс цен";
  comparison.title = bySaving ? "Сравниваем две минимальные цены на разных площадках. Фильтр цены применяется к самой низкой." : "Насколько минимум ниже максимума";
  const query = collect().toString();
  if (query !== state.query) reset = true;
  else if (refresh) reset = false;
  const id = ++requestId;
  state.busy = true;
  el.empty.textContent = "";
  note("");
  el.body.setAttribute("aria-busy", "true");
  if (!live) {
    $("#warm").disabled = true;
    el.more.disabled = true;
  }
  if (reset) {
    state.query = query;
    state.offset = 0;
    state.rendered = 0;
    el.more.hidden = true;
    el.body.innerHTML = '<tr><td colspan="5" class="market-loading">Ищем предложения…</td></tr>';
  }
  const params = new URLSearchParams(query);
  if (refresh) params.set("refresh","1");
  const dialog = selected;
  if (dialog) params.set("dialog",dialog.item_name);
  const rebuild = !reset && (live || refresh);
  if (!reset) params.set("if_snapshot",rebuild ? "reload" : state.snapshot);
  params.set("limit", PAGE);
  params.set("offset", rebuild ? Math.max(0,state.rendered-PAGE) : state.offset);
  try {
    // Снимок цен доступен без входа.
    const data = await api(`/api/radar?${params}`);
    if (id !== requestId || (live && (selected !== dialog || collect().toString() !== query))) return false;
    const replace = data.offset === 0;
    const wrap = el.body.closest(".table-wrap");
    const focus = replace && !reset ? rowFocus(document.activeElement) : null;
    const top = wrap.scrollTop, left = wrap.scrollLeft, x = scrollX, y = scrollY;
    if (replace) results.clear();
    for (const item of data.items) results.set(item.item_name, item);
    renderSources(data.sources, data.filters.provider);
    $("#steamCoverage").textContent = coverageHint(data.steam_coverage);
    state.total = data.total;
    el.total.textContent = data.total.toLocaleString("ru-RU");
    if (!data.items.length && replace) {
      const noPrices = data.pool === 0;
      const message = noPrices ? "Свежих цен пока нет."
        : "Ничего не найдено. Измените площадки или диапазон цен.";
      el.body.innerHTML = `<tr><td colspan="5" class="muted">${message}
        <button class="ghost" ${noPrices ? "data-retry" : "data-reset"}>${noPrices ? "Обновить" : "Сбросить фильтры"}</button></td></tr>`;
    } else if (replace) {
      el.body.innerHTML = data.items.map(rowHtml).join("");
    } else {
      el.body.insertAdjacentHTML("beforeend", data.items.map(rowHtml).join(""));
    }
    state.snapshot = data.snapshot;
    state.revision = data.revision;
    state.rendered = state.offset = data.offset + data.items.length;
    el.shown.textContent = state.rendered.toLocaleString("ru-RU");
    el.more.hidden = state.offset >= data.total || !data.items.length;
    if (!el.more.hidden) el.more.textContent = "Показать ещё " + Math.min(PAGE, data.total - state.offset);
    if (reset) wrap.scrollTop = 0;
    if (!live || document.activeElement !== el.weapon) fillWeapons(data.facets.weapon);
    fillPools(data);
    if (replace && !reset) {
      if (dialog && selected === dialog) updateOffer(data.dialog);
      restoreRow(focus);
      wrap.scrollTop = top;
      wrap.scrollLeft = left;
      if (scrollX !== x || scrollY !== y) window.scrollTo(x,y);
    }
    note("");
  } catch (ex) {
    if (id !== requestId) return;
    if (reset) {
      el.pool.textContent = "Не удалось обновить цены";
      $("#sources").replaceChildren();
      $("#steamCoverage").textContent = "";
      el.body.innerHTML = '<tr><td colspan="5"><button class="ghost" data-retry>Повторить запрос</button></td></tr>';
      el.total.textContent = el.shown.textContent = "0";
      el.more.hidden = true;
    }
    note(ex.message);
    return false;
  } finally {
    if (id !== requestId) return;
    state.busy = false;
    $("#warm").disabled = false;
    el.more.disabled = false;
    el.body.removeAttribute("aria-busy");
    if (!live) history.replaceState(null, "", state.query ? `/skinradar-site/radar.html?${state.query}` : "/skinradar-site/radar.html");
  }
}

function fillWeapons(list) {
  const want = el.weapon.dataset.want || el.weapon.value;
  const opts = ['<option value="">Любое</option>'].concat(
    (list || []).filter((w) => w.key).map((w) =>
      `<option value="${esc(w.key)}">${esc(w.key)} (${w.n.toLocaleString("ru-RU")})</option>`));
  el.weapon.innerHTML = opts.join("");
  if (want && ![...el.weapon.options].some(o => o.value === want)) el.weapon.add(new Option(want, want));
  el.weapon.value = want;
  el.weapon.dataset.want = "";
}

function fillPools(data) {
  const n = Number(data.pool);
  const unit = {one:"предмет", few:"предмета", many:"предметов"}[nouns.select(n)] || "предметов";
  const available = data.sources?.length ? " · " + sourceSummary(data.sources) + " площадок" : "";
  const checked = quoteDate(data.checked_at);
  const time = checked && checked <= Date.now() ? " · Снимок цен " + stamp(data.checked_at) : "";
  el.pool.textContent = n.toLocaleString("ru-RU") + " " + unit + " в индексе" + available + time;
}

/* события */
el.quality.addEventListener("click", (e) => {
  const b = e.target.closest(".chip");
  if (!b) return;
  $$(".chip", el.quality).forEach((c) => c.classList.remove("active"));
  b.classList.add("active");
  load();
});

el.provider.addEventListener("click", (e) => {
  const b = e.target.closest(".chip");
  if (!b) return;
  b.classList.toggle("active");
  if (!$$("#fprovider .chip.active").length) {
    b.classList.add("active");
    return note("Выберите хотя бы одну площадку.");
  }
  load();
});

el.cat.addEventListener("change", () => { el.weapon.dataset.want = ""; el.weapon.value = ""; load(); });
el.wear.addEventListener("change", () => load());
el.weapon.addEventListener("change", () => load());
el.sort.addEventListener("change", () => load());
el.min.addEventListener("change", () => load());
el.max.addEventListener("change", () => load());

let timer;
el.q.addEventListener("input", () => {
  state.exact = "";
  clearTimeout(timer);
  timer = setTimeout(() => load(), 350);
});

const toggle = $("#fToggle");
function setMore(open) {
  $("#fMore").hidden = !open;
  toggle.setAttribute("aria-expanded", String(open));
}
toggle.addEventListener("click", () => {
  $("#fMore").classList.add("user-toggle");
  setMore($("#fMore").hidden);
});
readUrl();
updateFilterCount();
const compact = matchMedia("(max-width: 720px)");
function adjustFilters() {
  if (!$("#fMore").contains(document.activeElement)) setMore(!compact.matches || !$("#filterCount").hidden);
}
adjustFilters();
compact.addEventListener("change", adjustFilters);

// Повторно запросить сводку и каталог, обходя минутный кэш.
$("#warm").addEventListener("click", () => load(true,true));

$("#apply").addEventListener("click", () => load());
el.more.addEventListener("click", () => load(false));

$("#reset").addEventListener("click", () => {
  state.initialProviders = "";
  state.exact = "";
  el.q.value = ""; el.cat.value = ""; el.wear.value = ""; el.min.value = ""; el.max.value = "";
  el.sort.value = "price_asc"; el.weapon.dataset.want = ""; el.weapon.value = "";
  setChip(el.quality, "q", "");
  $$("#fprovider .chip").forEach((c) => c.classList.add("active"));
  load();
});

$("#share").addEventListener("click", async () => {
  const search = collect().toString();
  const url = location.origin + "/skinradar-site/radar.html" + (search ? "?" + search : "");
  try {
    await navigator.clipboard.writeText(url);
    note("Ссылка скопирована.", "ok");
  } catch {
    note("Скопируйте ссылку вручную — " + url, "ok");
  }
});

function renderSources(sources, selectedProviders) {
  const keys = sources.map(s => s.provider).join(",");
  if (keys !== el.provider.dataset.providers) {
    const buttons = sources.map(({provider}) => {
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.p = provider;
      const active = !selectedProviders.length || selectedProviders.includes(provider);
      button.className = active ? "chip active" : "chip";
      button.setAttribute("aria-pressed", String(active));
      return button;
    });
    el.provider.replaceChildren(...buttons);
    el.provider.dataset.providers = keys;
    state.initialProviders = "";
    state.query = collect().toString();
    updateFilterCount();
  }
  $("#sources").innerHTML = sources.map(s => {
    const status = s.status === "fresh" ? stamp(s.updated_at) :
      s.status === "stale" ? "данные устарели" : "нет данных";
    return `<span class="${s.status === "fresh" ? "fresh" : ""}">${esc(providerLabel(s.provider))} · ${status}</span>`;
  }).join("");
  for (const chip of $$("#fprovider .chip")) {
    const source = sources.find(s => s.provider === chip.dataset.p);
    const unavailable = source && source.status !== "fresh";
    chip.classList.toggle("unavailable", Boolean(unavailable));
    chip.textContent = providerLabel(chip.dataset.p) + (unavailable ? " · нет цен" : "");
    chip.title = source?.updated_at ? "Обновлено " + stamp(source.updated_at) : "Источники цен";
  }
}

const offer = $("#offer");
let selected, offerTrigger, chartRequest = 0;
function describeOffer() {
  const count = selected.providers.length;
  $("#offerScope").textContent = count > 1 ? "Цены по возрастанию. Время местное."
    : count ? "Одна цена по фильтрам. Время местное."
    : "Свежих предложений по этим фильтрам больше нет.";
  if (count && needsReview(selected)) $("#offerScope").textContent += " Необычная цена. Проверьте лот.";
}
function updateOffer(item) {
  const top = offer.scrollTop;
  const href = $("#quotes").contains(document.activeElement) && document.activeElement.href;
  // Сохраняем объект открытого диалога, комиссию и введённую сумму уведомления.
  Object.assign(selected,item || {providers:[]});
  describeOffer();
  renderQuotes();
  if (href) ($$("#quotes a").find(a => a.href === href) || $("#closeOffer")).focus({preventScroll:true});
  offer.scrollTop = top;
  drawHistory(selected,true);
}
function renderQuotes() {
  const fee = $("#fee").valueAsNumber;
  const valid = Number.isFinite(fee) && $("#fee").validity.valid;
  $("#feeCaption").textContent = !valid ? "Введите значение от 0 до 100 с шагом 0,1. Пока цены без комиссии."
    : fee > 0 ? "К каждой цене добавлено " + pct(fee) + "." : "Цены без комиссии.";
  $("#fee").setAttribute("aria-invalid", String(!valid));
  $("#quotes").innerHTML = selected.providers.map(q => {
    const label = esc(providerLabel(q.provider));
    const price = valid ? q.price * (1 + fee / 100) : q.price;
    const link = /^https:\/\//.test(q.url) ? `<a href="${esc(q.url)}" target="_blank" rel="noopener noreferrer">${label} ↗</a>` : label;
    return `<div>${link}<small>${stamp(q.updated_at)}</small><b>${money(price)}</b></div>`;
  }).join("");
}
$("#fee").addEventListener("input", renderQuotes);
$("#closeOffer").onclick = () => offer.close();
offer.addEventListener("close", () => {
  if (offer.open) return;
  selected = null;
  if (document.activeElement === document.body) restoreRow(offerTrigger);
});
offer.addEventListener("click", e => {
  if (e.target !== offer) return;
  const box = offer.getBoundingClientRect();
  if (e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom) offer.close();
});

async function drawHistory(item,live = false) {
  const request = ++chartRequest;
  const host = $("#chart");
  if (!live) host.textContent = "Загружаем историю цен…";
  try {
    const query = new URLSearchParams({item_name:item.item_name,revision:state.revision});
    const {points} = await api("/api/history?" + query, {auth:false});
    if (item !== selected || request !== chartRequest) return;
    const active = host.contains(document.activeElement);
    const at = $("input",host)?.dataset.at;
    const top = offer.scrollTop;
    if (points.length < 2) {
      host.textContent = "Ждём второго часового замера.";
      if (active) $("#closeOffer").focus({preventScroll:true});
      return;
    }
    const prices = points.map(p => p.price);
    const low = Math.min(...prices), high = Math.max(...prices);
    const times = points.map(p => +quoteDate(p.at));
    const duration = times.at(-1) - times[0] || 1;
    const coords = prices.map((price, i) => ({
      x: (4 + 432 * (times[i] - times[0]) / duration).toFixed(1),
      y: (high === low ? 45 : 83 - 76 * (price - low) / (high - low)).toFixed(1)
    }));
    // Разрывы в наблюдениях нельзя соединять вымышленными ценами.
    const path = coords.map(({x,y},i) =>
      (i && times[i]-times[i-1] <= 3600000 ? "L" : "M") + x + "," + y + "h0.1").join(" ");
    host.innerHTML = `<div class="chart-heading"><strong>Минимум по часам</strong>
        <span>${money(low)} — ${money(high)}</span></div>
      <div class="chart-line">
        <svg viewBox="0 0 440 90" preserveAspectRatio="none" aria-hidden="true">
          <path d="M4 7H436 M4 45H436 M4 83H436 M4 4V86 M436 4V86" fill="none" stroke="var(--line-strong)"/>
          <path d="M112 7V83 M220 7V83 M328 7V83" stroke="var(--line-strong)" stroke-dasharray="2 4"/>
          <path class="trace" pathLength="1" d="${path}" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2" vector-effect="non-scaling-stroke"/>
          <path class="cursor" stroke="var(--text-2)" stroke-dasharray="3 3"/>
          <circle class="marker" r="4" fill="currentColor" stroke="var(--panel)" stroke-width="2"/>
        </svg>
        <input type="range" min="0" max="${prices.length - 1}" step="1" value="${prices.length-1}" aria-label="Минимальная цена на всех площадках по часам">
      </div>
      <div class="chart-values"><span>Все площадки</span><output></output></div>`;
    const slider = $("input", host);
    function inspect(index) {
      slider.value = index;
      slider.dataset.at = points[index].at;
      const {x,y} = coords[index];
      $(".cursor", host).setAttribute("d", "M" + x + " 0v90");
      $(".marker", host).setAttribute("cx", x);
      $(".marker", host).setAttribute("cy", y);
      const value = stamp(points[index].at) + " · " + money(prices[index]);
      $("output", host).textContent = value;
      slider.setAttribute("aria-valuetext", value);
    }
    function inspectPointer(event) {
      const rect = slider.getBoundingClientRect();
      const position = ((event.clientX - rect.left) / rect.width * 440 - 4) / 432;
      const t = times[0] + duration * position;
      let start = 0, end = times.length - 1;
      while (start < end) {
        const mid = Math.floor((start + end) / 2);
        if (times[mid] < t) start = mid + 1;
        else end = mid;
      }
      const nearest = start && Math.abs(times[start-1] - t) < Math.abs(times[start] - t) ? start-1 : start;
      if (slider.valueAsNumber !== nearest) inspect(nearest);
    }
    slider.addEventListener("input", () => inspect(slider.valueAsNumber));
    slider.addEventListener("pointermove", inspectPointer);
    slider.addEventListener("pointerup", inspectPointer);
    const previous = active ? points.findIndex(p=>p.at === at) : -1;
    inspect(previous >= 0 ? previous : prices.length - 1);
    if (active) slider.focus({preventScroll:true});
    if (live) offer.scrollTop = top;
  } catch {
    if (item === selected && request === chartRequest) {
      if (host.contains(document.activeElement)) $("#closeOffer").focus({preventScroll:true});
      host.textContent = "История временно недоступна.";
    }
  }
}

const saveWish = $("#saveWish");
let wishSignedIn;
function updateWishAction() {
  saveWish.disabled = wishSignedIn === undefined;
  saveWish.textContent = wishSignedIn === false ? "Войти" : "В вишлист";
}
watchAccount(me => {
  wishSignedIn = Boolean(me?.user);
  updateWishAction();
});

el.body.addEventListener("click", e => {
  if (e.target.closest("[data-retry]")) return load(true,true);
  if (e.target.closest("[data-reset]")) {
    $("#reset").click();
    el.q.focus();
    return;
  }
  const button = e.target.closest("[data-open]");
  if (!button || offer.open) return;
  selected = results.get(button.closest("tr").dataset.name);
  if (!selected) return;
  offerTrigger = rowFocus(button);
  $("#itemTitle").textContent = selected.item_name;
  $("#offerArt").innerHTML = skinImage(selected.item_name, true, selected.image_id);
  $("#offerCaption").textContent = selected.image_example
    ? "Показан пример. У лота могут отличаться фаза, рисунок и износ."
    : "Фото из каталога. Рисунок и износ лота могут отличаться.";
  describeOffer();
  $("#threshold").value = Math.min(1e7,Math.max(1, +selected.price.toFixed(2)));
  updateWishAction();
  $("#trackNote").textContent = "Вишлист сравнивает цены всех площадок радара без учёта комиссии.";
  renderQuotes();
  offer.showModal();
  offer.scrollTop = 0;
  drawHistory(selected);
});

$("#track").onsubmit = async e => {
  e.preventDefault();
  if (!selected || saveWish.disabled) return;
  if (!wishSignedIn) return redirectLogin(saveWish);
  const item = selected;
  const account = currentAccount;
  saveWish.disabled = true;
  try {
    await api("/api/wishlist", {method:"POST", data:{
      item_name:item.item_name, max_price:$("#threshold").valueAsNumber
    }});
    if (account === currentAccount && selected === item) $("#trackNote").innerHTML = 'Добавлено. <a href="/skinradar-site/wishlist.html">Открыть вишлист</a>';
  } catch (ex) {
    if (account !== currentAccount) return;
    if (ex.status === 401) {
      setCurrentUser(null);
      if (selected === item) return redirectLogin(saveWish);
      return;
    }
    if (selected !== item) return;
    saveWish.disabled = false;
    $("#trackNote").innerHTML = ex.status === 402
      ? 'Отслеживание доступно на <a href="/skinradar-site/pricing.html">тарифе Pro</a>.' : esc(ex.message);
  }
};
el.q.addEventListener("keydown", e => { if (e.key === "Enter") load(); });
load();
watchMarket(() => load(false,false,true));
