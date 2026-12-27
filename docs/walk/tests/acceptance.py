"""驗收測試：python3 docs/walk/tests/acceptance.py（需要 playwright 與 Chrome／Chromium）"""
import functools, http.server, json, math, os, pathlib, shutil, threading
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parents[1]
class H(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(H, directory=str(ROOT)))
threading.Thread(target=srv.serve_forever, daemon=True).start()
URL = f'http://127.0.0.1:{srv.server_port}/?test=1'
fails = []
def check(name, ok, info=''):
    print(('PASS ' if ok else 'FAIL ') + name, info); fails.extend([] if ok else [name])
def ready(page, url=URL):
    page.goto(url); page.wait_for_function("window.__walk||!document.getElementById('error').hidden", timeout=240000)

DOORS = """()=>{const {P,W,I,L,step}=__walk,out=[];I.poll=()=>{};
for(const b of L.buildings){const a=b.rotation*Math.PI/180,s=Math.sin(a),c=Math.cos(a),o=b.door.offset,at=(x,z)=>({x:b.position[0]+x*c+z*s,z:b.position[1]-x*s+z*c}),d=b.size[1]/2;
 const door=W.doors.find(q=>Math.hypot(q.x-at(o,d).x,q.z-at(o,d).z)<.5);
 P.p=at(o,d+4);P.v={x:0,z:0};I.mx=I.mz=0;for(let i=0;i<60;i++)step(1/30);const shut=door.open;
 P.yaw=a;I.mz=-1;let peak=0;for(let i=0;i<50;i++){step(1/30);peak=Math.max(peak,door.open)}const inside=W.roomAt(P.p.x,P.p.z)?.id===b.id;
 I.mz=1;for(let i=0;i<70;i++)step(1/30);const outside=!W.roomAt(P.p.x,P.p.z);out.push({id:b.id,ok:shut<.05&&peak>.9&&inside&&outside,shut,peak,inside,outside})}I.mz=0;return out}"""
