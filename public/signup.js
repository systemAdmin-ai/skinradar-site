/* Обработчик перехватывает только обычное открытие формы. Прямые ссылки остаются рабочими. */
(() => {
  if (typeof HTMLDialogElement === "undefined" || !HTMLDialogElement.prototype.showModal) return;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const route = "/skinradar-site/login.html";
  const icon = path => '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="'+path+'"/></svg>';
  function makeDialog() {
    const modal = document.createElement("dialog");
    modal.id = "signupDialog";
    modal.setAttribute("aria-labelledby","signupTitle");
    modal.setAttribute("aria-describedby","signupIntro");
    modal.innerHTML = `
      <div class="join-grid">
        <button type="button" class="join-close" aria-label="Закрыть">${icon("M5 5l14 14M5 19 19 5")}</button>
        <div class="join-art" aria-hidden="true">
          <div class="join-dial">
            <svg viewBox="-200 -200 400 400" fill="none" stroke="currentColor" focusable="false">
              <g class="join-gridlines">
                <path d="M-200 0H200M0-200V200" stroke-dasharray="5 6"/>
                <circle r="175"/><circle r="150"/><circle r="104"/>
                <path d="M-181 -174h14m-7 -7v14M167 -174h14m-7 -7v14M-181 174h14m-7 -7v14M167 174h14m-7 -7v14"/>
              </g>
              <circle class="join-ticks" r="165" pathLength="360" stroke-dasharray=".29 2.71" stroke-width="8"/>
              <circle r="165" pathLength="360" stroke-dasharray=".4 14.6" stroke-width="15"/>
              <g class="join-sweep">
                <path d="M0 0V-174A174 174 0 0 0-122-123Z" fill="currentColor" fill-opacity=".09" stroke="none"/>
                <path d="M0 0V-175" stroke-width="2"/>
                <circle cy="-175" r="5" fill="currentColor"/>
              </g>
              <circle class="join-track" r="180" pathLength="100" stroke-width="4" stroke-linecap="round"
                transform="rotate(-90)"/>
            </svg>
            <img class="join-case" src="/skinradar-site/scene/still.png?v=81" alt="" width="1450" height="1228" hidden>
          </div>
        </div>
        <section class="join-content">
          <h2 id="signupTitle">Создать аккаунт</h2>
          <p id="signupIntro">После регистрации вы сможете подтвердить почту и настроить защиту входа.</p>
          <form method="dialog" novalidate>
            <label for="signupEmail">Электронная почта</label>
            <div class="join-field">
              ${icon("M3 5h18v14H3zM3 6l9 7 9-7")}
              <input id="signupEmail" type="email" name="email" maxlength="254" inputmode="email"
                autocomplete="email" spellcheck="false" autocapitalize="off" placeholder="you@example.com" required autofocus>
            </div>
            <label for="signupPassword">Пароль</label>
            <div class="join-field">
              ${icon("M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3M12 14v3")}
              <input id="signupPassword" type="password" name="password" autocomplete="new-password"
                autocapitalize="off" spellcheck="false" placeholder="Придумайте пароль" required aria-describedby="signupHint">
              <button type="button" id="signupReveal" aria-label="Показать пароль" aria-pressed="false" aria-controls="signupPassword">
                <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                  <path d="M2 12Q12-3 22 12Q12 27 2 12Z"/><circle cx="12" cy="12" r="3"/>
                  <path class="join-strike" d="M3 3l18 18"/>
                </svg>
              </button>
            </div>
            <div class="join-requirement" id="signupHint">
              ${icon("M4 12l5 5L20 6")}<span>От 15 до 128 символов</span>
            </div>
            <p id="signupNote" role="status" aria-atomic="true"></p>
            <button type="submit" class="primary join-submit"><span>Создать аккаунт</span>
              ${icon("M4 12h16m-7-7 7 7-7 7")}
            </button>
          </form>
          <p class="join-signin">Уже есть аккаунт? <a href="/skinradar-site/login.html">Войти</a></p>
        </section>
      </div>`;
    // Не показываем частично загруженный PNG. Анимация стартует с появлением целого кейса.
    const poster = $(".join-case",modal);
    if (poster.complete && poster.naturalWidth) poster.hidden = false;
    else poster.addEventListener("load", () => { poster.hidden = false; }, {once:true});
    return modal;
  }

  function openSignup(link, url) {
    const modal = makeDialog();
    const form = $("form",modal);
    const email = form.elements.email, password = form.elements.password;
    const reveal = $("#signupReveal",modal), close = $(".join-close",modal);
    const status = $("#signupNote",modal), submit = $(".join-submit",modal);
    const caption = $("span",submit), signIn = $(".join-signin a",modal);
    if (url.searchParams.has("next")) {
      signIn.href = route+"?next="+encodeURIComponent(accountDestination(url.searchParams));
    }
    let busy = false, closing = false, outside = false;
    function cleanup() {
      form.reset();
      window.removeEventListener("pagehide", cleanup);
      modal.remove();
      const back = link.getClientRects().length ? link
        : $("#topbar .menu-toggle")?.getClientRects().length ? $("#topbar .menu-toggle")
        : $("#topbar .top-actions a");
      back?.focus({preventScroll:true});
    }
    function dismiss() {
      if (busy || closing) return;
      closing = true;
      password.value = "";
      if (reduced.matches) return modal.close();
      modal.classList.add("leaving");
      setTimeout(() => { if (modal.open) modal.close(); },170);
    }
    close.addEventListener("click",dismiss);
    modal.addEventListener("cancel",e=>{ e.preventDefault(); dismiss(); });
    modal.addEventListener("close",cleanup,{once:true});
    modal.addEventListener("pointerdown",e=>{ outside = e.target === modal; });
    modal.addEventListener("click",e=>{ if (outside && e.target === modal) dismiss(); outside=false; });
    signIn.addEventListener("click",e=>{if (busy || closing) e.preventDefault();});
    function showPassword(show) {
      password.type = show ? "text" : "password";
      reveal.setAttribute("aria-pressed",String(show));
    }
    reveal.addEventListener("click",()=>showPassword(password.type === "password"));
    function update() {
      const length = Array.from(password.value.normalize()).length;
      const complete = validPassword(password.value);
      modal.dataset.steps = String(Number(validEmail(email.value.trim())) + Number(complete));
      $("#signupHint",modal).classList.toggle("met", complete);
      $("#signupHint span",modal).textContent = length > 128 ? "Максимум 128 символов"
        : complete ? "Длина пароля подходит" : "От 15 до 128 символов";
    }
    function clear() {
      for (const field of [email,password]) {
        field.removeAttribute("aria-invalid");
        field.removeAttribute("aria-errormessage");
      }
      status.textContent = "";
    }
    function invalid(field,message) {
      status.textContent = message;
      field.setAttribute("aria-invalid","true");
      field.setAttribute("aria-errormessage","signupNote");
      field.focus();
    }
    form.addEventListener("input",()=>{clear(); update();});
    form.addEventListener("change",update);
    function block(value) {
      busy = value;
      form.setAttribute("aria-busy",String(value));
      email.readOnly = password.readOnly = close.disabled = reveal.disabled = submit.disabled = value;
      signIn.setAttribute("aria-disabled",String(value));
      caption.textContent = value ? "Создаём аккаунт…" : "Создать аккаунт";
    }
    form.addEventListener("submit",async e=>{
      e.preventDefault();
      if (busy || closing) return;
      clear();
      const address = email.value.trim();
      if (!validEmail(address)) return invalid(email,"Проверьте адрес электронной почты.");
      if (!validPassword(password.value)) return invalid(password,"Используйте от 15 до 128 символов.");
      showPassword(false);
      block(true);
      try {
        const result = await registerAccount(address,password.value);
        password.value = "";
        caption.textContent = "Аккаунт создан";
        location.replace(signupDestination(result,url.searchParams));
      } catch (error) {
        block(false);
        if (error.status === 409) invalid(email,"Этот адрес уже зарегистрирован. Войдите в аккаунт.");
        else { status.textContent = error.message; submit.focus(); }
      }
    });
    document.body.append(modal);
    try { modal.showModal(); }
    catch (error) { modal.remove(); throw error; }
    window.addEventListener("pagehide",cleanup,{once:true});
    update();
  }

  document.addEventListener("click", e=>{
    if (e.defaultPrevented || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    const link = e.target.closest("a[href]");
    if (!(link instanceof HTMLAnchorElement) || link.target || link.hasAttribute("download")) return;
    const url = new URL(link.href);
    if (url.origin !== location.origin || url.pathname !== route || url.searchParams.get("mode") !== "signup") return;
    if ($("#signupDialog")) { e.preventDefault(); return; }
    openSignup(link,url);
    e.preventDefault();
  });
})();
