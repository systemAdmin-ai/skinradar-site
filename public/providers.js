(() => {
  const plural = new Intl.PluralRules("ru");
  const signs = {market_csgo:"M", waxpeer:"W", lis_skins:"L", csfloat:"F", skinport:"SP", skincash:"SC", skinlab:"SL", tastyrock:"T", steam:"S"};
  const feeds = $("#feeds"), refresh = $("#refresh"), status = $("#snapshot");
  const ready = $("#readyCount");

  function setText(node,value) {
    if (node.textContent !== value) node.textContent = value;
  }

  function renderSource(source,index,largest) {
    const {provider,ttl_seconds:ttl} = source;
    const n = Number(source.items) || 0;
    const countLabel = {one:"предмет", few:"предмета", many:"предметов"}[plural.select(n)] || "предметов";
    const stale = source.status === "stale";
    // Сохраняем элементы диаграммы и ссылки при обновлении цен.
    let row = feeds.children[index];
    if (!row) {
      row = document.createElement("div");
      row.className = "feed";
      row.innerHTML = `<div class="feed-id">
          <span class="feed-symbol" aria-hidden="true">${esc(signs[provider] || "·")}</span>
          <div><strong>${esc(providerLabel(provider))}</strong><small></small></div>
        </div>
        <span class="feed-status"></span>
        <div class="feed-count"><span></span><small></small>
          ${provider === "steam" ? "" : '<div class="feed-meter" aria-hidden="true"><i></i></div>'}
        </div>
        <div class="feed-checked"><small>Обновлено</small><span></span></div>`;
      feeds.append(row);
    }
    const identity = row.firstElementChild;
    const available = n > 0 && provider !== "steam";
    if (available !== identity.matches("a")) {
      const focused = document.activeElement === identity;
      const next = document.createElement(available ? "a" : "div");
      next.className = "feed-id";
      if (available) {
        next.href = "/skinradar-site/radar.html?provider="+encodeURIComponent(provider);
        next.title = "Открыть предложения в радаре";
      } else next.tabIndex = -1;
      next.replaceChildren(...identity.childNodes);
      identity.replaceWith(next);
      if (focused) next.focus({preventScroll:true});
    }
    setText($(".feed-id small",row),"Срок " + (ttl >= 3600 ? ttl / 3600 + " ч" : Math.ceil(ttl / 60) + " мин"));
    const badge = $(".feed-status",row);
    badge.classList.toggle("current",n>0);
    badge.classList.toggle("stale",!n && stale);
    setText(badge,n ? "В индексе" : stale ? "Устарело" : "Нет цен");
    setText($(".feed-count span",row),n.toLocaleString("ru-RU"));
    setText($(".feed-count small",row),countLabel);
    const meter = $(".feed-meter i",row);
    if (meter) meter.style.setProperty("--ratio",largest > 0 ? Math.min(1, n / largest) : 0);
    const checked = $(".feed-checked span",row);
    const date = quoteDate(source.updated_at);
    const time = date && date <= Date.now() ? quoteTime(source.updated_at) : "—";
    if (checked.innerHTML !== time) checked.innerHTML = time;
  }

  async function update(manual = false) {
    if (refresh.disabled) return false;
    if (manual) refresh.disabled = true;
    try {
      const data = await api("/api/providers"+(manual ? "?refresh=1" : ""), {auth:false});
      const largest = Math.max(0, ...data.sources.map(s => Number(s.items)));
      const providers = data.sources.map(s => s.provider).join(",");
      if (feeds.dataset.providers !== providers) {
        feeds.replaceChildren();
        feeds.dataset.providers = providers;
      }
      data.sources.forEach((source,index) => renderSource(source,index,largest));
      setText(ready,sourceSummary(data.sources) + " с ценами");
      ready.hidden = false;
      const checked = quoteDate(data.checked_at);
      const when = checked && checked <= Date.now() ? "Снимок цен " + stamp(data.checked_at) : "Время сбора неизвестно";
      setText(status,when + (data.scanner_enabled ? "" : " · Нет свежих прайсов"));
    } catch {
      setText(status,"Не удалось обновить статус. Повторим через минуту.");
      return false;
    } finally {
      if (manual) refresh.disabled = false;
    }
  }
  refresh.onclick = () => update(true);
  update();
  watchMarket(() => update());
})();
