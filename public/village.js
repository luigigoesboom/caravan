// A 240 x 160 pixel stage. All the buildings use the same 2:1 ground axes.
const ink = "#292738", beam = "#644032", plank = "#bc7541", oak = "#efb967";
const ivory = "#fff1bd", plaster = "#e9c78e", shade = "#bb8058";
const roofs = {
  red: ["#873a34","#cb5037","#ff8750"],
  straw: ["#905332","#d38a35","#ffd571"],
  slate: ["#41415a","#626887","#95a7b3"],
  plum: ["#593556","#9e5374","#df8592"],
  blue: ["#25475c","#367b8a","#86c6bc"],
};
const towns = {
  varn:   ["red","blue","salt"],
  oskel:  ["straw","red","grain"],
  hollin: ["plum","blue","cloth"],
  durn:   ["slate","red","iron"],
  brask:  ["red","slate","tools"],
  sallow: ["blue","straw","spice"],
  merrow: ["red","plum","wine"],
};

export function villageArt(id) {
  const [roof, trim, trade] = towns[id] ?? towns.varn;
  const canvas = document.createElement("canvas");
  canvas.width = 240;
  canvas.height = 160;
  const ctx = canvas.getContext("2d");
  const reverse = ["grain","tools","spice"].includes(trade);
  if (reverse) {
    ctx.translate(canvas.width,0);
    ctx.scale(-1,1);
  }
  let seed = trade==="salt" ? 193 : id.charCodeAt(0)*31 + id.length;
  const random = n => Math.floor(n * ((seed = seed * 16807 % 2147483647) / 2147483647));
  function box(color,x,y,w=1,h=1) {
    ctx.fillStyle = color;
    ctx.fillRect(Math.round(x),Math.round(y),w,h);
  }
  function line(color,x,y,u,v,size=1) {
    const n = Math.max(1,Math.abs(u-x),Math.abs(v-y));
    for (let i=0;i<=n;i++) box(color,x+(u-x)*i/n,y+(v-y)*i/n,size,size);
  }
  // Fill on integer scanlines to keep diagonal edges free of anti-aliasing.
  function poly(color, points, edge=ink) {
    const ys = points.map(p=>p[1]);
    for (let y=Math.min(...ys);y<Math.max(...ys);y++) {
      const xs=[];
      points.forEach(([a,b],i)=>{
        const [c,d]=points[(i+1)%points.length];
        if ((b<=y)!==(d<=y)) xs.push(Math.round(a+(c-a)*(y-b)/(d-b)));
      });
      xs.sort((a,b)=>a-b);
      for (let i=0;i<xs.length;i+=2) box(color,xs[i],y,xs[i+1]-xs[i]+1);
    }
    if (edge) points.forEach((p,i)=>line(edge,...p,...points[(i+1)%points.length]));
  }
  function diamond(c,x,y,r,edge=null) {
    poly(c,[[x-r,y],[x,y-r/2],[x+r,y],[x,y+r/2]],edge);
  }
  function tree(x,y,h) {
    diamond("#557441",x-3,y,10);
    box(ink,x-2,y-9,5,10);
    box(plank,x,y-6,2,6);
    for(let i=0;i<3;i++) {
      const w=9-i*2, b=Math.round(y-5-i*(h-9)/3);
      poly("#16433e",[[x-w,b-1],[x,b-12],[x+w,b-1],[x+2,b+2],[x-3,b+1]]);
      poly("#337049",[[x-w+2,b-2],[x,b-10],[x+w-2,b-2],[x,b]],null);
      line("#81aa44",x+1,b-8,x+w-2,b-2,2);
      box("#b9ca56",x+2,b-5,2);
    }
  }
  function house(x,y,style,tall=false,flip=false) {
    ctx.save();
    ctx.translate(x,y);
    if(flip) ctx.scale(-1,1);
    const [dark,tile,shine]=roofs[style], h=tall?22:14;
    diamond("#61773f",-4,-6,24);
    poly(shade,[[-18,-9],[-18,-h-9],[-10,-h-20],[-2,-h-1],[-2,-1]]);
    poly(plaster,[[-2,-1],[-2,-h-1],[18,-h-11],[18,-11]]);
    for(const a of [-17,-10,-3]) {
      const b=Math.floor(a/2);
      line(beam,a,b-1,a,b-h+(a===-10?-7:0));
    }
    for (const a of [0,9,17]) line(beam,a,-2-(a>>1),a,-h-2-(a>>1));
    for(const k of tall?[2,12]:[2]) {
      line(beam,-18,-9-k,-2,-1-k);
      line(beam,-2,-1-k,18,-11-k);
      for(const a of [-14,-7,4,13]) {
        const b=-7-k-Math.floor(Math.abs(a)/2);
        box(ink,a-1,b,4,5);
        box("#83b6ba",a,b+1,2,2);
        box(oak,a-1,b+4,4);
      }
    }
    box(ink,3,-12,6,9);
    box(beam,4,-11,4,7);
    box(oak,6,-8);
    line(ink,2,-3,9,-6);
    if (y%2) {
      box(beam,11,-14,6,2);
      box("#4b8040",10,-15,7,2);
      box("#f45e45",11,-16,2,2);
      box(ivory,15,-16,1,2);
    }
    line(beam,-18,-h-9,-2,-h-1);
    line(ink,-20,-h-8,-10,-h-21,2);
    poly(dark,[[-10,-h-20],[10,-h-30],[21,-h-11],[0,-h]]);
    poly(tile,[[-9,-h-19],[10,-h-28],[19,-h-12],[1,-h-3]],null);
    for(let i=0;i<4;i++) {
      const a=-9+i*2.5,b=-h-19+i*4;
      line(i===0?shine:dark,a,b,a+19,b-9);
      for(let j=0;j<3;j++) box(shine,a+j*6+i%2*2,b+2-j*3-i%2,3);
    }
    if (x%3) {
      box(ink,3,-h-31,5,9);
      box(shade,4,-h-29,3,7);
      box(plaster,6,-h-29,1,7);
      box(ink,2,-h-32,7,3);
      box(ivory,3,-h-32,5);
    }
    ctx.restore();
  }
  function stall(x,y,style) {
    diamond("#67743b",x-1,y-2,14);
    for (const a of [-10,9]) box(ink,x+a,y-12,2,13);
    box(ink,x-11,y-4,23,6);
    box(plank,x-10,y-2,21,3);
    for (let i=0;i<5;i++) {
      const a=x-10+i*4;
      box(i%2?oak:ivory,a,y-5,3,2);
      box(beam,a,y-1,1,3);
    }
    poly(ink,[[x-12,y-10],[x-8,y-17],[x+12,y-17],[x+10,y-9],[x-12,y-9]]);
    for(let i=0;i<5;i++) {
      const a=x-11+i*4;
      for(let j=0;j<6;j++) box(i%2?ivory:roofs[style][1],a+3-Math.floor(j/2),y-16+j,4);
      box(i%2?plaster:roofs[style][0],a+1,y-10,3,2);
    }
  }
  function wagon(x,y) {
    ctx.save();
    ctx.translate(x,y);
    diamond("#ab7548",-5,-4,14);
    diamond("#ab7548",9,0,10);
    box(ink,-18,-15,19,10);
    box(plank,-17,-12,17,5);
    for(let i=-16;i<0;i+=4) box(beam,i,-12,1,6);
    poly(plaster,[[-19,-12],[-19,-18],[-16,-22],[-4,-20],[0,-17],[0,-10]]);
    poly(ivory,[[-18,-18],[-15,-21],[-5,-19],[-7,-13],[-18,-15]],null);
    line(oak,-12,-20,-14,-14);
    box(ink,-5,-16,5,6);
    box(oak,-4,-14,3,3);
    for (const [a,b] of [[-15,-7],[-4,-5]]) {
      box(ink,a-3,b-4,6,8);
      box(ink,a-4,b-2,8,4);
      box(plank,a-2,b-3,4,6);
      box(ink,a-1,b-2,2,4);
      box(oak,a-1,b,2);
    }
    for (const a of [5,8,14,17]) {
      box(ink,a,-7,2,8-(a%2)*2);
      box(plank,a,-7,1,5-(a%2)*2);
    }
    poly("#a8562e",[[3,-9],[6,-12],[13,-11],[16,-16],[19,-16],[22,-10],[21,-8],[17,-10],[15,-5],[6,-6]]);
    line(ink,12,-11,16,-17,2);
    box(ink,18,-18,1,3);
    box(ink,19,-13);
    box(ivory,20,-11,2,2);
    line(ink,4,-10,2,-5,2);
    line(ink,11,-11,10,-6,2);
    line(beam,0,-9,14,-5,2);
    line(oak,0,-9,14,-5);
    ctx.restore();
  }

  function industry() {
    if (trade==="salt") {
      for(const [x,y] of [[181,43],[160,54],[202,54],[181,65]]) {
        diamond(beam,x,y,20);
        diamond("#79c0c6",x,y,18,oak);
        line(ivory,x-10,y+2,x+2,y-4);
      }
      for(const [x,y] of [[151,71],[167,79],[183,83]]) {
        poly(plaster,[[x-9,y],[x,y-9],[x+10,y],[x,y+3]],shade);
        poly(ivory,[[x-2,y+2],[x,y-8],[x+9,y]],null);
      }
    } else if (trade==="grain" || trade==="wine") {
      const wheat=trade==="grain";
      for(let j=0;j<6;j++) {
        const x=176+j*6, y=41+j*3;
        line(beam,x,y,x-37,y+19,4);
        for(let i=0;i<38;i+=2) {
          const a=x-i,b=y+i/2;
          box(wheat?"#c48033":"#345633",a,b-5,4,8);
          box(wheat?"#ffd559":"#558840",a,b-6,4,5);
          box(wheat?ivory:"#9fc74c",a,b-6,2);
          if (!wheat && i%6===0) box("#733d69",a,b-3,3,3);
        }
      }
      if(wheat) {
        poly(plaster,[[178,49],[182,17],[199,17],[203,49],[191,54]]);
        poly(shade,[[178,49],[182,17],[189,17],[191,54]],beam);
        poly(roofs.red[1],[[178,18],[190,5],[203,18]]);
        box(beam,188,42,6,10);
        for(const [dx,dy] of [[1,1],[-1,1],[1,-1],[-1,-1]]) {
          line(ink,190,25,190+dx*16,25+dy*16,2);
          line(beam,189+dx*6,24+dy*6,189+dx*15,24+dy*15,5);
          line(ivory,190+dx*6,25+dy*6,190+dx*15,25+dy*15,3);
        }
        box(ink,189,24,4,4);
      } else {
        house(191,45,"plum");
        for (const x of [180,189,198]) {
          box(ink,x,78,8,11);
          box(plank,x+1,79,6,9);
          box(oak,x+1,79,6,2);
          for(const y of [81,86]) box(beam,x,y,8);
        }
      }
    } else if (trade==="iron") {
      for (const [x,y,h] of [[163,52,32],[184,52,48],[204,55,33],[181,72,37]]) {
        poly("#545267",[[x-22,y],[x,y-h],[x+21,y],[x,y+6]]);
        poly("#949398",[[x,y-h+1],[x+20,y],[x+5,y+4]],null);
        poly(ivory,[[x-5,y-h+9],[x,y-h],[x+6,y-h+10],[x,y-h+6]],null);
      }
      box(ink,168,55,21,19);
      for(const x of [168,186]) box(plank,x,55,3,19);
      box(oak,166,54,25,3);
      for(let i=0;i<6;i++) line(beam,171-i*4,75+i*2,181-i*4,79+i*2,2);
      for(const x of [174,181]) line("#88889b",x,72,x-25,85,2);
    } else if (trade==="tools") {
      box(ink,154,32,55,31);
      box("#96939a",155,33,53,29);
      for(const x of [151,192]) {
        box(ink,x,19,19,50);
        box("#77788a",x+1,20,17,48);
        box("#afa8a1",x+9,20,9,48);
        for(let i=0;i<4;i++) box(ink,x+i*5,15,4,6);
        for(const y of [28,42]) box(ink,x+8,y,3,7);
        box(beam,x+10,4,1,14);
        box("#bf3933",x+11,4,10,6);
      }
      box(ink,174,45,14,18);
      box(ink,177,42,8,4);
      stall(158,82,"red");
    } else {
      house(189,46,roof);
      if (trade==="cloth") {
        for(const y of [59,75]) {
          for(const x of [143,193]) box(beam,x,y-14,2,21);
          line(ink,143,y-12,193,y-12);
          for(let i=0;i<6;i++) {
            const x=146+i*8;
            box([ivory,"#be565d","#6278ac",oak][(i+y)%4],x,y-11,6,10);
            box(beam,x,y-4,6);
          }
        }
      } else {
        stall(155,57,"straw");
        stall(186,73,"blue");
        stall(152,83,"red");
      }
    }
  }

  box("#9eb953",0,0,240,160);
  for(let i=0;i<120;i++) diamond(i%2?"#abc65d":"#90b34f",random(240),random(160),4+random(7)*2);
  for(let i=0;i<400;i++) {
    const x=random(240),y=random(160);
    box("#6c9947",x,y,3);
    box(i%6?"#cdda6c":ivory,x+1,y-1);
  }
  for(let i=0;i<2;i++) {
    for(let x=0;x<(i?152:240);x++) {
      const y=Math.round(i ? 144-x*.5 : 32+x*.5);
      const w=i?5:10;
      box("#bc954e",x,y-w-1,1,w*2+3);
      box("#e5b866",x,y-w,1,w*2+1);
      if(random(3)===0) box("#f9d68b",x,y+random(2*w)-w,2);
    }
  }
  for(let y=0;y<160;y++) {
    const x=Math.round(267-y*.58+Math.sin(y/12)*5);
    box("#456e42",x-18,y,36);
    box("#d3ac65",x-16,y,33);
    box("#216276",x-15,y,31);
    box("#329796",x-12,y,25);
    box("#5fc6b6",x-10+random(16),y,random(6));
    if(!random(6)) box("#a9e3ce",x-9+random(16),y,4);
  }
  // Deck planks run across the road. Rails are drawn after the deck.
  poly(beam,[[176,109],[220,131],[200,144],[156,122]]);
  for(let j=0;j<44;j++) {
    const y=109+Math.floor(j/2);
    line(j%4 ? oak : plank,176+j,y,156+j,y+10,2);
  }
  for(const [x,y] of [[176,109],[156,119]]) {
    line(ink,x,y-4,x+44,y+18,2);
    line(plank,x,y-4,x+44,y+18);
    for(let i=0;i<=44;i+=11) {
      const top=y-6+Math.floor(i/2);
      box(ink,x+i,top,3,9);
      box(plank,x+i+1,top+1,1,7);
      box(oak,x+i,top,2);
    }
  }
  for(let x=-5;x<260;x+=11+random(7)) tree(x,8+random(12),20+random(10));
  for(let y=18;y<160;y+=14) tree(235+random(11),y,24);
  const rural = ["grain","wine","iron"].includes(trade);
  house(21,30,trim);
  house(67,48,roof,!rural,reverse);
  if (rural) {
    for (const [x,y] of [[122,28],[137,32],[149,25]]) tree(x,y,25);
  } else house(142,36,trim,false,true);
  house(105,65,roof,trade==="tools",!rural);
  for(const [x,y] of [[40,27],[82,52],[131,46],[9,81],[26,94]]) tree(x,y,22);
  industry();
  house(35,81,roof,trade==="cloth",rural);
  stall(67,92,trim);
  wagon(118,95);
  house(29,125,trim,reverse,true);
  if (rural || trade==="spice") {
    stall(87,125,trim);
    house(124,147,roof,false,true);
  } else {
    house(84,141,roof,true);
    stall(119,134,trim);
  }
  for (const [x,y] of [[8,122],[52,142],[68,149],[143,144],[156,158],[226,123]]) tree(x,y,26);
  for(let x=0;x<154;x+=12+random(8)) tree(x,168+random(10),22+random(8));
  return canvas;
}