WALLS = """()=>{const {P,W,I,step}=__walk,bad=[];let rnd=7;const r=()=>(rnd=(rnd*16807)%2147483647)/2147483647;I.poll=()=>{};I.sprint=true;P.view='third';let n=0,cam=0;const C=__walk.cam.position;
const inside=(c,x,y,z,m)=>{const dx=x-c.x,dz=z-c.z;return c.on&&y>c.y0+m&&y<c.y1-m&&Math.abs(dx*c.cos-dz*c.sin)<c.hx-m&&Math.abs(dx*c.sin+dz*c.cos)<c.hz-m};
const cs=W.colliders.list;for(let t=0;t<14000;t++){if(t%45===0){P.yaw=r()*6.283;P.pitch=r()*1.6-1.1;I.mz=-1;I.mx=r()*2-1;P.dist=2+r()*5}if(t%700===0){const b=__walk.L.buildings[(r()*__walk.L.buildings.length)|0];const a=b.rotation*Math.PI/180;P.p={x:b.position[0]+Math.sin(a)*(b.size[1]/2+2),z:b.position[1]+Math.cos(a)*(b.size[1]/2+2)};W.colliders.resolve(P.p,.3,.3,1.7)}
step(1/30);n++;for(const c of cs){if(W.doors.some(d=>d.col===c))continue;if(inside(c,P.p.x,P.y+1,P.p.z,.02))bad.push(['body',t,P.p.x,P.p.z]);if(!c.noCam&&inside(c,C.x,C.y,C.z,.0))cam++}}
I.sprint=false;I.mx=I.mz=0;return{n,body:bad.length,cam,first:bad[0]}}"""
MODELS = """()=>{const {P,W,I,L,step}=__walk;I.poll=()=>{};I.mx=0;I.run=I.sprint=false;const go=(x,z,yaw,n)=>{P.p={x,z};P.v={x:0,z:0};P.yaw=yaw;I.mz=-1;let m=0;for(let i=0;i<n;i++){step(1/30);m=Math.max(m,...W.doors.map(d=>d.open))}I.mz=0;return{...P.p,m}};
const o={};o.through=go(0,-22,0,130).z;o.pillar=go(3,-22,0,130).z;o.hidden=true;W.group.traverse(n=>{if(/^COL_/.test(n.name))o.hidden=false});
let r=go(-6,-16,Math.PI/2,45);o.door=r.m;o.inside=W.roomAt(r.x,r.z)?.id==='gate-boxes';
r=go(4,-16,-Math.PI/2,90);o.solid=W.roomAt(r.x,r.z)?.id!=='gate-solid';r=go(4,-44,-Math.PI/2,90);o.missing=W.roomAt(r.x,r.z)?.id!=='gate-missing'&&r.x>7;
let q=7;const R=()=>(q=(q*16807)%2147483647)/2147483647,C=__walk.cam.position,ins=(c,x,y,z,m)=>{const dx=x-c.x,dz=z-c.z;return c.on&&y>c.y0+m&&y<c.y1-m&&Math.abs(dx*c.cos-dz*c.sin)<c.hx-m&&Math.abs(dx*c.sin+dz*c.cos)<c.hz-m};
P.view='third';I.sprint=true;o.body=o.cam=0;for(let t=0;t<6000;t++){if(t%40===0){P.yaw=R()*6.283;P.pitch=R()*1.6-1.1;I.mz=-1;I.mx=R()*2-1}if(t%500===0){P.p={x:0,z:-22}}step(1/30);for(const c of W.colliders.list){if(W.doors.some(d=>d.col===c))continue;if(ins(c,P.p.x,P.y+1,P.p.z,.02))o.body++;if(!c.noCam&&ins(c,C.x,C.y,C.z,0))o.cam++}}I.sprint=false;I.mz=I.mx=0;return o}"""
JUMP = """([o])=>{const {P,W,I,L,step}=__walk,C=__walk.cam.position,D=1/60;I.poll=()=>{};I.mx=0;
const put=(x,z,yaw,view)=>{P.view=view||'first';P.p={x,z};P.v={x:0,z:0};P.y=W.heightAt(x,z);P.air=false;P.vy=0;P.yaw=yaw;P.pitch=0;I.mz=0;I.sprint=false;for(let i=0;i<40;i++)step(D)},hop=(x,z,yaw,n,sprint,once)=>{put(x,z,yaw);I.mz=-1;I.sprint=sprint;let top=-9,leap=0;for(let i=0;i<n;i++){if(!once||i===once)I.jump=!P.air;step(D);top=Math.max(top,P.y);leap=Math.max(leap,P.y-W.heightAt(P.p.x,P.p.z))}I.mz=0;I.sprint=false;I.jump=false;for(let i=0;i<80;i++)step(D);return{x:+P.p.x.toFixed(2),z:+P.p.z.toFixed(2),y:+P.y.toFixed(3),top:+top.toFixed(3),leap:+leap.toFixed(3),air:P.air}},r={};
put(...o.flat,0);const y0=P.y;I.jump=true;let top=y0,t=0;do{step(D);top=Math.max(top,P.y);t+=D}while(P.air&&t<3);r.flat={high:top-y0,time:t,back:Math.abs(P.y-y0)};
for(const k in o.block){const [x,z,yaw]=o.block[k];r[k]=hop(x,z,yaw,200,true)}for(const k in o.once||{}){const [x,z,yaw,n,at,sp]=o.once[k];r[k]=hop(x,z,yaw,n,!!sp,at)}
const b=L.buildings[0],a=(b.rotation||0)*Math.PI/180,dz=b.size[1]/2-.13;put(b.position[0]+(b.door.offset||0)*Math.cos(a)+dz*Math.sin(a),b.position[1]-(b.door.offset||0)*Math.sin(a)+dz*Math.cos(a),a);const at={x:b.position[0]+(b.door.offset||0)*Math.cos(a)+dz*Math.sin(a),z:b.position[1]-(b.door.offset||0)*Math.sin(a)+dz*Math.cos(a)},gy=W.baseAt(at.x,at.z),low=()=>{P.p={...at};P.v={x:0,z:0};P.y=P.floor=gy;P.air=false;P.vy=0};low();for(let i=0;i<40;i++)step(D);low();step(D);const p0={...P.p};I.jump=true;let ht=0;for(let i=0;i<60;i++){step(D);ht=Math.max(ht,P.y)}r.lintel={drift:Math.hypot(P.p.x-p0.x,P.p.z-p0.z),head:ht+1.7-gy};
let q=7,body=0,cam=0,out=0,wet=0;const R=()=>(q=(q*16807)%2147483647)/2147483647,ins=(c,x,y,z,e)=>{const dx=x-c.x,dz=z-c.z;return c.on&&y>c.y0+e&&y<c.y1-e&&Math.abs(dx*c.cos-dz*c.sin)<c.hx-e&&Math.abs(dx*c.sin+dz*c.cos)<c.hz-e},B=W.bounds;
P.view='third';for(let t=0;t<o.n;t++){if(t%40===0){P.yaw=R()*6.283;P.pitch=R()*2-1;I.mz=-1;I.mx=R()*2-1;I.sprint=R()<.7;P.dist=2+R()*5}if(t%500===0){const s=o.starts[(t/500)%o.starts.length];P.p={x:s[0],z:s[1]};P.y=W.heightAt(...s);P.air=false;P.vy=0}if(R()<.2)I.jump=true;step(1/30);if(P.p.x<=B.x0+.15||P.p.x>=B.x1-.15||P.p.z<=B.z0+.15||P.p.z>=B.z1-.15||P.y<-.01||P.fell||W.baseAt(P.p.x,P.p.z)-P.y>1)out++;for(const c of W.colliders.list){if(W.doors.some(d=>d.col===c))continue;if(ins(c,P.p.x,P.y+.35,P.p.z,.03)||ins(c,P.p.x,P.y+1.1,P.p.z,.03))body++;if(!c.noCam&&ins(c,C.x,C.y,C.z,0))cam++}}
I.sprint=false;I.mz=I.mx=0;I.jump=false;Object.assign(r,{body,cam,out});return r}"""
LEVELS = """([o])=>{const {P,W,I,step}=__walk,C=__walk.cam.position,D=1/60;I.poll=()=>{};I.mx=0;const put=(x,z,y)=>{P.p={x,z};P.v={x:0,z:0};P.y=y;P.air=false;P.vy=0;I.jump=false};
const run=([x,z,y,yaw,n,hops,mode])=>{P.view=mode==='third'?'third':'first';put(x,z,y);P.yaw=yaw;P.pitch=0;I.mz=0;I.sprint=false;for(let i=0;i<30;i++)step(D);const y0=P.y;I.mz=-1;I.sprint=mode==='sprint';let top=P.y,low=P.y;for(let i=0;i<n;i++){if(hops.includes(i))I.jump=true;step(D);top=Math.max(top,P.y);low=Math.min(low,P.y)}I.mz=0;I.sprint=false;for(let i=0;i<80;i++){step(D);top=Math.max(top,P.y);low=Math.min(low,P.y)}return{x:+P.p.x.toFixed(2),z:+P.p.z.toFixed(2),y0:+y0.toFixed(3),y:+P.y.toFixed(3),top:+top.toFixed(3),low:+low.toFixed(3),air:P.air}},r={};for(const k in o.runs)r[k]=run(o.runs[k]);
const thin=W.colliders.list.filter(c=>c.raised&&c.y0>.3&&c.y1-c.y0<.6&&c.hx>.3&&c.hz>.3),ins=(c,x,y,z,e)=>{const dx=x-c.x,dz=z-c.z;return c.on&&y>c.y0+e&&y<c.y1-e&&Math.abs(dx*c.cos-dz*c.sin)<c.hx-e&&Math.abs(dx*c.sin+dz*c.cos)<c.hz-e},over=(c,p)=>ins(c,p.x,(c.y0+c.y1)/2,p.z,.02);
let q=7,body=0,cam=0,out=0,cross=0;const R=()=>(q=(q*16807)%2147483647)/2147483647,seen={low:0,high:0};P.view='third';for(let t=0;t<o.n;t++){if(t%40===0){P.yaw=R()*6.283;P.pitch=R()*2-1;I.mz=-1;I.mx=R()*2-1;I.sprint=R()<.6;P.dist=2+R()*5}const fresh=t%400===0;if(fresh)put(...o.starts[(t/400)%o.starts.length]);if(R()<.2)I.jump=true;const a={...P.p},ya=P.y;step(1/30);P.y>2?seen.high++:seen.low++;
if(!fresh)for(const c of thin)if(over(c,a)&&over(c,P.p)){if((ya>=c.y1-.05&&P.y<c.y0-.05)||(ya+1.7<=c.y0+.05&&P.y>c.y1-.35))cross++}
if(P.fell||P.y<-.01||(o.box?P.p.x<o.box[0]||P.p.x>o.box[1]||P.p.z<o.box[2]||P.p.z>o.box[3]:Math.abs(P.p.x)>22||P.p.z<-64||P.p.z>1))out++;for(const c of W.colliders.list){if(W.doors.some(d=>d.col===c))continue;if(ins(c,P.p.x,P.y+.35,P.p.z,.03)||ins(c,P.p.x,P.y+1.1,P.p.z,.03)||ins(c,P.p.x,P.y+1.6,P.p.z,.03))body++;if(!c.noCam&&ins(c,C.x,C.y,C.z,0))cam++}}
I.sprint=false;I.mz=I.mx=0;I.jump=false;return Object.assign(r,{body,cam,out,cross,seen,layers:thin.length})}"""
REACH = """([o])=>{const {P,W,I,step}=__walk,D=1/60;I.poll=()=>{};I.mx=0;const run=([x,z,yaw,n,hops,speed])=>{P.view='first';P.p={x,z};P.v={x:0,z:0};P.y=W.heightAt(x,z);P.air=false;P.vy=0;P.fell=false;P.yaw=yaw;P.pitch=0;I.mz=0;for(let i=0;i<20;i++)step(D);I.mz=-1;I.sprint=speed==='sprint';I.run=speed==='run';let top=P.y,low=P.y,stuck=0,air=0,fell=false;for(let i=0;i<n;i++){if(hops.includes(i))I.jump=true;step(D);top=Math.max(top,P.y);low=Math.min(low,P.y);air=P.air?air+1:0;stuck=Math.max(stuck,air);}I.mz=0;I.sprint=I.run=false;for(let i=0;i<90;i++){step(D);low=Math.min(low,P.y)}fell=low<-20;return{x:+P.p.x.toFixed(2),z:+P.p.z.toFixed(2),y:+P.y.toFixed(3),top:+top.toFixed(3),airtime:+(stuck/60).toFixed(2),air:P.air,fell}};const r={};for(const k in o)r[k]=run(o[k]);return r}"""
HEIGHT = """()=>{const {P,W,I,L,step}=__walk,C=__walk.cam.position;I.poll=()=>{};const go=(x,z,yaw,n,o={})=>{P.view=o.view||'first';P.p={x,z};P.v={x:0,z:0};P.y=W.heightAt(x,z);P.air=false;P.vy=0;P.yaw=yaw;P.pitch=0;I.mz=0;for(let i=0;i<30;i++)step(1/60);I.mz=-1;I.mx=0;I.sprint=!!o.sprint;let jump=0,lag=0,prev=P.y,y0=P.y;for(let i=0;i<n;i++){step(1/60);jump=Math.max(jump,Math.abs(P.y-prev));lag=Math.max(lag,Math.abs(P.y-W.heightAt(P.p.x,P.p.z)));prev=P.y}I.mz=0;I.sprint=false;for(let i=0;i<40;i++)step(1/60);return{x:P.p.x,z:P.p.z,y:P.y,jump,lag}},H=Math.PI/2,o={};
for(const view of ['first','third'])for(const sprint of [false,true]){const k=view+(sprint?'_sprint':'');o['stairs_'+k]=go(-6,-48,0,sprint?90:200,{view,sprint});o['ramp_'+k]=go(9,-42.5,0,sprint?110:270,{view,sprint});o['down_'+k]=go(-6,-58,Math.PI,sprint?70:170,{view,sprint})}
o.upper=go(0,-61,0,95);o.lookout=go(0,-67.2,0,110);o.wall=go(3,-50,0,120,{sprint:true});o.stairSide=go(-14,-55,-H,120,{sprint:true});o.rampSide=go(14,-55,H,120,{sprint:true});o.drop=go(3,-58,Math.PI,150);
const sum=[];for(const s of __walk.L.stairs.concat(__walk.L.ramps)){const from=s.from||0;for(let i=0;i<=20;i++){const t=i/20;sum.push(Math.abs(W.heightAt(s.centre[0],s.centre[1]+s.size[1]*(.5-t)*.999)-(from+(s.to-from)*t)))}}o.slopeErr=Math.max(...sum);
let q=7,body=0,cam=0,out=0,high=0;const R=()=>(q=(q*16807)%2147483647)/2147483647,ins=(c,x,y,z,e)=>{const dx=x-c.x,dz=z-c.z;return c.on&&y>c.y0+e&&y<c.y1-e&&Math.abs(dx*c.cos-dz*c.sin)<c.hx-e&&Math.abs(dx*c.sin+dz*c.cos)<c.hz-e};P.view='third';for(let t=0;t<16000;t++){if(t%40===0){P.yaw=R()*6.283;P.pitch=R()*2-1;I.mz=-1;I.mx=R()*2-1;I.sprint=R()<.6;P.dist=2+R()*5}if(t%500===0){const s=[[-6,-50],[9,-46],[0,-62.5],[-10,-70],[0,-67],[4,-46]][(t/500)%6];P.p={x:s[0],z:s[1]};P.y=W.heightAt(...s);P.air=false;P.vy=0}step(1/30);if(P.y>2)high++;if(Math.abs(P.p.x)>24||P.p.z<-88||P.p.z>1||P.y<-.01)out++;for(const c of W.colliders.list){if(W.doors.some(d=>d.col===c))continue;if(ins(c,P.p.x,P.y+1,P.p.z,.02))body++;if(!c.noCam&&ins(c,C.x,C.y,C.z,0))cam++}}I.sprint=false;I.mz=I.mx=0;Object.assign(o,{body,cam,out,high});return o}"""
PLAZA = """()=>{const {P,W,I,L,step}=__walk;I.poll=()=>{};I.mx=0;I.run=I.sprint=false;P.view='first';const go=(x,z,yaw,n,sp)=>{P.p={x,z};P.v={x:0,z:0};P.yaw=yaw;I.mz=-1;I.sprint=!!sp;for(let i=0;i<n;i++)step(1/30);I.mz=0;I.sprint=false;return{...P.p,y:P.y}},o={},H=Math.PI/2;
o.enter=go(-8,-30,0,200);o.water=go(5,-60,-H,120,1);o.waterN=go(17,-80,Math.PI,120,1);let m=9;for(let k=0;k<24;k++){const a=k*Math.PI/12,r=go(Math.sin(a)*4.6,-60+Math.cos(a)*4.6,a,50,1);m=Math.min(m,Math.hypot(r.x,r.z+60))}o.fountain=m;
P.p={x:0,z:-56.6};P.v={x:0,z:0};let far=0,near=9,sum=0,pa=0;for(let i=0;i<420;i++){const a=Math.atan2(P.p.x,P.p.z+60);P.yaw=a+H+.12+Math.PI;I.mz=-1;step(1/30);const b=Math.atan2(P.p.x,P.p.z+60);sum+=Math.atan2(Math.sin(b-a),Math.cos(b-a));near=Math.min(near,Math.hypot(P.p.x,P.p.z+60))}I.mz=0;o.lap=Math.abs(sum)/6.283;o.lapNear=near;
o.west=go(-20,-60,H,240,1).x;o.disc=go(-41,-55,0,40).y+W.heightAt(-54.8,-61)+W.heightAt(-41,-47.2);o.rim=W.heightAt(-41,-46.8)*W.heightAt(-51.5,-50.5);o.cross=go(-15,-66,H,60).y;const E=[];W.group.traverse(n=>{if(!n.isMesh)return;const p=n.geometry.attributes.position.array,N=n.geometry.attributes.normal.array,x=n.geometry.index.array;for(let i=0;i<x.length;i+=3){const a=x[i]*3,b=x[i+1]*3,c=x[i+2]*3;if(N[a+1]<.9||p[a+1]<-.01||p[a+1]>.16)continue;E.push([p[a],p[a+2],p[b],p[b+2],p[c],p[c+2],p[a+1]])}});let s0=99;const Z=()=>(s0=(s0*16807)%2147483647)/2147483647;o.holes=0;for(let i=0;i<6000;i++){const x=-57+Z()*36,z=-78+Z()*34;let y=-1;for(const t of E){const f=(a,b,c,d)=>(c-a)*(z-b)-(d-b)*(x-a),u=f(t[0],t[1],t[2],t[3]),v=f(t[2],t[3],t[4],t[5]),w=f(t[4],t[5],t[0],t[1]);if((u>=-1e-4&&v>=-1e-4&&w>=-1e-4)||(u<=1e-4&&v<=1e-4&&w<=1e-4))y=Math.max(y,t[6])}if(Math.abs(y-W.heightAt(x,z))>.03&&Math.abs(Math.hypot(x+41,z+61)-14)>.05)o.holes++}o.corner=go(-26,-45,Math.PI,200,1).z;o.house=go(20,-49,-H,1,0)&&W.heightAt(0,-52);o.terrace=go(-10,-75,0,200,1).z;o.nw=go(-26,-76,0,120,1).z;
let q=7,body=0,cam=0,out=0;const R=()=>(q=(q*16807)%2147483647)/2147483647,C=__walk.cam.position,ins=(c,x,y,z,e)=>{const dx=x-c.x,dz=z-c.z;return c.on&&y>c.y0+e&&y<c.y1-e&&Math.abs(dx*c.cos-dz*c.sin)<c.hx-e&&Math.abs(dx*c.sin+dz*c.cos)<c.hz-e};P.view='third';for(let t=0;t<9000;t++){if(t%40===0){P.yaw=R()*6.283;P.pitch=R()*1.6-1.1;I.mz=-1;I.mx=R()*2-1;I.sprint=true}if(t%600===0)P.p={x:-10,z:-60};step(1/30);if(P.p.x<-58.1||P.p.x>45||P.p.z>1||P.p.z<-93||(P.p.z>-37&&Math.abs(P.p.x)>21.1))out++;for(const c of W.colliders.list){if(W.doors.some(d=>d.col===c))continue;if(ins(c,P.p.x,P.y+.6,P.p.z,.02))body++;if(!c.noCam&&ins(c,C.x,C.y,C.z,0))cam++}}I.sprint=false;I.mz=I.mx=0;o.body=body;o.cam=cam;o.out=out;return o}"""
SPEED = """()=>{const {P,I,step}=__walk;I.poll=()=>{};const o={};for(const [k,run,sp] of [['walk',0,0],['run',1,0],['sprint',0,1]]){P.p={x:0,z:-4};P.v={x:0,z:0};P.yaw=0;I.mz=-1;I.mx=0;I.run=!!run;I.sprint=!!sp;for(let i=0;i<60;i++)step(1/60);o[k]=+P.speed.toFixed(2)}I.mz=0;I.run=I.sprint=false;return o}"""

