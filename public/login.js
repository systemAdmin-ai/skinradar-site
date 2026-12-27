(() => {
  const params = new URLSearchParams(location.search);
  const next = accountDestination();
  const form = $("#loginForm");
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
  function setMode(m) {
    if (mode !== m) form.password.value = "";
    mode = m;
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

  $$("#modeTabs .tab").forEach((t) => t.addEventListener("click", () => setMode(t.dataset.mode)));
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
      await api(mode === "signup" ? "/api/register" : "/api/login", {
        method: "POST",
        data: { email, password }, auth: false,
      });
      form.password.value = "";
      location.replace(next);
    } catch (ex) {
      note(ex.message);
    } finally {
      buttons.forEach(b => b.disabled = false);
    }
  });

  $$("#modeTabs button, #submitBtn").forEach(button => button.disabled = false);
  addEventListener("pagehide", () => { form.password.value = ""; });
})();
