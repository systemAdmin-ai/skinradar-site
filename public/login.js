(() => {
  const params = new URLSearchParams(location.search);
  const next = accountDestination();
  const form = $("#loginForm");
  const second = $("#challengeForm");
  const input = $("#loginCode");
  const loginButtons = $$("#modeTabs button, #submitBtn, #forgotPassword");
  const validEmail = email => email.length <= 254 && /^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(email);
  const validPassword = password => {
    const length = Array.from(password.normalize()).length;
    return length >= 15 && length <= 128;
  };
  let challenge = null;
  let backup = false;
  let mode = params.get("mode") === "signup" ? "signup" : "login";
  function clearFeedback() {
    for (const field of $$('[aria-invalid]', $(".auth-content"))) {
      field.removeAttribute("aria-invalid");
      field.removeAttribute("aria-errormessage");
    }
    note("");
  }
  function invalid(field, text) {
    field.setAttribute("aria-invalid", "true");
    field.setAttribute("aria-errormessage", "note");
    note(text);
    field.focus();
  }
  form.addEventListener("input", clearFeedback);
  second.addEventListener("input", clearFeedback);
  function setMode(m) {
    if (mode !== m) form.password.value = "";
    mode = m;
    challenge = null;
    second.reset();
    second.hidden = true;
    form.hidden = $("#modeTabs").hidden = false;
    $("#modeTabs").dataset.selected = m;
    $$("#modeTabs .tab").forEach((t) => t.setAttribute("aria-pressed", t.classList.toggle("active", t.dataset.mode === m)));
    $("#submitBtn").textContent = m === "signup" ? "Создать аккаунт" : "Войти";
    $("#authTitle").textContent = m === "signup" ? "Новый аккаунт" : "Вход в SkinRadar";
    $("#loginIntro").textContent = m === "signup"
      ? "Укажите свою почту и придумайте отдельный пароль для SkinRadar."
      : "Используйте почту и пароль от SkinRadar. Пароль Steam не нужен.";
    $("#signupHint").hidden = m !== "signup";
    $("#forgotPassword").hidden = m !== "login";
    form.password.placeholder = m === "signup" ? "15–128 символов" : "Введите пароль";
    form.password.autocomplete = m === "signup" ? "new-password" : "current-password";
    clearFeedback();
  }

  function showFactor(field, label, toggle, useBackup) {
    $("#loginIntro").textContent = useBackup
      ? "Введите шесть групп по четыре символа. Дефисы можно пропустить. Каждый резервный код действует один раз."
      : "Откройте приложение-аутентификатор и введите шесть цифр для SkinRadar.";
    label.textContent = useBackup ? "Резервный код" : "Код из приложения";
    toggle.textContent = useBackup ? "Ввести код из приложения" : "Ввести резервный код";
    field.value = "";
    field.inputMode = useBackup ? "text" : "numeric";
    field.classList.toggle("otp", !useBackup);
    field.placeholder = useBackup ? "" : "000000";
    clearFeedback();
    field.focus();
  }

  function readFactor(field, useBackup) {
    const code = useBackup ? field.value.replace(/[-\s]/g, "").toUpperCase() : field.value.replace(/\s/g, "");
    if (!useBackup && !/^\d{6}$/.test(code)) return invalid(field, "Введите шесть цифр из приложения.");
    if (useBackup && !/^[A-Z2-7]{24}$/.test(code)) {
      return invalid(field, "Проверьте резервный код. В нём шесть групп по четыре символа.");
    }
    return code;
  }

  function finishLogin({user}) {
    if (user?.email_verified !== false || user.email_delivery === "disabled") {
      return location.replace(next);
    }
    form.reset();
    form.hidden = second.hidden = $("#modeTabs").hidden = true;
    clearFeedback();
    $("#authTitle").textContent = "Подтвердите почту";
    $("#loginIntro").textContent = "Вы вошли в SkinRadar. Подтверждённая почта нужна для восстановления пароля и настройки двухфакторного входа.";
    $("#kvEmail").textContent = user.email;
    $("#emailPrompt").hidden = false;
    renderTop(document.body.dataset.page, {user});
    const proceed = () => location.replace(next);
    $("#skipEmail").onclick = proceed;
    setupEmailVerification({onVerified: proceed, onExpired: () => location.reload()});
    $("#authTitle").focus();
  }

  function showChallenge(useBackup) {
    backup = useBackup;
    form.hidden = $("#modeTabs").hidden = true;
    second.hidden = false;
    $("#authTitle").textContent = "Подтвердите вход";
    showFactor(input, $("#codeLabel"), $("#useBackup"), backup);
  }

  $$("#modeTabs .tab").forEach((t) => t.addEventListener("click", () => setMode(t.dataset.mode)));
  $("#useBackup").addEventListener("click", () => showChallenge(!backup));
  $("#backToLogin").addEventListener("click", () => {
    setMode("login");
    form.password.focus();
  });
  setMode(mode);

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if ($("#submitBtn").disabled) return;
    const email = form.email.value.trim();
    const password = form.password.value;
    clearFeedback();
    if (!validEmail(email)) return invalid(form.email, "Проверьте адрес электронной почты.");
    if (!password) return invalid(form.password, "Введите пароль.");
    if (mode === "signup" && !validPassword(password)) {
      return invalid(form.password, "Используйте от 15 до 128 символов.");
    }

    loginButtons.forEach(b => b.disabled = true);
    try {
      const result = await api(mode === "signup" ? "/api/register" : "/api/login", {
        method: "POST",
        data: { email, password }, auth: false,
      });
      form.password.value = "";
      if (result.mfa_required) {
        challenge = result.challenge;
        return showChallenge(false);
      }
      if (mode === "signup" && result.user?.email_verified === false) {
        const back = params.has("next") ? "?next=" + encodeURIComponent(next) : "";
        return location.replace("/skinradar-site/profile.html" + back + "#security");
      }
      finishLogin(result);
    } catch (ex) {
      note(ex.message);
    } finally {
      loginButtons.forEach(b => b.disabled = false);
    }
  });

  second.addEventListener("submit", async e => {
    e.preventDefault();
    if (!challenge || $("#confirmLogin").disabled) return;
    clearFeedback();
    const code = readFactor(input, backup);
    if (!code) return;
    const buttons = $$("button", second);
    buttons.forEach(b => b.disabled = true);
    try {
      const result = await api("/api/mfa/login", {method:"POST", data:{challenge, code}, auth:false});
      challenge = null;
      finishLogin(result);
    } catch (ex) {
      invalid(input, ex.message);
    } finally {
      input.value = "";
      buttons.forEach(b => b.disabled = false);
    }
  });

  // Восстановление пароля работает без токена и не меняет адрес страницы.
  const recovery = $("#recovery");
  const request = $("#forgotForm");
  const reset = $("#resetForm");
  const factorForm = $("#resetFactorForm");
  const factorInput = $("#resetFactor");
  const resend = $("#resendResetCode");
  let email = "", pending = null, useBackup = false;
  let timer, deadline, canResend, busy = false, revision = 0;

  function eraseRecovery() {
    revision++;
    clearInterval(timer);
    email = "";
    pending = null;
    canResend = deadline = 0;
    useBackup = busy = false;
    $$("input", recovery).forEach(field => field.value = "");
    $$("form", recovery).forEach(step => step.hidden = true);
    recovery.hidden = true;
  }

  function backToLogin(text = "", kind = "ok") {
    eraseRecovery();
    setMode("login");
    form.email.focus();
    note(text, kind);
  }

  function tick() {
    const now = Date.now();
    if (deadline && now >= deadline && !busy) {
      return backToLogin("Срок действия кода истёк. Нажмите «Забыли пароль?» и запросите новый.", "err");
    }
    const seconds = Math.ceil((canResend - now) / 1000);
    resend.disabled = busy || seconds > 0;
    resend.textContent = seconds > 0 ? "Отправить повторно · " + seconds + " с" : "Отправить код повторно";
  }

  async function submitRecovery(action) {
    if (busy || recovery.hidden) return;
    const prev = revision;
    clearFeedback();
    busy = true;
    $$("button", recovery).forEach(button => button.disabled = true);
    try {
      await action(() => prev === revision);
    } catch (ex) {
      if (prev !== revision) return;
      if (ex.changePassword) {
        reset.reset();
        showNewPassword();
      }
      note(ex.status === 429 ? "Слишком много попыток. Попробуйте позже." : ex.message);
      if (!factorForm.hidden) factorInput.focus();
      else if (!reset.hidden) $("#resetCode").focus();
      else $("#forgotEmail").focus();
    } finally {
      busy = false;
      $$("button", recovery).forEach(button => button.disabled = false);
      if (prev === revision) tick();
    }
  }

  recovery.addEventListener("input", clearFeedback);
  $("#cancelReset").onclick = () => backToLogin();
  $("#forgotPassword").onclick = () => {
    clearFeedback();
    $("#forgotEmail").value = form.email.value.trim();
    form.reset();
    form.hidden = $("#modeTabs").hidden = true;
    request.hidden = recovery.hidden = false;
    $("#authTitle").textContent = "Восстановление доступа";
    $("#loginIntro").textContent = "Код придёт только на ранее подтверждённую почту. Если у вас ещё есть доступ к аккаунту, заранее подтвердите адрес в профиле SkinRadar.";
    $("#forgotEmail").focus();
  };

  function showNewPassword() {
    pending = null;
    factorInput.value = "";
    $("#forgotEmail").value = "";
    request.hidden = factorForm.hidden = true;
    reset.hidden = false;
    $("#authTitle").textContent = "Новый пароль";
    $("#loginIntro").textContent = "Если адрес подтверждён в SkinRadar, на него придёт письмо. Код действует 10 минут.";
    clearFeedback();
    $("#resetCode").value = "";
    $("#resetCode").focus();
    tick();
  }
  $("#resetBack").onclick = showNewPassword;

  function sendResetCode(e) {
    e.preventDefault();
    const address = request.hidden ? email : $("#forgotEmail").value.trim();
    if (!validEmail(address)) return invalid($("#forgotEmail"), "Проверьте адрес электронной почты.");
    return submitRecovery(async active => {
      await api("/api/password/forgot", {method:"POST", data:{email:address}, auth:false});
      if (!active()) return;
      email = address;
      clearInterval(timer);
      deadline = Date.now() + 600000;
      canResend = Date.now() + 60000;
      timer = setInterval(tick, 1000);
      showNewPassword();
    });
  }
  request.onsubmit = resend.onclick = sendResetCode;

  function showResetFactor(backup) {
    useBackup = backup;
    $("#authTitle").textContent = "Подтвердите смену пароля";
    showFactor(factorInput, $("#resetFactorLabel"), $("#resetUseBackup"), useBackup);
  }
  $("#resetUseBackup").onclick = () => showResetFactor(!useBackup);

  async function changePassword(data, active) {
    const result = await api("/api/password/reset", {method:"POST", data, auth:false});
    if (!active()) return;
    if (result.mfa_required) {
      // Повторно передаём эти данные только с кодом второго фактора.
      pending = data;
      reset.reset();
      reset.hidden = true;
      factorForm.hidden = false;
      return showResetFactor(false);
    }
    if (workerSession.read()) {
      workerSession.clear();
      renderTop(document.body.dataset.page);
    }
    backToLogin(data.factor
      ? "Пароль изменён. Войдите с новым паролем и следующим кодом из приложения или другим резервным кодом."
      : "Пароль изменён. Войдите с новым паролем.");
  }

  reset.onsubmit = e => {
    e.preventDefault();
    if (busy || reset.hidden) return;
    const code = $("#resetCode").value.replace(/\s/g, "");
    const password = $("#resetPassword").value;
    if (!/^\d{8}$/.test(code)) return invalid($("#resetCode"), "Введите восемь цифр из письма.");
    if (!validPassword(password)) return invalid($("#resetPassword"), "Используйте от 15 до 128 символов.");
    if ($("#resetConfirm").value !== password) return invalid($("#resetConfirm"), "Пароли не совпадают.");
    return submitRecovery(active => changePassword({email,code,password}, active));
  };
  factorForm.onsubmit = e => {
    e.preventDefault();
    if (busy || !pending) return;
    const factor = readFactor(factorInput, useBackup);
    if (!factor) return;
    factorInput.value = "";
    return submitRecovery(active => changePassword({...pending, factor}, active));
  };

  loginButtons.forEach(button => button.disabled = false);
  addEventListener("pagehide", () => {
    eraseRecovery();
    $("#kvEmail").textContent = "";
    challenge = null;
    form.email.value = form.password.value = input.value = "";
  });
})();