exe = next((p for p in map(shutil.which, ['google-chrome', 'chromium', 'chromium-browser']) if p), None)
with sync_playwright() as p:
    b = p.chromium.launch(executable_path=exe, args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
    g = b.new_page(viewport={'width': 640, 'height': 360}); errs = []
    g.on('pageerror', lambda e: errs.append(str(e))); g.on('console', lambda m: errs.append(m.text) if m.type == 'error' else None)
    ready(g); check('頁面載入無錯誤', not errs, errs or '')
    r = g.evaluate(SPEED); check('速度 4／7／10 m/s', r == {'walk': 4, 'run': 7, 'sprint': 10}, r)
    r = g.evaluate(DOORS); check(f'{len(r)} 棟都能進出、門自動開關', all(x['ok'] for x in r), [x for x in r if not x['ok']] or '')
    r = g.evaluate(WALLS); check('衝刺亂走不穿牆', r['body'] == 0, r); check('第三人稱相機不穿牆', r['cam'] == 0, r['cam'])
    r = g.evaluate("""()=>{const {P,step,I}=__walk;I.poll=()=>{};P.p={x:0,z:-60};P.yaw=0;P.pitch=0;P.view='first';P.dist=3.6;for(let i=0;i<60;i++)step(1/60);const a=P.boom;I.toggle=true;let prev=a,jump=0;for(let i=0;i<90;i++){step(1/60);jump=Math.max(jump,Math.abs(P.boom-prev));prev=P.boom}return{first:a,third:P.boom,jump}}""")
    check('人稱切換連續不跳動', r['first'] < .02 and r['third'] > 3.3 and r['jump'] < .5, r)

    # 只改資料：把一棟往街外移 1.5 m，外觀與碰撞都要跟著動
    src = json.loads((ROOT / 'layouts/dawnbell-row.json').read_text('utf-8')); old = src['buildings'][0]['position'][0]; src['buildings'][0]['position'][0] = old - 1.5
    g.route('**/layouts/dawnbell-row.json', lambda rt: rt.fulfill(body=json.dumps(src), content_type='application/json')); ready(g)
    r = g.evaluate("()=>{const f=__walk.W.roomAt(%f,-16);const d=__walk.W.doors[0];return{door:d.x,room:!!f}}" % (old - 1.5)); check('改 JSON 的建築位置會生效', abs(r['door'] - (old - 1.5 + src['buildings'][0]['size'][1] / 2 - .13)) < .01 and r['room'], r)
    src['buildings'][0]['position'] = src['buildings'][1]['position']; ready(g); check('重疊的資料會擋下並指名', '重疊' in g.inner_text('#errorText'), g.inner_text('#errorText')[:60]); g.close()
    g = b.new_page(viewport={'width': 640, 'height': 360}); ready(g, URL + '&layout=_template'); check('空白範本可載入', g.evaluate('!!window.__walk'), g.inner_text('#errorText')); g.close()

    # 街道材質
    src = json.loads((ROOT / 'layouts/dawnbell-row.json').read_text('utf-8')); src['materials'] = {'t-road': {'base': 'rubble', 'map': '../assets/cobble_gray.png', 'metres': 3}}; src['street']['materials'] = {'road': 't-road', 'ground': 'planks'}
    g = b.new_page(viewport={'width': 640, 'height': 360}); g.route('**/layouts/dawnbell-row.json', lambda rt: rt.fulfill(body=json.dumps(src), content_type='application/json')); ready(g)
    names = "window.__walk&&__walk.W.group.children.map(m=>m.name)"; r = g.evaluate(names); check('street.materials 換路面會生效', bool(r) and 't-road' in r and 'setts' not in r, g.inner_text('#errorText'))
    src['street']['materials'] = {'road': 'nope'}; ready(g); check('街道材質代號打錯會指名', 'street.materials.road' in g.inner_text('#errorText'), g.inner_text('#errorText')); g.close()

    # 廣場、水池、噴泉
    g = b.new_page(viewport={'width': 640, 'height': 360}); ready(g, URL + '&layout=_plaza-test'); check('廣場測試載入', g.evaluate('!!window.__walk'), g.inner_text('#errorText')); r = g.evaluate(PLAZA)
    check('可從人行道走上廣場、與路面同高', r['enter']['z'] < -50 and abs(r['enter']['y']) < .01 and r['house'] == 0, r['enter']); check('水池走不進去', r['water']['x'] < 10.75 and r['waterN']['z'] < -68.25, [r['water'], r['waterN']])
    check('噴泉穿不過，可繞一圈', r['fountain'] > 3.29 and r['lapNear'] > 3.29 and r['lap'] > .95, [r['fountain'], r['lapNear'], r['lap']]); check('廣場外框封閉，平台仍可走到', r['out'] == 0 and r['body'] == 0 and -58.1 < r['west'] < -56 and r['corner'] < -37 and r['nw'] > -85.3 and r['terrace'] < -90, r)
    check('圓形廣場：與路面同高、外側是草地、可從矩形廣場走入', abs(r['disc']) < .01 and r['rim'] > .01 and abs(r['cross']) < .01, [r['disc'], r['rim'], r['cross']]); check('圓形廣場周圍地面沒有破洞或高度不符', r['holes'] == 0, r['holes'])
    check('廣場第三人稱相機不穿牆', r['cam'] == 0, r['cam'])
    src = json.loads((ROOT / 'layouts/_plaza-test.json').read_text('utf-8')); g.route('**/layouts/_plaza-test.json', lambda rt: rt.fulfill(body=json.dumps(src), content_type='application/json'))
    src['plazas'][0]['water']['centre'] = [27, -60]; ready(g, URL + '&layout=_plaza-test'); check('水池超出廣場會報錯', 'water 超出' in g.inner_text('#errorText'))
    src['plazas'][0]['water']['centre'] = [17, -60]; src['buildings'][0]['position'] = [-46, -66]; ready(g, URL + '&layout=_plaza-test'); check('建築壓到圓形廣場會報錯', '第 2 座：與建築 a 重疊' in g.inner_text('#errorText'), g.inner_text('#errorText')); g.close()

    # 平台、台階、坡道
    g = b.new_page(viewport={'width': 640, 'height': 360}); ready(g, URL + '&layout=_height-test'); check('高度測試載入', g.evaluate('!!window.__walk'), g.inner_text('#errorText')); r = g.evaluate(HEIGHT)
    up = [r[f'{a}_{v}'] for a in ('stairs', 'ramp') for v in ('first', 'first_sprint', 'third', 'third_sprint')]; dn = [r[f'down_{v}'] for v in ('first', 'first_sprint', 'third', 'third_sprint')]
    check('第一／第三人稱、走路／衝刺都能走上台階與坡道', all(abs(x['y'] - 2.4) < .02 for x in up), [round(x['y'], 2) for x in up]); check('也能走下來', all(x['y'] < .16 for x in dn), [round(x['y'], 2) for x in dn])
    check('上下時高度連續，沒有突跳', max(x['jump'] for x in up + dn) < .16, max(x['jump'] for x in up + dn)); check('第二層台階與平台上的小屋走得進去', abs(r['upper']['y'] - 4.2) < .02 and abs(r['lookout']['y'] - 4.34) < .02 and r['lookout']['z'] < -69.2, [r['upper'], r['lookout']])
    check('平台側面、台階與坡道側面擋得住', r['wall']['z'] > -56 and r['wall']['y'] < .2 and r['stairSide']['x'] < -10 and r['rampSide']['x'] > 11, [r['wall'], r['stairSide'], r['rampSide']]); check('走出平台邊緣會落到地面', r['drop']['y'] < .16 and r['drop']['z'] > -56, r['drop'])
    check('高低差中亂走：身體與相機不穿、不出界', r['body'] == 0 and r['cam'] == 0 and r['out'] == 0 and r['high'] > 1000, [r[k] for k in ('body', 'cam', 'out', 'high')]); check('斜面高度與資料一致', r['slopeErr'] < .02, r['slopeErr'])
    src = json.loads((ROOT / 'layouts/_height-test.json').read_text('utf-8')); g.route('**/layouts/_height-test.json', lambda rt: rt.fulfill(body=json.dumps(src), content_type='application/json'))
    src['stairs'][0]['centre'] = [-6, -50]; ready(g, URL + '&layout=_height-test'); check('台階沒接到平台會報錯', 'stairs 第 1 個：頂端' in g.inner_text('#errorText'), g.inner_text('#errorText')); g.close()

    # 跳躍：高度測試與中央大道各跑一次
    H = 1.5707963
    g = b.new_page(viewport={'width': 640, 'height': 360}); ready(g, URL + '&layout=_height-test')
    r = g.evaluate(JUMP, [{'flat': [0, -20], 'n': 12000, 'starts': [[-6, -50], [9, -46], [0, -62.5], [-10, -70], [4, -46], [12, -60]], 'block': {'platform': [3, -52, 0], 'west': [-15, -46, H], 'gate': [0, -5, 3.14159], 'north_high': [-12, -72, 0]}, 'once': {'stairs': [-6, -50, 0, 95, 22], 'down': [3, -58, 3.14159, 60, 20], 'side': [-14, -53.8, -H, 0, 1]}}])
    def common(tag, r):
        check(f'{tag}：平地跳約 1 m 並落回原高度', .95 < r['flat']['high'] < 1.05 and r['flat']['back'] < .01, r['flat']); check(f'{tag}：門框下起跳不會被推開或穿頭', r['lintel']['drift'] < .02 and r['lintel']['head'] < 2.24, r['lintel']); check(f'{tag}：邊跳邊亂走，不穿、不出界', r['body'] == 0 and r['cam'] == 0 and r['out'] == 0, [r['body'], r['cam'], r['out']])
    common('高度測試', r); check('跳上台階並走到平台', abs(r['stairs']['y'] - 2.4) < .02 and r['stairs']['leap'] > .3 and not r['stairs']['air'], r['stairs']); check('從平台跳下，落在地面', r['down']['top'] > 3.2 and r['down']['y'] < .16 and not r['down']['air'], r['down'])
    check('對著 2.4 m 平台和圍牆連跳都過不去', r['platform']['z'] > -56 and r['platform']['y'] < .2 and r['west']['x'] > -23.5 and r['gate']['z'] < 0 and r['north_high']['z'] > -83.5, [r[k] for k in ('platform', 'west', 'gate', 'north_high')])
    src = json.loads((ROOT / 'layouts/_height-test.json').read_text('utf-8')); src['platforms'].append({'centre': [-12, -30], 'size': [6, 6], 'height': 1, 'material': 'ashlar'}); src['buildings'][0]['position'] = [0, -73]
    g.route('**/layouts/_height-test.json', lambda rt: rt.fulfill(body=json.dumps(src), content_type='application/json')); ready(g, URL + '&layout=_height-test'); r = g.evaluate(JUMP, [{'flat': [0, -20], 'n': 0, 'starts': [], 'block': {}, 'once': {'on': [-12, -24.5, 0, 60, 22], 'no': [-12, -24.5, 0, 90, 999]}}])
    check('跳得上 1 m 高的平台，不跳就上不去', abs(r['on']['y'] - 1) < .02 and r['no']['y'] < .2, [r['on'], r['no']]); g.close()
    if (ROOT / 'layouts/town-of-beginnings-avenue.json').exists():
        g = b.new_page(viewport={'width': 640, 'height': 360}); ready(g, URL + '&layout=town-of-beginnings-avenue')
        r = g.evaluate(JUMP, [{'flat': [0, -30], 'n': 12000, 'starts': [[0, -30], [0, -200], [0, -228], [0, -250], [12, -264], [0, -280], [-14, -264]], 'block': {'gate': [0, -4, 3.14159], 'west': [-16, -200, H], 'north': [0, -280, 0], 'corner': [-30, -290, 0]}}])
        common('中央大道', r); check('中央大道：對著四面圍牆連跳都出不去（跳高 1.0 m < 牆 4.6 m）', r['gate']['z'] < 0 and -34.5 < r['west']['x'] < -34 and r['north']['z'] > -324.5 and r['corner']['z'] > -324.5, {k: r[k] for k in ('gate', 'west', 'north', 'corner')}); g.close()
    # 大道開二樓的建築：每棟的一樓、二樓、陽台都當起點
    up = [d for d in json.loads((ROOT / 'layouts/town-of-beginnings-avenue.json').read_text('utf-8'))['buildings'] if d.get('upstairs')]
    if up:
        g = b.new_page(viewport={'width': 640, 'height': 360}); ready(g, URL + '&layout=town-of-beginnings-avenue'); runs, starts, want = {}, [], {}
        for d in up:
            a = math.radians(d.get('rotation', 0)); at = lambda x, z: [d['position'][0] + x * math.cos(a) + z * math.sin(a), d['position'][1] - x * math.sin(a) + z * math.cos(a)]; hd = d['size'][1] / 2; sd = -1 if d['upstairs'].get('side') == 'left' else 1
            Y = .14 + d['storeyHeight']; top = sd * (d['size'][0] / 2 - 1.54); foot = top - sd * d['storeyHeight'] / .72; z = -hd + .915; face = a - sd * H; k = d['id']; bal = d['upstairs'].get('balcony')
            runs[k + ' 上樓'] = [*at(foot - sd * .6, z), .14, face, 130, [], 'third']; want[k + ' 上樓'] = Y; runs[k + ' 下樓'] = [*at(top + sd * .6, z), Y, face + 3.14159, 130, [], '']; want[k + ' 下樓'] = .14; runs[k + ' 二樓跳'] = [*at(0, 1.5), Y, a, 30, [5], '']; want[k + ' 二樓跳'] = Y
            starts += [[*at(0, 1.5), .14], [*at(0, 1.5), Y], [*at(top + sd * .6, z), Y]]
            if bal: q = at(bal.get('offset', 0), hd + d.get('jetty', .45) - .8); runs[k + ' 陽台'] = [*q, Y, a + 3.14159, 90, [], '']; want[k + ' 陽台'] = Y; starts.append([*at(bal.get('offset', 0), hd + d.get('jetty', .45) + .8), Y])
        r = g.evaluate(LEVELS, [{'n': 20000, 'starts': starts, 'runs': runs, 'box': [-35, 35, -325, 1]}]); bad = {k: r[k] for k in want if abs(r[k]['y'] - want[k]) > .05 or r[k]['air']}
        check(f'中央大道：{len(up)} 棟二樓上下樓、跳、陽台', not bad and all(math.hypot(r[k]['x'] - runs[k][0], r[k]['z'] - runs[k][1]) > 1.5 for k in want if '陽台' in k or '樓' == k[-1]), bad or {k: r[k]['y'] for k in want})
        check('中央大道：二樓建築上下層邊跳邊亂走 20,000 步，不穿層、不穿牆、不出界', r['cross'] == 0 and r['body'] == 0 and r['cam'] == 0 and r['out'] == 0 and min(r['seen'].values()) > 2000, [r[k] for k in ('cross', 'body', 'cam', 'out', 'seen', 'layers')]); g.close()
    # 黑鐵宮：從前庭走進大廳到石碑前，柱、牆、石碑要擋，室內站在基座頂面
    if any(d['id'] == 'black-iron-palace' for d in json.loads((ROOT / 'layouts/town-of-beginnings-avenue.json').read_text('utf-8'))['buildings']):
        g = b.new_page(viewport={'width': 640, 'height': 360}); ready(g, URL + '&layout=town-of-beginnings-avenue'); F = 3.8
        r = g.evaluate(LEVELS, [{'n': 14000, 'box': [-35, 35, -325, 1], 'starts': [[0, -311, F], [0, -297, 3], [6.6, -311, F], [-6.6, -305, F], [14, -297, 3], [0, -317, F]], 'runs': {'in': [0, -296, 3, 0, 420, [], ''], 'in3': [0, -296, 3, 0, 420, [], 'third'], 'leave': [0, -316, F, 3.14159, 420, [], ''], 'jump': [0, -311, F, 0, 30, [5], ''], 'front': [6.2, -296.5, 3, 0, 120, [], ''], 'wall': [6.6, -309, F, -H, 120, [], ''], 'back': [6, -317, F, 0, 120, [], ''], 'col': [0, -309, F, -H, 120, [], ''], 'col2': [0, -309, F, H, 120, [], '']}}])
        check('黑鐵宮：正門走到石碑前、再走出來', all(abs(r[k]['y'] - F) < .02 and -317.8 < r[k]['z'] < -317.4 for k in ('in', 'in3')) and r['leave']['z'] > -297 and r['leave']['y'] < 3.02, [r['in'], r['in3'], r['leave']])
        check('黑鐵宮：外牆、側牆、後牆、石柱會擋；大廳跳躍不受阻', r['front']['z'] > -300.4 and r['wall']['x'] < 7.45 and r['back']['z'] > -320 and abs(r['col']['x']) < 3.6 and abs(r['col2']['x']) < 3.6 and r['jump']['top'] > F + .95 and abs(r['jump']['y'] - F) < .02, [r[k] for k in ('front', 'wall', 'back', 'col', 'col2', 'jump')])
        check('黑鐵宮：室內外邊跳邊亂走 14,000 步不穿牆、不出界', r['body'] == 0 and r['cam'] == 0 and r['out'] == 0 and r['cross'] == 0, [r[k] for k in ('body', 'cam', 'out', 'cross', 'seen')]); g.close()
    # 現實可達：用真實高度判定
    P0 = 3.14159; g = b.new_page(viewport={'width': 640, 'height': 360}); ready(g, URL + '&layout=town-of-beginnings-avenue')
    r = g.evaluate(REACH, [{'walk_pool': [0, -208, 0, 120, [], ''], 'in_pool': [0, -210, 0, 50, [14], ''], 'out_pool': [0, -214, P0, 60, [14], ''], 'walk_fountain': [0, -258, 0, 120, [], ''], 'in_fountain': [0, -259.4, 0, 42, [12], ''], 'out_fountain': [0, -262, P0, 60, [6], ''], 'column': [0, -262, 0, 90, [], ''],
        'over_bench': [8, -262, 0, 45, [10], 'run'], 'on_bench': [8, -262.9, 0, 18, [2], ''], 'on_planter': [-11, -248, 0, 26, [4], ''], 'walk_bench': [8, -262, 0, 60, [], ''], 'paving': [0, -276, 0, 240, [], '']}])
    check('平地跳進水池、站在淺水、再跳出來', r['walk_pool']['z'] > -211.8 and r['in_pool']['z'] < -212.8 and abs(r['in_pool']['y'] - .06) < .01 and r['out_pool']['z'] > -211.8 and r['out_pool']['y'] < .01, {k: r[k] for k in ('walk_pool', 'in_pool', 'out_pool')})
    check('跳進噴泉水盆、中央柱照擋、再跳出來', r['walk_fountain']['z'] > -260.8 and abs(r['in_fountain']['y'] - .08) < .01 and -262.98 < r['in_fountain']['z'] < -261.5 and r['column']['z'] > -263 and r['out_fountain']['z'] > -260.8, {k: r[k] for k in ('walk_fountain', 'in_fountain', 'column', 'out_fountain')})
    check('走路被長椅擋住，跳得過去，也能站上去', r['walk_bench']['z'] > -263.6 and r['over_bench']['z'] < -264.4 and r['over_bench']['y'] < .15 and abs(r['on_bench']['y'] - .47) < .01 and abs(r['on_planter']['y'] - .58) < .15, {k: r[k] for k in ('walk_bench', 'over_bench', 'on_bench', 'on_planter')}); check('沒有卡在半空', all(not v['air'] and v['airtime'] < .8 for v in r.values()), max(v['airtime'] for v in r.values()))
    r = g.evaluate("()=>{const {W}=__walk,o=[];for(let z=-280;z>=-286;z-=.05)for(const x of [-8.9,-7,-3,0,3,7,8.9])o.push(W.heightAt(x,z));return Math.max(...o)}"); check('廣場到台階整個 18 m 寬全程鋪面，沒有草地和路緣石', r < .02, r); g.close()
    g = b.new_page(viewport={'width': 640, 'height': 360}); src = json.loads((ROOT / 'layouts/_height-test.json').read_text('utf-8')); src['platforms'] = [{'centre': [0, -68], 'size': [32, 24], 'height': 3, 'material': 'ashlar'}]; src['stairs'] = []; src['ramps'] = []; src['props'] = []; src['perimeter']['height'] = 6
    wall = lambda h: {'id': f'wall-{h}', 'name': '測試牆', 'position': [-10 if h < 4 else 10, -54], 'size': [8, 1], 'height': h, 'model': {'src': '../models/_test-gate.glb', 'collision': 'footprint'}}
    src['buildings'] = [wall(3.6), wall(4.6)]; g.route('**/layouts/_height-test.json', lambda rt: rt.fulfill(body=json.dumps(src), content_type='application/json')); ready(g, URL + '&layout=_height-test')
    r = g.evaluate(REACH, [{'low': [-10, -61, P0, 80, [24], 'sprint'], 'high': [10, -61, P0, 80, [24], 'sprint'], 'ground': [-10, -50, 0, 120, [20, 60, 100], 'sprint'], 'outer': [0, -61, P0, 10, [], '']}])
    check('站在 3.0 m 平台：3.6 m 的牆跳得過，4.6 m 的牆跳不過；平地跳 3.6 m 也過不去', r['low']['z'] > -53 and r['low']['y'] < .2 and r['high']['z'] < -54.4 and r['ground']['z'] > -53.3, r)
    src['perimeter']['height'] = 3.5; src['platforms'][0].update(centre=[0, -60], size=[38, 24]); src['buildings'] = []; ready(g, URL + '&layout=_height-test'); r = g.evaluate(REACH, [{'over': [17, -60, -1.5708, 200, [13], 'sprint'], 'stay': [17, -60, -1.5708, 200, [], 'sprint']}]); over = g.evaluate("()=>{const {P,step}=__walk;for(let i=0;i<400;i++)step(1/60);return[P.p.x,P.p.z,P.y]}")
    check('高度足夠時真的能越過外牆，掉落後回到起點', r['over']['top'] > 3.9 and r['over']['fell'] and not r['stay']['fell'] and 21 < r['stay']['x'] < 22.4, [r, over]); g.close()
    # 多層高度
    g = b.new_page(viewport={'width': 640, 'height': 360}); ready(g, URL + '&layout=_level-test'); check('多層測試載入', g.evaluate('!!window.__walk'), g.inner_text('#errorText')); E = -H
    STARTS = [[-11, -18, .14], [-12, -20, 3.34], [-16.585, -21, 1.2], [-7.5, -20, 3.34], [0, -43.2, 3.1], [1, -44, 0], [12, -14, 3], [12, -18, .14], [-7.3, -22, .14], [12, -44, 1.5]]
    r = g.evaluate(LEVELS, [{'n': 20000, 'starts': STARTS, 'runs': {'ground': [-11, -17.2, .14, 0, 80, [], ''], 'upstairs': [-12, -17.2, 3.34, 0, 80, [], ''], 'up_jump': [-12, -17.2, 3.34, 0, 80, [10, 55], ''], 'down_jump': [-11, -17.2, .14, 0, 80, [10, 55], ''],
        'climb': [-16.585, -18.6, .14, 0, 130, [], ''], 'climb3': [-16.585, -18.6, .14, 0, 130, [], 'third'], 'descend': [-16.585, -24.5, 3.34, P0, 110, [], ''], 'balcony': [-12, -20, 3.34, E, 130, [], ''], 'under_balcony': [-7.3, -15, .14, 0, 150, [], ''],
        'bridge': [-14.5, -43.2, .14, E, 440, [], ''], 'bridge3': [-14.5, -43.2, .14, E, 440, [], 'third'], 'bridge_jump': [-3, -43.2, 3.1, E, 60, [5, 50], ''], 'under': [1, -38, 0, 0, 180, [], ''], 'under_jump': [1, -44, 0, 0, 5, [0], ''], 'barrel': [-3, -41, 0, 0, 120, [], ''], 'rail': [1, -44, 3.1, P0, 80, [15, 60], 'sprint'],
        'edge': [12, -14, 3, 0, 60, [], ''], 'low_deck': [12, -18.5, .14, 0, 120, [], ''], 'on_low': [12, -24, 1.9, H, 20, [], '']}}])
    seen = g.evaluate("""()=>{const w=__walk,o={};const tris=(x,z)=>{const ys=[];w.W.group.traverse(m=>{if(!m.isMesh||!m.geometry.index)return;const p=m.geometry.attributes.position,q=m.geometry.index;m.updateWorldMatrix(true,false);const e=m.matrixWorld.elements,V=i=>{const a=p.getX(i),b=p.getY(i),c=p.getZ(i);return[e[0]*a+e[4]*b+e[8]*c+e[12],e[1]*a+e[5]*b+e[9]*c+e[13],e[2]*a+e[6]*b+e[10]*c+e[14]]};for(let i=0;i<q.count;i+=3){const A=V(q.getX(i)),B=V(q.getX(i+1)),C=V(q.getX(i+2)),d=(B[2]-C[2])*(A[0]-C[0])+(C[0]-B[0])*(A[2]-C[2]);if(Math.abs(d)<1e-9)continue;const u=((B[2]-C[2])*(x-C[0])+(C[0]-B[0])*(z-C[2]))/d,v=((C[2]-A[2])*(x-C[0])+(A[0]-C[0])*(z-C[2]))/d;if(u<0||v<0||u+v>1)continue;ys.push(u*A[1]+v*B[1]+(1-u-v)*C[1])}});return ys};for(const [k,x,z] of [['mid',-13.3,-18.2],['front',-8.4,-23.1],['jetty',-8.2,-17.3]]){const ys=tris(x,z);o[k]={floor:+Math.max(...ys.filter(y=>y<4.2)).toFixed(3),ceil:+Math.min(...ys.filter(y=>y>4.2)).toFixed(3)}}return o}""")
    check('二樓看得到地板與天花板，沒有一樓的構件冒出來', all(3.33 < v['floor'] < 3.36 and 5.8 < v['ceil'] < 6.4 for v in seen.values()), seen)
    ok = lambda k, y, t=.02: abs(r[k]['y'] - y) < t and not r[k]['air']
    check('一樓走進二樓樓板下方，站在一樓地面', ok('ground', .14) and r['ground']['top'] < .2 and r['ground']['z'] < -21, r['ground']); check('二樓地板上走、跳', ok('upstairs', 3.34) and r['upstairs']['low'] > 3.3 and ok('up_jump', 3.34) and r['up_jump']['low'] > 3.3 and r['up_jump']['top'] > 4, [r['upstairs'], r['up_jump']])
    check('一樓跳不會穿上二樓', ok('down_jump', .14) and r['down_jump']['top'] < 1.2, r['down_jump']); check('走室內台階上二樓、再走下來（第一／第三人稱）', ok('climb', 3.34) and ok('climb3', 3.34) and ok('descend', .14), [r['climb'], r['climb3'], r['descend']]); check('走上陽台；陽台底下也走得過', ok('balcony', 3.34) and r['balcony']['x'] > -7.2 and ok('under_balcony', .14) and r['under_balcony']['z'] < -23, [r['balcony'], r['under_balcony']])
    check('橋上走過去（第一／第三人稱）、橋上跳', r['bridge']['top'] > 3.05 and r['bridge']['x'] > 12 and r['bridge']['y'] < .2 and r['bridge3']['x'] > 12 and ok('bridge_jump', 3.1) and r['bridge_jump']['low'] > 3.05, [r['bridge'], r['bridge3'], r['bridge_jump']]); check('橋下走過去、橋下跳不穿橋面', r['under']['z'] < -48 and r['under']['top'] < .05 and .9 < r['under_jump']['top'] < 1.01 and ok('under_jump', 0), [r['under'], r['under_jump']])
    check('level 0 的木桶放在橋下；護欄跳不過', r['barrel']['z'] > -44.1 and r['barrel']['y'] < .02 and ok('rail', 3.1), [r['barrel'], r['rail']]); check('沒有護欄的樓板走出邊緣，落到正下方地面', ok('edge', .14), r['edge']); check('淨空 1.56 m 的樓板下方進不去', r['low_deck']['z'] > -21.5 and abs(r['on_low']['y0'] - 1.9) < .02, [r['low_deck'], r['on_low']])
    check('上下層邊跳邊亂走 20,000 步：不穿層、不穿牆、不出界', r['cross'] == 0 and r['body'] == 0 and r['cam'] == 0 and r['out'] == 0 and min(r['seen'].values()) > 4000, [r[k] for k in ('cross', 'body', 'cam', 'out', 'seen', 'layers')])
    src = json.loads((ROOT / 'layouts/_level-test.json').read_text('utf-8')); src['buildings'][0]['upstairs']['rail'] = False; src['decks'][0]['rails'] = []; src['decks'][1]['height'] = 2.2
    g.route('**/layouts/_level-test.json', lambda rt: rt.fulfill(body=json.dumps(src), content_type='application/json')); ready(g, URL + '&layout=_level-test')
    r = g.evaluate(LEVELS, [{'n': 0, 'starts': [], 'runs': {'fall': [-14.6, -19.75, 3.34, H, 60, [], ''], 'to_floor': [-16.585, -19.9, .4, P0, 40, [], ''], 'bridge_fall': [1, -44, 3.1, P0, 60, [], ''], 'fits': [12, -18.5, .14, 0, 130, [], ''], 'fits_jump': [12, -24, .14, 0, 3, [0], '']}}])
    check('從二樓邊緣掉回一樓', r['fall']['top'] > 3.3 and r['fall']['y'] < .6 and not r['fall']['air'] and ok('to_floor', .14), [r['fall'], r['to_floor']]); check('從橋邊掉下，落在橋下路面', ok('bridge_fall', 0) and r['bridge_fall']['z'] > -42.5, r['bridge_fall']); check('淨空 1.86 m 走得過，起跳會頂到頭', r['fits']['z'] < -26 and .2 < r['fits_jump']['top'] < .32 and ok('fits_jump', .14), [r['fits'], r['fits_jump']])
    src['buildings'][0]['size'] = [7, 9]; src['buildings'][0]['shopWindows'] = []; ready(g, URL + '&layout=_level-test'); check('放不下樓梯會報錯', '放不下室內樓梯' in g.inner_text('#errorText'), g.inner_text('#errorText')); g.close()
    # 鍵盤：空白鍵跳、Q 衝刺、Shift 奔跑
    g = b.new_page(viewport={'width': 640, 'height': 360}); ready(g); K = "(()=>{const {P,I,step}=__walk;let top=0;const y=P.y;for(let i=0;i<20;i++){step(1/60);top=Math.max(top,P.y-y)}return{top,sprint:I.sprint,run:I.run}})()"
    g.keyboard.down('Space'); a = g.evaluate(K); g.keyboard.up('Space'); g.keyboard.down('q'); q = g.evaluate(K); g.keyboard.up('q'); g.keyboard.down('Shift'); s = g.evaluate(K); g.keyboard.up('Shift'); check('空白鍵跳躍、Q 衝刺、Shift 奔跑', a['top'] > .9 and not a['sprint'] and q['sprint'] and s['run'] and not s['sprint'], [a, q, s]); g.close()

    # glTF 模型
    g = b.new_page(viewport={'width': 640, 'height': 360}); ready(g, URL + '&layout=_model-test'); rep = g.evaluate('window.__walk&&__walk.report')
    check('模型載入，缺檔用佔位並指名', bool(rep) and len(rep['missing']) == 1 and 'gate-missing' in rep['missing'][0] and 'not-made-yet' in g.inner_text('#report'), rep or g.inner_text('#errorText')); check('模型尺寸與資料相符', not rep['notes'], rep['notes'] or '')
    r = g.evaluate(MODELS); check('COL_ 節點：可穿過、撞柱、節點不顯示', r['through'] < -36 and r['pillar'] > -28 and r['hidden'], r)
    check('資料碰撞＋模型自動門可走進', r['door'] > .9 and r['inside'], ''); check('整塊碰撞與佔位都擋得住', r['solid'] and r['missing'], ''); check('模型旁亂走，相機與身體不穿牆', r['body'] == 0 and r['cam'] == 0, [r['body'], r['cam']]); g.close()

    # 手機：真的送觸控事件
    c = b.new_context(viewport={'width': 390, 'height': 760}, has_touch=True, is_mobile=True, device_scale_factor=1); g = c.new_page(); ready(g); g.tap('#go')
    cdp = c.new_cdp_session(g); T = lambda t, pts: (cdp.send('Input.dispatchTouchEvent', {'type': t, 'touchPoints': [{'x': x, 'y': y, 'id': i} for i, (x, y) in enumerate(pts)]}), g.wait_for_timeout(200))  # 觸控移動要等下一格才派送
    q = g.evaluate("(()=>{const r=stick.getBoundingClientRect();return[r.x+r.width/2,r.y+r.height/2]})()"); st = "(()=>{const {I,P,step}=__walk;for(let i=0;i<30;i++)step(1/60);return{mz:I.mz,run:I.run,sprint:I.sprint,yaw:P.yaw,z:P.p.z,view:P.view,speed:P.speed}})()"
    T('touchStart', [q]); T('touchMove', [(q[0], q[1] - 28)]); a = g.evaluate(st); T('touchMove', [(q[0], q[1] - 70)]); f = g.evaluate(st); check('搖桿走路、推滿奔跑', a['mz'] < -.3 and not a['run'] and f['run'] and f['speed'] > 6.5, [a['speed'], f['speed']])
    T('touchStart', [(q[0], q[1] - 70), (300, 300)]); T('touchMove', [(q[0], q[1] - 70), (240, 300)]); m = g.evaluate(st); check('邊走邊滑動轉視角', abs(m['yaw'] - f['yaw']) > .2 and m['speed'] > 1, m['yaw']); T('touchEnd', [])
    r = g.evaluate(st); check('放開搖桿會停', r['mz'] == 0 and r['speed'] < .1, r['speed']); g.tap('#bView'); r = g.evaluate(st); check('按鈕切換人稱', r['view'] == 'third'); g.tap('#bSprint'); check('按鈕衝刺', g.evaluate(st)['sprint']); g.tap('#bJump'); r = g.evaluate("(()=>{const {P,step}=__walk,y=P.y;let t=0;for(let i=0;i<20;i++){step(1/60);t=Math.max(t,P.y-y)}return t})()"); check('按鈕跳躍', r > .9, r)
    r = g.evaluate("['bView','bUse','bSprint','bJump','stick'].map(i=>{const r=document.getElementById(i).getBoundingClientRect();return r.x>=0&&r.right<=innerWidth&&r.bottom<=innerHeight&&r.width>=44&&r.height>=44})"); check('按鈕都在畫面內且夠大', all(r), r)
    b.close()
print('\n全部通過' if not fails else '\n未通過：' + '、'.join(fails)); raise SystemExit(bool(fails))
