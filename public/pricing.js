(async () => {
  const btn = $("#buyPro");
  const hint = $("#proNote");
  const badge = $("#proBadge");
  const next = $("#proNext");

  currentAccount.then(me => {
    if (me?.user) $("#freeNote").textContent = "Поиск доступен на обоих тарифах.";
    else $("#freeSignup").hidden = false;
  });

  function active(user) {
    btn.hidden = true;
    $("#currentFree").hidden = true;
    badge.textContent = "Ваш тариф";
    badge.hidden = false;
    const until = quoteDate(user.plan_until);
    hint.textContent = until ? "Pro активен до " + until.toLocaleDateString("ru-RU",
      {day:"numeric", month:"long", year:"numeric"}).replace(/\.?$/, ".") : "Pro активен.";
    next.hidden = false;
  }
  function expired() {
    btn.hidden = true;
    hint.textContent = "Пробный период уже использован. Повторно подключить его нельзя.";
  }

  try {
    const [me, config] = await Promise.all([currentAccount, api("/api/health")]);
    if (config.billing_mode !== "demo" || config.trial_days !== 7) {
      throw new Error("Пробный доступ временно недоступен.");
    }
    $("#priceLabel").textContent = "0 ₽";
    $("#priceTerm").textContent = "на 7 дней";
    if (me?.user) {
      $("#currentFree").hidden = me.user.pro;
      if (me.user.pro) return active(me.user);
      if (me.user.plan_until) return expired();
    }
    badge.textContent = "Пробный";
    badge.hidden = false;
    if (me?.user?.email_verified === false && me.user.email_delivery === "gmail") {
      btn.textContent = "Подтвердить почту";
      hint.textContent = "Подтвердите адрес в профиле, затем вернитесь к подключению Pro.";
      btn.disabled = false;
      btn.onclick = () => { location.href = "/skinradar-site/profile.html?next=%2Fpricing#security"; };
      return;
    }
    btn.textContent = me ? "Попробовать бесплатно" : "Войти и попробовать";
    hint.textContent = "Пробный доступ один раз на аккаунт. Без карты и списаний.";
    btn.disabled = false;
    btn.onclick = async () => {
      if (!me) { location.href = "/skinradar-site/login.html?next=%2Fpricing"; return; }
      if (btn.disabled) return;
      btn.disabled = true;
      note("");
      btn.setAttribute("aria-busy","true");
      try {
        await api("/api/billing/checkout", {method:"POST", data:{}});
        const updated = await requireAuth();
        if (!updated) return;
        if (!updated.user.pro) throw new Error("Pro пока не активирован. Проверьте статус в кабинете.");
        active(updated.user);
        next.focus({preventScroll:true});
      } catch (ex) {
        if (ex.status === 401) return redirectLogin();
        if (ex.status === 409) return expired();
        note(ex.message);
        btn.disabled = false;
      } finally {
        btn.removeAttribute("aria-busy");
      }
    };
  } catch (ex) {
    btn.hidden = true;
    hint.textContent = ex.message;
  }
})();
