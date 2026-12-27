(() => {
  const params = new URLSearchParams(location.search);
  const next = accountDestination();
  const form = $("#loginForm");
  const second = $("#challengeForm");
  const input = $("#loginCode");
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
    form.password.placeholder = m === "signup" ? "15–128 символов" : "Введите пароль";
    form.password.autocomplete = m === "signup" ? "new-password" : "current-password";
    clearFeedback();
  }

  function showChallenge(useBackup) {
    backup = useBackup;
    form.hidden = $("#modeTabs").hidden = true;
    second.hidden = false;
    $("#authTitle").textContent = "Подтвердите вход";
    $("#loginIntro").textContent = backup
      ? "Введите шесть групп по четыре символа. Дефисы можно пропустить. Каждый резервный код действует один раз."
      : "Откройте приложение-аутентификатор и введите шесть цифр для SkinRadar.";
    $("#codeLabel").textContent = backup ? "Резервный код" : "Код из приложения";
    $("#useBackup").textContent = backup ? "Ввести код из приложения" : "Ввести резервный код";
    input.value = "";
    input.inputMode = backup ? "text" : "numeric";
    input.classList.toggle("otp", !backup);
    input.placeholder = backup ? "" : "000000";
    clearFeedback();
    input.focus();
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
    if (email.length > 254 || !/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(email)) return invalid(form.email, "Проверьте адрес электронной почты.");
    if (!password) return invalid(form.password, "Введите пароль.");
    const length = Array.from(password.normalize()).length;
    if (mode === "signup" && (length < 15 || length > 128)) {
      return invalid(form.password, "Используйте от 15 до 128 символов.");
    }

    const buttons = $$("#modeTabs button, #submitBtn");
    buttons.forEach(b => b.disabled = true);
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
      location.replace(next);
    } catch (ex) {
      note(ex.message);
    } finally {
      buttons.forEach(b => b.disabled = false);
    }
  });

  second.addEventListener("submit", async e => {
    e.preventDefault();
    if (!challenge || $("#confirmLogin").disabled) return;
    const code = backup ? input.value.replace(/[-\s]/g, "").toUpperCase() : input.value.replace(/\s/g, "");
    clearFeedback();
    if (!backup && !/^\d{6}$/.test(code)) return invalid(input, "Введите шесть цифр из приложения.");
    if (backup && !/^[A-Z2-7]{24}$/.test(code)) {
      return invalid(input, "Проверьте резервный код. В нём шесть групп по четыре символа.");
    }
    const buttons = $$("button", second);
    buttons.forEach(b => b.disabled = true);
    try {
      await api("/api/mfa/login", {method:"POST", data:{challenge, code}, auth:false});
      challenge = null;
      location.replace(next);
    } catch (ex) {
      invalid(input, ex.message);
    } finally {
      input.value = "";
      buttons.forEach(b => b.disabled = false);
    }
  });

  $$("#modeTabs button, #submitBtn").forEach(button => button.disabled = false);
  addEventListener("pagehide", () => {
    challenge = null;
    form.password.value = input.value = "";
  });
})();
