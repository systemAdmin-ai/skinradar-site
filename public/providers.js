(() => {
  const plural = new Intl.PluralRules("ru");
  const signs = {market_csgo:"M", waxpeer:"W", lis_skins:"L", csfloat:"F", steam:"S"};
  function row(source, label, caption, largest) {
    const n = Number(source.items) || 0;
    const unit = plural.select(n);
    const countLabel = {one:"предмет", few:"предмета", many:"предметов"}[unit] || "предметов";
    const stale = source.status === "stale";
    const status = n ? "В индексе" : stale ? "Устарело" : "Нет цен";
    const sign = signs[source.provider] || "·";
    const name = `<span class="feed-symbol" aria-hidden="true">${esc(sign)}</span>
      <div><strong>${esc(label)}</strong><small>${esc(caption)}</small></div>`;
    const identity = n && source.provider !== "steam"
      ? `<a class="feed-id" href="/skinradar-site/radar.html?provider=${encodeURIComponent(source.provider)}" title="Открыть предложения в радаре">${name}</a>`
      : `<div class="feed-id">${name}</div>`;
    const ratio = largest > 0 ? Math.min(1, n / largest) : 0;
    const indicator = source.provider === "steam" ? ""
      : `<div class="feed-meter" aria-hidden="true"><i style="--ratio:${ratio}"></i></div>`;
    return `<div class="feed">
      ${identity}
      <span class="feed-status ${n ? "current" : stale ? "stale" : ""}">${status}</span>
      <div class="feed-count">${n.toLocaleString("ru-RU")}<small>${countLabel}</small>${indicator}</div>
      <div class="feed-checked"><small>Обновлено</small>${source.updated_at ? quoteTime(source.updated_at) : "—"}</div>
    </div>`;
  }
  async function update() {
    if ($("#refresh").disabled) return;
    $("#refresh").disabled = true;
    try {
      const data = await api("/api/providers", {auth:false});
      const largest = Math.max(0, ...data.sources.map(s => Number(s.items)));
      $("#feeds").innerHTML = data.sources.map(s => row(s, providerLabel(s.provider),
        "Срок " + (s.ttl_seconds >= 3600 ? s.ttl_seconds / 3600 + " ч" : Math.ceil(s.ttl_seconds / 60) + " мин"), largest)).join("");
      $("#readyCount").textContent = sourceSummary(data.sources) + " с ценами";
      $("#readyCount").hidden = false;
      $("#snapshot").textContent = "Проверено " + stamp(data.checked_at)
        + (data.scanner_enabled ? "" : " · Нет свежих прайсов");
    } catch (err) {
      $("#snapshot").textContent = err.message;
      $("#readyCount").hidden = true;
      $("#feeds").replaceChildren();
    } finally { $("#refresh").disabled = false; }
  }
  $("#refresh").onclick = update;
  document.addEventListener("visibilitychange", () => { if (!document.hidden) update(); });
  update();
})();
