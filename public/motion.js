/* Один цикл для поля, камеры и механизмов. Поиск работает без WebGL. */
(() => {
  const scope=document.querySelector(".scope");
  const stage=document.querySelector(".exhibit");
  const hero=stage.querySelector(".hero");
  const product=scope.querySelector(".product");
  const canvas=document.querySelector("#equipment");
  const dial=scope.querySelector(".coordinates");
  const shadow=scope.querySelector(".contact");
  const reveal=scope.querySelector(".reveal-hint");
  const close=scope.querySelector(".case-close");
  const paper=document.querySelector(".paper");
  const terrain=paper.querySelector(".contours");
  const bar=document.querySelector("#topbar");
  const reduced=matchMedia("(prefers-reduced-motion: reduce)");
  const narrow=matchMedia("(max-width:760px)");
  const clamp=value=>Math.max(0,Math.min(value,1));
  let width, height, start, travel, maxScroll, x=0, y=0, hover=0;
  let scroll=0, page=0, targetX=0, targetY=0, over=0;
  let time=0, last=0, frame=0, visible=true, model, loading=false;
  let previewLink=null, activeUntil=0;
  const poster=product.querySelector("img");
  const closedPoster=poster.getAttribute("src");
  let fallback=false, mode="loading";
  function controls(state) {
    if(mode===state) return;
    mode=state;
    const showModels=mode==="open" || mode==="static";
    const focusDetails=showModels && document.activeElement===reveal;
    const focusReveal=mode==="closed" && scope.contains(document.activeElement);
    const posterURL=mode==="static"?"/skinradar-site/scene/case-open.png?v=67":closedPoster;
    if(poster.getAttribute("src")!==posterURL) poster.src=posterURL;
    reveal.hidden=mode!=="closed";
    close.hidden=mode!=="open";
    if(focusDetails && mode==="open") close.focus({preventScroll:true});
    if(focusReveal) reveal.focus({preventScroll:true});
  }
  reveal.addEventListener("click",()=>{
    window.scrollTo({top:Math.ceil(start+travel),behavior:"smooth"});
  });
  close.addEventListener("click",()=>{
    window.scrollTo({top:Math.max(0,Math.floor(start)),behavior:"smooth"});
  });
  const shortcuts=document.querySelectorAll(".shortcuts a");
  function showPreview(link) {
    previewLink=link;
    activeUntil=performance.now()+800;
    model?.preview(link);
    wake();
  }
  for(const link of shortcuts) {
    link.addEventListener("pointerenter",e=>{ if(e.pointerType!=="touch") showPreview(link) });
    link.addEventListener("pointerleave",()=>showPreview(null));
    link.addEventListener("focus",()=>showPreview(link));
    link.addEventListener("blur",()=>showPreview(null));
  }

  async function loadModel() {
    if (reduced.matches || loading || model || !visible || document.hidden) return;
    loading=true;
    try {
      const gl=canvas.getContext("webgl2",{alpha:true,antialias:true,powerPreference:"low-power"});
      if(!gl) { fallback=true; syncStage(); return; }
      const [view]=await Promise.all([
        import("./scene/case.js?v=67"),
        document.fonts.load("650 179px Oswald","SKINRADAR")
      ]);
      model=view.buildCase(canvas,gl);
      model.preview(previewLink);
      syncStage();
      wake();
    } catch { fallback=true; scope.classList.remove("ready"); syncStage(); }
  }

  function tick(now) {
    frame=0;
    if(reduced.matches) { sync(); return; }
    if(document.hidden) return;
    // Под размытым фоном регистрации нет смысла перерисовывать всю сцену WebGL.
    const signup = document.getElementById("signupDialog");
    if (signup?.open) {
      signup.addEventListener("close", wake, {once:true});
      return;
    }
    // Во время покоя сокращаем число отрисовок на экранах с высокой частотой.
    if(now>activeUntil && now-last<30 && visible) { wake(); return; }
    const dt=Math.max(.001,Math.min((now-last)*.001,.055));
    last=now;
    const ease=1-Math.exp(-dt*8.6);
    const top=Math.max(0,window.scrollY);
    const targetPage=clamp(top/maxScroll);
    page+=(targetPage-page)*ease;
    const phase=clamp((top-start)/travel);
    scroll+=Math.min(dt*1.22,(phase-scroll)*ease);
    x+=(targetX-x)*ease;
    y+=(targetY-y)*ease;
    hover+=(over-hover)*ease;
    if(visible) time+=dt;
    const dx=Math.cos(time*.47), dy=Math.sin(time*.58);
    terrain.style.transform='translate3d('+(-42*x+17*dx-125*page)+'px,'+(-26*y+12*dy-64*scroll-50*page)+'px,0) rotate('+(scroll*6+page*13+x*2)+'deg)';
    if(Math.abs(targetPage-page)>.00001 || !targetPage) {
      paper.style.setProperty("--cool",clamp(page*3.2).toFixed(3));
      paper.style.setProperty("--warm",clamp((page-.56)*2.8).toFixed(3));
      bar.style.setProperty("--read",targetPage.toFixed(4));
    }
    if(visible) {
      dial.style.transform='translate3d('+(-x*13+dx*4)+'px,'+(-y*10+dy*3)+'px,0) scale('+(1-.14*scroll)+')';
      shadow.style.opacity=.83-.13*Math.sin(time*1.08)-.1*hover;
      if(model && !canvas.matches("[data-lost]")) {
        model.draw({x,y,hover,t:time,scroll});
        const threshold=mode==="open" ? .76 : .87;
        controls(scroll>threshold?"open":"closed");
        scope.classList.add("ready");
      }
    }
    if(visible || Math.abs(targetPage-page)>.00001 || Math.abs(targetX-x)+Math.abs(targetY-y)>.002) wake();
  }
  function wake() {
    if(!frame && !document.hidden && !reduced.matches) frame=requestAnimationFrame(tick);
  }
  function syncStage() {
    const available=!!model && !reduced.matches && !canvas.hasAttribute("data-lost");
    stage.classList.toggle("showcase",available);
    if(!available) controls(reduced.matches || fallback || canvas.hasAttribute("data-lost")?"static":"loading");
    else if(mode==="static") controls("closed");
    if (!document.hidden) measure();
  }
  function measure() {
    const rect=scope.getBoundingClientRect();
    width=innerWidth; height=innerHeight;
    start=narrow.matches?Math.max(0,scrollY+rect.y-height*.51):0;
    travel=Math.min(245,Math.max(145,rect.height*.405));
    maxScroll=Math.max(1,document.documentElement.scrollHeight-height);
    if(stage.classList.contains("showcase")){
      let pin=Math.min(bar.offsetHeight,height-hero.offsetHeight-6);
      if(narrow.matches && pin<bar.offsetHeight-20) {
        const stats=document.querySelector("#indexStats");
        pin=Math.min(pin,bar.offsetHeight-stats.offsetTop-stats.offsetHeight-1);
      }
      if(narrow.matches && pin<bar.offsetHeight-70) {
        const heading=document.querySelector("#headline");
        pin=Math.min(pin,bar.offsetHeight-heading.offsetTop-heading.offsetHeight-4);
      }
      stage.style.setProperty("--pin",pin+"px");
      start=Math.max(0,scrollY+stage.getBoundingClientRect().top-pin);
      travel=Math.max(1,(stage.offsetHeight-hero.offsetHeight)*.87);
    }
    model?.resize();
    wake();
  }
  function sync() {
    cancelAnimationFrame(frame); frame=0;
    syncStage();
    if(reduced.matches) {
      scope.classList.remove("ready");
      for(const node of [product,shadow,dial,paper,terrain]) node.removeAttribute("style");
      bar.style.removeProperty("--read");
      x=y=targetX=targetY=scroll=page=hover=over=0;
    } else {
      loadModel();
      wake();
    }
  }
  canvas.addEventListener("webglcontextlost",event=>{
    event.preventDefault();
    canvas.dataset.lost="true";
    scope.classList.remove("ready");
    syncStage();
  });
  canvas.addEventListener("webglcontextrestored",()=>{ delete canvas.dataset.lost; syncStage(); });
  addEventListener("pointermove",e=>{
    if(e.pointerType==="touch" || reduced.matches || document.getElementById("signupDialog")?.open) return;
    activeUntil=performance.now()+650;
    targetX=clamp(e.clientX/width)*2-1;
    targetY=clamp(e.clientY/height)*2-1;
    over=scope.contains(e.target)?1:0;
    wake();
  },{passive:true});
  document.documentElement.addEventListener("pointerleave",()=>{targetX=targetY=over=0;wake()});
  addEventListener("scroll",()=>{ activeUntil=performance.now()+700; wake(); },{passive:true});
  addEventListener("resize",measure);
  new ResizeObserver(measure).observe(document.body);
  new IntersectionObserver(([entry])=>{visible=entry.isIntersecting;sync()}).observe(scope);
  reduced.addEventListener("change",sync);
  document.addEventListener("visibilitychange",sync);
  measure();
  sync();
  const enterObserver=new IntersectionObserver(entries=>{
    for(const entry of entries) if(entry.isIntersecting) {
      entry.target.classList.add("entered");
      enterObserver.unobserve(entry.target);
    }
  });
  document.querySelectorAll(".block,.steps li,#pricing").forEach(node=>enterObserver.observe(node));

  const rows = document.querySelector("#dealsTable tbody");
  let previous=new Map();
  function update() {
    const current=new Map();
    for(const row of rows.rows) {
      const price = row.querySelector(".best b");
      if (!price) continue;
      const key = row.dataset.name;
      if(previous.has(key) && previous.get(key)!==price.textContent) price.classList.add("price-change");
      current.set(key,price.textContent);
    }
    previous=current;
  }
  update();
  new MutationObserver(update).observe(rows,{childList:true});
})();
