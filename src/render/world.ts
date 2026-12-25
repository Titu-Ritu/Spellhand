import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { HAND_BONES, type Vec3 } from '../signs/hand';
import { ESSENCES, SPELLS, type Essence, type SpellId } from '../game/spells';
import { airborne, DRAW, MAX_WARDS, WARD_Z, type Enemy, type GameEvent, type Kind } from '../game/sim';
import { Effects, glow, Particles } from './fx';
import { FieldView } from './fields';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const rand = (a: number, b: number) => a + Math.random() * (b - a);
const HAND_AT = V(0, 2.45, 1.6);
const LOOK: Record<Kind, { size: number; core: string; stone: string; shards: number }> = {
  husk: { size: 1, core: '#ff5a48', stone: '#46465e', shards: 7 },
  runner: { size: 0.72, core: '#ffc04a', stone: '#5a5266', shards: 5 },
  shell: { size: 1.1, core: '#c77bff', stone: '#767c92', shards: 9 },
  brute: { size: 1.6, core: '#ff3d3d', stone: '#3c3a50', shards: 10 },
  ember: { size: 1.05, core: '#ff9a2a', stone: '#6b3324', shards: 7 },
  flyer: { size: 0.8, core: '#7dffd0', stone: '#4d6a72', shards: 4 },
  archer: { size: 1, core: '#ff5fb0', stone: '#5c4a68', shards: 7 },
  splitter: { size: 1.35, core: '#86c23c', stone: '#55624a', shards: 9 },
  mote: { size: 0.55, core: '#86c23c', stone: '#55624a', shards: 4 },
  warden: { size: 2.7, core: '#ff2e63', stone: '#33324a', shards: 16 },
};

interface Body {
  root: THREE.Group; shards: THREE.Mesh[]; core: THREE.Mesh; husk: THREE.Mesh; stone: THREE.MeshStandardMaterial;
  bar: THREE.Group; fill: THREE.Mesh; enemy: Enemy; flash: number; lift: number; phase: number; size: number; shownX: number; shownZ: number; wings: THREE.Mesh[]; ember: number; turn: number;
}

export class World {
  readonly camera = new THREE.PerspectiveCamera(58, 1, 0.1, 400);
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly composer: EffectComposer;
  private readonly bloom: UnrealBloomPass;
  private readonly particles: Particles;
  private readonly fx = new Effects();
  private readonly bodies = new Map<number, Body>();
  private readonly fields = new Map<number, FieldView>();
  private readonly wards: THREE.Mesh[] = [];
  private readonly rune: THREE.Group;
  private readonly flash = new THREE.PointLight('#fff', 0, 60, 1.4);
  private readonly hand = new THREE.Group();
  private readonly joints: THREE.Mesh[] = [];
  private readonly bones: THREE.Mesh[] = [];
  private readonly handMat = glow('#ffd9a0', 0.5, 0.9);
  private readonly lanterns: { light: THREE.PointLight; base: number }[] = [];
  private sky!: THREE.ShaderMaterial;
  private handPoints: Vec3[] | null = null;
  private handColor = new THREE.Color('#ffd9a0');
  private shake = 0;
  private time = 0;
  private dust = 0;
  private charge = 0;
  private chargeColor = '#ffffff';
  private readonly fullRatio = Math.min(devicePixelRatio, 1.5);
  private ratio = this.fullRatio;
  private watch = { time: 0, frames: 0, before: 0 };
  private adaptDone = false;
  reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(this.ratio);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.scene.fog = new THREE.FogExp2('#24435a', 0.0155);
    this.particles = new Particles(this.renderer.getPixelRatio());
    this.buildSky();
    this.buildGround();
    this.buildRuins();
    this.rune = this.buildRune();
    this.buildWards();
    this.buildHand();
    this.scene.add(this.particles.points, this.fx.group, this.flash);

