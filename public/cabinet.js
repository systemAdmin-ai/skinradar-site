(async () => {
  const box = $("#accountSummary");
  const me = await requireAuth(initialAccount);
  if (!me) return;
  const u = me.user;
  $("#kvEmail").textContent = u.email;
  $("#kvId").textContent = u.id;
  $("#statPlan").textContent = u.pro ? "Pro" : "Free";
  const until = u.pro && quoteDate(u.plan_until);
  $("#kvUntil").textContent = until ? "До " + until.toLocaleDateString("ru-RU",
    {day:"numeric", month:"long", year:"numeric"}) : "Без ограничения";
  const count = me.wish_count ?? 0;
  $("#statWish").textContent = count;
  $("#quotaRing").setAttribute("stroke-dashoffset", 50 - Math.min(50, count));
  $("#trackingHint").textContent = u.pro
    ? count ? "Проверьте цены и срабатывания по вашим порогам." : "Выберите скин в радаре и укажите желаемую цену."
    : count ? "Отслеживание приостановлено. Для обновления цен нужен Pro." : "С тарифом Pro можно отслеживать до 50 скинов.";
  box.setAttribute("aria-busy", "false");

  const last = $("#lastAlert");
  try {
    const {alerts} = await api("/api/alerts");
    const newest = alerts[0];
    last.textContent = newest
      ? [stamp(newest.seen_at), newest.item_name, money(newest.price), providerLabel(newest.provider)].join(" · ")
      : u.pro ? "Когда цена достигнет вашего порога, запись появится в ленте."
              : "С тарифом Pro можно получать уведомления о снижении цен в вишлисте.";
  } catch {
    last.textContent = "Не удалось загрузить уведомления. Откройте ленту, чтобы повторить запрос.";
  }
})().catch(ex => {
  $("#accountSummary").setAttribute("aria-busy", "false");
  $("#trackingHint").textContent = "Не удалось загрузить данные. Обновите страницу.";
  $("#lastAlert").textContent = "";
  note(ex.message);
});
