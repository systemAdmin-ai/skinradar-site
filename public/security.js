// Генерируем QR-код только в памяти текущей вкладки. Адрес otpauth не отправляем по сети.
function authenticatorPng(uri, secret) {
  const url = new URL(uri);
  if (url.protocol !== "otpauth:" || url.hostname !== "totp" ||
      url.searchParams.get("secret") !== secret) throw new Error("Проверьте ключ.");
  const matrix = encodeQrMatrix(uri);
  const canvas = document.createElement("canvas");
  const scale = 8, margin = 4;
  canvas.width = canvas.height = (matrix.length + 2 * margin) * scale;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "#000";
  matrix.forEach((row, y) => row.forEach((dark, x) => {
    if (dark) ctx.fillRect((x + margin) * scale, (y + margin) * scale, scale, scale);
  }));
  const png = canvas.toDataURL("image/png");
  canvas.width = 0;
  if (!png.startsWith("data:image/png;base64,")) throw new Error("QR-код недоступен.");
  return png;
}

function setupSecurity(user) {
  const post = (path, data = {}) => api("/api/" + path, { method: "POST", data });
  const emailButton = $("#sendEmailCode");
  const emailForm = $("#emailForm");
  const emailCode = $("#emailCode");
  const secretForm = $("#mfaPasswordForm");
  const setupForm = $("#mfaCodeForm");
  const qr = $("#mfaQr");
  const qrHint = $("#qrHint").textContent;
  const hasNext = new URLSearchParams(location.search).has("next");
  let resendTimer;
  let sending = false;
  let verifying = false;

  function message(el, text, cls = "") {
    el.textContent = text;
    el.className = "note " + cls;
  }
  function status(el, ok, text) {
    el.className = "pill " + (ok ? "ok" : "free");
    el.textContent = text;
  }

  function displayEmail() {
    const verified = user.email_verified;
    status($("#emailStatus"), verified, verified ? "Подтверждена" : "Не подтверждена");
    $("#emailPanel").hidden = verified;
    if (verified) return;
    $("#skipEmail").hidden = !hasNext;
    $("#skipEmail").href = accountDestination();
    const canSend = user.email_delivery === "gmail";
    emailButton.hidden = $("#haveEmailCode").hidden = !canSend;
    $("#emailHint").textContent = canSend
      ? "Подтвердите адрес, чтобы подключить Pro или настроить двухфакторный вход."
      : "Отправка писем временно недоступна. Попробуйте подтвердить адрес позже.";
  }

  function openEmailForm() {
    $("#haveEmailCode").hidden = true;
    emailForm.hidden = false;
    emailCode.focus();
  }

  function countdown() {
    const until = Date.now() + 60000;
    const update = () => {
      const seconds = Math.ceil((until - Date.now()) / 1000);
      emailButton.textContent = seconds > 0 ? "Отправить повторно · " + seconds + " с" : "Отправить повторно";
      if (seconds <= 0) {
        clearInterval(resendTimer);
        resendTimer = null;
        emailButton.disabled = verifying;
      }
    };
    resendTimer = setInterval(update, 1000);
    update();
  }

  $("#haveEmailCode").onclick = openEmailForm;
  emailButton.onclick = async () => {
    if (sending || verifying || resendTimer) return;
    sending = emailButton.disabled = $("#haveEmailCode").disabled = $("#verifyEmail").disabled = true;
    message($("#emailNote"), "Отправляем письмо…");
    try {
      await post("email/send");
      message($("#emailNote"), "");
      $("#deliveryHint").textContent = "Письмо отправлено. Если его нет во входящих, проверьте папку «Спам».";
      emailForm.reset();
      emailCode.removeAttribute("aria-invalid");
      openEmailForm();
      emailButton.className = "ghost";
      countdown();
    } catch (ex) {
      if (ex.status === 401) return redirectLogin();
      message($("#emailNote"), ex.message, "err");
      emailButton.disabled = false;
    } finally {
      sending = $("#haveEmailCode").disabled = $("#verifyEmail").disabled = false;
    }
  };
  emailForm.onsubmit = async e => {
    e.preventDefault();
    if (sending || verifying) return;
    const code = emailCode.value.replace(/\s/g, "");
    if (!/^\d{8}$/.test(code)) {
      message($("#emailNote"), "Введите 8 цифр.", "err");
      emailCode.setAttribute("aria-invalid", "true");
      emailCode.focus();
      return;
    }
    verifying = emailButton.disabled = $("#verifyEmail").disabled = true;
    try {
      const result = await post("email/verify", {code});
      Object.assign(user, result.user);
      clearInterval(resendTimer);
      if (hasNext) return location.replace(accountDestination());
      displayEmail();
      displayMfa();
      message($("#emailNote"), "Почта подтверждена.", "ok");
      $("#emailStatus").focus({preventScroll: true});
    } catch (ex) {
      if (ex.status === 401) return redirectLogin();
      message($("#emailNote"), ex.message, "err");
      emailCode.focus();
    } finally {
      emailForm.reset();
      verifying = $("#verifyEmail").disabled = false;
      emailButton.disabled = Boolean(resendTimer);
    }
  };
  emailCode.addEventListener("input", () => {
    emailCode.removeAttribute("aria-invalid");
    if ($("#emailNote").classList.contains("err")) message($("#emailNote"), "");
  });

  function clearSecrets() {
    secretForm.reset();
    setupForm.reset();
    qr.removeAttribute("src");
    $("#manualKey").open = false;
    $("#mfaSecret").textContent = "";
    $("#recoveryCodes").replaceChildren();
  }
  function displayMfa(step = "summary") {
    const active = user.mfa_enabled;
    clearSecrets();
    message($("#mfaNote"), "");
    status($("#mfaStatus"), active, active ? "Включён" : "Выключен");
    $("#mfaIntro").hidden = step === "setup" || step === "recovery";
    $("#mfaIntro").textContent = active
      ? "При входе понадобятся пароль и новый код из приложения. Резервный код пригодится, если приложение недоступно."
      : user.email_verified ? "После пароля понадобится код из приложения-аутентификатора."
                  : "Сначала подтвердите почту. Затем подключите приложение-аутентификатор для защиты входа.";
    $("#startMfa").hidden = step !== "summary" || active || !user.email_verified;
    $("#startDisable").hidden = step !== "summary" || !active;
    secretForm.hidden = step !== "password";
    $("#setupMfa").hidden = active;
    $("#disableCodeField").hidden = $("#disableHint").hidden = $("#disableMfa").hidden = !active;
    $("#disableCode").required = active;
    setupForm.hidden = step !== "setup";
    $("#recoveryPanel").hidden = step !== "recovery";
  }
  $$("#startMfa, #startDisable").forEach(button => button.onclick = () => {
    displayMfa("password");
    $("#mfaPassword").focus();
  });
  $$("[data-cancel], #codesSaved").forEach(button => button.onclick = () => {
    displayMfa();
    $(user.mfa_enabled ? "#startDisable" : "#startMfa").focus();
  });

  async function submitMfa(event, action) {
    event.preventDefault();
    const buttons = $$("button", event.target);
    if (buttons.some(button => button.disabled)) return;
    buttons.forEach(b => b.disabled = true);
    message($("#mfaNote"), "");
    try {
      await action();
    } catch (ex) {
      if (ex.status === 401) return redirectLogin();
      message($("#mfaNote"), ex.message, "err");
      (secretForm.hidden ? $("#setupCode") : $("#mfaPassword")).focus();
    } finally {
      event.target.reset();
      buttons.forEach(b => b.disabled = false);
    }
  }
  secretForm.onsubmit = event => submitMfa(event, async () => {
    const password = $("#mfaPassword").value;
    if (user.mfa_enabled) {
      const result = await post("mfa/disable", {password, code:$("#disableCode").value.trim()});
      Object.assign(user, result.user);
      displayMfa();
      message($("#mfaNote"), "Двухфакторный вход отключён.", "ok");
      $("#startMfa").focus();
      return;
    }
    const {secret, uri} = await post("mfa/setup", {password});
    if (!secret) throw new Error("Не удалось получить ключ. Попробуйте ещё раз.");
    displayMfa("setup");
    $("#mfaSecret").textContent = secret;
    try {
      qr.src = authenticatorPng(uri, secret);
      qr.hidden = false;
      $("#qrHint").textContent = qrHint;
    } catch {
      qr.hidden = true;
      $("#manualKey").open = true;
      $("#qrHint").textContent = "QR-код недоступен. Введите ключ вручную в приложение-аутентификатор.";
    }
    $("#setupTitle").focus({preventScroll: true});
    $("#mfaSection").scrollIntoView({block:"start"});
  });
  setupForm.onsubmit = event => submitMfa(event, async () => {
    const code = $("#setupCode").value.replace(/\s/g, "");
    if (!/^\d{6}$/.test(code)) throw new Error("Введите шесть цифр из приложения.");
    const result = await post("mfa/confirm", {code});
    Object.assign(user, result.user);
    displayMfa("recovery");
    for (const value of result.recovery_codes) {
      const item = document.createElement("code");
      item.textContent = value;
      $("#recoveryCodes").append(item);
    }
    $("#codesTitle").focus({preventScroll: true});
    $("#mfaSection").scrollIntoView({block:"start"});
  });

  addEventListener("pagehide", () => {
    clearInterval(resendTimer);
    clearSecrets();
    emailForm.reset();
  });
  displayEmail();
  displayMfa();
}
