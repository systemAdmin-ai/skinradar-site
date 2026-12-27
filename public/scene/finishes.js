/* Авторская роспись. Боковая проекция для каждой модели имеет ширину 1000.
   Все фрагменты одного предмета получают общую текстуру при создании сцены. */
const ink='#152027', gold='#f5b858', white='#f9efd6';

function line(c,path,stroke,width=2) {
  c.strokeStyle=stroke;
  c.lineWidth=width;
  c.stroke(new Path2D(path));
}
function rect(c,color,x,y,w,h) {
  c.fillStyle=color;
  c.fillRect(x,y,w,h);
}
function dot(c,x,y,r,color) {
  c.beginPath();
  c.arc(x,y,r,0,Math.PI*2);
  c.fillStyle=color;
  c.fill();
}
function rivets(c,points) {
  for(const [x,y] of points){
    dot(c,x,y,5,'#141921');
    dot(c,x,y,3,'#b3ac95');
    dot(c,x,y,1.8,'#393b41');
  }
}
function bands(c,x,y,h,color) {
  rect(c,color,x,y,10,h);
  rect(c,color,x+15,y,3,h);
}
function bloom(c,x,y,r,angle) {
  c.save();
  c.translate(x,y);
  c.rotate(angle);
  c.scale(r/20,r/20);
  for(let i=0;i<5;i++){
    c.rotate(Math.PI*.4);
    const petal=new Path2D('M0 1 Q-15 -13 -4 -21 L0 -18 L4 -21 Q15 -13 0 1');
    c.fillStyle=i%2?'#fce5b5':'#fff8dd';
    c.fill(petal);
    c.lineWidth=.85;
    c.strokeStyle='#bd4624';
    c.stroke(petal);
    line(c,'M0 -3 L0 -13 M-3 -5 L-5 -12 M3 -5 L5 -12','#dd643b',1.2);
  }
  dot(c,0,0,4.7,'#852318');
  dot(c,0,0,2.7,gold);
  c.restore();
}
export function vermilion(c) {
  const base=c.createLinearGradient(360,0,925,190);
  for(const [x,color] of [[0,'#a01d12'],[.25,'#ea4219'],[.5,'#bf1c10'],[.73,'#68131a'],[1,'#e4451b']]) base.addColorStop(x,color);
  rect(c,ink,0,0,1000,320);
  rect(c,base,245,0,742,230);
  // Гильошированная эмаль, лакированные тёмные вставки и золотая кайма.
  for(let j=0;j<12;j++) for(let i=0;i<25;i++){
    for(let k=0;k<4;k++){
      c.beginPath();
      c.arc(197+i*36+(j%2)*18,14+j*15,18-k*3,Math.PI,2*Math.PI);
      c.strokeStyle='#ffc88044'; c.lineWidth=1; c.stroke();
    }
  }
  rect(c,ink,249,33,210,7);
  rect(c,'#222128',429,0,310,31);
  rect(c,'#c59855',429,27,310,3);
  rect(c,ink,510,100,141,100);
  rect(c,'#261e22',337,97,245,216);
  for(let k=0;k<7;k++){
    const x=475+13*k;
    line(c,'M'+x+' 107 q-1 75 -95 147',k===0||k===6?gold:'#69403d',4);
  }
  line(c,'M452 159 Q489 180 560 186 M422 200 Q465 224 540 235','#e73b1f',14);
  line(c,'M457 148 Q488 168 560 176 M415 210 Q455 237 540 247',gold,3);
  rect(c,'#221d20',590,105,68,61);
  for(const x of [65,245,410,739,945]) bands(c,x,0,179,gold);
  for(let k=0;k<7;k++) rect(c,ink,276+17*k,48,9,13);
  // Ветки и цветы сливы проходят через соседние накладки.
  for(const branch of [
    'M242 88 Q300 96 352 40 L377 21 L448 17',
    'M436 91 Q483 63 532 67 L614 21 M498 71 L527 44 L569 35',
    'M960 136 L901 91 L851 89 L739 45 M897 90 L889 54 L844 23 M842 91 L793 115'
  ]) {
    line(c,branch,gold,11); line(c,branch,'#211b25',7);
  }
  for(const [x,y,r] of [[296,82,12],[333,60,21],[358,24,14],[464,78,13],[523,61,26],[552,37,14],[573,46,8],[783,58,14],[840,90,25],[868,73,11],[911,99,19],[925,126,9]]) bloom(c,x,y,r,x*.3);
  line(c,'M586 54 Q645 84 722 46',gold,7);
  bloom(c,646,63,18,.4);
  bloom(c,678,60,10,.72);
  for(let i=0;i<6;i++) rect(c,'#3f1713',654+6*i,119+13*i,80,5);
  rivets(c,[[451,47],[479,45],[587,79],[724,55],[925,71],[263,74],[405,72]]);
}

