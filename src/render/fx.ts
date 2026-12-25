import * as THREE from 'three';

const MAX = 5000;
const rand = (a: number, b: number) => a + Math.random() * (b - a);

export interface Burst {
  at: THREE.Vector3; count: number; color: THREE.ColorRepresentation; speed?: number; up?: number; gravity?: number;
  life?: number; size?: number; spread?: number; drag?: number; dir?: THREE.Vector3;
}

/** One pooled, additive particle system drawn in a single call. */
export class Particles {
  readonly points: THREE.Points;
  private pos = new Float32Array(MAX * 3);
  private col = new Float32Array(MAX * 3);
  private look = new Float32Array(MAX * 2); // size, alpha
  private vel = new Float32Array(MAX * 3);
  private info = new Float32Array(MAX * 5); // life, maxLife, gravity, drag, size
  private next = 0;
  private c = new THREE.Color();

  constructor(pixelRatio: number) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('look', new THREE.BufferAttribute(this.look, 2).setUsage(THREE.DynamicDrawUsage));
    this.points = new THREE.Points(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { ratio: { value: pixelRatio } },
      vertexShader: `attribute vec3 color; attribute vec2 look; uniform float ratio; varying vec3 vC; varying float vA;
        void main(){ vC=color; vA=look.y; vec4 p=modelViewMatrix*vec4(position,1.); gl_Position=projectionMatrix*p; gl_PointSize=min(90.,look.x*ratio*420./-p.z); }`,
      fragmentShader: `varying vec3 vC; varying float vA; void main(){ float d=length(gl_PointCoord-.5)*2.; float a=pow(max(0.,1.-d),1.8)*vA; if(a<.004) discard; gl_FragColor=vec4(vC*a,a); }`,
    }));
    this.points.frustumCulled = false;
  }

  burst(b: Burst) {
    this.c.set(b.color);
    const { speed = 5, up = 0, gravity = 6, life = 0.8, size = 0.16, spread = 0.2, drag = 1.5, dir } = b;
    for (let n = 0; n < b.count; n++) {
      const i = this.next; this.next = (this.next + 1) % MAX;
      const th = rand(0, Math.PI * 2), y = rand(-1, 1), r = Math.sqrt(1 - y * y), s = speed * rand(0.3, 1);
      this.pos.set([b.at.x + rand(-spread, spread), b.at.y + rand(-spread, spread), b.at.z + rand(-spread, spread)], i * 3);
      this.vel.set([r * Math.cos(th) * s + (dir?.x ?? 0), y * s + up + (dir?.y ?? 0), r * Math.sin(th) * s + (dir?.z ?? 0)], i * 3);
      const tint = rand(0.65, 1.15), l = life * rand(0.5, 1);
      this.col.set([this.c.r * tint, this.c.g * tint, this.c.b * tint], i * 3);
      this.info.set([l, l, gravity, drag, size * rand(0.5, 1.2)], i * 5);
    }
  }

  update(dt: number) {
    for (let i = 0; i < MAX; i++) {
      const life = this.info[i * 5];
      if (life <= 0) { this.look[i * 2 + 1] = 0; continue; }
      const left = Math.max(0, life - dt), t = left / this.info[i * 5 + 1], k = Math.exp(-this.info[i * 5 + 3] * dt);
      this.info[i * 5] = left;
      for (let a = 0; a < 3; a++) { this.vel[i * 3 + a] *= k; this.pos[i * 3 + a] += this.vel[i * 3 + a] * dt; }
      this.vel[i * 3 + 1] -= this.info[i * 5 + 2] * dt;
      if (this.pos[i * 3 + 1] < 0.03) { this.pos[i * 3 + 1] = 0.03; this.vel[i * 3 + 1] *= -0.3; }
      this.look[i * 2] = this.info[i * 5 + 4] * (0.4 + 0.6 * t);
      this.look[i * 2 + 1] = Math.min(1, t * 2);
    }
    for (const n of ['position', 'color', 'look']) this.points.geometry.attributes[n].needsUpdate = true;
  }
}

/** Short-lived meshes: each effect gets a 0-to-1 clock and cleans up after itself. */
export class Effects {
  readonly group = new THREE.Group();
  private live: { obj: THREE.Object3D; t: number; life: number; tick: (t: number, obj: THREE.Object3D) => void; end?: () => void }[] = [];

  add(obj: THREE.Object3D, life: number, tick: (t: number, obj: THREE.Object3D) => void, end?: () => void) {
    this.group.add(obj);
    tick(0, obj);
    this.live.push({ obj, t: 0, life, tick, end });
  }

  update(dt: number) {
    const finished = this.live.filter((e) => { e.t += dt; e.tick(Math.min(1, e.t / e.life), e.obj); return e.t >= e.life; });
    if (!finished.length) return;
    this.live = this.live.filter((e) => e.t < e.life);
    for (const e of finished) {
      this.group.remove(e.obj);
      e.obj.traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return;
        o.geometry.dispose();
        (Array.isArray(o.material) ? o.material : [o.material]).forEach((m: THREE.Material) => m.dispose());
      });
      e.end?.();
    }
  }
}

export const glow = (color: THREE.ColorRepresentation, strength = 1, opacity = 1) =>
  new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(strength), transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
