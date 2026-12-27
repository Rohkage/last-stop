// Shared helpers: random numbers, geometry "parts" with baked paint, and the one material everything uses.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const damp = (a, b, k, dt) => lerp(a, b, 1 - Math.exp(-k * dt));
export const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export const angDiff = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));
export const rnd = (a, b) => a + Math.random() * (b - a);
export const pick = a => a[Math.floor(Math.random() * a.length)];

// Seeded random, so the map is the same every time.
let seed = 7; export const reseed = n => { seed = n; };
export const sr = (a = 0, b = 1) => {
  seed = (seed + 0x6D2B79F5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return a + (((t ^ (t >>> 14)) >>> 0) / 4294967296) * (b - a);
};

// Smooth 2D noise for terrain colour and shape.
const h2 = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
export const noise2 = (x, y) => {
  const ix = Math.floor(x), iy = Math.floor(y); let fx = x - ix, fy = y - iy;
  fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
  return lerp(lerp(h2(ix, iy), h2(ix + 1, iy), fx), lerp(h2(ix, iy + 1), h2(ix + 1, iy + 1), fx), fy);
};

// Geometry shorthands
export const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
export const rbox = (w, h, d, r = 0.04, s = 1) => new RoundedBoxGeometry(w, h, d, s, Math.min(r, w / 2.01, h / 2.01, d / 2.01));
export const cyl = (a, b, h, n = 14) => new THREE.CylinderGeometry(a, b, h, n);
export const cap = (r, l, n = 10) => new THREE.CapsuleGeometry(r, l, 4, n);
export const ball = (r, n = 18) => new THREE.SphereGeometry(r, n, Math.ceil(n * 0.7)).rotateY(-Math.PI / 2);
export const lathe = (pts, n = 14) => new THREE.LatheGeometry(pts.map(p => new THREE.Vector2(p[0], p[1])), n);
export const cone = (r, h, n = 8) => new THREE.ConeGeometry(r, h, n);
export const torus = (r, t, n = 18, arc = Math.PI * 2) => new THREE.TorusGeometry(r, t, 8, n, arc);
export function extrude(pts, depth, bevel = 0.05) {
  const g = new THREE.ExtrudeGeometry(new THREE.Shape(pts.map(p => new THREE.Vector2(p[0], p[1]))),
    { depth, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2 });
  return g.translate(0, 0, -depth / 2);
}
// Move vertices with fn(v), then rebuild normals.
export function sculpt(g, fn) {
  const p = g.attributes.position, v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); fn(v); p.setXYZ(i, v.x, v.y, v.z); }
  g.computeVertexNormals();
  return g;
}

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler();
const _c1 = new THREE.Color(), _c2 = new THREE.Color(), _c = new THREE.Color();
// Turns a geometry into a painted part. Colour, glow, roughness and metal live in vertex attributes.
// tex picks a photo: 0 asphalt, 1 concrete, 2 metal, 3/5/6 wood with grain along y/x/z, 4 mud, -1 none
// o: p position, r rotation, s scale, shade darkening at the foot, top colour at the top, rough, metal, glow, mat extra matrix
export function part(geo, color, o = {}) {
  let g = geo.index ? geo.toNonIndexed() : geo;
  for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
  const s = o.s === undefined ? [1, 1, 1] : typeof o.s === 'number' ? [o.s, o.s, o.s] : o.s;
  _m.compose(new THREE.Vector3(...(o.p || [0, 0, 0])), _q.setFromEuler(_e.set(...(o.r || [0, 0, 0]))), new THREE.Vector3(...s));
  g.applyMatrix4(_m);
  if (s[0] * s[1] * s[2] < 0) { // mirrored: flip winding
    for (const k of ['position', 'normal']) {
      const a = g.attributes[k].array;
      for (let i = 0; i < a.length; i += 9) for (let j = 0; j < 3; j++) { const t = a[i + 3 + j]; a[i + 3 + j] = a[i + 6 + j]; a[i + 6 + j] = t; }
    }
  }
  g.computeBoundingBox();
  const y0 = g.boundingBox.min.y, h = Math.max(1e-4, g.boundingBox.max.y - y0);
  const pos = g.attributes.position, n = pos.count, col = new Float32Array(n * 3), surf = new Float32Array(n * 3);
  const shade = o.shade ?? 0.25;
  _c1.set(color).multiplyScalar(1 - shade);
  if (o.top !== undefined) _c2.set(o.top); else _c2.set(color).multiplyScalar(1.08);
  for (let i = 0; i < n; i++) {
    _c.copy(_c1).lerp(_c2, (pos.getY(i) - y0) / h);
    col[i * 3] = _c.r; col[i * 3 + 1] = _c.g; col[i * 3 + 2] = _c.b;
    surf[i * 3] = o.glow || 0; surf[i * 3 + 1] = o.rough ?? 0.78; surf[i * 3 + 2] = o.metal || 0;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('surf', new THREE.BufferAttribute(surf, 3));
  g.setAttribute('tex', new THREE.BufferAttribute(new Float32Array(n).fill(o.tex ?? -1), 1));
  if (o.mat) g.applyMatrix4(o.mat);
  return g;
}
export const merge = list => mergeGeometries(list, false);

// Areas under a roof (x0, z0, x1, z1): station shop, barn, motel, then the pump canopy. Used to keep rain and puddles out.
export const ROOFS = [[11, -30.5, 27, -23.5], [-28, 18.5, -16, 27.5], [-20.2, 64, -13.8, 88], [10.5, -18.1, 23.5, -11.1], [-13.8, 63.6, -11.8, 88.4]];
export const ROOFED = p => `roofed(${p})`; // the areas of the current map live in mood.uRoof
export const ROOFFN = 'uniform vec4 uRoof[8]; float roofed(vec2 p){ float k=0.; for(int i=0;i<8;i++) k=max(k,step(uRoof[i].x,p.x)*step(p.x,uRoof[i].z)*step(uRoof[i].y,p.y)*step(p.y,uRoof[i].w)); return k; }';
export const setRoofs = L => mood.uRoof.value.forEach((v, i) => v.set(...(L[i] || [1, 1, 0, 0])));
export const NOISE = `
float h3(vec3 p){p=fract(p*.3183099+.1);p*=17.;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
float vn(vec3 x){vec3 i=floor(x),f=fract(x);f=f*f*(3.-2.*f);
return mix(mix(mix(h3(i),h3(i+vec3(1,0,0)),f.x),mix(h3(i+vec3(0,1,0)),h3(i+vec3(1,1,0)),f.x),f.y),
mix(mix(h3(i+vec3(0,0,1)),h3(i+vec3(1,0,1)),f.x),mix(h3(i+vec3(0,1,1)),h3(i+vec3(1,1,1)),f.x),f.y),f.z);}`;

// Shared by every material: 0 is the bright day look, 1 the gritty night look.
const blank = () => { const t = new THREE.DataArrayTexture(new Uint8Array(4), 1, 1, 1); t.needsUpdate = true; return t; };
export const mood = { uRoof: { value: Array.from({ length: 8 }, (_, i) => new THREE.Vector4(...(ROOFS[i] || [1, 1, 0, 0]))) }, uNight: { value: 0 }, uTime: { value: 0 }, uBolt: { value: 0 }, uTexA: { value: blank() }, uTexN: { value: blank() }, uTexOn: { value: 0 } };
// Photo textures (CC0, Poly Haven), used by the night look. The order gives each its number.
const PHOTOS = ['asphalt_02', 'concrete_wall_008', 'rusty_metal_02', 'weathered_planks', 'brown_mud_leaves_01'];
// Packs them into two texture arrays: colour + roughness, and surface direction. Until then the generated look is used.
export async function loadPhotos(renderer) {
  const S = 1024, n = PHOTOS.length, A = new Uint8Array(S * S * 4 * n), B = new Uint8Array(S * S * 4 * n), cv = document.createElement('canvas'); cv.width = cv.height = S; const c = cv.getContext('2d', { willReadFrequently: true });
  const bitmap = async f => { const r = await fetch('tex/' + f + '.jpg'); if (!r.ok) throw new Error('missing texture ' + f); return createImageBitmap(await r.blob()); };
  const pixels = async p => { const b = await p; c.drawImage(b, 0, 0, S, S); b.close(); return c.getImageData(0, 0, S, S).data; };
  const jobs = PHOTOS.map(p => ['color', 'rough', 'normal'].map(k => bitmap(p + '_' + k))); await Promise.all(jobs.flat());
  for (let i = 0; i < n; i++) { const o = i * S * S * 4; A.set(await pixels(jobs[i][0]), o); const r = await pixels(jobs[i][1]); for (let k = 0; k < S * S; k++) A[o + k * 4 + 3] = r[k * 4]; B.set(await pixels(jobs[i][2]), o); await new Promise(q => setTimeout(q)); }
  const make = (d, srgb) => { const t = new THREE.DataArrayTexture(d, S, S, n); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy()); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true; renderer.initTexture(t); return t; };
  mood.uTexA.value = make(A, true); mood.uTexN.value = make(B, false); mood.uTexOn.value = 1;
}
// Hand-painted look: brushy colour variation, fine surface bumps, soft rim light, plus hit flash and dissolve.
export function paintMat(o = {}) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, side: o.side ?? THREE.FrontSide });
  const u = m.userData.u = {
    uWet: { value: o.wet ?? 0 }, uGore: { value: o.gore ?? 0 }, uGrime: { value: o.grime ?? 1 }, uSeed: { value: o.seed ?? 0 }, uDis: { value: 0 }, uFlash: { value: 0 }, uFreq: { value: o.freq ?? 1 },
    uRim: { value: o.rim ?? 0.12 }, uBump: { value: o.bump ?? 0.012 }, uFlashCol: { value: new THREE.Color(1, 0.9, 0.75) }
  };
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, u, mood);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 surf; attribute float tex; varying float vTex; varying vec3 vSurf; varying vec3 vOP; varying vec3 vON;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSurf=surf; vTex=tex; vOP=position; vON=normal;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying float vTex; uniform sampler2DArray uTexA,uTexN; uniform float uTexOn; uniform mat3 normalMatrix;
        varying vec3 vSurf; varying vec3 vOP; varying vec3 vON; uniform float uNight,uTime,uWet,uGore,uGrime,uSeed,uDis,uFlash,uRim,uBump,uFreq; uniform vec3 uFlashCol;${NOISE}${ROOFFN}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float pnA=vn(vOP*2.6*uFreq), pnB=vn(vOP*vec3(17.,11.,17.)*uFreq);
        float near=smoothstep(38.,6.,length(vViewPosition));
        diffuseColor.rgb*=.80+.26*pnA+.16*mix(.5,pnB,near);
        float wetK=0., pud=0., goreK=0., fine=.5, photo=0., phR=0.; vec3 phN=vec3(0.);
        if(max(uNight,uTexOn)>.5){ // grime, drip stains, grit, puddles and blood
          vec3 gp=vOP*uFreq; float g1=vn(gp*.9+3.), g2=vn(gp*5.7), st=vn(vec3(gp.x*8.,gp.y*.55,gp.z*8.)); fine=vn(gp*48.);
          float side=1.-smoothstep(.3,.7,abs(vON.y)), clean=1.-min(1.,vSurf.x);
          float grime=smoothstep(.28,.72,g1*.55+g2*.45); float drip=smoothstep(.45,.8,st)*side;
          vec3 dc=diffuseColor.rgb; dc=mix(vec3(dot(dc,vec3(.3,.59,.11))),dc,mix(.86,.66,uNight));
          dc*=mix(1.,(.42+.68*grime)*(1.-.45*drip)*(.82+.36*mix(.5,fine,near)),clean*uGrime*mix(.55,1.,uNight)*(vTex>-.5&&uTexOn>.5?.45:1.));
          if(uTexOn>.5&&vTex>-.5){ // photo surface, projected along whichever axis the face points
            photo=1.; int ti=int(vTex+.5); vec3 an=abs(vON); int ax=an.y>max(an.x,an.z)?1:(an.x>an.z?0:2);
            float sc=ti==0?.30:ti==1?.34:ti==2?.42:ti==4?.38:.52; vec3 P=vOP*sc; vec3 dX=dFdx(P), dY=dFdy(P);
            bool swap=ti==5||(ti==6&&ax==1); // wood grain: v follows the board
            #define PICK(v) (ax==0?(v).zy:ax==1?(v).xz:(v).xy)
            vec2 uv=PICK(P), ux=PICK(dX), uy=PICK(dY); if(ti==6&&ax==0){swap=true;} if(ti==5&&ax==0) swap=false; if(ti==6&&ax==1) swap=false;
            if(swap){uv=uv.yx;ux=ux.yx;uy=uy.yx;} int la=ti>4?3:ti;
            if(la==0||la==4){ float w=vn(vOP*.21)*6.; float r=step(3.,w); uv+=r*vec2(.37,.61); } // break up tiling on big floors
            vec4 px=textureGrad(uTexA,vec3(uv,float(la)),ux,uy); vec3 av=textureLod(uTexA,vec3(.5,.5,float(la)),10.).rgb; vec3 tn=textureGrad(uTexN,vec3(uv,float(la)),ux,uy).xyz*2.-1.; tn.y=-tn.y;
            float lr=clamp(dot(px.rgb,vec3(.3,.59,.11))/max(.01,dot(av,vec3(.3,.59,.11))),.2,2.4); vec3 hue=px.rgb/max(av,vec3(.01));
            if(la==0) dc=mix(dc*lr,px.rgb*1.3,step(dot(dc,vec3(1.)),.42)*.85);
            else if(la==1) dc*=mix(vec3(lr),hue,.6);
            else if(la==2){ float ru=smoothstep(.06,.34,px.r-px.b)*smoothstep(.36,.60,g1*.7+g2*.3); dc=mix(dc*mix(1.,lr,.45),px.rgb*vec3(.55,.42,.36),ru*.85); px.a=mix(vSurf.y,.92,ru); }
            else if(la==3) dc*=mix(vec3(lr),hue,.35);
            else dc=mix(dc*lr,px.rgb*.75,.62);
            phR=px.a; if(swap) tn.xy=tn.yx; phN=(ax==0?vec3(0.,tn.y,tn.x):ax==1?vec3(tn.x,0.,tn.y):vec3(tn.x,tn.y,0.))*(la==2?.45:.95); }
          dc=mix(dc,vec3(.11,.055,.025),drip*smoothstep(.55,.8,g2)*.6*clean);
          float up=smoothstep(.75,.97,vON.y)*step(vOP.y,.4);
          float wet=uWet<=0.?0.:uWet*uNight*(1.-${ROOFED('vOP.xz')}*step(vOP.y,3.3)); pud=wet*up*smoothstep(.50,.60,vn(vec3(vOP.x*.33,2.,vOP.z*.33))*.75+g2*.25); wetK=wet*max(pud,.55);
          dc*=1.-.5*wetK;
          goreK=uGore*uNight*smoothstep(.60,.69,vn(vOP*6.5+uSeed)*.72+vn(vOP*24.)*.28); dc=mix(dc,vec3(.085,.004,.004),goreK*clean*.93);
          diffuseColor.rgb=dc; }
        float disN=vn(vOP*9.)*.7+vn(vOP*23.)*.3;
        if(uDis>0.&&disN<uDis) discard;`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
        roughnessFactor=clamp(vSurf.y+(pnB-.5)*.18,.06,1.); metalnessFactor=vSurf.z;
        if(photo>.5) roughnessFactor=clamp(phR,.12,1.);
        roughnessFactor=mix(roughnessFactor,.42,wetK*.8); roughnessFactor=mix(roughnessFactor,.07,pud); roughnessFactor=mix(roughnessFactor,.22,goreK);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        { vec3 vp=-vViewPosition, sx=dFdx(vp), sy=dFdy(vp); vec3 r1=cross(sy,normal), r2=cross(normal,sx);
          float dt=dot(sx,r1)*faceDirection; float hh=pnB+uNight*fine*.55; float rip=vn(vec3(vOP.x*16.,uTime*5.,vOP.z*16.)); hh=mix(hh,rip*.10,pud); vec2 dh=vec2(dFdx(hh),dFdy(hh))*uBump*near*smoothstep(.12,.34,vSurf.y);
          vec3 bn=abs(dt)*normal-sign(dt)*(dh.x*r1+dh.y*r2); if(photo>.5) bn=normal*max(abs(dt),1e-12); float bl=dot(bn,bn); if(bl>1e-20) normal=bn/sqrt(bl); if(photo>.5) normal=normalize(normal+normalMatrix*phN*(1.-pud*.93)); if(pud>0.&&photo>.5) normal=normalize(normal+normalMatrix*vec3(rip-.5,0.,vn(vOP.zyx*17.+uTime*4.)-.5)*.10*pud); }`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float fr=pow(1.-saturate(dot(normalize(vViewPosition),normal)),3.);
        totalEmissiveRadiance+=vColor*vSurf.x+vec3(.75,.85,1.)*fr*uRim*(1.-.9*uNight)+uFlashCol*uFlash*(.35+fr);
        if(uDis>0.) totalEmissiveRadiance+=mix(vec3(.35,1.,.75)*4.,vec3(1.,.16,.03)*1.6,uNight)*smoothstep(uDis+.09,uDis,disN);`);
  };
  return m;
}
