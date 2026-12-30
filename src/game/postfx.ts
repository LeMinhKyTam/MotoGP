import * as THREE from 'three';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

/** Subtle edge-weighted radial speed motion blur pass driven by real bike velocity */
export const SpeedMotionBlurShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    strength: { value: 0.0 },
    center: { value: new THREE.Vector2(0.5, 0.48) },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float strength;
    uniform vec2 center;
    varying vec2 vUv;
    void main() {
      if (strength <= 0.001) {
        gl_FragColor = texture2D(tDiffuse, vUv);
        return;
      }
      vec2 dir = vUv - center;
      float dist = length(dir);
      // Keep bike, rider & apex razor crisp; streak smoothly toward outer viewport edges only
      float edgeMask = smoothstep(0.24, 0.78, dist);
      vec2 stepUv = dir * strength * edgeMask * 0.013;
      if (length(stepUv) <= 0.00015) {
        gl_FragColor = texture2D(tDiffuse, vUv);
        return;
      }
      vec4 sum = vec4(0.0);
      sum += texture2D(tDiffuse, vUv) * 0.20;
      sum += texture2D(tDiffuse, clamp(vUv - stepUv * 0.5, 0.0, 1.0)) * 0.16;
      sum += texture2D(tDiffuse, clamp(vUv - stepUv * 1.0, 0.0, 1.0)) * 0.14;
      sum += texture2D(tDiffuse, clamp(vUv - stepUv * 1.5, 0.0, 1.0)) * 0.12;
      sum += texture2D(tDiffuse, clamp(vUv - stepUv * 2.0, 0.0, 1.0)) * 0.10;
      sum += texture2D(tDiffuse, clamp(vUv - stepUv * 2.5, 0.0, 1.0)) * 0.08;
      sum += texture2D(tDiffuse, clamp(vUv - stepUv * 3.0, 0.0, 1.0)) * 0.07;
      sum += texture2D(tDiffuse, clamp(vUv - stepUv * 3.5, 0.0, 1.0)) * 0.055;
      sum += texture2D(tDiffuse, clamp(vUv - stepUv * 4.0, 0.0, 1.0)) * 0.042;
      sum += texture2D(tDiffuse, clamp(vUv - stepUv * 4.6, 0.0, 1.0)) * 0.033;
      gl_FragColor = sum;
    }
  `,
};

/** Filmic color grading + subtle clamped unsharp mask + gentle vignette pass tuned per weather preset */
export const ColorGradeShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    resolution: { value: new THREE.Vector2(1280, 720) },
    sharpness: { value: 0.16 },
    tint: { value: new THREE.Color(1.03, 1.0, 0.96) },
    contrast: { value: 1.06 },
    saturation: { value: 1.1 },
    vignette: { value: 0.22 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform vec2 resolution;
    uniform float sharpness;
    uniform vec3 tint;
    uniform float contrast;
    uniform float saturation;
    uniform float vignette;
    varying vec2 vUv;
    void main() {
      vec4 base = texture2D(tDiffuse, vUv);
      vec3 col = base.rgb;

      // Subtle clamped 5-tap unsharp mask for razor-crisp bike decals, carbon & asphalt grain
      if (sharpness > 0.001) {
        vec2 px = 1.0 / max(resolution, vec2(1.0));
        vec3 n = texture2D(tDiffuse, vUv + vec2(0.0, px.y)).rgb;
        vec3 s = texture2D(tDiffuse, vUv - vec2(0.0, px.y)).rgb;
        vec3 e = texture2D(tDiffuse, vUv + vec2(px.x, 0.0)).rgb;
        vec3 w = texture2D(tDiffuse, vUv - vec2(px.x, 0.0)).rgb;
        vec3 blur = (n + s + e + w) * 0.25;
        vec3 detail = clamp(col - blur, vec3(-0.08), vec3(0.08));
        col = max(col + detail * sharpness, 0.0);
      }

      // Gentle filmic S-curve + contrast balance
      vec3 sCurve = col * col * (3.0 - 2.0 * clamp(col, 0.0, 1.0));
      col = mix(col, sCurve, 0.14);
      col = (col - 0.5) * contrast + 0.5;
      col = max(col, 0.0);

      // Clean saturation richness
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(luma), col, saturation);

      // Weather mood color tint
      col *= tint;

      // Soft cinematic lens vignette
      vec2 p = vUv - 0.5;
      float r2 = dot(p, p);
      float vig = 1.0 - smoothstep(0.24, 0.82, r2) * vignette;
      col *= vig;

      gl_FragColor = vec4(col, base.a);
    }
  `,
};

export function createMotionBlurPass(): ShaderPass {
  return new ShaderPass(SpeedMotionBlurShader);
}

export function createColorGradePass(): ShaderPass {
  return new ShaderPass(ColorGradeShader);
}