    this.composer = new EffectComposer(this.renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.55, 0.6, 0.72);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.resize();
    addEventListener('resize', () => this.resize());
  }

  /**
   * Trade sharpness for smoothness when frames take too long. If a lower resolution
   * doesn't help, something else is limiting the frame rate, so put it back and stop.
   */
  private adapt(dt: number) {
    if (this.adaptDone) return;
    this.watch.time += dt; this.watch.frames++;
    if (this.watch.time < 2.5) return;
    const average = this.watch.time / this.watch.frames, before = this.watch.before;
    this.watch = { time: 0, frames: 0, before: average };
    if (before && average > before * 0.88) { this.adaptDone = true; this.setRatio(this.fullRatio); return; }
    if (average < 0.021 || this.ratio <= 0.8) { this.watch.before = 0; return; }
    this.setRatio(Math.max(0.8, this.ratio * 0.75));
  }

  private setRatio(r: number) { this.ratio = r; this.renderer.setPixelRatio(r); this.resize(); }

  private resize() {
    const w = innerWidth, h = innerHeight;
    this.renderer.setSize(w, h, false);
    this.composer.setPixelRatio(this.renderer.getPixelRatio());
    this.composer.setSize(w, h);
    this.camera.aspect = w / h;
    // Portrait screens need a wider view to keep the outer lanes visible.
    this.camera.fov = w < h ? 78 : 58;
    this.camera.updateProjectionMatrix();
  }

  // ---------- scenery ----------

  private buildSky() {
    this.sky = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false, uniforms: { time: { value: 0 } },
      vertexShader: `varying vec3 d; void main(){ d=normalize(position); gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
      fragmentShader: `varying vec3 d; uniform float time;
        float h(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
        float n(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y); }
        float fbm(vec2 p){ float a=.5,s=0.; for(int i=0;i<5;i++){ s+=a*n(p); p=p*2.03+7.; a*=.5; } return s; }
        void main(){
          vec3 v=normalize(d); float y=max(v.y,0.);
          vec3 c=mix(vec3(.30,.36,.36),vec3(.055,.16,.25),smoothstep(0.,.22,y));
          c=mix(c,vec3(.012,.035,.085),smoothstep(.15,.75,y));
          c+=vec3(.55,.22,.08)*exp(-y*13.)*smoothstep(.35,-1.,v.z)*.75;
          vec2 g=vec2(atan(v.x,-v.z)*60.,v.y*70.); vec2 id=floor(g); float r=h(id);
          vec2 o=fract(g)-.5-(vec2(h(id+3.),h(id+7.))-.5)*.6;
          c+=step(.93,r)*smoothstep(.11,.0,length(o))*(.55+.45*sin(time*2.+r*90.))*smoothstep(.06,.4,y);
          vec3 m=normalize(vec3(.42,.36,-1.)); float a=acos(clamp(dot(v,m),-1.,1.));
          float disc=smoothstep(.062,.059,a); float crater=fbm(v.xy*34.);
          c=mix(c,vec3(.86,.83,.74)*(.45+.75*crater),disc);
          c+=vec3(.42,.42,.36)*exp(-a*9.)*.3;
          float cl=fbm(vec2(atan(v.x,-v.z)*3.+time*.006,v.y*11.)); 
          c=mix(c,vec3(.11,.20,.26),smoothstep(.5,.85,cl)*smoothstep(.55,.08,y)*.7);
          gl_FragColor=vec4(c,1.);
        }`,
    });
    this.scene.add(new THREE.Mesh(new THREE.SphereGeometry(300, 48, 32), this.sky));
    this.scene.add(new THREE.HemisphereLight('#8fc3dc', '#3a2c26', 1.25));
    const moon = new THREE.DirectionalLight('#cfe4f5', 2.6);
    moon.position.set(16, 26, -26);
    moon.target.position.set(0, 0, -16);
    moon.castShadow = true;
    moon.shadow.mapSize.set(2048, 2048);
    Object.assign(moon.shadow.camera, { left: -26, right: 26, top: 30, bottom: -30, far: 90 });
    moon.shadow.bias = -0.0006;
    moon.shadow.normalBias = 0.04;
    const fill = new THREE.DirectionalLight('#ffd9b0', 0.9);
    fill.position.set(-6, 9, 14);
    this.scene.add(moon, moon.target, fill);

    // Mountain silhouettes, each layer paler with distance.
    for (const [z, h, color, seed] of [[-150, 30, '#2c5166', 1], [-115, 21, '#1d3b4e', 5], [-85, 12, '#142b3a', 9]] as const) {
      const shape = new THREE.Shape().moveTo(-220, -5);
      for (let x = -220; x <= 220; x += 4) {
        const y = Math.abs(Math.sin(x * 0.021 + seed) * 0.6 + Math.sin(x * 0.053 + seed * 2) * 0.3 + Math.sin(x * 0.19 + seed) * 0.1);
        shape.lineTo(x, h * (0.3 + y * 0.7));
      }
      shape.lineTo(220, -5);
      const ridge = new THREE.Mesh(new THREE.ShapeGeometry(shape), new THREE.MeshBasicMaterial({ color, fog: false }));
      ridge.position.set(0, -2, z);
      this.scene.add(ridge);
    }
  }

  private stoneTexture(tile: boolean) {
    const c = document.createElement('canvas');
    c.width = c.height = 1024;
    const g = c.getContext('2d')!;
    g.fillStyle = '#77808a'; g.fillRect(0, 0, 1024, 1024);
    if (tile) {
      const s = 128;
      for (let y = 0; y < 8; y++) for (let x = -1; x < 8; x++) {
        const v = rand(96, 142);
        g.fillStyle = `rgb(${v},${v + 5},${v + 9})`;
        g.beginPath();
        g.roundRect(x * s + (y % 2 ? 64 : 0) + rand(2, 5), y * s + rand(2, 5), s - rand(6, 10), s - rand(6, 10), 9);
        g.fill();
      }
      g.strokeStyle = 'rgba(28,34,40,.55)';
      for (let i = 0; i < 30; i++) {
        let x = rand(0, 1024), y = rand(0, 1024);
        g.lineWidth = rand(1, 2.5); g.beginPath(); g.moveTo(x, y);
        for (let k = 0; k < 6; k++) g.lineTo((x += rand(-32, 32)), (y += rand(-32, 32)));
        g.stroke();
      }
    }
    for (let i = 0; i < 26000; i++) {
      g.fillStyle = Math.random() < 0.5 ? 'rgba(20,26,32,.11)' : 'rgba(225,235,240,.07)';
      const r = rand(1, 4); g.fillRect(rand(0, 1024), rand(0, 1024), r, r);
    }
    for (let i = 0; i < 46; i++) {
      const x = rand(0, 1024), y = rand(0, 1024), r = rand(20, 90), moss = g.createRadialGradient(x, y, 0, x, y, r);
      moss.addColorStop(0, 'rgba(74,104,70,.42)'); moss.addColorStop(1, 'rgba(74,104,70,0)');
      g.fillStyle = moss; g.fillRect(x - r, y - r, r * 2, r * 2);
    }
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    return t;
  }

  private buildGround() {
    const path = this.stoneTexture(true); path.repeat.set(3, 9);
    const road = new THREE.Mesh(new THREE.BoxGeometry(21, 1, 66), new THREE.MeshStandardMaterial({ map: path, bumpMap: path, bumpScale: 2.5, roughness: 0.72, metalness: 0.08 }));
    road.position.set(0, -0.5, -24); road.receiveShadow = true;
    const earth = this.stoneTexture(false); earth.repeat.set(26, 26);
    const land = new THREE.Mesh(new THREE.CircleGeometry(170, 64), new THREE.MeshStandardMaterial({ map: earth, color: '#5b7868', roughness: 1 }));
    land.rotation.x = -Math.PI / 2; land.position.y = -0.35; land.receiveShadow = true;
    this.scene.add(road, land);

    const blade = new THREE.ConeGeometry(0.045, 0.7, 3); blade.translate(0, 0.35, 0);
    const grass = new THREE.InstancedMesh(blade, new THREE.MeshStandardMaterial({ color: '#5f8a6c', roughness: 1 }), 5200);
    const m = new THREE.Object3D();
    for (let i = 0; i < 5200; i++) {
      const side = i % 2 ? 1 : -1;
      m.position.set(side * (10.5 + Math.random() ** 1.7 * 26), -0.38, rand(-62, 8));
      m.rotation.set(rand(-0.35, 0.35), rand(0, 6), rand(-0.35, 0.35));
      m.scale.setScalar(rand(0.5, 1.7)); m.updateMatrix(); grass.setMatrixAt(i, m.matrix);
    }
    this.scene.add(grass);
  }

  private buildRuins() {
    const stone = new THREE.MeshStandardMaterial({ map: this.stoneTexture(false), color: '#c3cbd0', roughness: 0.9 });
    const add = (g: THREE.BufferGeometry, p: THREE.Vector3, rot?: THREE.Euler) => {
      const mesh = new THREE.Mesh(g, stone);
      mesh.position.copy(p); if (rot) mesh.rotation.copy(rot);
      mesh.castShadow = mesh.receiveShadow = true; this.scene.add(mesh);
    };
    const column = (x: number, z: number, h: number, whole: boolean) => {
      const pts: THREE.Vector2[] = [];
      for (let i = 0; i <= 10; i++) pts.push(new THREE.Vector2(0.72 - 0.13 * (i / 10) + Math.sin((i / 10) * Math.PI) * 0.03, (i / 10) * h));
      const shaft = new THREE.LatheGeometry(pts, 20), pos = shaft.attributes.position;
      for (let i = 0; i < pos.count; i++) { // fluting, and a jagged top on broken columns
        const a = Math.atan2(pos.getZ(i), pos.getX(i)), k = 1 - 0.07 * Math.abs(Math.sin(a * 10));
        pos.setX(i, pos.getX(i) * k); pos.setZ(i, pos.getZ(i) * k);
        if (!whole && pos.getY(i) > h - 0.01) pos.setY(i, h - Math.abs(Math.sin(a * 2.5 + x)) * 1.2);
      }
      shaft.computeVertexNormals();
      add(shaft, V(x, 0.5, z));
      add(new THREE.BoxGeometry(2, 0.5, 2), V(x, 0.25, z));
      if (whole) { add(new THREE.CylinderGeometry(0.95, 0.62, 0.45, 20), V(x, h + 0.7, z)); add(new THREE.BoxGeometry(2.1, 0.4, 2.1), V(x, h + 1.1, z)); }
      else for (let i = 0; i < 4; i++) add(new THREE.DodecahedronGeometry(rand(0.25, 0.6)), V(x + Math.sign(x) * rand(0.8, 3), 0.1, z + rand(-2, 2)), new THREE.Euler(rand(0, 3), rand(0, 3), 0));
    };
    const heights = [8.2, 4.4, 8.2, 8.2, 5.6, 8.2];
    heights.forEach((h, i) => {
      const z = -8 - i * 8.4;
      column(-12.2, z, h, h > 8);
      column(12.2, z, heights[(i + 2) % 6], heights[(i + 2) % 6] > 8);
      if (i % 2 === 0) this.lantern(-9.7, z - 4);
      else this.lantern(9.7, z - 4);
    });
    add(new THREE.BoxGeometry(2, 1, 10.4), V(-12.2, 9.8, -28.9));
    // Gate the enemies come through.
    const arch = new THREE.TorusGeometry(6.6, 0.85, 8, 28, Math.PI);
    add(arch, V(0, 5.2, -35));
    for (const x of [-6.6, 6.6]) add(new THREE.BoxGeometry(2, 5.6, 2), V(x, 2.6, -35));
    const portal = new THREE.Mesh(new THREE.CircleGeometry(6.1, 48), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { time: this.sky.uniforms.time },
      vertexShader: `varying vec2 u; void main(){ u=uv*2.-1.; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
      fragmentShader: `varying vec2 u; uniform float time; void main(){ float r=length(u),a=atan(u.y,u.x); float s=sin(a*4.+r*9.-time*1.6)*.5+.5; vec3 c=mix(vec3(.10,.03,.09),vec3(.95,.20,.16),pow(s,3.)*r); gl_FragColor=vec4(c,smoothstep(1.,.75,r)*.85); }`,
    }));
    portal.position.set(0, 5, -35.1);
    this.scene.add(portal);
  }

  private lantern(x: number, z: number) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.11, 2.5, 8), new THREE.MeshStandardMaterial({ color: '#2b2a30', roughness: 0.6, metalness: 0.6 }));
    post.position.set(x, 1.25, z); post.castShadow = true;
    const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.2, 0.55, 6), new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffb45e').multiplyScalar(1.8) }));
    lamp.position.set(x, 2.75, z);
    const cap = new THREE.Mesh(new THREE.ConeGeometry(0.42, 0.3, 6), post.material);
    cap.position.set(x, 3.17, z);
    const light = new THREE.PointLight('#ff9d4a', 34, 15, 1.7);
    light.position.set(x * 0.95, 2.9, z);
    this.lanterns.push({ light, base: 34 });
    this.scene.add(post, lamp, cap, light);
  }

  private buildRune() {
    const g = new THREE.Group(), mat = glow('#ffcf8a', 0.75, 0.6);
    for (const [r, w] of [[3.1, 0.05], [2.75, 0.02], [1.7, 0.03]]) g.add(new THREE.Mesh(new THREE.RingGeometry(r, r + w, 96), mat));
    for (let i = 0; i < 10; i++) {
      const tick = new THREE.Mesh(new THREE.PlaneGeometry(0.05, 0.75), mat), a = (i / 10) * Math.PI * 2;
      tick.position.set(Math.cos(a) * 2.25, Math.sin(a) * 2.25, 0); tick.rotation.z = a + (i % 2 ? 0.6 : -0.6); g.add(tick);
    }
    g.rotation.x = -Math.PI / 2; g.position.set(0, 0.04, -0.2);
    this.scene.add(g);
    return g;
  }

  private buildWards() {
    for (let i = 0; i < MAX_WARDS; i++) {
      const w = new THREE.Mesh(new THREE.OctahedronGeometry(0.42), new THREE.MeshStandardMaterial({ color: '#ffe2ad', emissive: '#ffae4d', emissiveIntensity: 0.6, roughness: 0.25, flatShading: true }));
      w.scale.y = 1.7; w.position.set((i - (MAX_WARDS - 1) / 2) * 2.5, 1.1, WARD_Z + 1.2);
      this.wards.push(w); this.scene.add(w);
    }
  }

  private buildHand() {
    const ball = new THREE.SphereGeometry(0.026, 12, 8), rod = new THREE.CylinderGeometry(0.009, 0.009, 1, 6);
    for (let i = 0; i < 21; i++) { const j = new THREE.Mesh(ball, this.handMat); this.joints.push(j); this.hand.add(j); }
    for (let i = 0; i < HAND_BONES.length; i++) { const b = new THREE.Mesh(rod, this.handMat); this.bones.push(b); this.hand.add(b); }
    this.hand.position.copy(HAND_AT); this.hand.visible = false;
    this.scene.add(this.hand);
  }

  // ---------- the player's hand, drawn as a constellation ----------

  /** Landmarks in model space (see hand.ts), or null to hide the hand. */
  setHand(points: Vec3[] | null, color?: string) {
    this.handPoints = points;
    this.handColor.set(color ?? '#ffd9a0').multiplyScalar(0.5);
  }

  private updateHand(dt: number) {
    this.hand.visible = this.handPoints !== null;
    if (!this.handPoints) return;
    this.handMat.color.lerp(this.handColor, 1 - Math.exp(-dt * 10));
    const k = 1 - Math.exp(-dt * 24), up = V(0, 1, 0);
    this.handPoints.forEach((p, i) => this.joints[i].position.lerp(V(p[0] * 0.44, p[1] * 0.44 - 0.42, p[2] * 0.3), k));
    HAND_BONES.forEach(([a, b], i) => {
      const from = this.joints[a].position, d = this.joints[b].position.clone().sub(from), l = d.length() || 0.001, bone = this.bones[i];
      bone.position.copy(from).addScaledVector(d, 0.5); bone.scale.y = l; bone.quaternion.setFromUnitVectors(up, d.divideScalar(l));
    });
  }

  letterAccepted(color: string) {
    this.particles.burst({ at: HAND_AT.clone().add(V(0, 0.25, 0)), count: 34, color, speed: 1.9, gravity: 0, life: 0.6, size: 0.05, spread: 0.35, drag: 3 });
  }

  // ---------- enemies ----------

  private spawn(enemy: Enemy) {
    const look = LOOK[enemy.kind], root = new THREE.Group();
    const stone = new THREE.MeshStandardMaterial({ color: look.stone, roughness: enemy.kind === 'shell' ? 0.28 : 0.6, metalness: enemy.kind === 'shell' ? 0.7 : 0.15, flatShading: true });
    const core = new THREE.Mesh(new THREE.IcosahedronGeometry(0.36, 1), new THREE.MeshBasicMaterial({ color: new THREE.Color(look.core).multiplyScalar(1.7) }));
    core.position.y = 1.35;
    root.add(core);
    const shards: THREE.Mesh[] = [];
    const shard = (x: number, y: number, z: number, sx: number, sy: number, sz: number, tilt = 0) => {
      const g = new THREE.DodecahedronGeometry(1, 0), p = g.attributes.position;
      for (let i = 0; i < p.count; i++) { // same corner, same offset, so faces stay joined
        const n = Math.sin(p.getX(i) * 12.9 + p.getY(i) * 78.2 + p.getZ(i) * 37.7 + enemy.id + shards.length) * 0.16;
        p.setXYZ(i, p.getX(i) * (1 + n), p.getY(i) * (1 + n), p.getZ(i) * (1 + n));
      }
      g.computeVertexNormals();
      const m = new THREE.Mesh(g, stone);
      m.position.set(x, y, z); m.scale.set(sx, sy, sz); m.rotation.z = tilt; m.castShadow = true;
      m.userData.home = m.position.clone(); shards.push(m); root.add(m);
    };
    shard(0, 2.15, 0.05, 0.34, 0.4, 0.36);           // head
    shard(-0.5, 1.72, 0, 0.42, 0.3, 0.4, 0.4);       // shoulders
    shard(0.5, 1.72, 0, 0.42, 0.3, 0.4, -0.4);
    shard(0, 1.35, -0.32, 0.55, 0.6, 0.26);          // back
    shard(0, 0.72, 0, 0.4, 0.42, 0.34);              // hips
    if (look.shards > 5) { shard(-0.86, 1.05, 0.12, 0.2, 0.5, 0.22, -0.15); shard(0.86, 1.05, 0.12, 0.2, 0.5, 0.22, 0.15); } // arms
    const wings: THREE.Mesh[] = [];
    if (enemy.kind === 'flyer') for (const side of [-1, 1]) { shard(side * 1.15, 1.75, -0.1, 0.85, 0.09, 0.42, side * 0.25); wings.push(shards.at(-1)!); shard(side * 2, 1.95, -0.2, 0.55, 0.06, 0.26, side * 0.4); wings.push(shards.at(-1)!); }
    if (enemy.kind === 'ember') for (const [x, y, h] of [[-0.3, 2.5, 0.35], [0, 2.75, 0.5], [0.3, 2.5, 0.35]]) {
      const flame = new THREE.Mesh(new THREE.ConeGeometry(0.15, h * 1.6, 5), core.material); flame.position.set(x, y, 0); root.add(flame);
    }
    if (enemy.kind === 'archer') {
      const bow = new THREE.Mesh(new THREE.TorusGeometry(0.75, 0.055, 6, 20, Math.PI * 1.15), core.material); bow.position.set(-0.75, 1.4, 0.55); bow.rotation.z = Math.PI * 0.42; root.add(bow);
    }
    if (enemy.kind === 'splitter') for (const [x, y] of [[-0.45, 1.05], [0.45, 1.05]]) { const bud = new THREE.Mesh(new THREE.IcosahedronGeometry(0.26, 1), core.material); bud.position.set(x, y, 0.35); root.add(bud); }
    if (enemy.kind === 'shell') { shard(-0.4, 1.3, 0.44, 0.38, 0.75, 0.1, 0.12); shard(0.4, 1.3, 0.44, 0.38, 0.75, 0.1, -0.12); }
    if (look.shards >= 10) { shard(-0.62, 2.18, -0.05, 0.12, 0.5, 0.14, 0.5); shard(0.62, 2.18, -0.05, 0.12, 0.5, 0.14, -0.5); shard(0, 0.25, 0, 0.26, 0.3, 0.24); }
    if (enemy.kind === 'warden') for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; shard(Math.cos(a) * 1.35, 2.2 + Math.sin(a) * 0.9, -0.3, 0.11, 0.3, 0.1, a - Math.PI / 2); }
    for (const x of [-0.12, 0.12]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.055, 8, 6), core.material);
      eye.position.set(x, 2.2, 0.38); root.add(eye);
    }
    // Shown when mud has been baked hard around the foe.
    const husk = new THREE.Mesh(new THREE.DodecahedronGeometry(1.2, 0), new THREE.MeshStandardMaterial({ color: '#b98a5c', roughness: 0.95, flatShading: true, transparent: true, opacity: 0.88 }));
    husk.position.y = 1.35; husk.scale.set(0.95, 1.25, 0.8); husk.visible = false; husk.castShadow = true; root.add(husk);

    const bar = new THREE.Group();
    const back = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.13), new THREE.MeshBasicMaterial({ color: '#0b1820', transparent: true, opacity: 0.75, depthTest: false }));
    const fill = new THREE.Mesh(new THREE.PlaneGeometry(1.44, 0.08), new THREE.MeshBasicMaterial({ color: '#ffd59a', depthTest: false, transparent: true }));
    back.renderOrder = 5; fill.renderOrder = 6; fill.position.z = 0.01;
    bar.add(back, fill); bar.position.y = 3; bar.visible = false; root.add(bar);
    root.scale.setScalar(look.size);
    this.scene.add(root);
    this.bodies.set(enemy.id, { root, shards, core, husk, stone, bar, fill, enemy, flash: 0, lift: 0, phase: rand(0, 6), size: look.size, shownX: enemy.x, shownZ: enemy.z, wings, ember: 0, turn: 0 });
    this.particles.burst({ at: V(enemy.x, 1.5, enemy.z), count: 40, color: look.core, speed: 4, gravity: 0, life: 0.9, size: 0.2 });
  }

  private remove(id: number) {
    const b = this.bodies.get(id);
    if (!b) return;
    this.scene.remove(b.root);
    b.root.traverse((o) => { if (o instanceof THREE.Mesh) { o.geometry.dispose(); (o.material as THREE.Material).dispose(); } });
    this.bodies.delete(id);
  }

  private shatterBody(b: Body) {
    const from = b.root.position.clone();
    b.shards.forEach((s, i) => {
      const chunk = new THREE.Mesh(s.geometry.clone(), b.stone.clone());
      chunk.position.copy(s.position).multiplyScalar(b.size).add(from);
      chunk.scale.copy(s.scale).multiplyScalar(b.size);
      const start = chunk.position.clone(), v = V(rand(-4, 4), rand(3, 8), rand(-7, 1)), spin = V(rand(-7, 7), rand(-7, 7), rand(-7, 7)), full = chunk.scale.clone(), life = 1.1 + (i % 3) * 0.15;
      this.fx.add(chunk, life, (t, o) => {
        const s2 = t * life;
        o.position.set(start.x + v.x * s2, Math.max(0.15, start.y + v.y * s2 - 11 * s2 * s2), start.z + v.z * s2);
        o.rotation.set(spin.x * s2, spin.y * s2, spin.z * s2); o.scale.copy(full).multiplyScalar(1 - t ** 4);
      });
    });
  }

  private at(e: Enemy, y = 1.35) {
    const b = this.bodies.get(e.id);
    return b ? b.root.position.clone().add(V(0, y * b.size, 0)) : V(e.x, y, e.z);
  }

  /** Screen position of an enemy, for floating text. */
  project(e: Enemy) { return this.toScreen(this.at(e, 2.4)); }
  spot(x: number, y: number, z: number) { return this.toScreen(V(x, y, z)); }
  private toScreen(v: THREE.Vector3) {
    const p = v.project(this.camera);
    return { x: (p.x * 0.5 + 0.5) * innerWidth, y: (-p.y * 0.5 + 0.5) * innerHeight };
  }

  // ---------- events ----------

  handle(ev: GameEvent) {
    if (ev.type === 'spawn') this.spawn(ev.enemy);
    else if (ev.type === 'cast') this.cast(ev.spell, ev.targets, ev.power);
    else if (ev.type === 'blast') this.blast(V(ev.x, 0.6, ev.z), ev.essence, ev.radius);
    else if (ev.type === 'arrow') this.arrow(ev);
    else if (ev.type === 'arrowHit') {
      const at = V(ev.x, 1.3, ev.z);
      this.particles.burst({ at, count: ev.blocked ? 40 : 120, color: '#ff7fc0', speed: ev.blocked ? 5 : 9, life: 0.8, size: 0.18 });
      if (!ev.blocked) { this.jolt(0.45); this.pulse('#ff5030', at, 140); }
    }
    else if (ev.type === 'hit') this.hit(ev);
    else if (ev.type === 'death') {
      const b = this.bodies.get(ev.enemy.id);
      if (b) {
        this.shatterBody(b);
        this.particles.burst({ at: this.at(ev.enemy), count: 90, color: LOOK[ev.enemy.kind].core, speed: 8, up: 2, life: 1.1, size: 0.2 });
        this.pulse(LOOK[ev.enemy.kind].core, this.at(ev.enemy), 60);
      }
      this.remove(ev.enemy.id);
    } else if (ev.type === 'field') {
      const view = new FieldView(ev.field, this.particles);
      this.fields.set(ev.field.id, view); this.scene.add(view.group);
      if (ev.field.solid) this.jolt(0.18);
      this.pulse(ESSENCES[ev.field.essence].color, V(ev.field.x, 2, ev.field.z), 70);
    } else if (ev.type === 'fieldEnd') this.fields.get(ev.field.id)?.end(ev.broken);
    else if (ev.type === 'breach') {
      this.particles.burst({ at: V(ev.enemy.x, 1.3, WARD_Z), count: 160, color: '#ff6a4a', speed: 10, life: 1, size: 0.22 });
      this.jolt(0.55); this.pulse('#ff5030', V(ev.enemy.x, 2, WARD_Z), 160);
      if (!ev.enemy.alive) this.remove(ev.enemy.id);
    }
  }

  private jolt(n: number) { if (!this.reducedMotion) this.shake = Math.max(this.shake, n); }
  private pulse(color: string, at: THREE.Vector3, power: number) {
    this.flash.color.set(color); this.flash.position.copy(at); this.flash.intensity = this.reducedMotion ? power * 0.35 : power;
  }

  private ring(at: THREE.Vector3, color: string, size: number, life = 0.5) {
    const m = new THREE.Mesh(new THREE.RingGeometry(0.86, 1, 64), glow(color, 1.2));
    m.rotation.x = -Math.PI / 2; m.position.set(at.x, 0.12, at.z);
    this.fx.add(m, life, (t, o) => { o.scale.setScalar(0.2 + size * (1 - (1 - t) ** 3)); (m.material as THREE.MeshBasicMaterial).opacity = (1 - t) ** 1.5; });
  }

  private hit(ev: Extract<GameEvent, { type: 'hit' }>) {
    const b = this.bodies.get(ev.enemy.id), at = this.at(ev.enemy), color = SPELLS[ev.spell].color;
    if (b) b.flash = 1;
    this.particles.burst({ at, count: ev.reaction ? 110 : 26, color, speed: ev.reaction ? 11 : 5, up: 1.5, life: ev.reaction ? 1 : 0.6, size: ev.reaction ? 0.2 : 0.14 });
    if (!ev.reaction) return;
    this.ring(at, color, 6); this.pulse(color, at, 190); this.jolt(0.24);
    if (ev.reaction === 'Scald') this.particles.burst({ at, count: 60, color: '#7a8a92', speed: 4, up: 4, gravity: -2, life: 1.5, size: 0.6 });
    if (ev.reaction === 'Crumble') this.chunks(at, '#c39a6a', 12);
    if (ev.reaction === 'Shatter' || ev.reaction === 'Freeze') this.chunks(at, '#bfeaff', ev.reaction === 'Shatter' ? 14 : 5);
    if (ev.reaction === 'Conduct') this.bolt(at.clone().add(V(rand(-2, 2), 7, rand(-1, 1))), at, '#cfeaff');
    if (ev.reaction === 'Firestorm') this.particles.burst({ at, count: 90, color: '#ff9a3c', speed: 9, up: 4, gravity: -1, life: 1.2, size: 0.3 });
  }

  private chunks(at: THREE.Vector3, color: string, count: number) {
    for (let i = 0; i < count; i++) {
      const m = new THREE.Mesh(new THREE.DodecahedronGeometry(rand(0.14, 0.36)), new THREE.MeshStandardMaterial({ color, flatShading: true })), v = V(rand(-7, 7), rand(3, 9), rand(-7, 4));
      this.fx.add(m, 1, (t, o) => { o.position.copy(at).addScaledVector(v, t); o.position.y = Math.max(0.15, o.position.y - 11 * t * t); o.rotation.set(t * 9, t * 7, 0); o.scale.setScalar(1 - t ** 4); });
    }
  }

  /** A jagged line of light that fades quickly. */
  private bolt(from: THREE.Vector3, to: THREE.Vector3, color: string, width = 0.05) {
    const m = glow(color, 1.8), g = new THREE.Group(), steps = 7, up = V(0, 1, 0);
    let a = from.clone();
    for (let i = 1; i <= steps; i++) {
      const b = from.clone().lerp(to, i / steps); if (i < steps) b.add(V(rand(-0.55, 0.55), rand(-0.45, 0.45), rand(-0.3, 0.3)));
      const d = b.clone().sub(a), l = d.length(), seg = new THREE.Mesh(new THREE.CylinderGeometry(width, width, l, 5), m);
      seg.position.copy(a).addScaledVector(d, 0.5); seg.quaternion.setFromUnitVectors(up, d.normalize()); g.add(seg); a = b;
    }
    this.fx.add(g, 0.28, (t) => { m.opacity = this.reducedMotion ? 1 - t : (1 - t) * (0.6 + 0.4 * Math.sin(t * 40)); });
  }

  private arrow(ev: Extract<GameEvent, { type: 'arrow' }>) {
    const shaft = new THREE.Mesh(new THREE.ConeGeometry(0.13, 1.3, 6), glow('#ff8fd0', 1.8)), a = V(ev.x, 1.6, ev.from), b = V(ev.x, 1.3, ev.to), up = V(0, 1, 0);
    let last = a.clone();
    this.fx.add(shaft, ev.seconds, (t, o) => {
      const p = a.clone().lerp(b, t).add(V(0, Math.sin(t * Math.PI) * 1.8, 0));
      o.quaternion.setFromUnitVectors(up, p.clone().sub(last).normalize()); o.position.copy(p); last = p;
      const stopped = [...this.fields.values()].some(({ field: f }) => f.kind === 'wall' && f.life > 0 && f.z > ev.from && p.z > f.z); o.visible = !stopped;
      if (!stopped) this.particles.burst({ at: p, count: 3, color: '#ff7fc0', speed: 0.3, gravity: 0, life: 0.4, size: 0.13, spread: 0.05 });
    });
  }

  private blast(at: THREE.Vector3, essence: Essence, radius: number) {
    const { color, parts } = ESSENCES[essence], P = this.particles;
    this.ring(at, color, radius * 1.3, 0.6); this.pulse(color, at.clone().add(V(0, 1.5, 0)), 120); this.jolt(0.22);
    P.burst({ at, count: 110, color, speed: radius * 2.2, up: 5, life: 1, size: 0.22 });
    if (parts.includes('Earth')) this.chunks(at, '#a08a6c', 8);
    if (parts.includes('Ice')) this.chunks(at, '#bfeaff', 8);
    if (parts.includes('Thunder')) for (let i = 0; i < 3; i++) this.bolt(at.clone().add(V(rand(-2, 2), 6, rand(-2, 2))), at, color);
  }

  /** A crest that rolls from the player to the gate. */
  private sweep(essence: Essence) {
    const { color, parts } = ESSENCES[essence], P = this.particles, crest = glow(color, 0.9), g = new THREE.Group();
    const arch = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 1.15, 20, 20, 1, true, 0, Math.PI), crest); arch.rotation.z = Math.PI / 2; arch.rotation.y = 0;
    const edge = new THREE.Mesh(new THREE.PlaneGeometry(20, 0.16), glow('#ffffff', 0.9)); edge.position.y = 1.15;
    g.add(arch, edge); crest.side = THREE.DoubleSide;
    let clock = 0;
    this.fx.add(g, 0.95, (t, o) => {
      o.position.set(0, 0.1, WARD_Z + 5 - t * 32); o.scale.y = 0.4 + Math.sin(Math.min(1, t * 1.6) * Math.PI * 0.5) * 1.1;
      crest.opacity = 0.5 * (1 - t ** 3); (edge.material as THREE.MeshBasicMaterial).opacity = 0.7 * (1 - t ** 3);
      if (++clock % 2) return;
      for (let i = 0; i < 5; i++) P.burst({ at: V(rand(-10, 10), 0.6, o.position.z), count: 5, color: i % 3 ? color : '#ffffff', speed: 2.2, up: 3, gravity: parts.includes('Fire') || parts.includes('Air') ? -1 : 9, life: 0.7, size: 0.24, spread: 0.5 });
      if (parts.includes('Thunder') && clock % 8 === 0) this.bolt(V(rand(-9, 9), 5, o.position.z), V(rand(-9, 9), 0.2, o.position.z), color);
      if (parts.includes('Earth') && clock % 6 === 0) this.chunks(V(rand(-9, 9), 0.4, o.position.z), '#a08a6c', 2);
    });
    this.jolt(0.3);
  }

  private cast(id: SpellId, targets: Enemy[], power: number) {
    const { essence, shape, color } = SPELLS[id], from = HAND_AT.clone().add(V(0, 0.2, -0.6)), P = this.particles, big = Math.sqrt(Math.max(0.5, power));
    P.burst({ at: from, count: 60 * big, color, speed: 3.4 * big, gravity: 0, life: 0.5, size: 0.08 * big, drag: 3 });
    this.pulse(color, V(0, 2, -2), 40 * power); this.ring(V(0, 0, -0.2), color, 4.2 * big, 0.6);
    if (shape === 'Wave') { this.sweep(essence); return; }
    if (shape !== 'Shoot') return; // walls and traps arrive as field events
    const lob = (e: Enemy, life: number, arc: number, body: THREE.Object3D, trail: (p: THREE.Vector3) => void, land?: (p: THREE.Vector3) => void, side = 0) => {
      const to = this.at(e, 1.1), curve = new THREE.QuadraticBezierCurve3(from, from.clone().lerp(to, 0.5).add(V(side, arc, 0)), to);
      body.scale.setScalar(big);
      this.fx.add(body, life, (t, o) => { o.position.copy(curve.getPoint(t)); o.rotation.set(t * 8, t * 5, 0); trail(o.position); }, () => land?.(to));
    };
    const rock = (size: number, tint: string, lit = false) => new THREE.Mesh(new THREE.DodecahedronGeometry(size), lit ? new THREE.MeshBasicMaterial({ color: new THREE.Color(tint).multiplyScalar(1.6) }) : new THREE.MeshStandardMaterial({ color: tint, flatShading: true, roughness: 0.9 }));
    const main = targets[0];
    if (!main) return;
    switch (essence) {
      case 'Fire':
        lob(main, 0.3, 0.7, new THREE.Mesh(new THREE.IcosahedronGeometry(0.3, 1), glow('#ffd08a', 1.7)), (p) => P.burst({ at: p, count: 9, color, speed: 1.2, gravity: -1, life: 0.5, size: 0.26, spread: 0.12 }),
          (p) => P.burst({ at: p, count: 60, color, speed: 7, up: 2, life: 0.8, size: 0.2 }));
        break;
      case 'Water': {
        const far = this.at(targets.at(-1)!, 1), dir = far.clone().sub(from), beam = new THREE.Object3D();
        this.fx.add(beam, 0.55, (t) => {
          for (let i = 0; i < 9; i++) P.burst({ at: from.clone().addScaledVector(dir, Math.min(1, t * 2.2) * Math.random()), count: 3, color: i % 3 ? color : '#e4f5ff', speed: 0.7, gravity: 2, life: 0.35, size: 0.27, spread: 0.13, dir: dir.clone().normalize().multiplyScalar(16) });
        });
        break;
      }
      case 'Earth':
        lob(main, 0.5, 3.4, rock(0.62, '#a08a6c'), (p) => P.burst({ at: p, count: 2, color: '#a89070', speed: 0.6, life: 0.5, size: 0.14 }), (p) => { this.chunks(p, '#a08a6c', 6); this.jolt(0.24); this.ring(p, color, 3); });
        break;
      case 'Steam':
        lob(main, 0.35, 0.9, new THREE.Mesh(new THREE.IcosahedronGeometry(0.34, 1), glow('#e8f6fa', 0.6)), (p) => P.burst({ at: p, count: 4, color: '#8fa2aa', speed: 0.8, gravity: -0.6, life: 0.7, size: 0.4 }), (p) => {
          this.ring(p, color, 7, 0.7); this.jolt(0.16);
          for (let i = 0; i < 9; i++) { const a = (i / 9) * Math.PI * 2; P.burst({ at: p.clone().add(V(Math.cos(a) * 1.4, 0, Math.sin(a) * 1.4)), count: 12, color: '#6d7e86', speed: 2.6, up: 2.5, gravity: -1.4, life: 1.6, size: 0.75, dir: V(Math.cos(a) * 6, 0, Math.sin(a) * 6), drag: 2.6 }); }
        });
        break;
      case 'Lava':
        lob(main, 0.6, 5.5, rock(0.55, '#ff6a26', true), (p) => P.burst({ at: p, count: 6, color, speed: 1.2, gravity: 2, life: 0.7, size: 0.26 }), (p) => {
          P.burst({ at: p, count: 110, color: '#ff8a3c', speed: 9, up: 5, life: 1.2, size: 0.22 }); this.ring(p, color, 4); this.jolt(0.32); this.pulse('#ff6a2a', p.clone().add(V(0, 2, 0)), 160);
        });
        break;
      case 'Mud':
        targets.forEach((e, i) => lob(e, 0.45 + i * 0.07, 2.6, rock(0.38, '#6e4a2a'), (p) => P.burst({ at: p, count: 3, color: '#8a6238', speed: 0.7, life: 0.5, size: 0.17 }), (p) => { this.ring(p, color, 2.4); P.burst({ at: p, count: 34, color: '#8a6238', speed: 4.5, up: 2.5, gravity: 12, life: 0.8, size: 0.22 }); }, (i - 1) * 2));
        break;
      default: this.shot(essence, from, targets, lob);
    }
  }

  /** Shots without a look of their own are built from what their elements do. */
  private shot(essence: Essence, from: THREE.Vector3, targets: Enemy[], lob: (e: Enemy, life: number, arc: number, body: THREE.Object3D, trail: (p: THREE.Vector3) => void, land?: (p: THREE.Vector3) => void, side?: number) => void) {
    const { parts, color, aim, delay } = ESSENCES[essence], P = this.particles, main = targets[0], has = (p: (typeof parts)[number]) => parts.includes(p);
    if (has('Thunder') && essence !== 'Magnet') { // instant bolts
      const hits = typeof aim === 'object' && 'area' in aim ? [main] : targets;
      hits.forEach((e) => { const to = this.at(e, 1.2); for (let i = 0; i < 2; i++) this.bolt(essence === 'Storm' ? to.clone().add(V(rand(-2, 2), 9, 0)) : from, to, i ? '#ffffff' : color, i ? 0.03 : 0.075); P.burst({ at: to, count: 40, color, speed: 7, life: 0.5, size: 0.17 }); });
      if (typeof aim === 'object' && 'area' in aim) this.ring(this.at(main, 0), color, aim.area);
      this.jolt(0.12);
      return;
    }
    const icy = has('Ice'), body = icy ? new THREE.Mesh(new THREE.ConeGeometry(essence === 'Glacier' ? 0.75 : 0.24, essence === 'Glacier' ? 1.6 : 1.1, 6), new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.5, roughness: 0.15, flatShading: true }))
      : has('Earth') ? new THREE.Mesh(new THREE.DodecahedronGeometry(0.42), new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: essence === 'Magnet' ? 0.7 : 0.1, flatShading: true }))
      : new THREE.Mesh(new THREE.IcosahedronGeometry(0.3, 1), glow(color, 1));
    const area = typeof aim === 'object' && 'area' in aim ? aim.area : 2;
    lob(main, delay, essence === 'Glacier' ? 5 : 1, body, (p) => P.burst({ at: p, count: 6, color, speed: 1.2, gravity: has('Fire') ? -1 : 1, life: 0.6, size: 0.26, spread: 0.2 }), (p) => {
      this.ring(p, color, area, 0.6); this.jolt(0.14);
      if (icy) this.chunks(p, '#cfefff', 5);
      const cloud = has('Air') || has('Water');
      for (let i = 0; i < 9; i++) { const a = (i / 9) * Math.PI * 2, inward = essence === 'Magnet' ? -1 : 1; P.burst({ at: p.clone().add(V(Math.cos(a) * (inward < 0 ? area * 0.8 : 1), 0, Math.sin(a) * (inward < 0 ? area * 0.8 : 1))), count: 9, color, speed: 2.4, up: 2, gravity: cloud ? -0.6 : 3, life: cloud ? 1.2 : 0.8, size: cloud ? 0.42 : 0.24, dir: V(Math.cos(a) * area * inward, 0, Math.sin(a) * area * inward), drag: 2.4 }); }
    });
  }

  /** Light gathering in the hand while a shape is held. */
  setCharge(amount: number, color: string) { this.charge = amount; this.chargeColor = color; }

  // ---------- frame ----------

  setWards(n: number) { this.wards.forEach((w, i) => (w.userData.on = i < n)); }

  clear() {
    [...this.bodies.keys()].forEach((id) => this.remove(id));
    this.fields.forEach((v) => { this.scene.remove(v.group); v.dispose(); }); this.fields.clear();
  }

  /** `dt` is real time; `gameDt` slows during focus. */
  render(dt: number, gameDt: number, mode: 'menu' | 'play') {
    this.adapt(dt);
    this.time += dt;
    this.sky.uniforms.time.value = this.time;
    for (const b of this.bodies.values()) {
      const e = b.enemy, s = e.status, still = s.stone > 0 || s.stunned > 0 || s.frozen > 0, air = airborne(e), targetLift = air ? 1.9 + Math.sin(this.time * 2.4 + b.phase * 0.1) * 0.25 : s.muddy > 0 ? -0.3 : 0;
      if (!still) b.phase += gameDt * (e.kind === 'runner' ? 9 : 4.5);
      b.lift += (targetLift - b.lift) * (1 - Math.exp(-dt * 7));
      b.shownZ += (e.z - b.shownZ) * (1 - Math.exp(-dt * 12));
      b.shownX += (e.x - b.shownX) * (1 - Math.exp(-dt * 12));
      b.root.position.set(b.shownX, b.lift + Math.abs(Math.sin(b.phase)) * 0.09 * b.size, b.shownZ);
      const facing = s.lost > 0 ? Math.PI : 0, lunge = e.striking > 0 ? Math.max(0, Math.sin(this.time * 9 + b.phase)) * 0.4 : 0;
      b.turn += (facing - b.turn) * (1 - Math.exp(-dt * 5));
      b.root.rotation.set(0.05 + lunge, b.turn + Math.sin(b.phase * 0.5) * 0.09, Math.sin(b.phase) * 0.045 + (s.stunned > 0 ? 0.22 : 0));
      b.shards.forEach((m, i) => {
        const h = m.userData.home as THREE.Vector3, out = 1 + b.flash * 0.35;
        m.position.set(h.x * out, h.y + Math.sin(b.phase * 0.6 + i * 1.7) * 0.05, h.z * out + (i === 5 || i === 6 ? Math.sin(b.phase + (i - 5) * Math.PI) * 0.25 : 0));
      });
      b.wings.forEach((w, i) => { const side = i < 2 ? -1 : 1; w.rotation.z = side * ((air ? Math.sin(this.time * 9 + (i % 2) * -0.6) * 0.5 : -0.9) + 0.2); });
      b.flash = Math.max(0, b.flash - dt * 5);
      b.stone.emissive.set(s.frozen > 0 ? '#7fd4ff' : s.burning > 0 ? '#ff5a1c' : s.muddy > 0 ? '#7a4a20' : s.wet > 0 ? '#1f6fc0' : s.chilled > 0 ? '#5aa8d8' : '#ffffff');
      b.stone.emissiveIntensity = b.flash * 0.8 + (s.frozen > 0 ? 0.5 : s.burning > 0 ? 0.32 + Math.sin(this.time * 14) * 0.1 : s.wet > 0 || s.muddy > 0 || s.chilled > 0 ? 0.36 : 0);
      b.core.scale.setScalar(1 + Math.sin(this.time * 4 + b.phase) * 0.08 + (e.aim / DRAW) * 0.9);
      b.husk.visible = s.stone > 0 || s.frozen > 0;
      if (b.husk.visible) (b.husk.material as THREE.MeshStandardMaterial).color.set(s.stone > 0 ? '#b98a5c' : '#a8e4ff');
      b.bar.visible = e.hp < e.maxHp; b.bar.quaternion.copy(b.root.quaternion).invert().multiply(this.camera.quaternion);
      const f = Math.max(0.001, e.hp / e.maxHp); b.fill.scale.x = f; b.fill.position.x = -0.72 * (1 - f);
      b.ember += gameDt;
      if (b.ember > 0.06) {
        b.ember = 0;
        if (s.burning > 0) this.particles.burst({ at: this.at(e), count: 3, color: '#ff8a3c', speed: 1, up: 2.4, gravity: -1, life: 0.8, size: 0.24, spread: 0.6 * b.size });
        else if (s.wet > 0) this.particles.burst({ at: this.at(e), count: 1, color: '#6ab8ff', speed: 0.4, life: 0.7, size: 0.12, spread: 0.6 * b.size });
      }
    }
    for (const [id, v] of this.fields) { v.update(gameDt, this.reducedMotion); if (v.gone) { this.scene.remove(v.group); v.dispose(); this.fields.delete(id); } }
    this.wards.forEach((w, i) => {
      const on = w.userData.on !== false, k = 1 - Math.exp(-dt * 6);
      w.rotation.y += dt * 0.7; w.position.y = 1.1 + Math.sin(this.time * 1.4 + i) * 0.1;
      const s = w.scale.x + ((on ? 1 : 0.001) - w.scale.x) * k; w.scale.set(s, s * 1.7, s); w.visible = s > 0.02;
    });
    this.rune.rotation.z += dt * 0.08;
    this.lanterns.forEach((l, i) => (l.light.intensity = l.base * (0.88 + 0.12 * Math.sin(this.time * 6 + i * 2.1) * Math.sin(this.time * 3.7 + i))));
    this.flash.intensity *= Math.exp(-dt * 7);
    this.dust += dt;
    if (this.dust > 0.09) { this.dust = 0; this.particles.burst({ at: V(rand(-13, 13), rand(0.5, 5), rand(-34, -2)), count: 1, color: '#ffc98a', speed: 0.4, gravity: -0.12, life: 5, size: 0.07, drag: 0.1 }); }
    if (this.charge > 0.05 && this.hand.visible) this.particles.burst({ at: HAND_AT.clone().add(V(0, 0.2, 0)), count: Math.ceil(this.charge * 7), color: this.chargeColor, speed: 0.6 + this.charge * 2.2, gravity: 0, life: 0.4, size: 0.05 + this.charge * 0.07, spread: 0.3 + this.charge * 0.3, drag: 2 });
    this.updateHand(dt);
    this.fx.update(gameDt); this.particles.update(gameDt);

    const drift = this.reducedMotion ? 0 : 1, menu = mode === 'menu';
    const goal = menu ? V(-3.4 + Math.sin(this.time * 0.12) * 1.2 * drift, 2.3, 3.4) : V(Math.sin(this.time * 0.35) * 0.12 * drift, 3.55 + Math.sin(this.time * 0.5) * 0.04 * drift, 5.6);
    this.camera.position.lerp(goal, 1 - Math.exp(-dt * 2.2));
    const aim = menu ? V(2.6, 5.2, -26) : V(0, 1.75, -13);
    this.camera.lookAt(aim);
    if (this.shake > 0.002) {
      this.camera.position.x += rand(-1, 1) * this.shake * 0.25; this.camera.position.y += rand(-1, 1) * this.shake * 0.2;
      this.camera.rotateZ(rand(-1, 1) * this.shake * 0.02); this.shake *= Math.exp(-dt * 8);
    }
    this.composer.render(dt);
  }
}
