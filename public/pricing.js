(async () => {
  const btn = $("#buyPro");
  const hint = $("#proNote");
  const badge = $("#proBadge");
  const next = $("#proNext");

  let account, ready = false, trialOpen = false, configured = false;
  watchAccount(me => {
    account = me;
    $("#freeSignup").hidden = Boolean(me?.user);
    if (ready) renderOffer(me);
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

  function renderOffer(me) {
    btn.hidden = false;
    btn.disabled = false;
    btn.onclick = null;
    badge.hidden = true;
    next.hidden = true;
    $("#currentFree").hidden = !me?.user || me.user.pro;
    if (me?.user) {
      if (me.user.pro) return active(me.user);
      if (me.user.plan_until) return expired();
    }
    if (!trialOpen) {
      btn.hidden = true;
      hint.textContent = "Подключение пробного доступа временно закрыто.";
      return;
    }
    badge.textContent = "Пробный";
    badge.hidden = false;
    if (me?.user?.email_verified === false && me.user.email_delivery === "gmail") {
      btn.textContent = "Подтвердить почту";
      hint.textContent = "Подтвердите адрес в профиле, затем вернитесь к подключению Pro.";
      btn.onclick = () => { location.href = "/skinradar-site/profile.html?next=%2Fpricing#security"; };
      return;
    }
    btn.textContent = me ? "Попробовать бесплатно" : "Войти и попробовать";
    hint.textContent = "Пробный доступ один раз на аккаунт. Без карты и списаний.";
    btn.onclick = async () => {
      if (!me) return redirectLogin(btn);
      if (btn.disabled) return;
      btn.disabled = true;
      note("");
      btn.setAttribute("aria-busy","true");
      try {
        await api("/api/billing/checkout", {method:"POST", data:{}});
        const updated = await api("/api/me");
        if (me !== account) return;
        if (!updated.user.pro) throw new Error("Pro пока не активирован. Проверьте статус в кабинете.");
        setCurrentUser(updated.user);
        next.focus({preventScroll:true});
      } catch (ex) {
        if (me !== account) return;
        if (ex.status === 401) {
          setCurrentUser(null);
          return redirectLogin(btn);
        }
        if (ex.status === 409) return expired();
        note(ex.message);
        btn.disabled = false;
      } finally {
        btn.removeAttribute("aria-busy");
      }
    };
  }

  function configure(days, open) {
    const unit = days === 1 || days === 21 ? "день" :
      [2,3,4,22,23,24].includes(days) ? "дня" : "дней";
    trialOpen = open;
    $("#priceLabel").textContent = open ? "0 ₽" : "—";
    $("#priceTerm").textContent = open ? "на " + days + " " + unit : "";
    ready = true;
    if (account !== undefined) renderOffer(account);
  }
  const site = globalThis.SkinRadarSite;
  site?.subscribe(settings => {
    if (site.preview || configured) configure(settings.trialDays, settings.trialOpen);
  });
  if (site?.preview) return;
  try {
    const config = await api("/api/health");
    const days = config.trial_days;
    if (config.billing_mode !== "demo" || !Number.isInteger(days) || days < 1 || days > 30) {
      throw new Error("Пробный доступ временно недоступен.");
    }
    configured = true;
    configure(days,config.trial_open !== false);
  } catch (ex) {
    btn.hidden = true;
    hint.textContent = ex.message;
  }
})();
