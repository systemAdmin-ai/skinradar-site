/* Снимки цен GitHub Pages. У всех запросов фиксированный путь, без параметров поиска
   и данных аккаунта. Столбец цен в строке v1 соответствует тому же индексу в sources. */
globalThis.marketApi = (() => {
  "use strict";
  const supported = new Set(["market_csgo", "waxpeer", "lis_skins", "csfloat",
    "skinport", "skincash", "skinlab", "tastyrock"]);
  const categories = ["weapon", "knife", "gloves", "sticker", "graffiti", "agent", "container", "other"];
  const qualities = ["plain", "stattrak", "souvenir"];
  const caches = new Map();
  const positive = value => Number.isFinite(value) && value > 0;
  const validPrice = value => Number.isFinite(value) && value >= 3 && value <= 1e9;
  const cmp = (a,b) => a < b ? -1 : a > b ? 1 : 0;
  const round = (n,scale) => Math.round(n*scale) / scale;

  const minute = () => Math.floor(Date.now()/60000);
  const revision = data => data?.revision || 0;
  let latest, delivered, catalogVersion, retry = false;

  function read(file, version = 0, force = false) {
    // У Pages постоянные имена файлов. Минутный ключ меняет адрес сводки,
    // большой каталог и графики в памяти живут до смены ревизии.
    const key = version ? "v="+version : "m="+minute();
    const cached = caches.get(file);
    if (!force && cached?.key === key) return cached.promise;
    const entry = {key};
    const query = key + (version ? "&m="+minute() : "") + (force ? "&r="+Date.now() : "");
    entry.promise = fetch("./data/"+file+".json?"+query, {
      mode:"same-origin", credentials:"omit", cache:"no-store", redirect:"error",
      referrerPolicy:"no-referrer", signal:AbortSignal.timeout(20000)
    }).then(async response => {
      if (!response.ok) throw new Error();
      const data = await response.json();
      const valid = file.startsWith("history/")
        ? data?.points && typeof data.points === "object" && !Array.isArray(data.points)
        : Array.isArray(data?.sources) && (file === "market"
            ? data.version === 1 && Array.isArray(data.rows) : Array.isArray(data.deals));
      if (!valid || (data.revision != null && (!Number.isSafeInteger(data.revision)
          || data.revision <= 0 || data.revision > 8640000000000))) throw new Error();
      // CDN может в течение одного обновления отдать файлы разных выпусков.
      if (file !== "deals" && revision(data) !== version) throw new Error();
      return data;
    }).catch(() => {
      if (caches.get(file) === entry) caches.delete(file);
      throw new Error("Не удалось загрузить данные. Попробуйте обновить страницу.");
    });
    caches.set(file,entry);
    return entry.promise;
  }

  async function bulletin(force = false) {
    try {
      const data = await read("deals",0,force);
      if (!latest || revision(data) >= revision(latest)) latest = data;
    } catch (error) {
      // При сбое всё равно пересчитываем срок действия сохранённых цен.
      if (!latest || force) throw error;
    }
    return latest;
  }

  // До появления revision используем времена и состояние всех площадок.
  function signature(data,sources) {
    return JSON.stringify([revision(data),sources.map(s=>[s.provider,s.updated_at,s.status,s.items])]);
  }

  globalThis.watchMarket = listener => {
    let running = false, stopped = false;
    async function check() {
      if (running || stopped || document.hidden) return;
      running = true;
      try {
        const data = await bulletin();
        const next = signature(data,sourcesOf(data,Date.now()));
        if (stopped || document.hidden || (!retry && delivered === next)) return;
        retry = false;
        if (await listener() === false) retry = true;
        else if (!retry) delivered = next;
      } catch {
        retry = true;
      } finally { running = false; }
    }
    const interval = setInterval(check,60000);
    document.addEventListener("visibilitychange",check);
    globalThis.addEventListener("online",check);
    return () => {
      stopped = true;
      clearInterval(interval);
      document.removeEventListener("visibilitychange",check);
      globalThis.removeEventListener("online",check);
    };
  };

  function timestamp(value) {
    if (typeof value !== "string" || !/^\d{4}-\d\d-\d\d[T ]\d\d:\d\d/.test(value)) return NaN;
    const iso = value.replace(" ","T");
    return Date.parse(/[Zz]$|[+-]\d\d:\d\d$/.test(iso) ? iso : iso+"Z");
  }

  function fresh(at,ttl,now) {
    const age = now - timestamp(at);
    return age >= 0 && age <= ttl*1000;
  }

  function sourcesOf(snapshot,now) {
    const seen = new Set();
    return snapshot.sources.map(row => {
      const provider = row?.provider;
      if (!supported.has(provider) || seen.has(provider) || row.status === "disabled")
        return {provider,status:"disabled",items:0};
      seen.add(provider);
      const maximum = 7200;
      const ttl = Number.isFinite(row?.ttl_seconds) ? Math.min(maximum,row.ttl_seconds) : maximum;
      const at = row?.updated_at || null;
      const ok = row?.status === "fresh" && Number.isSafeInteger(row.items)
        && row.items > 0 && ttl > 0 && fresh(at,ttl,now);
      return {provider, ttl_seconds:ttl, updated_at:at, items:ok ? row.items : 0,
        status:ok ? "fresh" : at ? "stale" : "empty"};
    });
  }

  function summary(sources,pool) {
    const active = sources.filter(s => s.items).sort((a,b) => timestamp(b.updated_at)-timestamp(a.updated_at));
    return {sources,pool,updated_at:active[0]?.updated_at || null,currency:"RUB",
      steam_coverage:{total:pool,with_price:null,percent:null}};
  }

  // Собираем адреса сами. Произвольные ссылки из снимка в браузер не передаём.
  function listing(provider,name) {
    const slug = s => s.toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"");
    if (provider === "skinport") {
      const phase = /Doppler (Phase [1-4]|Black Pearl|Emerald|Ruby|Sapphire) \(/;
      const version = name.match(phase)?.[1];
      return "https://skinport.com/item/"+slug(name.replace(phase,"Doppler ("))+
        (version ? "+"+slug(version) : "");
    }
    if (provider === "skincash") return "https://skincash.gg/en/market/item/"+slug(name.replaceAll("&"," and "));
    if (provider === "waxpeer") {
      const slug = name.replaceAll("★ ","").replaceAll("StatTrak™ ","stattrak-")
        .toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"") || "item";
      return "https://waxpeer.com/ru/"+slug+"/item";
    }
    const encoded = encodeURIComponent(name).replace(/[!'()*]/g,
      c => "%"+c.charCodeAt(0).toString(16).toUpperCase());
    if (provider === "market_csgo") return "https://market.csgo.com/ru/"+encoded;
    if (provider === "lis_skins") return "https://lis-skins.com/market/csgo/?search="+encoded;
    if (provider === "skinlab") return "https://skinlab.gg/ru/buy?q="+encoded;
    if (provider === "tastyrock") return "https://tastyrock.com/projects/marketplace/items/730/"+encoded;
    if (provider === "csfloat") return "https://csfloat.com/search?market_hash_name="+encoded+"&sort_by=lowest_price";
    return "";
  }

  function int(value,fallback,min,max) {
    const n = Number(value);
    return value && Number.isSafeInteger(n) ? Math.min(max,Math.max(min,n)) : fallback;
  }

  const weaponSkin = (name,image) => Boolean(image) && !name.startsWith("★") && / \| .* \(.*\)$/.test(name);
  // В генераторе и радаре сравниваем целые копейки. Граница 69,95 % округляется до 70 %.
  const cents = price => Math.round(price*100);
  function comparable(a,b) {
    const lo = cents(a), hi = cents(b);
    return hi > lo && (hi-lo)*10000 < 6995*hi;
  }
  function benefit(a,b,provider) {
    const lo = cents(a), hi = cents(b);
    return {next_provider:provider,next_price:b,saving_rub:(hi-lo)/100,
      saving_pct:Math.floor(((hi-lo)*20000+hi)/(hi*2))/100};
  }
  const bySaving = (a,b) => cents(a.price)/cents(a.next_price) - cents(b.price)/cents(b.next_price) ||
    b.saving_rub - a.saving_rub || cmp(a.item_name,b.item_name);

  function deals(data,sources,params,now) {
    const active = new Map(sources.filter(s => s.items).map(s => [s.provider,s]));
    const count = active.size === 1 ? active.values().next().value.items : active.size ? data.pool : 0;
    const rows = [], seen = new Set();
    for (const d of data.deals) {
      if (d?.category !== "weapon" || typeof d.item_name !== "string" || seen.has(d.item_name)
          || !d.wear || !weaponSkin(d.item_name,d.image_id) || !validPrice(d.price) || d.price < 500
          || !validPrice(d.next_price) || !comparable(d.price,d.next_price)
          || d.provider === d.next_provider || !active.has(d.provider) || !active.has(d.next_provider)) continue;
      const at = d.updated_at || active.get(d.provider).updated_at;
      if (!fresh(at,active.get(d.provider).ttl_seconds,now)) continue;
      seen.add(d.item_name);
      rows.push({item_name:d.item_name,image_id:d.image_id,category:d.category,weapon:d.weapon,
        ...(d.image_example ? {image_example:true} : {}),price_max:d.price_max,spread:d.spread,
        wear:d.wear,quality:d.quality,price:d.price,provider:d.provider,updated_at:at,
        url:listing(d.provider,d.item_name),steam:null,...benefit(d.price,d.next_price,d.next_provider)});
    }
    const limit = int(params.get("limit"),20,1,100);
    return {...summary(sources,count),deals:rows.sort(bySaving).slice(0,limit),with_steam:0};
  }

  function radar(data,sources,params,snapshot) {
    const get = key => (params.get(key) || "").trim();
    const exact = get("exact") === "1";
    const q = exact ? get("q") : get("q").slice(0,80);
    const words = q.toLowerCase().replaceAll("|"," ").replaceAll("-","").split(/\s+/).filter(Boolean).slice(0,12);
    const category = categories.includes(get("category")) ? get("category") : "";
    const quality = qualities.includes(get("quality")) ? get("quality") : "";
    const weapon = get("weapon"), wear = get("wear");
    const markets = sources.map(s => s.status === "disabled" ? null : s.provider);
    const provider = [...new Set(get("provider").split(",").filter(p => markets.includes(p)))];
    const selected = sources.map(s => !provider.length || provider.includes(s.provider));
    const min = positive(Number(get("min"))) ? Number(get("min")) : 0;
    const max = positive(Number(get("max"))) ? Number(get("max")) : null;
    const inRange = value => value >= min && (max === null || value <= max);
    const limit = int(get("limit"),50,1,200);
    const requested = int(get("offset"),0,0,Number.MAX_SAFE_INTEGER);
    // У обновившегося списка другие позиции. Возвращаем весь видимый диапазон,
    // иначе при нажатии «Показать ещё» появятся повторы и пропуски.
    const offset = params.has("if_snapshot") && get("if_snapshot") !== snapshot ? 0 : requested;
    const sort = ["name","price_desc","spread","saving"].includes(get("sort")) ? get("sort") : "price_asc";
    const saving = sort === "saving";
    const available = sources.flatMap((s,i) => s.items ? [i] : []);
    const counts = {category:new Map(),weapon:new Map(),wear:new Map(),provider:new Map()};
    const add = (dim,key) => {
      if (key) counts[dim].set(key,(counts[dim].get(key) || 0)+1);
    };
    const matches = [];
    let pool = 0;
    for (const row of data.rows) {
      if (!Array.isArray(row)) continue;
      const [name,gun,condition,kind,cat,image,prices] = row;
      if (typeof name !== "string" || !Array.isArray(prices) || !available.some(i => validPrice(prices[i]))) continue;
      pool++;
      if (quality && kind !== quality) continue;
      if (exact && name !== q) continue;
      if (!exact && words.length) {
        const normalized = name.toLowerCase().replaceAll("-","");
        if (!words.every(w => normalized.includes(w))) continue;
      }
      const catOK = !category || cat === category, gunOK = !weapon || gun === weapon, wearOK = !wear || condition === wear;
      // Каждая группа фильтров показывает варианты, доступные без собственного фильтра.
      const indices = [];
      let matchingQuote = false;
      for (const i of available) {
        if (!validPrice(prices[i])) continue;
        const priced = inRange(prices[i]);
        if (priced && catOK && gunOK && wearOK) add("provider",markets[i]);
        if (!selected[i]) continue;
        if (priced) matchingQuote = true;
        if (saving || priced) indices.push(i);
      }
      if (matchingQuote) {
        if (gunOK && wearOK) add("category",cat);
        if (catOK && wearOK) add("weapon",gun);
        if (catOK && gunOK) add("wear",condition);
      }
      if (!catOK || !gunOK || !wearOK || !indices.length) continue;
      indices.sort((a,b) => prices[a]-prices[b] || cmp(markets[a],markets[b]));
      const price = prices[indices[0]], high = prices[indices.at(-1)];
      const result = {row,indices,item_name:name,price,price_max:high,rawSpread:(high-price)*100/high};
      if (saving) {
        // Отсекаем по минимуму после группировки. Иначе 450/550/1100 попадёт в подборку от 500 ₽.
        const next = prices[indices[1]];
        if (indices.length < 2 || !inRange(price) || !comparable(price,next)
            || (category === "weapon" && (!condition || !weaponSkin(name,image)))) continue;
        Object.assign(result,benefit(price,next,markets[indices[1]]));
      }
      matches.push(result);
    }
    const byName = (a,b) => cmp(a.item_name.toLowerCase(),b.item_name.toLowerCase());
    const ordering = {price_asc:(a,b) => a.price-b.price || byName(a,b),
      price_desc:(a,b) => b.price-a.price || byName(a,b), name:byName, saving:bySaving,
      spread:(a,b) => b.rawSpread-a.rawSpread || a.price-b.price || cmp(a.item_name,b.item_name)};
    matches.sort(ordering[sort]);
    // Не создаём десятки тысяч URL и карточек, когда видна лишь одна страница.
    function materialize({row,indices,rawSpread,...item}) {
      const [name,gun,condition,kind,cat,image,prices] = row;
      const quotes = indices.map(i => ({provider:markets[i],price:prices[i],
        url:listing(markets[i],name),updated_at:sources[i].updated_at}));
      return {...item,...quotes[0],weapon:gun,wear:condition,quality:kind,category:cat,
        image_id:image,spread:round(rawSpread,10),providers:quotes,steam:null};
    }
    const items = matches.slice(offset,requested+limit).map(materialize);
    const name = get("dialog");
    const open = name && matches.find(item => item.item_name === name);
    const facets = {};
    for (const [dim,values] of Object.entries(counts)) {
      facets[dim] = Array.from(values,([key,n]) => ({key,n}))
        .sort((a,b) => (dim === "wear" ? 0 : b.n-a.n) || cmp(a.key,b.key));
    }
    facets.weapon = facets.weapon.slice(0,120);
    const providers = sources.filter(s => s.items).sort((a,b) => b.items-a.items);
    return {...summary(sources,pool),items,total:matches.length,limit,offset,facets,
      dialog:open ? materialize(open) : null,
      providers,providers_count:providers.length,steam_queue:0,
      filters:{q,...(exact ? {exact:true} : {}),category,weapon,wear,quality,provider,min,max,sort}};
  }

  async function history(params,version,force) {
    const name = (params.get("item_name") || "").trim();
    if (!name || name.length > 256) throw new Error("Укажите название предмета.");
    // Такой же выбор файла у генератора. Символы вне BMP считаются один раз.
    const bucket = [...name].reduce((n,c) => n+c.codePointAt(0),0) % 64;
    const {points} = await read("history/"+String(bucket).padStart(2,"0"),version,force);
    const rows = Object.hasOwn(points,name) ? points[name] : [];
    const now = Date.now(), prices = new Map();
    for (const point of Array.isArray(rows) ? rows : []) {
      if (!Array.isArray(point)) continue;
      const [at,price] = point;
      const t = timestamp(at);
      if (validPrice(price) && t <= now && now-t < 86400000) {
        prices.set(t,Math.min(prices.get(t) ?? Infinity,price));
      }
    }
    return {item_name:name,currency:"RUB",points:[...prices].sort((a,b) => a[0]-b[0])
      .map(([ts,price]) => ({at:new Date(ts).toISOString(),price}))};
  }

  return async function marketApi(path) {
    const [route,query] = path.split("?",2);
    const params = new URLSearchParams(query);
    if (!["/api/radar","/api/deals","/api/providers","/api/history"].includes(route)) throw new Error("Неизвестный запрос.");
    const force = params.get("refresh") === "1";
    try {
      // Открытая карточка показывает график той же версии, что и её цены.
      if (route === "/api/history" && !force && catalogVersion != null
          && params.get("revision") === String(catalogVersion)) {
        return await history(params,catalogVersion,false);
      }
      const feed = await bulletin(force);
      const version = revision(feed);
      if (route === "/api/history") return await history(params,version,force);
      const data = route === "/api/radar" ? await read("market",version,force) : feed;
      if (route === "/api/radar" && (force || catalogVersion !== version)) {
        catalogVersion = version;
        for (const key of caches.keys()) if (key.startsWith("history/")) caches.delete(key);
      }
      const now = Date.now(), sources = sourcesOf(data,now);
      const snapshot = signature(data,sources);
      const checked_at = version ? new Date(version*1000).toISOString() : feed.updated_at || null;
      let result;
      if (route === "/api/providers") {
        result = {sources,scanner_enabled:sources.some(s => s.items),
          steam:{items:0,updated_at:null},steam_enabled:false};
      } else if (route === "/api/radar") {
        result = radar(data,sources,params,snapshot);
      } else if (sources.some(s => s.items) && sources.some((s,i) =>
        s.status === "stale" && data.sources[i].status === "fresh")) {
        // Если часть прайсов истекла уже в браузере, меняются и минимум, и место
        // в рейтинге. Только тогда для главной нужен полный каталог.
        const catalog = await read("market",version,force);
        const limit = int(params.get("limit"),8,1,8);
        const ranked = radar(catalog,sources,new URLSearchParams(
          "category=weapon&min=500&sort=saving&limit="+limit),snapshot);
        result = {...summary(sources,ranked.pool),deals:ranked.items,with_steam:0};
      } else {
        result = deals(data,sources,params,now);
      }
      delivered = snapshot;
      // Нельзя удалять выключенные столбцы до сопоставления цен с площадками.
      return {...result,sources:sources.filter(s => s.status !== "disabled"),checked_at,snapshot,revision:version};
    } catch (error) {
      retry = true;
      throw error;
    }
  };
})();
