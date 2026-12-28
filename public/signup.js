/* Обработчик перехватывает только обычное открытие формы. Прямые ссылки остаются рабочими. */
(() => {
  if (typeof HTMLDialogElement === "undefined" || !HTMLDialogElement.prototype.showModal) return;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const route = "/skinradar-site/login.html";
  const icon = path => '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="'+path+'"/></svg>';
  function makeDialog() {
    const modal = document.createElement("dialog");
    modal.id = "signupDialog";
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
        <section class="join-content auth-content"></section>
      </div>`;
    // Не показываем частично загруженный PNG. Анимация стартует с появлением целого кейса.
    const poster = $(".join-case",modal);
    if (poster.complete && poster.naturalWidth) poster.hidden = false;
    else poster.addEventListener("load", () => { poster.hidden = false; }, {once:true});
    return modal;
  }

  // Только статические подписи. Введённую почту переносим через value.
  function fields(signup) {
    const prefix = signup ? "signup" : "login";
    const title = signup ? "Создать аккаунт" : "Войти";
    return `
      <h2 id="${signup ? "signupTitle" : "authTitle"}" tabindex="-1">${signup ? title : "Вход в SkinRadar"}</h2>
      <p class="join-intro" id="${signup ? "signupIntro" : "loginIntro"}">${signup
        ? "После регистрации вы сможете подтвердить почту и настроить защиту входа." : ""}</p>
      ${signup ? "" : '<p id="authNote" class="note" role="status" aria-atomic="true"></p>'}
      <form id="${prefix}Form" method="dialog" novalidate>
        <label for="${prefix}Email">Электронная почта</label>
        <div class="join-field">
          ${icon("M3 5h18v14H3zM3 6l9 7 9-7")}
          <input id="${prefix}Email" type="email" name="email" maxlength="254" inputmode="email"
            autocomplete="${signup ? "email" : "username"}" spellcheck="false" autocapitalize="off" placeholder="you@example.com" required autofocus>
        </div>
        <label for="${prefix}Password">Пароль</label>
        <div class="join-field">
          ${icon("M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3M12 14v3")}
          <input id="${prefix}Password" type="password" name="password" autocomplete="${signup ? "new-password" : "current-password"}"
            autocapitalize="off" spellcheck="false" required ${signup
              ? 'placeholder="Придумайте пароль" aria-describedby="signupHint"'
              : 'placeholder="Введите пароль"'}>
          <button type="button" class="join-reveal" id="${prefix}Reveal" aria-label="Показать пароль" aria-pressed="false" aria-controls="${prefix}Password">
            <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
              <path d="M2 12Q12-3 22 12Q12 27 2 12Z"/><circle cx="12" cy="12" r="3"/>
              <path class="join-strike" d="M3 3l18 18"/>
            </svg>
          </button>
        </div>
        ${signup ? `<div class="join-requirement" id="signupHint">
          ${icon("M4 12l5 5L20 6")}<span>От 15 до 128 символов</span>
        </div>
        <p id="signupNote" role="status" aria-atomic="true"></p>`
        : '<button type="button" class="text-btn" id="forgotPassword">Забыли пароль?</button>'}
        <button type="submit" class="primary join-submit" ${signup ? "" : 'id="submitBtn"'}><span>${title}</span>
          ${icon("M4 12h16m-7-7 7 7-7 7")}
        </button>
      </form>
      <p class="join-signin">${signup
        ? 'Уже есть аккаунт? <a href="'+route+'">Войти</a>'
        : 'Нет аккаунта? <a href="'+route+'?mode=signup">Создать аккаунт</a>'}</p>`;
  }

  function bindRegistration(modal, form, block, params, switchMode) {
    const {email,password} = form.elements;
    const status = $("#signupNote",modal), submit = $(".join-submit",modal);
    function invalid(field,message) {
      status.textContent = message;
      field.setAttribute("aria-invalid","true");
      field.setAttribute("aria-errormessage","signupNote");
      field.focus();
    }
    function clear() {
      for (const field of [email,password]) {
        field.removeAttribute("aria-invalid");
        field.removeAttribute("aria-errormessage");
      }
      status.textContent = "";
    }
    form.addEventListener("input",clear);
    form.addEventListener("submit",async e=>{
      e.preventDefault();
      if (submit.disabled) return;
      clear();
      const address = email.value.trim();
      if (!validSignupEmail(address)) return invalid(email,"Проверьте адрес электронной почты.");
      if (!validPassword(password.value)) return invalid(password,"Используйте от 15 до 128 символов.");
      block(true);
      try {
        const result = await registerAccount(address,password.value);
        password.value = "";
        $("span",submit).textContent = "Аккаунт создан";
        location.replace(signupDestination(result,params));
      } catch (error) {
        block(false);
        if (error.accountCreated) {
          switchMode(false,address);
          const message = $("#authNote",modal);
          message.classList.add("err");
          message.textContent = error.message;
          return;
        }
        if (error.status === 409) invalid(email,"Этот адрес уже зарегистрирован. Войдите в аккаунт.");
        else { status.textContent = error.message; submit.focus(); }
      }
    });
  }

  function openDialog(trigger, signup, params = new URLSearchParams()) {
    if (globalThis.SkinRadarSite?.registrationOpen === false) signup = false;
    if ($("#signupDialog")) return true;
    if (!signup && typeof setupLogin !== "function") return false;
    const modal = makeDialog(), panel = $(".join-content",modal);
    const close = $(".join-close",modal);
    let busy = false, closing = false, outside = false, dispose;
    function cleanup() {
      dispose?.();
      window.removeEventListener("pagehide", cleanup);
      modal.remove();
      const back = trigger?.getClientRects().length ? trigger
        : $("#topbar .menu-toggle")?.getClientRects().length ? $("#topbar .menu-toggle")
        : $("#topbar .top-actions a");
      back?.focus({preventScroll:true});
    }
    function dismiss() {
      if (busy || closing) return;
      closing = true;
      panel.inert = true;
      for (const field of $$("input",panel)) field.value = "";
      if (reduced.matches) return modal.close();
      modal.classList.add("leaving");
      setTimeout(() => { if (modal.open) modal.close(); },170);
    }
    close.addEventListener("click",dismiss);
    modal.addEventListener("cancel",e=>{ e.preventDefault(); dismiss(); });
    modal.addEventListener("close",cleanup,{once:true});
    modal.addEventListener("pointerdown",e=>{ outside = e.target === modal; });
    modal.addEventListener("click",e=>{ if (outside && e.target === modal) dismiss(); outside=false; });
    modal.addEventListener("submit",e=>{ if (closing || busy) { e.preventDefault(); e.stopPropagation(); } },true);

    function switchMode(registering, address = "") {
      if (registering && globalThis.SkinRadarSite?.registrationOpen === false) registering = false;
      dispose?.();
      modal.dataset.mode = registering ? "signup" : "login";
      modal.setAttribute("aria-labelledby",registering ? "signupTitle" : "authTitle");
      modal.setAttribute("aria-describedby",registering ? "signupIntro" : "loginIntro");
      panel.innerHTML = fields(registering);
      const form = $("form",panel), {email,password} = form.elements;
      const reveal = $(".join-reveal",panel), submit = $(".join-submit",panel);
      const caption = $("span",submit), label = caption.textContent;
      const switchLink = $(".join-signin a",panel);
      email.value = address;
      if (params.has("next")) {
        const path = new URL(switchLink.href);
        path.searchParams.set("next", accountDestination(params));
        switchLink.href = path.href;
      }
      switchLink.addEventListener("click",e=>{
        if (!plainClick(e)) return;
        e.preventDefault();
        if (busy || closing) return;
        switchMode(!registering,email.value);
      });
      function showPassword(show) {
        password.type = show ? "text" : "password";
        reveal.setAttribute("aria-pressed",String(show));
      }
      reveal.addEventListener("click",()=>showPassword(password.type === "password"));
      function update() {
        const complete = registering ? validPassword(password.value) : !!password.value;
        const checkEmail = registering ? validSignupEmail : validEmail;
        modal.dataset.steps = String(Number(checkEmail(email.value.trim())) + Number(complete));
        if (!registering) return;
        $("#signupHint",panel).classList.toggle("met", complete);
        $("#signupHint span",panel).textContent = Array.from(password.value.normalize()).length > 128
          ? "Максимум 128 символов" : complete ? "Длина пароля подходит" : "От 15 до 128 символов";
      }
      form.addEventListener("input",update);
      form.addEventListener("change",update);
      function block(value) {
        busy = value;
        if (value) showPassword(false);
        panel.setAttribute("aria-busy",String(value));
        email.readOnly = password.readOnly = close.disabled = reveal.disabled = submit.disabled = value;
        switchLink.setAttribute("aria-disabled",String(value));
        caption.textContent = value ? (registering ? "Создаём аккаунт…" : "Входим…") : label;
        if (!value) update();
      }
      if (registering) {
        bindRegistration(modal,form,block,params,switchMode);
        dispose = () => form.reset();
      } else {
        dispose = setupLogin({modal, onBusy:block, onComplete:()=>{ busy=false; dismiss(); }});
        $("#forgotPassword",panel).addEventListener("click",()=>{showPassword(false);update();});
      }
      update();
      if (modal.open) {
        modal.scrollTop = 0;
        (address ? password : email).focus({preventScroll:true});
        if (!reduced.matches) panel.animate?.([{opacity:.4,transform:"translateY(7px)"},{opacity:1,transform:"none"}],
          {duration:255,easing:"cubic-bezier(.16,.76,.19,1)"});
      }
    }
    switchMode(signup);
    document.body.append(modal);
    try { modal.showModal(); }
    catch { dispose?.(); modal.remove(); return false; }
    window.addEventListener("pagehide",cleanup,{once:true});
    return true;
  }

  function plainClick(e) {
    return !e.defaultPrevented && e.button === 0 && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey;
  }
  globalThis.openLoginDialog = trigger => openDialog(trigger,false);
  document.addEventListener("click", e=>{
    if (!plainClick(e)) return;
    const link = e.target.closest("a[href]");
    if (!(link instanceof HTMLAnchorElement) || link.target || link.hasAttribute("download")) return;
    const url = new URL(link.href);
    if (url.origin !== location.origin || url.pathname !== route) return;
    const mode = url.searchParams.get("mode") || "login";
    if (mode !== "login" && mode !== "signup") return;
    if (openDialog(link,mode==="signup",url.searchParams)) e.preventDefault();
  });
})();
