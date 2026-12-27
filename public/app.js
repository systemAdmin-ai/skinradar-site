/* Витрина использует только сопоставимые цены оружия. Фильтры и сортировку до ограничения выдачи применяет market.js. */
const quickIcons = ["AK-47", "AWP", "Knife", "Gloves"];
document.querySelectorAll(".shortcuts a").forEach((a,i)=>{
  a.insertAdjacentHTML("afterbegin",skinIcon(quickIcons[i]));
});
const dealsBody = $("#dealsTable tbody");
const refresh = $("#refreshPrices");
const brands = {
  market_csgo: ["#395548","M3 19V5l9 9 9-9v14"],
  waxpeer: ["#564e62","M2 5l5 14 5-10 5 10 5-14"],
  lis_skins: ["#a34a24","M3 4l9 5 9-5-3 13-6 4-6-4ZM6 10l6 8 6-8"],
  skinport: ["#42637c","M5 19V5h9a5 5 0 0 1 0 10H9"],
  skincash: ["#3e6650","M18 7H8a3 3 0 1 0 0 6h8a3 3 0 1 1 0 6H5M12 4v3m0 12v2"],
  skinlab: ["#615780","M8 3h8M10 3v6L4 19q-1 2 2 2h12q3 0 2-2L14 9V3M8 14h8"],
  tastyrock: ["#8b5636","M3 5h18M12 5v15M7 20h10"],
  csfloat: ["#345264","M18 5a9 9 0 1 0 0 14M11 8h10m-9 5h6"],
};
function marketMark(key) {
  const [ink,path] = Object.hasOwn(brands,key) ? brands[key] : ["#49564e","M4 20 20 4"];
  return `<span class="market-mark" style="color:${ink}">${uiGlyph(path,23)}</span>`;
}

function showIndex(data,sources) {
  const active = sources.filter(s=>s.status==="fresh");
  const val = data?.pool;
  const stats = $("#indexStats");
  stats.classList.toggle("live", active.length>0);
  $("span",stats).textContent = val>0 && active.length
    ? "В радаре " + val.toLocaleString("ru-RU") + " " + plural(val)
    : sources.length ? "Свежих цен пока нет" : "Проверить источники";
  $("#sourceCount").textContent = sources.length ? "Площадки · "+sourceSummary(sources) : "Источники цен";
  const holder = $("#partners");
  const providers = sources.map(s => s.provider).join(",");
  if (holder.dataset.providers !== providers) {
    holder.replaceChildren();
    holder.dataset.providers = providers;
  }
  sources.forEach((s,i) => {
    let link = holder.children[i];
    if (!link) {
      link = document.createElement("a");
      link.innerHTML = marketMark(s.provider)+esc(providerLabel(s.provider))+'<span class="visually-hidden"></span>';
      holder.append(link);
    }
    const fresh = s.status==="fresh";
    const hint = fresh ? "К предложениям" : "Нет свежих цен";
    if (link.title === hint) return;
    link.classList.toggle("inactive",!fresh);
    link.href = fresh ? "/skinradar-site/radar.html?provider="+encodeURIComponent(s.provider) : "/skinradar-site/providers.html";
    link.title = hint;
    link.lastElementChild.textContent = " — "+hint;
  });
}

function plural(n) {
  const last = n%10;
  if (n%100>=11 && n%100<=14) return "предметов";
  return last===1 ? "предмет" : last>=2 && last<=4 ? "предмета" : "предметов";
}
function dealRow(item) {
  const benefit = `<span class="spread-pos">${pct(item.saving_pct)}</span>
      <small>${money(item.saving_rub)}</small>`;
  const open = /^https:\/\//i.test(item.url)
    ? externalLink(item.url,'Открыть '+uiGlyph("M5 19 18 6M6 6h12v12",15),"ghost mini btn-like") : "—";
  const name = item.item_name;
  const short = name.replace(/ \((Factory New|Minimal Wear|Field-Tested|Well-Worn|Battle-Scarred)\)$/,"");
  const wear = name.slice(short.length).trim().slice(1,-1);
  return `<tr data-name="${esc(name)}">
    <td><a class="item-pick" href="/skinradar-site/radar.html?q=${encodeURIComponent(name)}&amp;exact=1">${skinImage(name,false,item.image_id)}<span>${esc(short)}${wear?`<small>${esc(wear)}</small>`:""}</span></a></td>
    <td><span class="item-market">${marketMark(item.provider)}${esc(providerLabel(item.provider))}</span></td>
    <td class="num best" data-label="Мин. цена"><b>${money(item.price)}</b>${quoteTime(item.updated_at)}</td>
    <td class="num alternative" data-label="Следующая цена">${money(item.next_price)}<small>${esc(providerLabel(item.next_provider))}</small></td>
    <td class="num" data-label="Разница">${benefit}</td>
    <td class="num">${open}</td>
  </tr>`;
}

