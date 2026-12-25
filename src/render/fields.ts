import * as THREE from 'three';
import type { Field } from '../game/sim';
import { ESSENCES, type Essence } from '../game/spells';
import { glow, type Particles } from './fx';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const rand = (a: number, b: number) => a + Math.random() * (b - a);

const CURTAIN = `varying vec2 u; uniform float time,show,mode; uniform vec3 c1,c2;
  float h(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
  float n(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y); }
  float fbm(vec2 p){ return n(p)*.55+n(p*2.1+3.)*.3+n(p*4.3+9.)*.15; }
  void main(){ float a; vec3 c; float edge=smoothstep(0.,.05,u.x)*smoothstep(1.,.95,u.x);
    if(mode<.5){ float f=fbm(vec2(u.x*18.,u.y*2.2-time*2.4)); float t=f*1.35+.12-u.y; a=smoothstep(0.,.28,t); c=mix(c1,c2,smoothstep(.2,1.,t))*.62; }
    else if(mode<1.5){ float s=fbm(vec2(u.x*34.,u.y*1.6+time*2.6)); a=.22+s*.42; a*=smoothstep(1.,.93,u.y); c=mix(c1,c2,pow(s,2.)*1.5+smoothstep(.12,0.,u.y)*.6); }
    else if(mode>2.5){ float g=0.; for(int i=0;i<3;i++){ float k=float(i); float y=.22+k*.27+(fbm(vec2(u.x*9.+k*7.,floor(time*14.)*.37+k))-.5)*.34; g+=.012/(abs(u.y-y)+.012); } a=clamp(g*.75+.06,0.,1.)*smoothstep(1.,.9,u.y); c=mix(c1,c2,clamp(g*.6,0.,1.)); }
    else { float f=fbm(vec2(u.x*7.+time*.12,u.y*1.7-time*.22)); a=smoothstep(.22,.75,f)*(1.-u.y)*.85; c=mix(c1,c2,f); }
    gl_FragColor=vec4(c,a*edge*show); }`;

