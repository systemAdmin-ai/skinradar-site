// Второй фактор, почта и восстановление одинаковы для окна и прямой ссылки.
const loginSteps = `
      <form id="challengeForm" method="post" hidden>
        <label class="field"><span id="codeLabel">Код из приложения</span>
          <input id="loginCode" class="otp" type="text" inputmode="numeric" autocomplete="one-time-code" autocapitalize="off" spellcheck="false" aria-describedby="loginIntro" required>
        </label>
        <button class="primary wide" type="submit" id="confirmLogin">Подтвердить вход</button>
        <button class="ghost wide" type="button" id="useBackup">Ввести резервный код</button>
        <button class="text-btn" type="button" id="backToLogin">Назад к паролю</button>
      </form>
      <section id="emailPrompt" aria-labelledby="authTitle" hidden>
        <p id="kvEmail" class="prompt-address" dir="auto"></p>
        <p id="deliveryHint" class="fine" role="status"></p>
        <form id="emailForm" method="post" hidden>
          <label class="field"><span>8 цифр из письма</span>
            <input id="emailCode" class="otp" type="text" inputmode="numeric" autocomplete="one-time-code" spellcheck="false" aria-describedby="emailNote codeLifetime" placeholder="00000000" required>
          </label>
          <p class="fine" id="codeLifetime">Код действует 10 минут. После подтверждения потребуется заново войти на других устройствах.</p>
          <button type="submit" class="primary wide" id="verifyEmail">Подтвердить почту</button>
        </form>
        <p class="note" role="status" id="emailNote" aria-atomic="true"></p>
        <button type="button" class="primary wide" id="sendEmailCode">Отправить код</button>
        <button type="button" class="ghost wide" id="haveEmailCode">У меня есть код</button>
        <button type="button" class="text-btn" id="skipEmail">Подтвердить позже</button>
      </section>
      <section id="recovery" aria-labelledby="authTitle" hidden>
        <form id="forgotForm" method="post" novalidate hidden>
          <label class="field"><span>Почта для входа</span>
            <input id="forgotEmail" type="email" maxlength="254" autocomplete="email" spellcheck="false" autocapitalize="off" placeholder="you@example.com" required>
          </label>
          <button class="primary wide" type="submit" id="sendResetCode">Отправить код</button>
        </form>
        <form id="resetForm" method="post" novalidate hidden>
          <label class="field"><span>8 цифр из письма</span>
            <input id="resetCode" class="otp" type="text" inputmode="numeric" autocomplete="one-time-code" spellcheck="false" required aria-describedby="loginIntro" placeholder="00000000">
          </label>
          <label class="field"><span>Новый пароль</span>
            <input id="resetPassword" type="password" autocomplete="new-password" placeholder="15–128 символов" required aria-describedby="resetHint">
          </label>
          <label class="field"><span>Повторите пароль</span>
            <input id="resetConfirm" type="password" autocomplete="new-password" required>
          </label>
          <p class="fine" id="resetHint">Используйте от 15 до 128 символов. После смены пароля потребуется войти заново на всех устройствах.</p>
          <button class="primary wide" type="submit" id="submitReset">Изменить пароль</button>
          <button class="ghost wide" type="button" id="resendResetCode" disabled>Отправить код повторно</button>
        </form>
        <form id="resetFactorForm" method="post" novalidate hidden>
          <label class="field"><span id="resetFactorLabel">Код из приложения</span>
            <input id="resetFactor" class="otp" type="text" inputmode="numeric" autocomplete="one-time-code" autocapitalize="off" spellcheck="false" aria-describedby="loginIntro" required>
          </label>
          <button class="primary wide" type="submit" id="confirmReset">Подтвердить смену пароля</button>
          <button class="ghost wide" type="button" id="resetUseBackup">Ввести резервный код</button>
          <button class="text-btn" type="button" id="resetBack">Назад к коду из письма</button>
        </form>
        <button class="text-btn" type="button" id="cancelReset">Вернуться ко входу</button>
      </section>`;

