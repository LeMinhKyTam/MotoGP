import * as THREE from 'three';

interface Particle {
  active: boolean;
  life: number;
  maxLife: number;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  sizeStart: number;
  sizeEnd: number;
  color: THREE.Color;
  gravity: number;
}

export class ParticlePool {
  private readonly maxCount = 260;
  private readonly particles: Particle[] = [];
  private readonly positions: Float32Array;
  private readonly colors: Float32Array;
  private readonly sizes: Float32Array;
  private readonly geometry: THREE.BufferGeometry;
  private readonly material: THREE.ShaderMaterial;
  public readonly points: THREE.Points;
  private cursor = 0;

  constructor(spriteTex: THREE.CanvasTexture) {
    this.positions = new Float32Array(this.maxCount * 3);
    this.colors = new Float32Array(this.maxCount * 3);
    this.sizes = new Float32Array(this.maxCount);

    for (let i = 0; i < this.maxCount; i++) {
      this.particles.push({
        active: false,
        life: 0,
        maxLife: 1,
        pos: new THREE.Vector3(0, -999, 0),
        vel: new THREE.Vector3(),
        sizeStart: 0.2,
        sizeEnd: 1.0,
        color: new THREE.Color(1, 1, 1),
        gravity: 0,
      });
      this.positions[i * 3 + 1] = -999;
    }

    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    this.geometry.setAttribute('aColor', new THREE.BufferAttribute(this.colors, 3));
    this.geometry.setAttribute('aSize', new THREE.BufferAttribute(this.sizes, 1));

    this.material = new THREE.ShaderMaterial({
      uniforms: {
        uMap: { value: spriteTex },
      },
      vertexShader: /* glsl */ `
        attribute vec3 aColor;
        attribute float aSize;
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          vColor = aColor;
          vAlpha = aSize > 0.001 ? 1.0 : 0.0;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = clamp(aSize * (280.0 / max(-mv.z, 0.5)), 0.0, 64.0);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D uMap;
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          if (vAlpha < 0.01) discard;
          vec4 tex = texture2D(uMap, gl_PointCoord);
          if (tex.a < 0.04) discard;
          gl_FragColor = vec4(vColor, tex.a * 0.85);
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.NormalBlending,
    });

    this.points = new THREE.Points(this.geometry, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 20;
  }

  private spawn(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    life: number,
    sizeStart: number,
    sizeEnd: number,
    r: number,
    g: number,
    b: number,
    gravity: number
  ) {
    const p = this.particles[this.cursor];
    this.cursor = (this.cursor + 1) % this.maxCount;
    p.active = true;
    p.life = 0;
    p.maxLife = life;
    p.pos.set(x, y, z);
    p.vel.set(vx, vy, vz);
    p.sizeStart = sizeStart;
    p.sizeEnd = sizeEnd;
    p.color.setRGB(r, g, b);
    p.gravity = gravity;
  }

  emitSpark(pos: THREE.Vector3, forwardVel: THREE.Vector3, count = 2) {
    for (let i = 0; i < count; i++) {
      this.spawn(
        pos.x + (Math.random() - 0.5) * 0.08,
        pos.y + 0.04,
        pos.z + (Math.random() - 0.5) * 0.08,
        -forwardVel.x * (0.18 + Math.random() * 0.25) + (Math.random() - 0.5) * 3.5,
        1.1 + Math.random() * 2.8,
        -forwardVel.z * (0.18 + Math.random() * 0.25) + (Math.random() - 0.5) * 3.5,
        0.16 + Math.random() * 0.22,
        0.22,
        0.04,
        1.0,
        0.72 + Math.random() * 0.25,
        0.18,
        9.8
      );
    }
  }

  emitDust(pos: THREE.Vector3, isGravel: boolean, intensity: number) {
    const count = intensity > 0.6 ? 2 : 1;
    for (let i = 0; i < count; i++) {
      const r = isGravel ? 0.72 : 0.42;
      const g = isGravel ? 0.65 : 0.49;
      const b = isGravel ? 0.52 : 0.30;
      this.spawn(
        pos.x + (Math.random() - 0.5) * 0.25,
        pos.y + 0.1,
        pos.z + (Math.random() - 0.5) * 0.25,
        (Math.random() - 0.5) * 2.2,
        0.8 + Math.random() * 2.2,
        (Math.random() - 0.5) * 2.2,
        0.42 + Math.random() * 0.38,
        0.45 * (0.6 + intensity * 0.6),
        1.75 * (0.6 + intensity * 0.6),
        r,
        g,
        b,
        -0.5
      );
    }
  }

  emitKneeDust(pos: THREE.Vector3, forwardVel: THREE.Vector3) {
    // Subtle soft road dust puffs when dragging knee slider (no sparks)
    this.spawn(
      pos.x + (Math.random() - 0.5) * 0.1,
      Math.max(0.05, pos.y + 0.03),
      pos.z + (Math.random() - 0.5) * 0.1,
      -forwardVel.x * (0.06 + Math.random() * 0.08) + (Math.random() - 0.5) * 0.9,
      0.28 + Math.random() * 0.55,
      -forwardVel.z * (0.06 + Math.random() * 0.08) + (Math.random() - 0.5) * 0.9,
      0.26 + Math.random() * 0.2,
      0.16,
      0.56,
      0.78,
      0.75,
      0.69,
      -0.25
    );
  }

  emitExhaustPuff(pos: THREE.Vector3, backDir: THREE.Vector3) {
    for (let i = 0; i < 3; i++) {
      this.spawn(
        pos.x,
        pos.y,
        pos.z,
        backDir.x * (2.5 + Math.random() * 2.0) + (Math.random() - 0.5) * 0.8,
        0.3 + Math.random() * 0.5,
        backDir.z * (2.5 + Math.random() * 2.0) + (Math.random() - 0.5) * 0.8,
        0.22 + Math.random() * 0.16,
        0.22,
        0.7,
        0.85,
        0.82,
        0.78,
        -0.4
      );
    }
  }

  emitTireSmoke(pos: THREE.Vector3) {
    this.spawn(
      pos.x + (Math.random() - 0.5) * 0.18,
      pos.y + 0.08,
      pos.z + (Math.random() - 0.5) * 0.18,
      (Math.random() - 0.5) * 1.4,
      0.4 + Math.random() * 1.1,
      (Math.random() - 0.5) * 1.4,
      0.38 + Math.random() * 0.25,
      0.35,
      1.3,
      0.82,
      0.82,
      0.85,
      -0.3
    );
  }

  update(dt: number) {
    for (let i = 0; i < this.maxCount; i++) {
      const p = this.particles[i];
      if (!p.active) {
        this.sizes[i] = 0;
        continue;
      }
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.active = false;
        this.sizes[i] = 0;
        this.positions[i * 3 + 1] = -999;
        continue;
      }
      p.vel.y -= p.gravity * dt;
      p.pos.addScaledVector(p.vel, dt);
      const t = p.life / p.maxLife;
      const fade = 1.0 - t;
      this.positions[i * 3] = p.pos.x;
      this.positions[i * 3 + 1] = p.pos.y;
      this.positions[i * 3 + 2] = p.pos.z;
      this.sizes[i] = THREE.MathUtils.lerp(p.sizeStart, p.sizeEnd, t) * (t < 0.1 ? t * 10 : fade);
      this.colors[i * 3] = p.color.r * (0.65 + 0.35 * fade);
      this.colors[i * 3 + 1] = p.color.g * (0.65 + 0.35 * fade);
      this.colors[i * 3 + 2] = p.color.b * (0.65 + 0.35 * fade);
    }

    (this.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (this.geometry.attributes.aColor as THREE.BufferAttribute).needsUpdate = true;
    (this.geometry.attributes.aSize as THREE.BufferAttribute).needsUpdate = true;
  }

  dispose() {
    this.geometry.dispose();
    this.material.dispose();
  }
}