type Sheet = [height: number, z: number, c1: string, c2: string, mode: 0 | 1 | 2 | 3];
/** Walls foes can walk through. Modes: 0 flames, 1 falling water, 2 drifting cloud, 3 lightning. */
const SHEETS: Partial<Record<Essence, Sheet[]>> = {
  Fire: [[2.9, 0, '#ff3405', '#ffb04a', 0], [1.7, 0.5, '#ff4a0a', '#ffc870', 0]],
  Water: [[2.7, 0, '#1b6fc4', '#d4ecfb', 1]],
  Air: [[4, -0.6, '#4f8f82', '#d8fff2', 2], [3, 0.6, '#4f8f82', '#d8fff2', 2]],
  Thunder: [[2.6, 0, '#ffb300', '#fff6c0', 3]],
  Steam: [0, 1, 2, 3].map((i): Sheet => [4.6 - i * 0.4, (i - 1.5) * 1.1, '#8fa6b0', '#f0f8fa', 2]),
  Blaze: [[4.2, -0.5, '#ff4a00', '#ffd05a', 0], [3, 0.5, '#ff6a00', '#ffe08a', 0]],
  Plasma: [[2.6, 0, '#c01a9a', '#ffa0f0', 0], [2.6, 0.4, '#ff3fc0', '#ffd8f6', 3]],
  Frostfire: [[2.8, 0, '#0a9a8a', '#b0fff0', 0], [1.7, 0.5, '#1a7ac0', '#d0ffff', 0]],
  Mist: [0, 1, 2].map((i): Sheet => [3.6 - i * 0.5, (i - 1) * 1.6, '#5f8a9c', '#cfe8f2', 2]),
  Surge: [[2.7, 0, '#1467b8', '#c8ecff', 1], [2.6, 0.3, '#5fc8ff', '#f0fbff', 3]],
  Hail: [[3.4, -0.5, '#7fb6d2', '#ffffff', 1], [2.4, 0.6, '#9ccbe0', '#ffffff', 1]],
  Sand: [0, 1, 2].map((i): Sheet => [3.8 - i * 0.5, (i - 1) * 1.3, '#a8824a', '#f0d8a0', 2]),
  Storm: [[4.2, -0.6, '#4a4a78', '#b8b4e8', 2], [3.4, 0.4, '#a8a0ff', '#ffffff', 3]],
  Blizzard: [0, 1, 2].map((i): Sheet => [4.4 - i * 0.5, (i - 1) * 1.6, '#a8c4d6', '#ffffff', 2]),
};
/** Walls made of blocks: three tints, plus a glowing seam and inner light where it fits. */
const BLOCKS: Partial<Record<Essence, { tints: [string, string, string]; seam?: string; shine?: boolean; tall?: number }>> = {
  Earth: { tints: ['#8f8778', '#a59b88', '#7d776c'] },
  Lava: { tints: ['#40302e', '#54403a', '#33282a'], seam: '#ff7a2c' },
  Ice: { tints: ['#8fcbe8', '#b4e2f4', '#74b4d8'], shine: true },
  Magnet: { tints: ['#3c3a4c', '#4e4a62', '#2e2c3c'], seam: '#b070ff' },
  Glacier: { tints: ['#5d93c4', '#86b8dc', '#4a7cae'], shine: true, tall: 1.35 },
  Crystal: { tints: ['#d48ae8', '#f0b8ff', '#b070d8'], shine: true },
};
const DRIFT: Partial<Record<Essence, [color: string, up: number, gravity: number]>> = {
  Air: ['#bfeee0', 1.5, -1], Thunder: ['#ffe98a', 1.5, 3], Ice: ['#d8f4ff', 0.4, 1], Steam: ['#8fa6b0', 1, -1], Plasma: ['#ff8fe0', 2, -1], Frostfire: ['#8ff5e0', 2.5, -1.5], Mist: ['#8fb8c8', 0.6, -0.5],
  Surge: ['#9fe0ff', 2, 6], Hail: ['#ffffff', 0.5, 9], Sand: ['#e0c080', 1.2, 0.5], Magnet: ['#c08cff', 1.5, -1], Glacier: ['#d0ecff', 0.4, 1], Storm: ['#d6d0ff', 2, 1], Blizzard: ['#ffffff', 0.5, 1], Crystal: ['#f6c8ff', 1, 0], Blaze: ['#ffb03a', 4, -2],
};

/** What a wall, pool or trap looks like. `update` runs every frame until `gone` is true. */
export class FieldView {
  readonly group = new THREE.Group();
  gone = false;
  private show = 0;
  private ending = false;
  private clock = 0;
  private spinner: THREE.Group | null = null;
  private readonly sheets: THREE.ShaderMaterial[] = [];
  private readonly blocks: THREE.Mesh[] = [];
  private readonly flats: THREE.MeshBasicMaterial[] = [];
  private readonly stones: THREE.MeshStandardMaterial[] = [];

  constructor(readonly field: Field, private readonly particles: Particles) {
    const { essence, kind, halfWidth: w } = field;
    this.group.position.set(field.x, 0, field.z);
    if (kind === 'trap') this.sigil(field.halfWidth, ESSENCES[essence].color);
    else if (kind === 'pool') this.flat(new THREE.CircleGeometry(field.halfWidth, 32), '#ff5a1c', 0.85, true);
    else {
      SHEETS[essence]?.forEach(([h, z, c1, c2, mode]) => this.sheet(w, h, z, c1, c2, mode));
      if (BLOCKS[essence]) this.rampart(w, BLOCKS[essence]);
      if (essence === 'Mud') this.flat(new THREE.PlaneGeometry(w * 2, field.depth * 2), '#3d2715', 0.93, false);
      else if (essence === 'Water' || essence === 'Surge' || essence === 'Hail') this.flat(new THREE.PlaneGeometry(w * 2, 2.6), '#3f9bea', 0.28, true);
    }
  }

