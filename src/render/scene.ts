import * as THREE from 'three';
import { Ent, Ev, Sim, isBuild, isUnit, maxHp, sizeOf, tideLevel } from '../sim/sim';
import { BUILDS, KLEUREN, UNITS } from '../sim/defs';
import { DIEP, HEIDE, PLAAT, ZAND, hash2, noise } from '../sim/map';
import { UnitModel, buildingModels, resModels, unitModels } from './models';

const MISTKLEUR = 0x14201f;
interface Look { px: number; py: number; x: number; y: number; rot: number; moved: number; hitT: number; face?: number }
interface Shot { x: number; y: number; z: number; X: number; Y: number; Z: number; t: number; d: number; big: boolean }
interface Part { x: number; y: number; z: number; vx: number; vy: number; vz: number; t: number; life: number; s: number; c: THREE.Color; g: number }

class Inst { // InstancedMesh die meegroeit
  m!: THREE.InstancedMesh; n = 0;
  constructor(private scene: THREE.Object3D, private geo: THREE.BufferGeometry, private mat: THREE.Material, private cap = 64, private shadow = true) { this.make(); }
  private make() {
    const m = new THREE.InstancedMesh(this.geo, this.mat, this.cap); m.frustumCulled = false; m.castShadow = this.shadow; m.receiveShadow = this.shadow; m.count = 0;
    m.setColorAt(0, new THREE.Color(1, 1, 1)); m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.instanceColor!.setUsage(THREE.DynamicDrawUsage); this.scene.add(m); this.m = m;
  }
  begin() { this.n = 0; }
  add(mx: THREE.Matrix4, c: THREE.Color) {
    if (this.n >= this.cap) { const o = this.m; this.cap *= 2; this.make(); (this.m.instanceMatrix.array as Float32Array).set(o.instanceMatrix.array); (this.m.instanceColor!.array as Float32Array).set(o.instanceColor!.array); this.scene.remove(o); o.dispose(); }
    this.m.setMatrixAt(this.n, mx); this.m.setColorAt(this.n++, c);
  }
  end() { this.m.count = this.n; this.m.instanceMatrix.needsUpdate = true; this.m.instanceColor!.needsUpdate = true; }
}

