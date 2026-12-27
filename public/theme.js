// Выполняется до первого отображения страницы, в том числе до загрузки профиля.
const bindThemeToggle = (() => {
  const key = "skinradar-site.theme";
  const root = document.documentElement;
  const color = document.querySelector('meta[name="theme-color"]');
  let toggle;

  function apply(value) {
    const dark = value === "dark";
    root.dataset.theme = dark ? "dark" : "light";
    if (color) color.content = dark ? "#191c1b" : "#f4f2eb";
    if (toggle) {
      toggle.setAttribute("aria-pressed", String(dark));
      toggle.title = dark ? "Включить светлую тему" : "Включить тёмную тему";
    }
  }

  function restore() {
    try { apply(localStorage.getItem(key)); }
    catch { apply(root.dataset.theme); }
  }
  restore();
  window.addEventListener("storage", event => {
    if (event.key === key || event.key === null) restore();
  });

  return button => {
    toggle = button;
    apply(root.dataset.theme);
    toggle.hidden = false;
    toggle.addEventListener("click", () => {
      apply(root.dataset.theme === "dark" ? "light" : "dark");
      // При запрете хранения выбор действует до конца просмотра этой страницы.
      try { localStorage.setItem(key, root.dataset.theme); } catch {}
    });
  };
})();
