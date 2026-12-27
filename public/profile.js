(async () => {
  const me = await requireAuth(initialAccount);
  if (!me) return;
  const u = me.user;
  $("#kvEmail").textContent = u.email;
  $("#kvId").textContent = u.id;
  const plan = $("#profilePlan");
  plan.textContent = u.pro ? "Pro" : "Free";
  plan.className = u.pro ? "pill pro" : "pill free";
  const until = quoteDate(u.plan_until);
  $("#kvUntil").textContent = !u.pro
    ? until ? "Завершён" : "Не подключён"
    : until ? "До " + until.toLocaleDateString("ru-RU") : "Бессрочно";
  const count = me.wish_count ?? 0;
  $("#wishSummary").textContent = u.pro
    ? "Сохранено " + count + " из 50. В вишлисте можно задать пороги цены и посмотреть уведомления."
    : count ? "Сохранено " + count + " из 50. Отслеживание приостановлено."
            : "С Pro можно сохранить до 50 предметов и отслеживать их цены.";
  $("#logoutBtn").addEventListener("click", logout);
  setupSecurity(u);
  $("#accountSettings").hidden = false;
  if (location.hash === "#security") $("#security").scrollIntoView({block:"start"});
})().catch(error => {
  $("#accountError").textContent = error.message;
  $("#accountError").hidden = false;
});
