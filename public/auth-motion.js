/* Отклик приборов в окне регистрации и на странице входа. Не читаем значения полей. */
(() => {
  if (!globalThis.Element?.prototype.animate) return;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const active = new Map();

  // Отдельные rotate/translate не прерывают вступительную анимацию transform.
  // При быстром повторном нажатии продолжаем с текущего положения.
  function pulse(node, peak, rest, duration) {
    if (!node) return;
    const previous = active.get(node);
    const start = {...rest};
    if (previous) {
      const current = getComputedStyle(node);
      for (const key in start) start[key] = current[key];
      previous.cancel();
    }
    const effect = node.animate([
      {...start, easing:"cubic-bezier(.22,.6,.34,1)"},
      {...peak, offset:.36, easing:"cubic-bezier(.24,.02,.22,1)"},
      rest
    ], duration);
    active.set(node, effect);
    effect.onfinish = effect.oncancel = () => {
      if (active.get(node) === effect) active.delete(node);
    };
  }
  reduced.addEventListener("change", () => {
    if (reduced.matches) for (const animation of active.values()) animation.cancel();
  });

  function react(root, angle, lift, duration) {
    const sweep = root.querySelector(".join-sweep, .auth-scan");
    const item = root.querySelector(".join-case, .auth-shield");
    pulse(sweep, {rotate:angle+"deg"}, {rotate:"0deg"}, duration);
    if (item?.matches(".join-case")) {
      pulse(item, {translate:"0 -"+lift+"%", rotate:-Math.sign(angle)*lift+"deg"},
        {translate:"0 0", rotate:"0deg"}, duration);
    } else {
      pulse(item, {rotate:-angle/3+"deg"}, {rotate:"0deg"}, duration);
    }
  }

  document.addEventListener("click", event => {
    if (reduced.matches) return;
    const control = event.target.closest("button, input");
    const root = control?.closest("#signupDialog, .auth-panel");
    if (!root || control.disabled || control.type === "submit" || control.matches(".join-close")) return;
    if (control.matches("input")) {
      react(root, control.type === "email" ? -16 : 16, 1.8, 460);
    } else {
      const reverse = control.matches('[data-mode="login"], #signupReveal[aria-pressed="false"], #backToLogin');
      react(root, reverse ? -36 : 36, 3.8, 620);
      pulse(control, {scale:".91"}, {scale:"1"}, 260);
    }
  });

  document.addEventListener("input", event => {
    if (reduced.matches || !event.target.matches("#signupDialog input, #loginForm input")) return;
    const root = event.target.closest("#signupDialog, .auth-panel");
    // При непрерывном наборе не запускаем толчок на каждую клавишу.
    if (!active.has(root.querySelector(".join-sweep, .auth-scan"))) react(root, 9, 1.1, 420);
  });

  // При отправке с клавиатуры не полагаемся на наличие клика или фокуса на кнопке.
  document.addEventListener("submit", event => {
    if (reduced.matches) return;
    const form = event.target, root = form.closest("#signupDialog, .auth-panel");
    if (!root) return;
    const invalid = form.querySelector('[aria-invalid="true"]');
    react(root, invalid ? -32 : 68, invalid ? 2.8 : 4, 600);
    pulse(event.submitter || form.querySelector('[type="submit"]'), {scale:".965"}, {scale:"1"}, 240);
  });
})();
