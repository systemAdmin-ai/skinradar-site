// Один и тот же сценарий для профиля и приглашения после входа.
// Запрос письма запускает только кнопка. Смена сессии после проверки остаётся в api().
function setupEmailVerification({onVerified, onExpired, onBusy = () => {}}) {
  const post = (action, data = {}) => api("/api/email/" + action, {method: "POST", data});
  const send = $("#sendEmailCode");
  const haveCode = $("#haveEmailCode");
  const form = $("#emailForm");
  const input = $("#emailCode");
  const verify = $("#verifyEmail");
  const skip = $("#skipEmail");
  const feedback = $("#emailNote");
  let resendTimer;
  let busy = false;

  function message(text, kind = "") {
    feedback.textContent = text;
    feedback.className = "note " + kind;
  }
  function setBusy(value) {
    busy = value;
    onBusy(value);
    verify.disabled = haveCode.disabled = value;
    send.disabled = value || Boolean(resendTimer);
    if (skip.tagName === "BUTTON") skip.disabled = value;
  }
  function openForm() {
    haveCode.hidden = true;
    form.hidden = false;
    send.classList.remove("primary");
    send.classList.add("ghost");
    input.focus();
  }
  function countdown() {
    const until = Date.now() + 60000;
    const update = () => {
      const seconds = Math.ceil((until - Date.now()) / 1000);
      send.textContent = seconds > 0 ? "Отправить повторно · " + seconds + " с" : "Отправить повторно";
      if (seconds <= 0) {
        clearInterval(resendTimer);
        resendTimer = null;
        send.disabled = busy;
      }
    };
    resendTimer = setInterval(update, 1000);
    update();
  }

  haveCode.onclick = openForm;
  send.onclick = async () => {
    if (busy || resendTimer) return;
    setBusy(true);
    message("Отправляем письмо…");
    try {
      await post("send");
      message("");
      $("#deliveryHint").textContent = "Письмо отправлено. Если его нет во входящих, проверьте папку «Спам».";
      form.reset();
      input.removeAttribute("aria-invalid");
      openForm();
      countdown();
    } catch (ex) {
      if (ex.status === 401) return onExpired();
      if (ex.status === 429) openForm();
      message(ex.message, "err");
    } finally {
      setBusy(false);
    }
  };

  form.onsubmit = async e => {
    e.preventDefault();
    if (busy) return;
    const code = input.value.replace(/\s/g, "");
    if (!/^\d{8}$/.test(code)) {
      message("Введите 8 цифр.", "err");
      input.setAttribute("aria-invalid", "true");
      input.focus();
      return;
    }
    setBusy(true);
    try {
      const {user} = await post("verify", {code});
      if (user?.email_verified !== true) throw new Error("Не удалось подтвердить почту. Повторите попытку.");
      clearInterval(resendTimer);
      resendTimer = null;
      message("Почта подтверждена.", "ok");
      onVerified(user);
    } catch (ex) {
      if (ex.status === 401) return onExpired();
      message(ex.message, "err");
      input.focus();
    } finally {
      form.reset();
      setBusy(false);
    }
  };
  input.addEventListener("input", () => {
    input.removeAttribute("aria-invalid");
    if (feedback.classList.contains("err")) message("");
  });
  function dispose() {
    clearInterval(resendTimer);
    form.reset();
    removeEventListener("pagehide", dispose);
  }
  addEventListener("pagehide", dispose);
  return dispose;
}
