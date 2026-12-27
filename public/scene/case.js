/* Жёсткий кейс SR-02. Все размеры в локальных координатах модели.
   Декали рисуются один раз. Подвижные узлы имеют собственные оси. */
import { createStudio } from './studio.js?v=67';
import * as T from './three.module.min.js';
import { RoundedBoxGeometry } from './RoundedBoxGeometry.js';
import { RoomEnvironment } from './RoomEnvironment.js';

function print(width, height, paint) {
  const label = document.createElement('canvas');
  label.width = width;
  label.height = height;
  paint(label.getContext('2d'));
  const texture = new T.CanvasTexture(label);
  texture.colorSpace = T.SRGBColorSpace;
  texture.anisotropy = 4;
  return new T.MeshStandardMaterial({map:texture,roughness:.72});
}

function plate(ctx,preview) {
  ctx.fillStyle = '#e7dfc8';
  ctx.fillRect(0,0,1200,680);
  ctx.strokeStyle = ctx.fillStyle = '#1c211f';
  ctx.lineWidth = 3;
  ctx.strokeRect(22,22,1156,636);
  ctx.font = '600 30px monospace';
  ctx.fillText('FIELD SERIES   /   02',60,87);
  ctx.fillText('SR – 047', 996,87);
  ctx.fillRect(60,116,1080,3);
  ctx.fillRect(60,547,1080,3);
  if (preview) {
    ctx.save();
    ctx.fillStyle = '#292d2b';
    ctx.translate(39,138);
    ctx.scale(5,5);
    ctx.fill(new Path2D(preview.path),"evenodd");
    ctx.restore();
    ctx.fillStyle = '#a53619';
    ctx.font = '650 121px Oswald,sans-serif';
    ctx.fillText(preview.text.toUpperCase(),674,378,468);
    ctx.fillStyle = '#1c211f';
  } else {
    ctx.lineWidth = 27;
    for (const r of [112,62]) {
      ctx.beginPath();
      ctx.arc(192,336,r,-.32,Math.PI*1.6);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(192,336);
    ctx.lineTo(282,246);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(192,336,23,0,Math.PI*2);
    ctx.fill();
    ctx.font = '650 179px Oswald,sans-serif';
    ctx.fillText('SKINRADAR',364,408,790);
  }
  ctx.font = 'bold 29px monospace';
  ctx.fillText('EQUIPMENT  /  CS2',60,616);
  for (let x=795; x<1135; x+=26) {
    ctx.beginPath();
    ctx.moveTo(x,585);
    ctx.lineTo(x+14,585);
    ctx.lineTo(x-3,620);
    ctx.lineTo(x-17,620);
    ctx.fill();
  }
}

function dial(ctx) {
  ctx.fillStyle = '#232726';
  ctx.fillRect(0,0,768,768);
  ctx.translate(384,384);
  ctx.strokeStyle = '#ddd7bc';
  for(let i=0;i<96;i++){
    ctx.fillStyle = i%24===0?'#f05527':'#ddd7bc';
    ctx.fillRect(-3,-348,6,i%8===0?37:16);
    ctx.rotate(Math.PI/48);
  }
  ctx.lineWidth=5;
  for (let r=90;r<=300;r+=98) {
    ctx.beginPath(); ctx.arc(0,0,r,0,2*Math.PI); ctx.stroke();
  }
  ctx.fillStyle='#dd4c20';
  ctx.beginPath(); ctx.moveTo(-25,-22); ctx.lineTo(210,-210); ctx.lineTo(24,22); ctx.fill();
  ctx.beginPath(); ctx.arc(0,0,35,0,Math.PI*2); ctx.fill();
}

export function buildCase(canvas, gl) {
  const renderer = new T.WebGLRenderer({canvas, context:gl, alpha:true, antialias:true});
  const scene = new T.Scene();
  const camera = new T.OrthographicCamera(-3.4,3.4,2.88,-2.88,.1,60);
  camera.position.set(0,7.8,9.5);
  camera.lookAt(0,0,0);
  const pmrem = new T.PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  scene.environment = pmrem.fromScene(room,.025).texture;
  scene.environmentIntensity = .47;
  room.dispose();
  pmrem.dispose();
  const sun = new T.DirectionalLight(0xfff8ea,1.66);
  sun.position.set(-4,7,3);
  scene.add(sun);
  renderer.shadowMap.enabled=true;
  renderer.shadowMap.type=T.PCFShadowMap;
  sun.castShadow=true;
  Object.assign(sun.shadow.camera,{left:-4,right:4,bottom:-4,top:4,near:1,far:16});
  sun.shadow.mapSize.set(1024,1024);
  sun.shadow.normalBias=.012;
  sun.shadow.bias=-.0003;
  sun.shadow.radius=3;
  const side = new T.DirectionalLight(0xfff7f2,1.03);
  side.position.set(6,1,-2);
  scene.add(side);

  function material(color, roughness=.54, metalness=.07) {
    return new T.MeshStandardMaterial({color,roughness,metalness});
  }
  const shell=material(0xca4c20), rib=material(0xd95423), inset=material(0x953012);
  const rubber=material(0x1d201f,.78), graphite=material(0x353939,.4,.32);
  const metal=material(0xa6a59c,.31,.82), dark=material(0x0f1111), foam=material(0x383c39,.96);
  const ivory=material(0xd7d1ba);
  const shapes = new Map();
  function group(parent, x=0,y=0,z=0) {
    const node=new T.Group();
    node.position.set(x,y,z);
    parent.add(node);
    return node;
  }
  function part(parent,shape,finish,x,y,z) {
    const node = new T.Mesh(shape,finish);
    node.position.set(x,y,z);
    parent.add(node);
    return node;
  }
  function box(parent,finish,x,y,z,w,h,d,r=.025) {
    const key=[w,h,d,r].join('/');
    if(!shapes.has(key)) shapes.set(key,r?new RoundedBoxGeometry(w,h,d,2,r):new T.BoxGeometry(w,h,d));
    return part(parent,shapes.get(key),finish,x,y,z);
  }
  function drum(parent,finish,x,y,z,r,h) {
    const key=[r,h].join('/');
    if(!shapes.has(key)) shapes.set(key,new T.CylinderGeometry(r,r,h,r>.45?80:16));
    return part(parent,shapes.get(key),finish,x,y,z);
  }
  const body=group(scene);
  const pivot=group(body,0,.20,-1.58);
  const lid=group(pivot,0,-.20,1.58);
  // Корпус, уплотнение и защита углов
  box(body,shell,0,-.28,0,4.90,.92,3.18,.16);
  box(body,inset,0,.09,0,4.99,.16,3.25,.06);
  box(body,rubber,0,.17,0,4.99,.088,3.26,.034);
  box(lid,shell,0,.46,0,4.92,.49,3.21,.13);
  box(lid,rib,0,.27,0,5,.11,3.27,.04);
  box(lid,inset,0,.690,0,3.51,.072,2.37,.036);
  box(lid,graphite,0,.72,0,3.38,.096,2.15,.048);
  box(lid,ivory,0,.774,0,3.10,.04,1.793,.018);
  part(lid,new T.PlaneGeometry(3.08,1.75),print(1200,680,plate),0,.796,0).rotation.x=-Math.PI/2;
  const previews=new Map();
  let active=null, requested=null, previousTime=0;
  function preview(link) {
    if(link && !previews.has(link)) {
      const art={text:link.textContent.trim(),path:link.querySelector("path").getAttribute("d")};
      const finish=print(1200,680,ctx=>plate(ctx,art));
      finish.transparent=true;
      finish.depthWrite=false;
      finish.opacity=0;
      const decal=part(lid,new T.PlaneGeometry(3.08,1.75),finish,0,.802,0);
      decal.rotation.x=-Math.PI/2;
      decal.visible=false;
      previews.set(link,decal);
    }
    requested=previews.get(link) || null;
  }
  for(const s of [-1,1]) {
    for(const t of [-1,1]) {
      box(body,rubber,s*2.235,-.34,t*1.36,.54,1.02,.58,.13);
      box(lid,graphite,s*2.235,.49,t*1.36,.56,.58,.6,.11);
      box(lid,rubber,s*2.235,.76,t*1.36,.4,.062,.39,.03);
      drum(lid,metal,s*2.235,.798,t*1.36,.070,.022);
      drum(lid,dark,s*2.235,.811,t*1.36,.034,.01);
      box(lid,rib,s*1.91,.51,t*.013,.195,.588,3.22,.082);
      for(const x of [.55,.77,1.71]) {
        box(body,rib,s*x,-.285,t*1.578,.105,.76,.14,.042);
        box(lid,rib,s*x,.46,t*1.404,.104,.53,.48,.042);
      }
    }
    for (const z of [-.85,-.54,-.22,.1,.42,.74]) {
      box(body,rib,s*2.433,-.31,z,.17,.77,.13,.052);
      box(lid,rib,s*2.433,.50,z,.17,.50,.13,.054);
    }
    for(const x of [.95,1.46]) drum(body,metal,s*x,.18,-1.616,.124,.43).rotation.z=Math.PI/2;
    box(body,graphite,s*.782,-.345,1.65,.345,.45,.245,.052);
    drum(body,metal,s*.782,-.345,1.788,.095,.044).rotation.x=Math.PI/2;
    box(body,rubber,s*.782,-.345,1.943,.184,.21,.484,.06);
    // Фиксаторы на пружинных петлях
    box(body,graphite,s*1.27,-.245,1.641,.54,.73,.208,.065);
    box(lid,rubber,s*1.27,.43,1.638,.54,.41,.19,.05);
    const latch=group(body,s*1.27,-.27,1.764);
    box(latch,metal,0,.207,.034,.397,.666,.085,.035);
    box(latch,graphite,0,.078,.099,.302,.276,.063,.029);
    box(latch,rubber,0,.47,.093,.466,.185,.135,.04);
    box(latch,rib,0,.47,.164,.257,.038,.014,.006);
    drum(latch,metal,0,0,.07,.07,.48).rotation.z=Math.PI/2;
    latch.name='clip';
    // Пеноматериал и держатели прибора
    box(body,foam,s*1.635,.202,0,1.05,.08,2.39,.036);
    for(let i=0;i<4;i++) {
      box(body,rubber,s*1.635,.246,(i-1.5)*.49,.72,.07,.28,.033);
      box(body,i===1?rib:graphite,s*1.635,.309,(i-1.5)*.49,.56,.125,.186,.06);
    }
  }
  box(body,rubber,0,-.345,2.10,1.73,.26,.25,.096);
  for(let i=-5;i<6;i++) box(body,graphite,i*.116,-.344,2.10,.044,.27,.267,.02);
  // Внутренность крышки и центральный лимб
  box(lid,graphite,0,.19,0,4.55,.058,2.9,.029);
  for(let i=-10;i<=10;i++) box(lid,rubber,i*.202,.147,0,.143,.082,2.57,.041);
  drum(body,dark,0,.24,0,1.067,.096);
  drum(body,metal,0,.3,0,.968,.054);
  const gauge=group(body,0,.332,0);
  part(gauge,new T.CircleGeometry(.895,80),print(768,768,dial),0,0,0).rotation.x=-Math.PI/2;

  // Партии одинаковых деталей уменьшают число команд WebGL.
  for(const parent of [body,lid]) {
    const batches = new Map();
    for(const node of parent.children) {
      if(!node.isMesh) continue;
      const key=node.geometry.id+'/'+node.material.id;
      if(!batches.has(key)) batches.set(key,[]);
      batches.get(key).push(node);
    }
    for(const nodes of batches.values()) {
      if(nodes.length<2) continue;
      const combined=new T.InstancedMesh(nodes[0].geometry,nodes[0].material,nodes.length);
      nodes.forEach((node,i)=>{node.updateMatrix();combined.setMatrixAt(i,node.matrix);parent.remove(node)});
      parent.add(combined);
    }
  }
  body.traverse(node=>{
    if(node.isMesh){
      node.castShadow=!node.material.map;
      node.receiveShadow=true;
    }
  });
  function step(a,b,t) {
    const k=T.MathUtils.clamp((t-a)/(b-a),0,1);
    return k*k*(3-2*k);
  }
  const clips=body.children.filter(obj=>obj.name==='clip');
  const poseStudio=createStudio(scene,camera,step);
  function resize() {
    const width=Math.min(1350,Math.ceil(canvas.clientWidth*Math.min(devicePixelRatio,2)));
    if(width>0) renderer.setSize(width,Math.round(width*2.88/3.4),false);
  }
  resize();
  return {resize,preview,draw({t,x,y,scroll,hover}) {
    const dt=Math.max(.001,t-previousTime);
    previousTime=t;
    if(active && active!==requested) {
      active.material.opacity=Math.max(0,active.material.opacity-dt*7);
      if(!active.material.opacity) {active.visible=false; active=null;}
    }
    if(!active && requested) active=requested;
    if(active && active===requested) {
      active.visible=true;
      active.material.opacity=Math.min(1,active.material.opacity+dt*5);
    }
    // Перед началом подъёма крышки отпускаем оба фиксатора.
    const ease=step(.055,.48,scroll);
    const frame=step(.27,.90,scroll);
    for(const clip of clips) clip.rotation.x=step(.005,.085,scroll)*1.45;
    pivot.rotation.x=-ease*1.40;
    gauge.rotation.y=.56*Math.sin(t*.72)+ease*1.55;
    body.rotation.set(.095+.054*Math.sin(t*.61)+y*.104+.16*ease,
                      -.49+.115*Math.sin(t*.52)+x*.19+.35*ease+.07*hover,
                      -.08+.022*Math.sin(t*.84)-x*.036+.085*ease);
    body.position.set(x*.09,.08*Math.sin(t*1.08)+hover*.09-.51*ease-1.63*frame,0);
    body.scale.setScalar(1-.17*ease-.41*frame);

    poseStudio(t,dt,x,y,scroll);
    renderer.render(scene,camera);
  }};
}