  /** A trap: a rune on the ground that turns slowly while it waits. */
  private sigil(r: number, color: string) {
    this.spinner = new THREE.Group(); this.spinner.rotation.x = -Math.PI / 2; this.spinner.position.y = 0.07;
    const m = glow(color, 1.1, 0); m.userData.full = 0.9; this.flats.push(m);
    const add = (g: THREE.BufferGeometry, turn = 0) => { const mesh = new THREE.Mesh(g, m); mesh.rotation.z = turn; this.spinner!.add(mesh); };
    add(new THREE.RingGeometry(r, r + 0.1, 48)); add(new THREE.RingGeometry(r * 0.55, r * 0.6, 48));
    for (const turn of [0, Math.PI / 3]) add(new THREE.RingGeometry(r * 0.88, r * 0.95, 3), turn);
    this.group.add(this.spinner);
  }

  private sheet(halfWidth: number, height: number, z: number, c1: string, c2: string, mode: number) {
    const m = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: mode === 0 || mode === 3 ? THREE.AdditiveBlending : THREE.NormalBlending,
      uniforms: { time: { value: rand(0, 20) }, show: { value: 0 }, mode: { value: mode }, c1: { value: new THREE.Color(c1) }, c2: { value: new THREE.Color(c2) } },
      vertexShader: `varying vec2 u; uniform float show; void main(){ u=uv; vec3 p=position; p.y*=show; gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.); }`, fragmentShader: CURTAIN,
    });
    const g = new THREE.PlaneGeometry(halfWidth * 2, height); g.translate(0, height / 2, 0);
    const mesh = new THREE.Mesh(g, m); mesh.position.z = z;
    this.sheets.push(m); this.group.add(mesh);
  }

  private flat(g: THREE.BufferGeometry, color: string, opacity: number, bright: boolean) {
    const m = bright ? glow(color, 1, 0) : new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0, depthWrite: false });
    m.userData.full = opacity;
    const mesh = new THREE.Mesh(g, m); mesh.rotation.x = -Math.PI / 2; mesh.position.y = 0.05 + (this.field.id % 5) * 0.004;
    this.flats.push(m); this.group.add(mesh);
  }

  private rampart(halfWidth: number, look: NonNullable<(typeof BLOCKS)[Essence]>) {
    const { seam: lit, shine, tall = 1 } = look;
    for (const color of look.tints) this.stones.push(new THREE.MeshStandardMaterial({ color, roughness: shine ? 0.18 : 0.9, metalness: shine ? 0.1 : 0, flatShading: true, emissive: lit ?? (shine ? color : '#000000'), emissiveIntensity: shine ? 0.16 : 0.06, transparent: !!shine, opacity: shine ? 0.86 : 1 }));
    const count = 11, step = (halfWidth * 2) / count;
    for (let i = 0; i < count; i++) for (let row = 0; row < 2; row++) {
      const g = new THREE.BoxGeometry(step * 1.04, 0.9 * tall, 1.3, 1, 1, 1), p = g.attributes.position;
      for (let v = 0; v < p.count; v++) { // nudge corners by position so faces stay joined
        const n = Math.sin(p.getX(v) * 41 + p.getY(v) * 23 + p.getZ(v) * 67 + i * 5 + row * 11) * 0.1;
        p.setXYZ(v, p.getX(v) + n, p.getY(v) + n, p.getZ(v) - n);
      }
      g.computeVertexNormals();
      const b = new THREE.Mesh(g, this.stones[(i * 2 + row) % 3]);
      b.userData.home = V(-halfWidth + step * (i + 0.5), (0.43 + row * 0.82) * tall + rand(-0.1, 0.1), rand(-0.12, 0.12));
      b.userData.delay = Math.abs(i - count / 2) / count;
      b.position.copy(b.userData.home as THREE.Vector3); b.castShadow = b.receiveShadow = true;
      this.blocks.push(b); this.group.add(b);
      if (lit) {
        const seam = new THREE.Mesh(new THREE.PlaneGeometry(row ? 0.09 : step, row ? 0.8 : 0.1), glow(lit, 1.2)); seam.position.set(b.position.x + (row ? step / 2 : 0), row ? 1.25 : 0.85, 0.76); this.group.add(seam);
      }
    }
  }

  end(broken: boolean) {
    this.ending = true;
    if (broken) for (const b of this.blocks) this.particles.burst({ at: b.getWorldPosition(V()), count: 10, color: ESSENCES[this.field.essence].color, speed: 6, up: 3, life: 1, size: 0.2 });
  }

  update(dt: number, reducedMotion: boolean) {
    const f = this.field;
    this.show += ((this.ending ? 0 : 1) - this.show) * (1 - Math.exp(-dt * (this.ending ? 5 : 7)));
    if (this.ending && this.show < 0.03) { this.gone = true; return; }
    for (const m of this.sheets) { m.uniforms.time.value += dt; m.uniforms.show.value = this.show; }
    for (const m of this.flats) m.opacity = (m.userData.full as number) * this.show;
    const health = f.solid ? Math.max(0, f.hp / f.maxHp) : 1;
    this.blocks.forEach((b, i) => {
      const home = b.userData.home as THREE.Vector3, rise = Math.min(1, Math.max(0, this.show * 1.5 - (b.userData.delay as number) * 0.5));
      const crumble = (1 - health) * ((i * 7) % 5) * 0.09;
      b.position.set(home.x + (reducedMotion ? 0 : rand(-1, 1) * (1 - health) * 0.02), home.y - (1 - rise) * 2.8 - crumble, home.z + crumble * 0.5);
      b.rotation.z = crumble * (i % 2 ? 0.35 : -0.35);
    });
    if (this.spinner) { this.spinner.rotation.z += dt * 0.9; this.spinner.scale.setScalar(0.4 + 0.6 * this.show); }
    if (f.essence === 'Lava') for (const m of this.stones) m.emissiveIntensity = 0.07 + Math.sin(f.age * 5) * 0.03;
    this.clock += dt;
    if (this.clock < (f.kind === 'trap' ? 0.25 : 0.05) || this.ending) return;
    this.clock = 0;
    const at = V(f.x + rand(-f.halfWidth, f.halfWidth), 0.3, f.z + rand(-f.depth, f.depth) * 0.8), p = this.particles, drift = DRIFT[f.essence];
    if (f.kind === 'trap') p.burst({ at, count: 2, color: ESSENCES[f.essence].color, speed: 0.3, up: 1.6, gravity: -0.5, life: 0.9, size: 0.12, spread: 0.4 });
    else if (drift) p.burst({ at: V(at.x, rand(0.3, f.solid ? 1.6 : 3), at.z), count: f.solid ? 1 : 4, color: drift[0], speed: 1, up: drift[1], gravity: drift[2], life: 0.9, size: 0.13, spread: 1 });
    else if (f.essence === 'Fire' || f.essence === 'Lava') p.burst({ at, count: f.kind === 'pool' ? 2 : 4, color: '#ff9a4a', speed: 0.8, up: 3, gravity: -1.5, life: 1, size: 0.15, spread: f.kind === 'pool' ? 0.5 : 1.5 });
    else if (f.essence === 'Water') p.burst({ at, count: 4, color: '#bfe4ff', speed: 1.6, up: 1.8, life: 0.6, size: 0.12, spread: 1 });
    else if (f.essence === 'Mud') p.burst({ at: V(at.x, 0.1, at.z), count: 3, color: '#8a6238', speed: 0.6, up: 1.6, life: 0.6, size: 0.16, spread: 0.2 });
    else if (f.essence === 'Earth') { if (health < 1 && Math.random() < 0.3) p.burst({ at, count: 3, color: ESSENCES.Earth.color, speed: 1, life: 0.7, size: 0.1 }); }
  }

  dispose() {
    this.group.traverse((o) => { if (o instanceof THREE.Mesh) { o.geometry.dispose(); (o.material as THREE.Material).dispose(); } });
  }
}