export class Renderer {
  gl: THREE.WebGLRenderer; scene = new THREE.Scene(); cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 400);
  sun = new THREE.DirectionalLight(0xfff0d0, 2.5); world = new THREE.Group(); ov: CanvasRenderingContext2D;
  sim: Sim | null = null; me = -1; tx = 0; ty = 0; zoom = 9; W = 1; H = 1; time = 0; level = 0; shake = 0;
  vis = new Uint8Array(1); seen = new Set<number>(); fogTex!: THREE.DataTexture; fogNow = new Float32Array(1); hgt = new Float32Array(1); hn = 0;
  look = new Map<number, Look>(); shots: Shot[] = []; parts: Part[] = []; pings: { x: number; y: number; t: number; c: string }[] = [];
  private uni = { uFog: { value: null as THREE.Texture | null }, uN: { value: 1 }, uFogOn: { value: 1 } };
  private mat: THREE.MeshLambertMaterial; private bI: Record<string, Inst> = {}; private rI: Record<string, Inst> = {};
  private uI: Record<string, { m: UnitModel; body: Inst; leg: Inst | null; arm: Inst }> = {};
  private ring!: Inst; private shotI!: Inst; private partI!: Inst; private water: THREE.Mesh | null = null; private wUni: Record<string, THREE.IUniform> = {}; private resCount = -1;
  ghost: THREE.Mesh[] = []; private ghostMat = [new THREE.MeshLambertMaterial({ color: 0xbfe8a0, transparent: true, opacity: 0.65 }), new THREE.MeshLambertMaterial({ color: 0xe0503a, transparent: true, opacity: 0.6 })];
  private geoB: Record<string, THREE.BufferGeometry> = {}; private modU: Record<string, UnitModel> = {};

  constructor(public canvas: HTMLCanvasElement, public overlay: HTMLCanvasElement) {
    this.gl = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' }); this.gl.shadowMap.enabled = true; this.gl.shadowMap.type = THREE.PCFShadowMap; this.gl.setClearColor(MISTKLEUR);
    this.ov = overlay.getContext('2d')!; this.scene.add(new THREE.HemisphereLight(0xcfe3ee, 0x6a6142, 1.5), this.sun, this.sun.target, this.world);
    this.sun.castShadow = true; this.sun.shadow.mapSize.set(2048, 2048); this.sun.shadow.bias = -0.0006; this.sun.shadow.normalBias = 0.03;
    this.mat = this.patch(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }));
    for (const k in buildingModels) this.geoB[k] = buildingModels[k](); for (const k in unitModels) this.modU[k] = unitModels[k]();
    this.resize(); addEventListener('resize', () => this.resize());
  }
  /** Voegt teamkleur en oorlogsmist toe aan een standaardmateriaal. */
  private patch<T extends THREE.Material>(m: T, team = true): T {
    m.onBeforeCompile = s => {
      Object.assign(s.uniforms, this.uni);
      s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nvarying vec2 vWp;${team ? '\nattribute float aTeam;' : ''}`)
        .replace('#include <project_vertex>', `#include <project_vertex>\nvec4 wpF = vec4(transformed,1.0);\n#ifdef USE_INSTANCING\nwpF = instanceMatrix * wpF;\n#endif\nvWp = (modelMatrix * wpF).xz;`);
      if (team) s.vertexShader = s.vertexShader.replace('#include <color_vertex>', `vColor = vec4(1.0);\n#ifdef USE_INSTANCING_COLOR\nvColor.rgb = mix(color.rgb, instanceColor.rgb, aTeam);\n#else\nvColor.rgb = color.rgb;\n#endif`);
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vWp; uniform sampler2D uFog; uniform float uN; uniform float uFogOn;')
        .replace('#include <dithering_fragment>', `#include <dithering_fragment>\nfloat fg = mix(1.0, texture2D(uFog, vWp / uN).r, uFogOn);\ngl_FragColor.rgb = mix(vec3(0.078,0.125,0.122), gl_FragColor.rgb * mix(0.55, 1.0, smoothstep(0.5, 1.0, fg)), smoothstep(0.02, 0.48, fg));`);
    };
    return m;
  }
  resize() {
    this.W = innerWidth; this.H = innerHeight; const d = Math.min(devicePixelRatio, 2); this.gl.setPixelRatio(d); this.gl.setSize(this.W, this.H);
    this.overlay.width = this.W * d; this.overlay.height = this.H * d; this.overlay.style.width = this.W + 'px'; this.overlay.style.height = this.H + 'px'; this.ov.setTransform(d, 0, 0, d, 0, 0);
  }

  // ---- wereld opbouwen
  setGame(sim: Sim, me: number) {
    this.sim = sim; this.me = me; const n = sim.n; this.look.clear(); this.shots = []; this.parts = []; this.seen.clear(); this.resCount = -1; this.pings = [];
    this.world.traverse(o => { const m = o as THREE.Mesh; if (m.isMesh && !(m as THREE.InstancedMesh).isInstancedMesh) { m.geometry.dispose(); } if ((m as THREE.InstancedMesh).isInstancedMesh) (m as THREE.InstancedMesh).dispose(); }); this.world.clear(); this.ghost = [];
    this.vis = new Uint8Array(n * n); this.fogNow = new Float32Array(n * n);
    this.fogTex?.dispose(); this.fogTex = new THREE.DataTexture(new Uint8Array(n * n), n, n, THREE.RedFormat, THREE.UnsignedByteType); this.fogTex.magFilter = this.fogTex.minFilter = THREE.LinearFilter; this.fogTex.unpackAlignment = 1;
    this.uni.uFog.value = this.fogTex; this.uni.uN.value = n; this.uni.uFogOn.value = me < 0 ? 0 : 1; this.terrain(sim);
    this.bI = {}; this.rI = {}; this.uI = {};
    for (const k in this.geoB) this.bI[k] = new Inst(this.world, this.geoB[k], this.mat, k === 'palissade' ? 128 : 24);
    for (const k in resModels) this.rI[k] = new Inst(this.world, resModels[k](), this.mat, k.startsWith('boom') ? 400 : 60);
    for (const k in this.modU) { const m = this.modU[k]; this.uI[k] = { m, body: new Inst(this.world, m.body, this.mat), leg: m.leg ? new Inst(this.world, m.leg, this.mat, 128, false) : null, arm: new Inst(this.world, m.arm, this.mat) }; }
    const rg = new THREE.RingGeometry(0.88, 1, 28); rg.rotateX(-Math.PI / 2); this.ring = new Inst(this.world, rg, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.9, depthWrite: false }), 128, false);
    this.shotI = new Inst(this.world, new THREE.BoxGeometry(0.035, 0.035, 0.34), new THREE.MeshBasicMaterial(), 64, false); this.partI = new Inst(this.world, new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial(), 256, false);
    this.fog(true); const t = sim.blds.find(b => b.o === me && b.k === 'terp'); if (t) { this.tx = t.x + 1.5; this.ty = t.y + 1.5; } else this.tx = this.ty = n / 2;
    this.onTick();
  }
  private terrain(sim: Sim) {
    const n = sim.n, t = sim.map.t, S = 2, w = n * S + 1, seed = sim.map.seed; this.hn = w; this.hgt = new Float32Array(w * w);
    const H = [0.14, 0.05, -0.85, -0.14, 0.18]; const at = (x: number, y: number) => t[Math.max(0, Math.min(n - 1, y)) * n + Math.max(0, Math.min(n - 1, x))];
    const pos = new Float32Array(w * w * 3), col = new Float32Array(w * w * 3), pal = [0x7f9a4c, 0xd2bb85, 0x6f7a63, 0xb79f74, 0x93885a].map(c => new THREE.Color(c)), a = new THREE.Color(), heath = new THREE.Color(0x8d6a86), dry = new THREE.Color(0xa9a558);
    for (let j = 0; j < w; j++) for (let i = 0; i < w; i++) {
      const x = i / S, y = j / S; let h = 0; a.setRGB(0, 0, 0); let c = 0;
      for (const dx of [-0.45, 0.45]) for (const dy of [-0.45, 0.45]) { const k = at(Math.floor(x + dx), Math.floor(y + dy)); h += H[k]; const q = pal[k]; a.r += q.r; a.g += q.g; a.b += q.b; c++; }
      h /= c; a.multiplyScalar(1 / c); const k = at(Math.floor(x), Math.floor(y));
      if (k !== DIEP && k !== PLAAT) h += (noise(x / 3, y / 3, seed + 60) - 0.5) * 0.07;
      if (k === 0 || k === HEIDE) { a.lerp(dry, noise(x / 5, y / 5, seed + 61) * 0.5); if (k === HEIDE) a.lerp(heath, 0.25 + 0.5 * hash2(i, j, seed)); }
      if (k === ZAND || k === PLAAT) h += Math.sin((x + y) * 5) * 0.008; const v = 0.9 + 0.2 * hash2(i, j, seed + 62); a.multiplyScalar(v);
      const o = j * w + i; this.hgt[o] = h; pos.set([x, h, y], o * 3); col.set([a.r, a.g, a.b], o * 3);
    }
    const idx = new Uint32Array((w - 1) * (w - 1) * 6); let q = 0; for (let j = 0; j < w - 1; j++) for (let i = 0; i < w - 1; i++) { const o = j * w + i; if ((i + j) & 1) idx.set([o, o + w, o + 1, o + 1, o + w, o + w + 1], q); else idx.set([o, o + w, o + w + 1, o, o + w + 1, o + 1], q); q += 6; }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setIndex(new THREE.BufferAttribute(idx, 1)); g.computeVertexNormals();
    const m = new THREE.Mesh(g, this.patch(new THREE.MeshLambertMaterial({ vertexColors: true }), false)); m.receiveShadow = true; this.world.add(m);
    const ht = new Uint8Array(w * w); for (let i = 0; i < ht.length; i++) ht[i] = Math.max(0, Math.min(255, (this.hgt[i] + 1) * 180)); const hT = new THREE.DataTexture(ht, w, w, THREE.RedFormat); hT.magFilter = hT.minFilter = THREE.LinearFilter; hT.unpackAlignment = 1; hT.needsUpdate = true;
    this.wUni = { ...this.uni, uH: { value: hT }, uL: { value: 0 }, uT: { value: 0 } };
    const wg = new THREE.PlaneGeometry(n, n); wg.rotateX(-Math.PI / 2); wg.translate(n / 2, 0, n / 2);
    this.water = new THREE.Mesh(wg, new THREE.ShaderMaterial({
      uniforms: this.wUni, transparent: true, depthWrite: false,
      vertexShader: 'varying vec2 p; void main(){ p = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: `varying vec2 p; uniform sampler2D uFog,uH; uniform float uN,uFogOn,uL,uT;
        float h2(vec2 q){ return fract(sin(dot(q,vec2(127.1,311.7)))*43758.5453); }
        float ns(vec2 q){ vec2 i=floor(q),f=fract(q); f=f*f*(3.-2.*f); return mix(mix(h2(i),h2(i+vec2(1,0)),f.x),mix(h2(i+vec2(0,1)),h2(i+vec2(1,1)),f.x),f.y); }
        void main(){ float d = uL - (texture2D(uH,p/uN).r*255./180.-1.);
          float w = ns(p*1.7+vec2(uT*.35,uT*.2))+ns(p*3.6-vec2(uT*.3,-uT*.4))*.5;
          vec3 c = mix(vec3(.36,.56,.55),vec3(.10,.27,.36),smoothstep(0.,.65,d)); c += smoothstep(1.02,1.18,w)*.16;
          float foam = smoothstep(.10,.0,d+(w-.75)*.07)*smoothstep(-.02,.01,d); c = mix(c,vec3(.93,.95,.9),foam*.65);
          float a = smoothstep(-.005,.03,d)*mix(.55,.93,smoothstep(0.,.5,d));
          float fg = mix(1.,texture2D(uFog,p/uN).r,uFogOn); c = mix(vec3(.078,.125,.122),c*mix(.55,1.,smoothstep(.5,1.,fg)),smoothstep(.02,.48,fg)); gl_FragColor = vec4(c,a);
        }`,
    })); this.water.renderOrder = 1; this.world.add(this.water);
  }
  hAt(x: number, y: number) { const w = this.hn, i = Math.max(0, Math.min(w - 2, Math.floor(x * 2))), j = Math.max(0, Math.min(w - 2, Math.floor(y * 2))), u = Math.min(1, Math.max(0, x * 2 - i)), v = Math.min(1, Math.max(0, y * 2 - j)), h = this.hgt, o = j * w + i; return (h[o] * (1 - u) + h[o + 1] * u) * (1 - v) + (h[o + w] * (1 - u) + h[o + w + 1] * u) * v; }

  // ---- zicht
  fog(now = false) {
    const S = this.sim!, n = S.n, v = this.vis; if (this.me < 0) { v.fill(2); return; } for (let i = 0; i < v.length; i++) if (v[i] === 2) v[i] = 1;
    const team = S.s.players[this.me].team, over = S.s.winner >= 0 || S.s.players[this.me].dead;
    if (over) v.fill(2);
    else for (const l of [S.units, S.blds]) for (const e of l) {
      if (S.s.players[e.o].team !== team) continue; const b = isBuild(e.k), s = b ? sizeOf(e.k) / 2 : 0, r = b ? (S.built(e) ? BUILDS[e.k].sight : 2) + s : UNITS[e.k].sight, cx = e.x + s, cy = e.y + s;
      for (let y = Math.max(0, Math.floor(cy - r)); y <= Math.min(n - 1, cy + r); y++) for (let x = Math.max(0, Math.floor(cx - r)); x <= Math.min(n - 1, cx + r); x++) { const dx = x + 0.5 - cx, dy = y + 0.5 - cy; if (dx * dx + dy * dy <= r * r) v[y * n + x] = 2; }
    }
    for (const b of S.blds) if (this.tileVis(b.x, b.y, sizeOf(b.k)) === 2) this.seen.add(b.id);
    if (now) for (let i = 0; i < v.length; i++) this.fogNow[i] = v[i] * 0.5;
  }
  tileVis(x: number, y: number, s = 1) { let m = 0; const n = this.sim!.n; for (let b = 0; b < s; b++) for (let a = 0; a < s; a++) m = Math.max(m, this.vis[(Math.floor(y) + b) * n + Math.floor(x) + a] ?? 0); return m; }
  shown(e: Ent) { if (this.me < 0) return true; if (isUnit(e.k)) return this.tileVis(e.x, e.y) === 2; if (e.amt !== undefined) return this.tileVis(e.x, e.y) > 0; return this.seen.has(e.id); }

  onTick() {
    const S = this.sim!;
    for (const u of S.units) { const l = this.look.get(u.id); if (!l) this.look.set(u.id, { px: u.x, py: u.y, x: u.x, y: u.y, rot: (u.id * 2.4) % 6.28, moved: 0, hitT: -9 }); else { l.px = l.x; l.py = l.y; l.x = u.x; l.y = u.y; const dx = l.x - l.px, dy = l.y - l.py, m = Math.sqrt(dx * dx + dy * dy); l.moved = m; if (m > 0.035) l.face = Math.atan2(dx, dy); } }
    if (S.s.tick % 50 === 0) for (const id of this.look.keys()) if (!S.byId.has(id)) this.look.delete(id);
    if (S.s.tick % 3 === 0) this.fog();
    for (const e of S.ev) this.event(e);
  }
  private event(e: Ev) {
    const S = this.sim!; if (e.x === undefined || this.tileVis(e.x, e.y!) !== 2) return; const h = this.hAt(e.x, e.y!);
    if (e.t === 'schot' || e.t === 'slag') {
      const l = this.look.get(e.a!); if (l) { l.hitT = this.time; l.face = Math.atan2(e.x - e.x2!, e.y! - e.y2!); }
      if (e.t === 'schot') { const big = e.i === 'steenwerper', Z = e.i === 'toren' ? 1.7 : e.i === 'terp' ? 1.4 : 0.5, D = Math.hypot(e.x - e.x2!, e.y! - e.y2!); this.shots.push({ x: e.x2!, y: this.hAt(e.x2!, e.y2!) + Z, z: e.y2!, X: e.x, Y: h + 0.4, Z: e.y!, t: 0, d: big ? 0.8 : 0.12 + D * 0.05, big }); }
      else { const b = S.byId.get(e.b!); this.burst(e.x, h + 0.4, e.y!, b && isBuild(b.k) ? 0x8a6a48 : 0xb8b0a0, 3, 0.05); }
    } else if (e.t === 'hak') this.burst(e.x, h + 0.4, e.y!, 0xc9a06a, 3, 0.05); else if (e.t === 'graaf') this.burst(e.x, h + 0.2, e.y!, 0xb0785a, 2, 0.05); else if (e.t === 'klop') this.burst(e.x, h + 0.3, e.y!, 0xd6c49a, 2, 0.05);
    else if (e.t === 'dood') { const b = isBuild(e.i!); this.burst(e.x, h + 0.3, e.y!, b ? 0x9b8b74 : 0x6f665c, b ? 45 : 7, b ? 0.16 : 0.07, b ? 1.3 : 0.2); if (b) this.shake = Math.max(this.shake, 0.12); }
    else if (e.t === 'klaar') this.burst(e.x + 0.5, h + 0.5, e.y! + 0.5, 0xf0dfae, 14, 0.07, 0.8);
  }
  burst(x: number, y: number, z: number, c: number, n: number, s: number, spread = 0.1) { if (this.parts.length > 700) return; for (let i = 0; i < n; i++) this.parts.push({ x: x + (Math.random() - 0.5) * spread * 2, y, z: z + (Math.random() - 0.5) * spread * 2, vx: (Math.random() - 0.5) * 1.6, vy: 0.8 + Math.random() * 1.6, vz: (Math.random() - 0.5) * 1.6, t: 0, life: 0.45 + Math.random() * 0.5, s: s * (0.6 + Math.random() * 0.8), c: new THREE.Color(c).multiplyScalar(0.8 + Math.random() * 0.4), g: 5 }); }

  // ---- camera
  private aim() {
    const S = this.sim!; const n = S.n; this.tx = Math.max(2, Math.min(n - 2, this.tx)); this.ty = Math.max(2, Math.min(n - 2, this.ty)); const a = this.W / this.H, z = this.zoom; this.cam.left = -z * a; this.cam.right = z * a; this.cam.top = z; this.cam.bottom = -z;
    const sx = (Math.random() - 0.5) * this.shake, D = 90; this.cam.position.set(this.tx + D * 0.5 + sx, D * 0.62, this.ty + D * 0.5 + sx); this.cam.lookAt(this.tx + sx, 0, this.ty + sx); this.cam.updateProjectionMatrix(); this.cam.updateMatrixWorld();
    const r = z * Math.max(a, 1.5) + 4, sc = this.sun.shadow.camera; sc.left = -r; sc.right = r; sc.top = r; sc.bottom = -r; sc.near = 1; sc.far = 160; sc.updateProjectionMatrix(); this.sun.position.set(this.tx - 26, 62, this.ty + 34); this.sun.target.position.set(this.tx, 0, this.ty);
  }
  pan(dx: number, dy: number) { const k = Math.SQRT1_2; this.tx += (dx + dy) * k; this.ty += (-dx + dy) * k; }
  screen(x: number, h: number, y: number): [number, number] { const v = new THREE.Vector3(x, h, y).project(this.cam); return [(v.x + 1) * this.W / 2, (1 - v.y) * this.H / 2]; }
  ground(mx: number, my: number, h = 0.1): [number, number] { const v = new THREE.Vector3((mx / this.W) * 2 - 1, 1 - (my / this.H) * 2, -1).unproject(this.cam), d = new THREE.Vector3(); this.cam.getWorldDirection(d); const t = (h - v.y) / d.y; return [v.x + d.x * t, v.z + d.z * t]; }
  pick(mx: number, my: number): Ent | null {
    const S = this.sim!; let b: Ent | null = null, bd = Math.max(15, 210 / this.zoom);
    for (const u of S.units) { if (!this.shown(u)) continue; const [x, y] = this.screen(u.x, this.hAt(u.x, u.y) + 0.35, u.y), d = Math.hypot(x - mx, y - my); if (d < bd) { bd = d; b = u; } } if (b) return b;
    for (let h = 1.6; h >= 0; h -= 0.1) {
      const [x, y] = this.ground(mx, my, h); const X = Math.floor(x), Y = Math.floor(y); if (X < 0 || Y < 0 || X >= S.n || Y >= S.n) continue;
      const e = S.byId.get(S.block[Y * S.n + X]); if (e && this.shown(e) && h <= (e.amt !== undefined ? (e.k === 'boom' ? 1.2 : 0.5) : sizeOf(e.k) > 1 || e.k === 'toren' ? 1.6 : 0.9)) return e;
    }
    const [x, y] = this.ground(mx, my); for (const f of S.blds) if (f.k === 'akker' && this.shown(f) && x >= f.x && y >= f.y && x < f.x + 2 && y < f.y + 2) return f; return null;
  }
  inBox(x0: number, y0: number, x1: number, y1: number) { return this.sim!.units.filter(u => { if (u.o !== this.me) return false; const [x, y] = this.screen(u.x, this.hAt(u.x, u.y) + 0.3, u.y); return x >= x0 && x <= x1 && y >= y0 && y <= y1; }); }
  setGhost(k: string | null, tiles: [number, number, boolean][]) {
    for (const g of this.ghost) this.world.remove(g); this.ghost = []; if (!k) return;
    const s = sizeOf(k); for (const [x, y, ok] of tiles) { const m = new THREE.Mesh(this.geoB[k], this.ghostMat[ok ? 0 : 1]); m.position.set(x + s / 2, Math.max(-0.1, this.hAt(x + s / 2, y + s / 2)) + 0.02, y + s / 2); m.renderOrder = 3; this.ghost.push(m); this.world.add(m); }
  }
  ping(x: number, y: number, c: string) { this.pings.push({ x, y, t: this.time, c }); }

  // ---- tekenen
  frame(alpha: number, dt: number, sel: Set<number>) {
    const S = this.sim; if (!S) return; this.time += dt; this.shake *= Math.pow(0.02, dt); this.aim();
    const T = this.time, v = this.vis, d = this.fogTex.image.data as Uint8Array, k = Math.min(1, dt * 5); for (let i = 0; i < v.length; i++) { this.fogNow[i] += (v[i] * 0.5 - this.fogNow[i]) * k; d[i] = this.fogNow[i] * 255; } this.fogTex.needsUpdate = true;
    this.level = tideLevel(S.s.tick + alpha); const wl = -0.27 + this.level * 0.28 + Math.sin(T * 0.8) * 0.008; this.water!.position.y = wl; this.wUni.uL.value = wl; this.wUni.uT.value = T;
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e3 = new THREE.Euler(0, 0, 0, 'YXZ'), p = new THREE.Vector3(), s3 = new THREE.Vector3(1, 1, 1), m2 = new THREE.Matrix4(), col = KLEUREN.map(c => new THREE.Color(c)), white = new THREE.Color(1, 1, 1);
    const O = this.ov; O.clearRect(0, 0, this.W, this.H); const px = this.H / (2 * this.zoom);
    const bar = (x: number, h: number, y: number, w: number, f: number, c: string) => { const [a, b] = this.screen(x, h, y); if (a < -50 || b < -50 || a > this.W + 50 || b > this.H + 50) return; w = Math.max(16, w * px); O.fillStyle = 'rgba(12,18,18,.8)'; O.fillRect(a - w / 2 - 1, b - 1, w + 2, 6); O.fillStyle = c; O.fillRect(a - w / 2, b, w * Math.max(0, Math.min(1, f)), 4); };
    const hpc = (f: number) => (f > 0.6 ? '#8fc655' : f > 0.3 ? '#e8b532' : '#dd4b34');

    if (S.ress.length !== this.resCount) { this.resCount = S.ress.length; for (const i in this.rI) this.rI[i].begin(); for (const r of S.ress) { const h = hash2(r.x, r.y, 3), s = 0.85 + h * 0.4; e3.set(0, h * 6.28, 0); m.compose(p.set(r.x + 0.5 + (h - 0.5) * 0.3, this.hAt(r.x + 0.5, r.y + 0.5) - 0.02, r.y + 0.5 + (hash2(r.y, r.x, 4) - 0.5) * 0.3), q.setFromEuler(e3), s3.set(s, s, s)); this.rI[r.k === 'boom' ? 'boom' + Math.floor(h * 2.99) : r.k].add(m, white); } for (const i in this.rI) this.rI[i].end(); }
    this.ring.begin(); const ringAt = (x: number, y: number, r: number, c: THREE.Color) => { m.compose(p.set(x, Math.max(this.hAt(x, y), wl) + 0.05, y), q.identity(), s3.set(r, 1, r)); this.ring.add(m, c); };
    const own = (o: number) => (o === this.me ? white : col[S.s.players[o].kleur]);

    for (const i in this.bI) this.bI[i].begin();
    for (const b of S.blds) {
      if (!this.shown(b)) continue; const def = BUILDS[b.k], s = def.size / 2, f = Math.min(1, b.prog! / def.time), cx = b.x + s, cy = b.y + s, h = def.water ? -0.1 : this.hAt(cx, cy) + (def.walk ? 0.05 : 0); let ry = 0;
      if (b.k === 'palissade' || b.k === 'poort') { const w = (dx: number, dy: number) => { const e = S.byId.get(S.block[(b.y + dy) * S.n + b.x + dx]); return e && (e.k === 'palissade' || e.k === 'poort') ? 1 : 0; }; if (w(0, 1) + w(0, -1) > w(1, 0) + w(-1, 0)) ry = Math.PI / 2; }
      e3.set(0, ry, 0); const g = f < 1 && !def.walk ? 0.12 + f * 0.88 : 1; m.compose(p.set(cx, h, cy), q.setFromEuler(e3), s3.set(1, g, 1)); this.bI[b.k].add(m, col[S.s.players[b.o].kleur]);
      const mh = maxHp(S.s.players[b.o], b.k), fr = b.hp / mh; if (sel.has(b.id)) ringAt(cx, cy, s * 1.32, own(b.o));
      if (f < 1) bar(cx, h + 1.2, cy, def.size * 0.7, f, '#e9d9a8'); else if (sel.has(b.id) || fr < 0.98) bar(cx, h + (def.size > 1 ? 2.1 : 1.6), cy, def.size * 0.7, fr, hpc(fr));
      if (f >= 1 && fr < 0.6 && this.tileVis(b.x, b.y, def.size) === 2 && Math.random() < dt * (fr < 0.3 ? 16 : 7)) this.parts.push({ x: cx + (Math.random() - 0.5) * s, y: h + 0.8, z: cy + (Math.random() - 0.5) * s, vx: 0.15, vy: 0.9, vz: 0, t: 0, life: 1.3, s: 0.13, c: new THREE.Color(Math.random() < 0.45 ? 0xff8a2a : 0x4a4642), g: 0 });
      if (b.k === 'baken' && f >= 1 && Math.random() < dt * 25) this.parts.push({ x: cx, y: h + 3.8, z: cy, vx: (Math.random() - 0.5) * 0.4, vy: 1.3, vz: (Math.random() - 0.5) * 0.4, t: 0, life: 0.9, s: 0.14, c: new THREE.Color(Math.random() < 0.6 ? 0xffb03a : 0xff6a20), g: 0 });
      if (sel.has(b.id) && b.o === this.me && b.rx !== undefined) { const [ax, ay] = this.screen(cx, h, cy), [X, Y] = this.screen(b.rx, 0.1, b.ry!); O.strokeStyle = 'rgba(255,248,225,.7)'; O.setLineDash([6, 5]); O.lineWidth = 1.5; O.beginPath(); O.moveTo(ax, ay); O.lineTo(X, Y); O.stroke(); O.setLineDash([]); O.fillStyle = '#e9d9a8'; O.beginPath(); O.arc(X, Y, 4, 0, 7); O.fill(); }
    }
    for (const i in this.bI) this.bI[i].end();

    for (const i in this.uI) { const U = this.uI[i]; U.body.begin(); U.leg?.begin(); U.arm.begin(); }
    for (const u of S.units) {
      if (!this.shown(u)) continue; const l = this.look.get(u.id); if (!l) continue; const U = this.uI[u.k], M = U.m, x = l.px + (l.x - l.px) * alpha, y = l.py + (l.y - l.py) * alpha;
      if (l.face !== undefined) { let r = l.face - l.rot; while (r > Math.PI) r -= 2 * Math.PI; while (r < -Math.PI) r += 2 * Math.PI; l.rot += r * Math.min(1, dt * 12); }
      const work = u.st !== undefined && u.st < 0 && S.s.tick + u.st < 4, mv = l.moved > 0.025 && !work, ph = T * (M.ride === 1 ? 13 : 11) + u.id, big = M.ride > 1; if (work && u.ord?.id) { const t = S.byId.get(u.ord.id); if (t && t.k !== 'akker') l.face = Math.atan2(t.x + sizeOf(t.k) / 2 - x, t.y + sizeOf(t.k) / 2 - y); }
      const h = Math.max(this.hAt(x, y), -0.16) + (mv && !big ? Math.abs(Math.sin(ph)) * (M.ride ? 0.05 : 0.03) : 0), c = col[S.s.players[u.o].kleur];
      e3.set(mv && !big ? 0.08 : 0, l.rot, 0); m.compose(p.set(x, h, y), q.setFromEuler(e3), s3.set(1.12, 1.12, 1.12)); U.body.add(m, c);
      if (U.leg) { const legs: [number, number, number][] = M.ride ? [[-1, 0.24, 0], [1, 0.24, 2.2], [-1, -0.24, 3.4], [1, -0.24, 5.2]] : [[-1, 0, 0], [1, 0, Math.PI]]; for (const [sx, z, o] of legs) { e3.set(mv ? Math.sin(ph + o) * 0.75 : 0, 0, 0); m2.compose(p.set(sx * M.legX, M.legY, z), q.setFromEuler(e3), s3.set(1, 1, 1)); U.leg.add(m2.premultiply(m), c); } }
      const ht = T - l.hitT; let ar = 0, az = 0; if (M.ride === 2) az = ht < 0.7 ? Math.sin((ht / 0.7) * Math.PI * 2) * -0.3 : 0; else if (M.ride === 3) ar = ht < 1.2 ? 1.5 * Math.max(0, 1 - ht / 1.2) : 0; else if (ht < 0.35) ar = -1.5 * Math.sin((ht / 0.35) * Math.PI); else if (work) ar = -0.7 - Math.sin(T * 9 + u.id) * 0.7; else if (mv) ar = Math.sin(ph + Math.PI) * 0.35;
      e3.set(ar, 0, 0); m2.compose(p.set(M.armPos[0], M.armPos[1], M.armPos[2] + az), q.setFromEuler(e3), s3.set(1, 1, 1)); U.arm.add(m2.premultiply(m), c);
      const fr = u.hp / maxHp(S.s.players[u.o], u.k), on = sel.has(u.id); if (on) ringAt(x, y, big ? 0.62 : M.ride ? 0.48 : 0.34, own(u.o)); if (on || fr < 0.98) bar(x, h + (M.ride === 1 ? 1.5 : big ? 1.3 : 1.05), y, 0.55, fr, hpc(fr));
      if (u.k === 'dorpeling' && u.carry! > 3 && this.zoom < 14) { const [a, b] = this.screen(x, h + 0.92, y); O.fillStyle = { f: '#b7435c', w: '#8a5f3a', c: '#c4623f', s: '#f4f1ea' }[u.ct!]; O.fillRect(a - 3, b + 6, 6, 5); }
    }
    for (const i in this.uI) { const U = this.uI[i]; U.body.end(); U.leg?.end(); U.arm.end(); }
    for (const id of sel) { const e = S.byId.get(id); if (e && e.amt !== undefined) ringAt(e.x + 0.5, e.y + 0.5, 0.6, white); } this.ring.end();

    this.shotI.begin(); this.shots = this.shots.filter(s => (s.t += dt) < s.d); for (const s of this.shots) { const f = s.t / s.d, arc = s.big ? 3 : 0.7, D = Math.hypot(s.X - s.x, s.Z - s.z) || 1, y = s.y + (s.Y - s.y) * f + Math.sin(f * Math.PI) * arc, slope = (Math.cos(f * Math.PI) * Math.PI * arc + s.Y - s.y) / D; e3.set(-Math.atan(slope), Math.atan2(s.X - s.x, s.Z - s.z), 0); const k = s.big ? 5 : 1; m.compose(p.set(s.x + (s.X - s.x) * f, y, s.z + (s.Z - s.z) * f), q.setFromEuler(e3), s3.set(k, k, s.big ? 0.55 : 1)); this.shotI.add(m, s.big ? new THREE.Color(0x8b8880) : new THREE.Color(0x4b3626)); } this.shotI.end();
    this.partI.begin(); this.parts = this.parts.filter(a => (a.t += dt) < a.life); for (const a of this.parts) { a.vy -= a.g * dt; a.x += a.vx * dt; a.y += a.vy * dt; a.z += a.vz * dt; const s = a.s * (a.g ? 1 - a.t / a.life : 0.6 + a.t); e3.set(a.t * 5, a.t * 4, 0); m.compose(p.set(a.x, a.y, a.z), q.setFromEuler(e3), s3.set(s, s, s)); this.partI.add(m, a.c); } this.partI.end();
    this.pings = this.pings.filter(a => T - a.t < 0.7); for (const a of this.pings) { const f = (T - a.t) / 0.7, [x, y] = this.screen(a.x, 0.1, a.y); O.strokeStyle = a.c; O.globalAlpha = 1 - f; O.lineWidth = 3; O.beginPath(); O.ellipse(x, y, (1 - f) * 26 + 4, ((1 - f) * 26 + 4) * 0.62, 0, 0, 7); O.stroke(); O.globalAlpha = 1; }
    this.gl.render(this.scene, this.cam);
  }

  /** Rendert van elk gebouw en elke eenheid eenmalig een plaatje voor de knoppen. */
  icons(): Record<string, string> {
    const c = document.createElement('canvas'), gl = new THREE.WebGLRenderer({ canvas: c, alpha: true, antialias: true, preserveDrawingBuffer: true }); gl.setSize(112, 112, false); const out: Record<string, string> = {};
    const sc = new THREE.Scene(), L = new THREE.DirectionalLight(0xfff2d8, 2.8); L.position.set(-1, 3, 2.4); sc.add(L, new THREE.HemisphereLight(0xdcebf0, 0x7a6f50, 1.8)); const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 60);
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }); mat.onBeforeCompile = s => { s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float aTeam;').replace('#include <color_vertex>', 'vColor = vec4(mix(color.rgb, vec3(0.03,0.16,0.62), aTeam), 1.0);'); };
    const shoot = (k: string, g: THREE.Group) => { sc.add(g); const b = new THREE.Box3().setFromObject(g), s = b.getBoundingSphere(new THREE.Sphere()), r = s.radius * 0.9; cam.left = -r; cam.right = r; cam.top = r; cam.bottom = -r; cam.position.copy(s.center).add(new THREE.Vector3(12, 11, 14)); cam.lookAt(s.center); cam.updateProjectionMatrix(); gl.render(sc, cam); out[k] = c.toDataURL(); sc.remove(g); };
    for (const k in this.geoB) { const g = new THREE.Group(); g.add(new THREE.Mesh(this.geoB[k], mat)); shoot(k, g); } for (const k of ['boom0', 'braam', 'klei', 'zout']) { const g = new THREE.Group(); g.add(new THREE.Mesh(resModels[k](), mat)); shoot(k === 'boom0' ? 'boom' : k, g); }
    for (const k in this.modU) { const M = this.modU[k], g = new THREE.Group(); g.add(new THREE.Mesh(M.body, mat)); const a = new THREE.Mesh(M.arm, mat); a.position.set(...M.armPos); g.add(a); if (M.leg) for (const z of M.ride ? [0.24, -0.24] : [0]) for (const x of [-1, 1]) { const l = new THREE.Mesh(M.leg, mat); l.position.set(x * M.legX, M.legY, z); g.add(l); } g.rotation.y = 0.25; shoot(k, g); }
    gl.dispose(); gl.forceContextLoss(); return out;
  }
}
