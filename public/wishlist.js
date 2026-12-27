(async () => {
  const me = await requireAuth(initialAccount);
  if (!me) return;

  const form = $("#wishForm");
  const add = form.querySelector('button[type="submit"]');
  const reload = $("#reloadWish");
  const body = $("#wishBody");
  const status = $("#wishStatus");
  const remove = $("#removeWish");
  const list = $("#alertList");
  let items = [];
  let pendingRemoval;
  let pro = me.user.pro;
  let busy = false;

  function setBusy(value) {
    busy = value;
    reload.disabled = value;
    add.disabled = value;
    reload.setAttribute("aria-busy", String(value));
    body.querySelectorAll("button").forEach(button => { button.disabled = value; });
  }
  function setTariff() {
    form.hidden = !pro;
    $("#wishGate").hidden = pro;
    if (!pro && items.length) {
      $("#gateMessage").textContent = "Предметы сохранены. Для обновления цен и новых срабатываний нужен Pro.";
    }
  }
  function row(w) {
    const known = w.last_price > 0;
    const price = known
      ? '<span class="' + (w.last_price <= w.max_price ? 'wish-hit' : '') + '">' + money(w.last_price) + '</span>'
      : '<span class="muted">' + (w.last_checked ? 'Нет цены' : 'Нет данных') + '</span>';
    const source = w.last_provider ? esc(providerLabel(w.last_provider)) + ' · ' : '';
    const checked = w.last_checked ? '<small>' + source + stamp(w.last_checked) + '</small>' : '';
    const radar = "/skinradar-site/radar.html?" + new URLSearchParams({q:w.item_name,exact:"1"});
    return `<tr>
      <td><a class="wish-name" href="${esc(radar)}">${skinImage(w.item_name,false,w.image_id)}<span>${esc(w.item_name)}</span></a></td>
      <td class="num" data-label="Порог">${money(w.max_price)}</td>
      <td class="num" data-label="Последняя цена"><div>${price}${checked}</div></td>
      <td class="num" data-label="Срабатывания">${esc(w.hits ?? 0)}</td>
      <td class="wish-action"><button type="button" class="ghost" data-del="${esc(w.id)}" aria-label="Удалить ${esc(w.item_name)} из вишлиста" title="Удалить из вишлиста">
        <svg class="member-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18M9 6V3h6v3m3 0-1 15H7L6 6m4 4v7m4-7v7"/></svg>
        <span>Удалить</span>
      </button></td>
    </tr>`;
  }
  function renderItems() {
    setTariff();
    $("#wishCount").hidden = false;
    $("#wishCount").textContent = items.length + " из 50";
    $("#wishHead").hidden = !items.length;
    body.innerHTML = items.length ? items.map(row).join("") :
      '<tr><td class="wish-empty" colspan="5"><b>Пока нет предметов</b>' +
      (pro ? 'Выберите скин в радаре или добавьте его по точному названию.' : 'Сохранённые скины появятся здесь.') +
      '</td></tr>';
  }
  async function loadItems() {
    const data = await api("/api/wishlist");
    pro = data.pro;
    items = data.items;
    renderItems();
  }
  async function loadAlerts() {
    try {
      const data = await api("/api/alerts");
      list.innerHTML = data.alerts.length ? data.alerts.map(a => `
        <li>
          <div>${externalLink(a.url, esc(a.item_name))}<small>${esc(providerLabel(a.provider))} · ${stamp(a.seen_at)}</small></div>
          <div class="wish-hit">${money(a.price)}<small>Порог ${money(a.threshold)}</small></div>
        </li>`).join("") : '<li class="muted">Уведомлений пока нет.</li>';
    } catch { list.innerHTML = '<li class="muted">Не удалось загрузить уведомления. Попробуйте обновить список.</li>'; }
  }
  async function refresh(initial = false) {
    if (busy) return;
    setBusy(true);
    status.textContent = "";
    try {
      await Promise.all([loadItems(), loadAlerts()]);
      if (!initial) status.textContent = "Список обновлён.";
    } catch (ex) {
      if (initial) body.textContent = "";
      status.textContent = ex.message;
    } finally { setBusy(false); }
  }
  reload.onclick = () => refresh();

  body.addEventListener("click", event => {
    const button = event.target.closest("[data-del]");
    if (busy || !button) return;
    pendingRemoval = items.find(w => String(w.id) === button.dataset.del);
    if (!pendingRemoval) return;
    $("#removeName").textContent = pendingRemoval.item_name;
    remove.showModal();
  });
  $("#keepWish").onclick = () => remove.close();
  $("#confirmRemove").onclick = async () => {
    if (!pendingRemoval || busy) return;
    const id = pendingRemoval.id;
    remove.close();
    setBusy(true);
    status.textContent = "";
    note("");
    try {
      await api("/api/wishlist/" + id, {method:"DELETE"});
      items = items.filter(w => w.id !== id);
      renderItems();
      status.textContent = "Предмет удалён.";
      await loadAlerts();
    } catch (ex) {
      status.textContent = ex.message;
    } finally {
      setBusy(false);
      reload.focus({preventScroll:true});
    }
  };

  form.addEventListener("submit", async e => {
    e.preventDefault();
    if (busy || !pro) return;
    note("");
    status.textContent = "";
    const name = form.item_name.value.trim();
    const max = form.max_price.valueAsNumber;
    if (Array.from(name).length < 3 || Array.from(name).length > 120) {
      form.item_name.focus();
      return note("Укажите название из 3–120 символов.");
    }
    if (!Number.isFinite(max) || !form.max_price.validity.valid) {
      form.max_price.focus();
      return note("Введите сумму от 1 до 10 000 000 ₽ с точностью до копейки.");
    }
    setBusy(true);
    try {
      const item = await api("/api/wishlist", {method:"POST", data:{item_name:name, max_price:max}});
      form.reset();
      items.unshift(item);
      renderItems();
      body.rows[0].classList.add("wish-added");
      note("Предмет добавлен в вишлист.", "ok");
    } catch (ex) {
      if (ex.status === 402) { pro = false; setTariff(); }
      note(ex.status === 402 ? "Для добавления предмета нужен Pro." : ex.message);
    } finally { setBusy(false); }
  });

  note("");
  setTariff();
  await refresh(true);
})().catch(ex => {
  note(ex.message);
  $("#wishBody").textContent = "";
  $("#alertList").textContent = "";
});
