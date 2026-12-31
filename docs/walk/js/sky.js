import * as THREE from '../vendor/three.module.min.js';
import { rng } from './textures.js';
export const SUN = new THREE.Vector3(.52, .58, .46).normalize();
const NOISE = `float h(vec2 p){p=fract(p*vec2(234.34,435.345));p+=dot(p,p+34.23);return fract(p.x*p.y);}
float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){float v=0.,a=.5;for(int i=0;i<OCT;i++){v+=a*n(p);p=mat2(.8,.6,-.6,.8)*p*2.03+7.1;a*=.5;}return v;}
vec3 horizon(vec3 d,vec3 s){float t=max(dot(normalize(vec3(d.x,.0,d.z)+1e-4),normalize(vec3(s.x,0.,s.z))),0.);return mix(vec3(.60,.70,.80),vec3(1.,.80,.60),t*t*.75);}`;
export function makeSky(mobile) {
  const g = new THREE.Group(), u = { t: { value: 0 }, s: { value: SUN } }, defines = { OCT: mobile ? 4 : 5 };
  const dome = new THREE.Mesh(new THREE.SphereGeometry(3500, 32, 20), new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, fog: false, uniforms: u, defines,
    vertexShader: 'varying vec3 d;void main(){d=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: `uniform float t;uniform vec3 s;varying vec3 d;${NOISE}
void main(){vec3 v=normalize(d);float y=max(v.y,0.);vec3 hz=horizon(v,s);vec3 c=mix(hz,vec3(.20,.42,.68),smoothstep(0.,.55,y));c=mix(c,vec3(.10,.25,.50),smoothstep(.45,1.,y));
float a=max(dot(v,s),0.);c+=vec3(1.,.72,.42)*(pow(a,8.)*.22+pow(a,90.)*.5)+vec3(1.,.93,.8)*smoothstep(.9994,.9998,a)*4.;
if(v.y>.01){vec2 p=v.xz/(v.y+.14);float f=fbm(p*1.15+t*.004),q=fbm(p*1.15+s.xz*.16+t*.004);float m=smoothstep(.47,.72,f)*smoothstep(.015,.16,v.y);vec3 k=mix(vec3(.62,.66,.76),vec3(1.05,.97,.88),clamp((f-q)*3.2+.62,0.,1.));c=mix(c,k,m*.88);}
gl_FragColor=vec4(c,1.);
#include <tonemapping_fragment>
#include <colorspace_fragment>
}` }));
  // 雲海圓盤跟著相機走，平視時圓心頂點落在眼平面上（clip w≈0），連著它的巨大三角形深度會算錯、蓋住腳邊地面。
  // 所以大三角形只留在外環（10–3300 m），圓心另用 10 m 的小三角形補滿。兩塊合成同一個 mesh：共用材質的兩個 mesh 會讓 env.js 重複替換著色器。
  const seaGeo = new THREE.RingGeometry(10, 3300, 48, 1), cap = new THREE.CircleGeometry(10, 48), base = seaGeo.attributes.position.count;
  for (const k of ['position', 'normal', 'uv']) seaGeo.setAttribute(k, new THREE.Float32BufferAttribute([...seaGeo.attributes[k].array, ...cap.attributes[k].array], seaGeo.attributes[k].itemSize));
  seaGeo.setIndex([...seaGeo.index.array, ...Array.from(cap.index.array, i => i + base)]);
  const sea = new THREE.Mesh(seaGeo.rotateX(-Math.PI / 2), new THREE.ShaderMaterial({ uniforms: u, defines, fog: false,
    vertexShader: 'varying vec3 w;void main(){vec4 p=modelMatrix*vec4(position,1.);w=p.xyz;gl_Position=projectionMatrix*viewMatrix*p;}',
    fragmentShader: `uniform float t;uniform vec3 s;varying vec3 w;${NOISE}
void main(){vec3 v=normalize(w-cameraPosition);vec2 p=w.xz*.0085+vec2(t*.008,t*.003);float f=fbm(p),q=fbm(p+s.xz*.28);float big=fbm(p*.22+3.);float l=clamp((f-q)*2.6+.5+(big-.45)*.7,0.,1.);
vec3 c=mix(vec3(.45,.52,.66),vec3(1.04,.95,.86),l);c=mix(c,vec3(.36,.44,.58),smoothstep(.42,.25,f)*.55);float D=length(w-cameraPosition);c=mix(c,horizon(v,s),smoothstep(300.,2700.,D));gl_FragColor=vec4(c,1.);
#include <tonemapping_fragment>
#include <colorspace_fragment>
}` }));
  sea.position.y = -55; dome.renderOrder = -10; g.add(dome, sea);

  // 遠景：雲海上的山稜，和一座原創的梯台城剪影（高架水道＋鐘塔群）。
  const P = [], C = [], tri = (a, b, c, k) => { P.push(...a, ...b, ...c); for (let i = 0; i < 3; i++) C.push(...k); }, R = rng(77);
  const hue = (ang, dist) => { const d = Math.max(0, Math.cos(ang - Math.atan2(SUN.x, SUN.z))), t = d * d * .75, f = Math.min(.93, .35 + dist / 3600), base = [.24, .32, .44], hz = [.60 + .4 * t, .70 + .1 * t, .80 - .2 * t]; return base.map((b, i) => b + (hz[i] - b) * f); };
  for (const [rad, hgt, seg, seed] of [[2500, 420, 90, 3], [1700, 250, 80, 9], [1050, 120, 70, 15]]) {
    const r = rng(seed), hs = []; for (let i = 0; i < seg; i++) { const a = i / seg * 6.283; hs.push(Math.max(.02, .45 + .35 * Math.sin(a * 3 + seed) + .25 * Math.sin(a * 7 + seed * 2) + (r() - .5) * .45)); }
    for (let i = 0; i < seg; i++) { const a = i / seg * 6.283, b = (i + 1) / seg * 6.283, m = (a + b) / 2, A = [Math.sin(a) * rad, -60 + hs[i] * hgt, Math.cos(a) * rad], B = [Math.sin(b) * rad, -60 + hs[(i + 1) % seg] * hgt, Math.cos(b) * rad], A0 = [A[0] * .86, -70, A[2] * .86], B0 = [B[0] * .86, -70, B[2] * .86], k = hue(a, rad), j = hue(m, rad).map(x => x * .99), lo = hue(m, rad + 1000); tri(A0, B0, A, lo.map((x, q) => (x + k[q]) / 2)); tri(B0, B, A, j); }
  }
  const box = (x, y, z, sx, sy, sz, k, tip) => { const X = sx / 2, Z = sz / 2, a = [x - X, y, z + Z], b = [x + X, y, z + Z], c = [x + X, y, z - Z], d = [x - X, y, z - Z], up = p => [p[0], y + sy, p[2]], k2 = k.map(q => q * .82), quad = (p, q, kk) => { tri(p, q, up(q), kk); tri(p, up(q), up(p), kk); }; quad(a, b, k); quad(b, c, k2); quad(c, d, k2); quad(d, a, k2); const t = [x, y + sy + (tip || 0), z], kt = k.map((q, i) => q * [.78, .92, .96][i]); for (const [p, q] of [[a, b], [b, c], [c, d], [d, a]]) tri(up(p), up(q), t, kt); };
  const cx = 170, cz = -820, k = [.50, .54, .62];
  for (let i = 0; i < 4; i++) { const w = 300 - i * 62; box(cx + i * 12, -70 + i * 34, cz, w, 36 + i * 2, w * .5, k.map(q => q * (.94 + i * .03))); for (let j = 0; j < 13 - i * 2; j++) { const s = 9 + R() * 11; box(cx + i * 12 + (R() - .5) * (w - 24), -34 + i * 34, cz + w * .25 - 8 - R() * 20, s, 9 + R() * 17, s, k.map(q => q * (.97 + R() * .12)), 6 + R() * 11); } }
  for (const [x, h, w] of [[-20, 74, 15], [24, 118, 19], [62, 60, 13]]) box(cx + 30 + x, 60, cz, w, h * .7, w, k, h * .42);
  for (let i = 0; i < 13; i++) { const x = cx - 160 - i * 26; box(x, -70, cz + 20, 6, 78, 9, k); box(x - 13, 8, cz + 20, 27, 7, 10, k); for (const [q, hh] of [[-10, 9], [-5.5, 4], [5.5, 4], [10, 9]]) box(x - 13 + q, 8 - hh, cz + 20, 5, hh, 9, k); }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); geo.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
  // 剪影底部融進雲裡
  const far = new THREE.Mesh(geo, new THREE.ShaderMaterial({ side: THREE.DoubleSide, fog: false, uniforms: u, defines, vertexShader: 'attribute vec3 color;varying vec3 c,w;void main(){c=color;w=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: `uniform float t;uniform vec3 s;varying vec3 c,w;${NOISE}
void main(){vec3 v=normalize(w);float m=smoothstep(-58.,18.,w.y+(n(w.xz*.02+t*.02)-.5)*26.);gl_FragColor=vec4(mix(horizon(v,s)*.98,c,m),1.);
#include <tonemapping_fragment>
#include <colorspace_fragment>
}` }));
  g.add(far); g.traverse(o => { o.frustumCulled = false; });
  return { group: g, dome, tick: t => { u.t.value = t; } };
}