export function polar(c) {
  const night=c.createLinearGradient(0,40,0,168);
  for(const [x,color] of [[0,'#142250'],[.32,'#155280'],[.49,'#11b7b2'],[.68,'#b8f1db'],[1,'#13495f']]) night.addColorStop(x,color);
  rect(c,'#1a2431',0,0,1000,180);
  rect(c,night,322,55,640,118);
  dot(c,847,95,34,white);
  for(let k=0;k<90;k++) {
    const x=325+(k*171.4)%650;
    dot(c,x,60+20*Math.sin(k*4.05)+k%17,k%6===0?2:1,white);
  }
  // Два плана горного пейзажа со снежными гребнями.
  for(let i=0;i<2;i++){
    for(let k=0;k<12;k++){
      const x=303+k*62+i*24, y=88+Math.sin(k*57+3.1*i)*17+i*17;
      c.save(); c.translate(x,y);
      c.fillStyle=i?'#102943':'#3e7494';
      c.fill(new Path2D('M-72 70 L-33 29 L-20 23 L0 0 L32 28 L63 63 L72 88 L-75 88Z'));
      c.fillStyle=i?'#87cfcf':white;
      c.fill(new Path2D('M-33 29 L-20 23 L0 0 L32 28 L12 17 L3 22 L6 14 L0 7 L-13 30 L-14 20Z'));
      c.restore();
    }
  }
  for(const x of [14,115,310,445,518,645,696,936]) bands(c,x,0,x===936?168:53,gold);
  rect(c,'#187477',462,0,52,40);
  rect(c,'#187477',661,0,30,40);
  for(let i=0;i<6;i++){
    rect(c,'#7f9193',22+i*12,32,4,43);
    rect(c,'#2b424e',369+i*19,67,9,8);
  }
  line(c,'M558 75 L600 70 L627 78 L669 66','#ace9dc',2);
  for(const [x,y] of [[558,75],[600,70],[627,78],[669,66]]) dot(c,x,y,3.8,white);
  rivets(c,[[344,68],[540,68],[712,77],[919,82]]);
}

export function racing(c) {
  rect(c,'#1d2226',0,0,1000,360);
  rect(c,'#124185',268,0,711,360);
  const orange='#f76918';
  for(let j=0;j<4;j++) for(let i=0;i<9;i++){
    rect(c,(i+j)%2?white:ink,285+17*i,51+17*j,17,17);
  }
  const route='M425 309 L562 85 L772 85 L920 156 L1020 152';
  line(c,route,orange,125);
  line(c,route,ink,93);
  line(c,route,white,78);
  line(c,'M488 300 L600 115 L755 115 L900 187',orange,10);
  line(c,'M455 310 L586 97 L790 97',ink,3);
  for(let j=0;j<4;j++) for(let i=0;i<7;i++){
    rect(c,(i+j)%2?white:ink,875+16*i,56+16*j,16,16);
  }
  for(const x of [50,70,232,445,957]) bands(c,x,0,240,x===70?white:orange);
  for(let i=0;i<4;i++) rect(c,ink,670+i*8,164+i*19,71,7);
  dot(c,628,103,50,ink);
  dot(c,628,103,45,orange);
  dot(c,628,103,40,white);
  for(const x of [609,629]) line(c,'M'+x+' 83 l15 20 -15 20',ink,9);
  rivets(c,[[483,67],[510,112],[684,108],[710,73],[764,87],[937,135]]);
}