function renderDeals(items,emptyText) {
  const active = dealsBody.contains(document.activeElement) ? document.activeElement.closest("tr") : null;
  if (!items.length) {
    if (active) dealsBody.closest(".table-wrap").focus({preventScroll:true});
    if (dealsBody.textContent !== emptyText)
      dealsBody.innerHTML = `<tr><td colspan="6" class="muted">${esc(emptyText)}</td></tr>`;
    return;
  }
  // Меняем ячейки, сохраняя загруженные картинки и обе ссылки каждого оставшегося предмета.
  const old = new Map(Array.from(dealsBody.rows, row => [row.dataset.name,row]));
  const template = document.createElement("template");
  template.innerHTML = items.map(dealRow).join("");
  const rows = Array.from(template.content.children, next => {
    const row = old.get(next.dataset.name);
    if (!row) return next;
    old.delete(next.dataset.name);
    const image = node => node.querySelector("img")?.getAttribute("src");
    if (image(row) !== image(next)) {
      const link = row.querySelector(".item-pick");
      link.replaceChildren(...next.querySelector(".item-pick").childNodes);
    }
    for (let i=1; i<row.cells.length; i++) {
      const cell = row.cells[i], replacement = next.cells[i];
      if (cell.innerHTML === replacement.innerHTML) continue;
      const link = cell.querySelector("a");
      if (link && replacement.querySelector("a")) link.href = replacement.querySelector("a").href;
      else cell.replaceChildren(...replacement.childNodes);
    }
    return row;
  });
  if (active && !rows.includes(active)) dealsBody.closest(".table-wrap").focus({preventScroll:true});
  for (const row of old.values()) row.remove();
  // При пересортировке перемещаем соседей, не вынимая активную строку из документа.
  let before = null;
  for (const row of rows.reverse()) {
    if (row !== active && (row.parentNode !== dealsBody || row.nextElementSibling !== before))
      dealsBody.insertBefore(row,before);
    before = row;
  }
}

let hasSnapshot = false;
async function loadPrices(manual = false) {
  if (refresh.disabled) return false;
  if (manual) {
    refresh.disabled = true;
    refresh.setAttribute("aria-busy","true");
  }
  const status = $("#dealsAt");
  try {
    const feed = await api("/api/deals?view=weapons&limit=8"+(manual ? "&refresh=1" : ""));
    if (!Array.isArray(feed?.deals) || !Array.isArray(feed.sources)) throw new Error();
    showIndex(feed,feed.sources);
    const items = feed.deals.filter(it=>it.category==="weapon" && it.price>=500 &&
      it.next_price>it.price && it.saving_pct>0 && it.next_provider && it.next_provider!==it.provider);
    renderDeals(items,"Пока нет скинов от 500 ₽ с разницей в цене на двух площадках.");
    const checked = quoteDate(feed.checked_at);
    const message = (items.length ? "Сортировка по разнице в процентах" : "Ждём следующий сбор цен")
      + (checked && checked <= Date.now() ? " · Снимок цен "+stamp(feed.checked_at) : "");
    if (status.textContent !== message) status.textContent = message;
    hasSnapshot = true;
  } catch {
    status.textContent = "Не удалось проверить цены. Повторим через минуту.";
    if (!hasSnapshot) {
      showIndex(null,[]);
      renderDeals([],"Нет данных о предложениях.");
    }
    return false;
  } finally {
    if (manual) {
      refresh.disabled = false;
      refresh.removeAttribute("aria-busy");
    }
  }
}
refresh.addEventListener("click",()=>loadPrices(true));
loadPrices();
watchMarket(()=>loadPrices());
