/* Содержимое страницы загружается независимо от поиска, профиля и снимков цен.
   При недоступном Worker остаётся встроенная или последняя показанная версия. */
globalThis.SkinRadarSite = (() => {
  const root = document.documentElement;
  const path = id => "/skinradar-site/" + (id === "home" ? "" : id + ".html");
  const routes = ["home","radar","providers","pricing","cabinet","wishlist","profile"];
  const page = [...routes,"login"].find(id => path(id) === document.body.dataset.page);
  if (!page) return null;
  const blocks = new Map([
    ["partners",".partners"],["deals","#deals"],["features","#features"],
    ["pricing","#pricing"],["faq",".faq"]
  ]);
  const preview = framedSite && window.parent === window.top &&
    ["home","radar","providers","pricing"].includes(page) &&
    new URLSearchParams(location.search).get("studio") === "preview";
  let current = null, revision = 0;
  const observers = new Set();

  function valid(c) {
    const text = (...values) => values.every(value => typeof value === "string");
    const bool = value => typeof value === "boolean";
    const list = (items,check) => Array.isArray(items) && items.every(item => item && check(item));
    const unique = items => new Set(items.map(item => item.id)).size === items.length;
    return c && text(c.brand,c.footer,c.banner,c.searchPlaceholder,c.searchButton) &&
      ["clay","pine","ocean"].includes(c.accent) &&
      bool(c.registrationOpen) && bool(c.trialOpen) &&
      Number.isInteger(c.trialDays) && c.trialDays >= 1 && c.trialDays <= 30 &&
      [...routes,"login"].every(id => {
        const p = c.pages?.[id];
        return p && text(p.title,p.description,p.heading,p.lead);
      }) &&
      list(c.nav,v => routes.includes(v.id) && bool(v.visible) && text(v.label)) &&
      unique(c.nav) && c.nav.length === routes.length &&
      list(c.sections,b => {
        if (!text(b.id) || !bool(b.visible)) return false;
        if (b.id === "partners") return true;
        if (!text(b.title)) return false;
        if (b.id === "pricing") return text(b.text,b.button);
        if (blocks.has(b.id)) return true;
        return /^custom-[a-f0-9-]{36}$/i.test(b.id) && text(b.text,b.button) && routes.includes(b.target);
      }) && unique(c.sections) && [...blocks.keys()].every(id=>c.sections.some(b=>b.id === id)) &&
      list(c.steps,item=>text(item.title,item.text)) && list(c.faq,item=>text(item.question,item.answer));
  }

  function el(tag, name, value) {
    const node = document.createElement(tag);
    if (name) node.className = name;
    if (value) node.textContent = value;
    return node;
  }
  function put(node, value) {
    if (node.textContent !== value) node.textContent = value;
  }

  // Используем только штатные ссылки. Меняются их подписи, видимость и порядок.
  function navigation() {
    if (!current) return;
    const logo = $(".logo > span");
    if (logo && logo.textContent !== current.brand) {
      if (current.brand === "SkinRadar") logo.replaceChildren("Skin",el("b","","Radar"));
      else logo.textContent = current.brand;
    }
    for (const container of $$("#primaryNav,#sidenav")) {
      const links = new Map($$("a",container).map(a => [a.getAttribute("href"),a]));
      let before = container.firstElementChild;
      for (const item of current.nav) {
        const link = links.get(path(item.id));
        if (!link) continue;
        link.hidden = !item.visible;
        // Текст следует за SVG в боковом меню.
        link.lastChild.nodeValue = item.label;
        if (link !== before) container.insertBefore(link,before);
        before = link.nextElementSibling;
      }
    }
    for (const [id,fragment] of [["features","features"],["faq","faqTitle"]]) {
      const help = $('#sidenav a[href="/skinradar-site/#'+fragment+'"]');
      if (help) help.hidden = !current.sections.find(b=>b.id===id).visible;
    }
  }

  function updateList(container, list, create, render) {
    while (container.children.length > list.length) container.lastElementChild.remove();
    list.forEach((value,i) => {
      if (!container.children[i]) container.append(create());
      render(container.children[i],value);
    });
  }

  function updateHome(content) {
    const heading = $("#headline");
    const title = content.pages.home.heading;
    if ((heading.dataset.title ?? "Сравните цены\nна скины CS2") !== title) {
      const [first, ...rest] = title.split("\n");
      const second = rest.join(" ");
      heading.replaceChildren(first);
      if (second) {
        const line = el("span");
        const match = second.match(/\bCS2$/i);
        if (match) line.append(second.slice(0,match.index),el("em","",match[0]));
        else line.textContent = second;
        heading.append(el("br"),line);
      }
      heading.dataset.title = title;
      heading.classList.toggle("long-headline",Math.max(first.length,second.length)>16);
    }
    $("#skinSearch").placeholder = content.searchPlaceholder;
    $(".finder button").firstChild.nodeValue = content.searchButton;
    updateList($(".steps"),content.steps,()=>{
      const li=el("li"); li.append(el("h3"),el("p")); return li;
    },(li,item) => {put($("h3",li),item.title); put($("p",li),item.text);});
    updateList($(".faq > div"),content.faq,()=>{
      const section=el("details"); section.append(el("summary"),el("p")); return section;
    },(section,item)=>{
      put($("summary",section),item.question);
      put($("p",section),item.answer);
    });
    const main = $("#top");
    const custom = new Map($$(".site-section",main).map(node=>[node.id,node]));
    for (const [id,node] of custom) if (!content.sections.some(b=>b.id===id)) node.remove();
    let before = $(".exhibit",main).nextElementSibling;
    for (const b of content.sections) {
      let node;
      if (blocks.has(b.id)) {
        node = $(blocks.get(b.id),main);
        if (b.id !== "partners") put($("h2",node),b.title);
        if (b.id === "pricing") {
          put($("p",node),b.text);
          put($("a",node),b.button);
        }
      } else {
        node = custom.get(b.id);
        if (!node) {
          node = el("section","block site-section");
          node.id = b.id;
          const link = el("a","ghost btn-like");
          node.append(el("h2"),el("p"),link);
        }
        put($("h2",node),b.title);
        put($("p",node),b.text);
        const link = $("a",node);
        put(link,b.button);
        link.hidden = !b.button;
        link.href = path(b.target);
      }
      node.hidden = !b.visible;
      // Не пересоздаём таблицу и анимацию, чтобы они сохранили свои обработчики.
      if (node !== before) main.insertBefore(node,before);
      before = node.nextElementSibling;
    }
  }

  function apply(content) {
    if (!valid(content)) return false;
    const copy = content.pages[page];
    document.title = copy.title;
    $('meta[name="description"]').content = copy.description;
    root.dataset.accent = content.accent;
    root.dataset.registration = content.registrationOpen ? "open" : "closed";
    let notice = $("#siteBanner");
    if (content.banner) {
      if (!notice) {
        notice = el("aside","site-banner");
        notice.id = "siteBanner";
        $("#topbar").after(notice);
      }
      put(notice,content.banner);
    } else notice?.remove();
    let footer = $(".foot > span");
    if (!footer) {
      const host = el("footer","foot");
      footer = el("span");
      host.append(footer);
      document.body.append(host);
    }
    put(footer,content.footer);
    if (page !== "login") {
      const heading = $("main h1");
      if (page === "home") updateHome(content);
      else put(heading,copy.heading);
      let lead = page === "home" ? $(".hero-copy .lead") : $(".page-head h1 + p:not([id])");
      if (!lead && copy.lead) {
        lead = el("p","site-lead");
        if (page === "cabinet") {
          const wrap = el("div");
          heading.replaceWith(wrap);
          wrap.append(heading);
        }
        heading.after(lead);
      }
      if (lead) {
        // Сохраняем неразрывные пробелы в исходной вёрстке.
        if (lead.textContent.replaceAll("\u00a0"," ") !== copy.lead) put(lead,copy.lead);
        lead.hidden = !copy.lead;
      }
    }
    current = content;
    navigation();
    for (const observer of observers) observer(content);
    return true;
  }

  let pending = false;
  async function refresh() {
    if (pending || document.hidden) return;
    pending = true;
    try {
      const response = await fetch(API+"/api/site",{
        method:"GET",credentials:"omit",redirect:"error",cache:"no-store",
        referrerPolicy:"no-referrer",signal:AbortSignal.timeout(6000)
      });
      if (!response.ok) return;
      const snapshot = await response.json();
      if (Number.isSafeInteger(snapshot.revision) && snapshot.revision > revision && apply(snapshot.content)) {
        revision = snapshot.revision;
      }
    } catch { /* Оставляем локальную разметку и последнюю успешно применённую публикацию. */ }
    finally { pending = false; }
  }

  if (framedSite) {
    // Только визуальный макет. Колесо и touch-прокрутка работают, формы и переходы отключены.
    for (const node of $$("#topbar,main,#sidenav,.foot")) node.inert = true;
    document.addEventListener("submit",event=>event.preventDefault(),true);
    if (preview) {
      window.addEventListener("message",event=>{
        if (event.origin !== API || event.source !== window.parent || event.data?.type !== "skinradar:preview") return;
        if (apply(event.data.content)) window.parent.postMessage({type:"skinradar:applied"},API);
      });
      window.parent.postMessage({type:"skinradar:ready"},API);
    }
  } else {
    refresh();
    document.addEventListener("visibilitychange",refresh);
    window.addEventListener("focus",refresh);
  }
  return {
    navigation, preview,
    get registrationOpen() {return current?.registrationOpen ?? true;},
    subscribe(listener) {
      observers.add(listener);
      if (current) listener(current);
      return ()=>observers.delete(listener);
    }
  };
})();
