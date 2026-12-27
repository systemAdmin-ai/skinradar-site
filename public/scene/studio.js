import * as T from './three.module.min.js';
import meshes from './collection-meshes.js';
import {vermilion,polar,racing} from './finishes.js?v=67';

// Положение подбирается для габаритов и центра тяжести каждой модели.
const finishes=[
  {id:'classic',draw:vermilion,width:5.52,stretch:1,y:1.51,roll:-.077,
    materials:{Wood:'paint',Black:'satin',DarkMetal:'satin',Metal:'steel',DarkWood:'paint'}},
  {id:'sniper',draw:polar,width:6.16,stretch:1.18,y:1.46,roll:-.109,
    materials:{Black:'satin',DarkMetal:'satin',Glass:'glass',Green:'paint',Grey:'steel'}},
  {id:'carbine',draw:racing,width:5.08,stretch:1,y:1.56,roll:-.098,
    materials:{Main:'paint',MainDark:'steel',MainLight:'satin'}}
];

function unpack(text,Type){
  const bytes=Uint8Array.from(atob(text),ch=>ch.charCodeAt(0));
  return new Type(bytes.buffer);
}

function buildModel(style) {
  const {positions,parts,height}=meshes[style.id];
  const canvas=document.createElement('canvas');
  canvas.width=1536;
  canvas.height=Math.ceil(height*canvas.width/30000);
  const c=canvas.getContext('2d');
  c.scale(canvas.width/1000,canvas.height*30/height);
  style.draw(c);
  const map=new T.CanvasTexture(canvas);
  map.colorSpace=T.SRGBColorSpace;
  map.anisotropy=4;
  const surfaces={
    paint:new T.MeshStandardMaterial({map,color:0xefedeb,roughness:.36,metalness:.18}),
    satin:new T.MeshStandardMaterial({map,color:0xd9d8d6,roughness:.43,metalness:.35}),
    steel:new T.MeshStandardMaterial({color:0x283039,roughness:.34,metalness:.58}),
    glass:new T.MeshStandardMaterial({color:0x167783,roughness:.12,metalness:.65})
  };
  const coords=unpack(positions,Int16Array);
  const xyz=new Float32Array(coords.length), uv=new Float32Array(coords.length/3*2);
  for(let i=0,j=0;i<coords.length;i+=3,j+=2) {
    xyz[i]=coords[i]*style.width/30000;
    xyz[i+1]=coords[i+1]*style.width*style.stretch/30000;
    xyz[i+2]=coords[i+2]*style.width/30000;
    uv[j]=.5+coords[i]/30000;
    uv[j+1]=.5+coords[i+1]/height;
  }
  const geo=new T.BufferGeometry();
  geo.setAttribute('position',new T.BufferAttribute(xyz,3));
  geo.setAttribute('uv',new T.BufferAttribute(uv,2));
  const indices=[], materials=[];
  for(const [name,data] of Object.entries(parts)) {
    const triangles=unpack(data,Uint16Array);
    geo.addGroup(indices.length,triangles.length,materials.length);
    indices.push(...triangles);
    materials.push(surfaces[style.materials[name]]);
  }
  geo.setIndex(indices);
  const flat=geo.toNonIndexed();
  flat.computeVertexNormals();
  const mesh=new T.Mesh(flat,materials);
  mesh.name=style.id;
  mesh.castShadow=mesh.receiveShadow=true;
  return mesh;
}

// Локальные модели CC0 с авторской росписью SkinRadar.
export function createStudio(scene,camera,step) {
  const plane=new T.Group();
  plane.quaternion.copy(camera.quaternion);
  scene.add(plane);
  const models=finishes.map(buildModel);
  for(const mesh of models) {
    mesh.visible=false;
    plane.add(mesh);
  }

  let index=Math.floor(Math.random()*models.length);
  let revealed=false, phase=0;
  return (t,dt,x,y,scroll)=>{
    if(scroll<.045 && revealed) {
      models[index].visible=false;
      index=(index+1+Math.floor(Math.random()*(models.length-1)))%models.length;
      phase=0;
      revealed=false;
    }
    const mesh=models[index];
    mesh.visible=scroll>.34;
    if(!mesh.visible) return;
    if(scroll>.87) revealed=true;

    const {y:peak,roll}=finishes[index];
    const lift=step(.4,.97,scroll);
    const deploy=step(.34,.59,scroll);
    const arc=Math.sin(lift*Math.PI);
    mesh.position.set(.085*x*lift-.13*arc,
      -.19+(peak+.19+.043*Math.sin(t*1.07))*lift,
      .21+1.62*deploy+.37*arc);
    mesh.scale.setScalar(deploy*(.57+.405*lift));

    // Полный оборот за 12 секунд. Модель задерживается на широких ракурсах.
    phase+=Math.min(dt,.06)*Math.PI/6*step(.76,1,scroll);
    const yaw=phase-.28*Math.sin(2*phase);
    mesh.rotation.set(-1.07*(1-lift)-.20*lift+.085*y+.064*Math.sin(t*.87),
      -.27*(1-lift)+(.12*x-.1)*lift+yaw,
      -.012+roll*lift-.12*arc+.016*Math.sin(t*.8),'YXZ');
  };
}