function setupLogin({modal, onBusy = () => {}, onComplete} = {}) {
  const root = modal || document;
  const $ = (selector, scope = root) => scope.querySelector(selector);
  const $$ = (selector, scope = root) => [...scope.querySelectorAll(selector)];
  const params = new URLSearchParams(modal ? "" : location.search);
  const tabs = $(modal ? ".join-signin" : "#modeTabs");
  const feedback = $("#authNote");
  const note = (message, kind = "err") => {
    feedback.textContent = message;
    feedback.className = message ? "note " + kind : "note";
  };
  $(".auth-content").insertAdjacentHTML("beforeend", loginSteps);
  let stopEmail;

  const next = accountDestination(params);
  const form = $("#loginForm");
  const second = $("#challengeForm");
  const input = $("#loginCode");
  const loginButtons = $$("#modeTabs button, #submitBtn, #forgotPassword");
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
    field.setAttribute("aria-errormessage", "authNote");
    note(text);
    field.focus();
  }
  form.addEventListener("input", clearFeedback);
  second.addEventListener("input", clearFeedback);
  function setMode(m) {
    if (m === "signup" && globalThis.SkinRadarSite?.registrationOpen === false) m = "login";
    if (mode !== m) form.password.value = "";
    mode = m;
    challenge = null;
    second.reset();
    second.hidden = true;
    form.hidden = tabs.hidden = false;
    if (modal) {
      $("#authTitle").textContent = "Вход в SkinRadar";
      $("#loginIntro").textContent = "Войдите, чтобы открыть свой вишлист и следить за ценами на скины.";
      clearFeedback();
      return;
    }
    tabs.dataset.selected = m;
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
    const proceed = () => modal ? onComplete() : location.replace(next);
    if (modal) setCurrentUser(user);
    if (user?.email_verified !== false || user.email_delivery === "disabled") {
      return proceed();
    }
    form.reset();
    form.hidden = second.hidden = tabs.hidden = true;
    clearFeedback();
    $("#authTitle").textContent = "Подтвердите почту";
    $("#loginIntro").textContent = "Вы вошли в SkinRadar. Подтверждённая почта нужна для восстановления пароля и настройки двухфакторного входа.";
    $("#kvEmail").textContent = user.email;
    $("#emailPrompt").hidden = false;
    if (!modal) renderTop(document.body.dataset.page, {user});
    $("#skipEmail").onclick = proceed;
    stopEmail = setupEmailVerification({
      onBusy,
      onVerified: verified => {
        if (modal) setCurrentUser(verified);
        proceed();
      },
      onExpired: () => {
        if (!modal) return location.reload();
        setCurrentUser(null);
        onComplete();
      }
    });
    $("#authTitle").focus();
  }

  function showChallenge(useBackup) {
    backup = useBackup;
    form.hidden = tabs.hidden = true;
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
  if (!modal) globalThis.SkinRadarSite?.subscribe(settings => {
    if (settings.registrationOpen || mode !== "signup" || form.hidden) return;
    setMode("login");
    note("Регистрация временно закрыта. Вход доступен для существующих аккаунтов.");
  });

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if ($("#submitBtn").disabled) return;
    const email = form.email.value.trim();
    const password = form.password.value;
    clearFeedback();
    const checkEmail = mode === "signup" ? validSignupEmail : validEmail;
    if (!checkEmail(email)) return invalid(form.email, "Проверьте адрес электронной почты.");
    if (!password) return invalid(form.password, "Введите пароль.");
    if (mode === "signup" && !validPassword(password)) {
      return invalid(form.password, "Используйте от 15 до 128 символов.");
    }

    loginButtons.forEach(b => b.disabled = true);
    onBusy(true);
    try {
      const signup = mode === "signup";
      const result = signup
        ? await registerAccount(email, password)
        : await api("/api/login", {method:"POST", data:{email, password}, auth:false});
      form.password.value = "";
      if (signup) return location.replace(signupDestination(result, params));
      if (result.mfa_required) {
        challenge = result.challenge;
        return showChallenge(false);
      }
      finishLogin(result);
    } catch (ex) {
      if (ex.accountCreated) setMode("login");
      note(ex.message);
    } finally {
      loginButtons.forEach(b => b.disabled = false);
      onBusy(false);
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
    onBusy(true);
    try {
      const result = await api("/api/mfa/login", {method:"POST", data:{challenge, code}, auth:false});
      challenge = null;
      finishLogin(result);
    } catch (ex) {
      invalid(input, ex.message);
    } finally {
      input.value = "";
      buttons.forEach(b => b.disabled = false);
      onBusy(false);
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
    onBusy(true);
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
      onBusy(false);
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
    form.hidden = tabs.hidden = true;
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
      if (modal) setCurrentUser(null);
      else renderTop(document.body.dataset.page);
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
  function dispose() {
    stopEmail?.();
    eraseRecovery();
    $("#kvEmail").textContent = "";
    challenge = null;
    form.email.value = form.password.value = input.value = "";
  }
  if (!modal) addEventListener("pagehide", dispose);
  return dispose;
}

if (document.querySelector("#loginForm")) setupLogin();
