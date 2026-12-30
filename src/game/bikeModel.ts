import * as THREE from 'three';
import { BIKE_MODELS, type BikeModelId } from './bikes';
import type { ProceduralTextureSet } from './textures';
import {
  DEFAULT_LOADOUT,
  EXHAUST_SPECS,
  LIVERIES,
  WINDSCREEN_SPECS,
  type BikeLoadout,
  type ExhaustUpgrade,
  type LiveryConfig,
  type LiveryId,
} from './types';

export interface BikeAnimationState {
  leanRad: number; // + = right lean, - = left lean
  pitchRad: number; // + = nose dive (brake), - = wheelie / squat
  steerRad: number; // visual handlebar angle
  wheelSpinRad: number;
  suspensionY: number;
  speedKmh: number;
  rpm: number;
  maxRpm: number;
  redlineRpm: number;
  gear: number;
  brakeIntensity: number; // 0..1
  throttle: number;
  backfireIntensity?: number; // 0..1 exhaust flame pop
  time?: number; // elapsed seconds for heat-haze shimmer
  crashed?: boolean;
  crashProgress?: number; // 0..1
  crashSide?: number; // +1 right, -1 left
  invulnTimer?: number;
}

export interface SuperbikeRig {
  root: THREE.Group;
  leanPivot: THREE.Group;
  chassisPivot: THREE.Group;
  cockpitAnchor: THREE.Object3D;
  exhaustAnchor: THREE.Object3D;
  rearTireAnchor: THREE.Object3D;
  leftKneeAnchor: THREE.Object3D;
  rightKneeAnchor: THREE.Object3D;
  setBikeModel: (modelId: BikeModelId) => void;
  setLivery: (liveryId: LiveryId) => void;
  setLoadout: (loadout: BikeLoadout) => void;
  setRiderVisible: (visible: boolean) => void;
  setHeadlightOn: (on: boolean) => void;
  updateVisuals: (state: BikeAnimationState, isCockpit: boolean, updateDash: boolean) => void;
  dispose: () => void;
}

/** Connects two exact 3D points with a box strut — mathematically guarantees zero gap/float! */
function addStrutBetween(
  parent: THREE.Object3D,
  a: THREE.Vector3,
  b: THREE.Vector3,
  widthX: number,
  heightY: number,
  mat: THREE.Material,
  track: <T extends { dispose: () => void }>(d: T) => T,
  castShadow = true
): THREE.Mesh {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = dir.length();
  const geo = track(new THREE.BoxGeometry(widthX, heightY, len));
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.addVectors(a, b).multiplyScalar(0.5);
  mesh.lookAt(b);
  mesh.castShadow = castShadow;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

/** Connects two exact 3D points with a cylindrical tube — mathematically aligned! */
function addCylBetween(
  parent: THREE.Object3D,
  a: THREE.Vector3,
  b: THREE.Vector3,
  radiusA: number,
  radiusB: number,
  mat: THREE.Material,
  track: <T extends { dispose: () => void }>(d: T) => T,
  segs = 14,
  castShadow = true
): THREE.Mesh {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = dir.length();
  // Cylinder default axis is +Y; rotateX(+PI/2) puts radiusTop at +Z (target b) and radiusBottom at -Z (start a)
  const geo = track(new THREE.CylinderGeometry(radiusB, radiusA, len, segs));
  geo.rotateX(Math.PI * 0.5);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.addVectors(a, b).multiplyScalar(0.5);
  mesh.lookAt(b);
  mesh.castShadow = castShadow;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function makeTftDashCanvas(): [HTMLCanvasElement, CanvasRenderingContext2D, THREE.CanvasTexture] {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 512;
  const ctx = c.getContext('2d')!;
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return [c, ctx, tex];
}

function makeExhaustBrandDecal(brandText: string, bgHex: string, fgHex: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = bgHex;
  ctx.fillRect(0, 0, 256, 64);
  ctx.strokeStyle = fgHex;
  ctx.lineWidth = 4;
  ctx.strokeRect(4, 4, 248, 56);
  ctx.fillStyle = fgHex;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'italic 900 28px "Bahnschrift", "Arial Narrow", sans-serif';
  ctx.fillText(brandText, 128, 34);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Sculpted Zero Gravity Corsa / MotoGP high double-bubble racing windscreen parts */
function buildCorsaWindscreenParts(): {
  shellGeo: THREE.BufferGeometry;
  fritGeo: THREE.BufferGeometry;
  trimGeo: THREE.TubeGeometry;
  boltPositions: THREE.Vector3[];
} {
  const segU = 28;
  const segV = 18;

  // Evaluates exact 3D point on the compound-curved Corsa double-bubble surface
  const evalPoint = (u: number, v: number, normalOffset = 0): THREE.Vector3 => {
    const nu = u * 2 - 1; // -1..+1
    const absU = Math.abs(nu);

    // Wide cheek wrap at base -> graceful bullet/ogive arch tapering smoothly into MotoGP crown
    const archTaper = Math.pow(Math.max(0, 1 - Math.pow(v, 1.55)), 0.56);
    const halfWidth = THREE.MathUtils.lerp(0.068, 0.215, archTaper);
    const x = nu * halfWidth;

    // Outer nose curve wraps sharply BACK around the fairing sides
    const baseWrap = Math.pow(absU, 1.75) * 0.145 * (1 - v * 0.58);
    // Primary smooth lateral dome + signature raised central "double-bubble" Corsa aero crown
    const primaryDome = Math.pow(Math.max(0, Math.cos(nu * Math.PI * 0.5)), 0.72) * 0.088;
    const bubbleMaskU = Math.max(0, 1 - Math.pow(absU / 0.64, 2.1));
    const bubbleMaskV = Math.sin(Math.pow(v, 0.82) * Math.PI);
    const corsaBubble = bubbleMaskU * bubbleMaskU * bubbleMaskV * 0.046;

    // Stepped steep nose rake sweeping back into a curved high aero lip
    const heightRise = Math.pow(v, 0.9) * 0.305 + primaryDome * 0.62 + corsaBubble * 0.85;
    const sideDrop = Math.pow(absU, 2.0) * 0.042 * (1 - v * 0.4);
    const y = heightRise - sideDrop + normalOffset * 0.6;

    // Sweeps sharply back over the cockpit with a slight upturned spoiler kick at very top edge
    const lipKick = v > 0.85 ? Math.pow((v - 0.85) / 0.15, 2) * 0.012 : 0;
    const z = -Math.pow(v, 1.08) * 0.275 - baseWrap + (primaryDome * 0.28 + corsaBubble * 0.55) - lipKick + normalOffset * 0.8;
    return new THREE.Vector3(x, y, z);
  };

  const buildGrid = (vMin: number, vMax: number, rows: number, normalOffset: number) => {
    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    for (let iv = 0; iv <= rows; iv++) {
      const t = iv / rows;
      const v = THREE.MathUtils.lerp(vMin, vMax, t);
      for (let iu = 0; iu <= segU; iu++) {
        const u = iu / segU;
        const p = evalPoint(u, v, normalOffset);
        positions.push(p.x, p.y, p.z);
        uvs.push(u, v);
      }
    }
    const stride = segU + 1;
    for (let iv = 0; iv < rows; iv++) {
      for (let iu = 0; iu < segU; iu++) {
        const a = iv * stride + iu;
        const b = a + 1;
        const c = a + stride;
        const d = c + 1;
        indices.push(a, b, d, a, d, c);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  };

  // Full translucent polycarbonate/iridium shell
  const shellGeo = buildGrid(0.0, 1.0, segV, 0.0);
  // Matte-black silk-screened lower ceramic frit skirt hiding cockpit wiring/mount tabs
  const fritGeo = buildGrid(0.0, 0.23, 5, -0.0022);

  // Continuous matte-black rubber perimeter trim gasket (left edge -> arched top -> right edge)
  const rimPts: THREE.Vector3[] = [];
  for (let iv = 0; iv <= 12; iv++) rimPts.push(evalPoint(0.0, iv / 12, 0.0));
  for (let iu = 1; iu <= 16; iu++) rimPts.push(evalPoint(iu / 16, 1.0, 0.0));
  for (let iv = 11; iv >= 0; iv--) rimPts.push(evalPoint(1.0, iv / 12, 0.0));
  const rimCurve = new THREE.CatmullRomCurve3(rimPts);
  const trimGeo = new THREE.TubeGeometry(rimCurve, 56, 0.0046, 6, false);

  // 6 titanium wellnut mounting bolts tucked along the lower side cheeks
  const boltPositions: THREE.Vector3[] = [
    evalPoint(0.055, 0.05, 0.004),
    evalPoint(0.075, 0.13, 0.004),
    evalPoint(0.11, 0.21, 0.004),
    evalPoint(0.945, 0.05, 0.004),
    evalPoint(0.925, 0.13, 0.004),
    evalPoint(0.89, 0.21, 0.004),
  ];

  return { shellGeo, fritGeo, trimGeo, boltPositions };
}

function makeHeatHazeTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 6, 64, 64, 60);
  grad.addColorStop(0.0, 'rgba(255, 226, 188, 0.26)');
  grad.addColorStop(0.45, 'rgba(255, 200, 145, 0.11)');
  grad.addColorStop(1.0, 'rgba(255, 190, 130, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeNumberDecal(numStr: string, bgHex: string, fgHex: string, accentHex: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 160;
  c.height = 112;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = bgHex;
  ctx.fillRect(0, 0, 160, 112);
  ctx.fillStyle = accentHex;
  ctx.fillRect(0, 0, 160, 12);
  ctx.fillRect(0, 100, 160, 12);
  ctx.fillStyle = fgHex;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'italic 900 72px "Bahnschrift", "Arial Narrow", sans-serif';
  ctx.fillText(numStr, 80, 59);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Side fairing manufacturer livery decal drawn on exact matching UV bounds so zero edges protrude */
function makeFairingSponsorDecal(
  brand: string,
  modelLine: string,
  primaryHex: string,
  secondaryHex: string,
  accentHex: string,
  numStr: string,
  modelId?: BikeModelId
): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 512, 256);

  if (modelId === 'bmw_s1000rr') {
    // Classic BMW M tri-color diagonal slash bands
    ctx.fillStyle = '#38bdf8';
    ctx.beginPath();
    ctx.moveTo(0, 120); ctx.lineTo(512, 62); ctx.lineTo(512, 94); ctx.lineTo(0, 152);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#0066b1';
    ctx.beginPath();
    ctx.moveTo(0, 154); ctx.lineTo(512, 96); ctx.lineTo(512, 128); ctx.lineTo(0, 186);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#e11d2f';
    ctx.beginPath();
    ctx.moveTo(0, 188); ctx.lineTo(512, 130); ctx.lineTo(512, 156); ctx.lineTo(0, 214);
    ctx.closePath(); ctx.fill();
  } else if (modelId === 'honda_cbr1000rrr') {
    // HRC Grand Prix blue & white racing sweep
    ctx.fillStyle = '#0c3da3';
    ctx.beginPath();
    ctx.moveTo(0, 118); ctx.lineTo(512, 58); ctx.lineTo(512, 114); ctx.lineTo(0, 174);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(0, 176); ctx.lineTo(512, 116); ctx.lineTo(512, 146); ctx.lineTo(0, 206);
    ctx.closePath(); ctx.fill();
  } else if (modelId === 'yamaha_r1') {
    // Yamaha Racing Blue cyan slash + speed block
    ctx.fillStyle = '#111827';
    ctx.beginPath();
    ctx.moveTo(0, 120); ctx.lineTo(512, 72); ctx.lineTo(512, 136); ctx.lineTo(0, 184);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#38bdf8';
    ctx.beginPath();
    ctx.moveTo(0, 186); ctx.lineTo(512, 138); ctx.lineTo(512, 158); ctx.lineTo(0, 206);
    ctx.closePath(); ctx.fill();
  } else if (modelId === 'ducati_v4s') {
    // Ducati Panigale V4 Italian tricolore accent bar
    ctx.fillStyle = 'rgba(255,255,255,0.95)';
    ctx.beginPath();
    ctx.moveTo(0, 120); ctx.lineTo(512, 70); ctx.lineTo(512, 124); ctx.lineTo(0, 176);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#009246';
    ctx.fillRect(0, 178, 172, 16);
    ctx.fillStyle = '#f1f5f9';
    ctx.fillRect(172, 178, 168, 16);
    ctx.fillStyle = '#ce2b37';
    ctx.fillRect(340, 178, 172, 16);
  } else {
    ctx.fillStyle = 'rgba(255,255,255,0.94)';
    ctx.beginPath();
    ctx.moveTo(0, 112); ctx.lineTo(512, 66); ctx.lineTo(512, 128); ctx.lineTo(0, 178);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = accentHex;
    ctx.beginPath();
    ctx.moveTo(0, 182); ctx.lineTo(512, 132); ctx.lineTo(512, 154); ctx.lineTo(0, 206);
    ctx.closePath(); ctx.fill();
  }

  // Dark upper wordmark strip
  ctx.fillStyle = 'rgba(12,16,22,0.92)';
  ctx.beginPath();
  ctx.moveTo(20, 42);
  ctx.lineTo(465, 8);
  ctx.lineTo(452, 68);
  ctx.lineTo(10, 104);
  ctx.closePath();
  ctx.fill();

  ctx.save();
  ctx.translate(235, 56);
  ctx.rotate(-0.075);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'italic 900 44px "Bahnschrift", "Arial Narrow", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(brand, -78, 0);
  ctx.fillStyle = accentHex === '#ffffff' ? '#f59e0b' : accentHex;
  ctx.font = 'italic 800 28px "Bahnschrift", "Arial Narrow", sans-serif';
  ctx.fillText(modelLine, 92, 2);
  ctx.restore();

  // Mid sponsor strip
  const midDark = modelId === 'yamaha_r1';
  ctx.save();
  ctx.translate(256, 126);
  ctx.rotate(-0.09);
  ctx.fillStyle = midDark ? '#f8fafc' : '#0f172a';
  ctx.font = 'italic 900 25px "Bahnschrift", "Arial Narrow", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(
    modelId === 'ducati_v4s'
      ? 'BREMBO  ·  ÖHLINS  ·  AKRAPOVIC'
      : modelId === 'yamaha_r1'
        ? 'GYTR  ·  YAMALUBE  ·  AKRAPOVIC'
        : modelId === 'bmw_s1000rr'
          ? 'M MOTORSPORT  ·  BREMBO'
          : 'HRC  ·  SHOWA  ·  BREMBO',
    0,
    0
  );
  ctx.restore();

  // Lower micro badge row
  ctx.fillStyle = primaryHex === '#f1f5f9' ? secondaryHex : 'rgba(248,250,252,0.92)';
  ctx.font = 'bold 17px "Bahnschrift", monospace';
  ctx.textAlign = 'left';
  ctx.fillText(`RACE SPEC  #${numStr}  1000CC`, 24, 228);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function makeBellyPanDecal(accentHex: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 96;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = 'rgba(16,20,26,0.95)';
  ctx.fillRect(0, 0, 512, 96);
  ctx.fillStyle = accentHex;
  ctx.fillRect(0, 0, 512, 8);
  ctx.fillRect(0, 88, 512, 8);

  ctx.fillStyle = '#f8fafc';
  ctx.font = 'italic 900 32px "Bahnschrift", "Arial Narrow", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('CORSAC  ·  VALE OIL  ·  CHRONO', 256, 49);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeSuitPatchDecal(numStr: string, accentHex: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 192;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#0e1117';
  ctx.fillRect(0, 0, 256, 192);
  // Diagonal race speed chevrons
  ctx.fillStyle = accentHex;
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(256, 0); ctx.lineTo(256, 26); ctx.lineTo(0, 56); ctx.closePath(); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.92)';
  ctx.beginPath(); ctx.moveTo(0, 152); ctx.lineTo(256, 134); ctx.lineTo(256, 192); ctx.lineTo(0, 192); ctx.closePath(); ctx.fill();

  ctx.fillStyle = '#ffffff';
  ctx.font = 'italic 900 28px "Bahnschrift", "Arial Narrow", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('APEX · GP', 128, 34);
  ctx.fillStyle = accentHex;
  ctx.font = 'italic 900 78px "Bahnschrift", monospace';
  ctx.fillText(numStr, 128, 96);
  ctx.fillStyle = '#0f172a';
  ctx.font = 'italic 900 20px "Bahnschrift", sans-serif';
  ctx.fillText('CORSAC  ·  BREMBO', 128, 166);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeSuitSponsorStripDecal(textA: string, textB: string, accentHex: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 96;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#0f141c';
  ctx.fillRect(0, 0, 256, 96);
  ctx.fillStyle = accentHex;
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(256, 0); ctx.lineTo(232, 16); ctx.lineTo(0, 16); ctx.closePath(); ctx.fill();
  ctx.fillStyle = accentHex;
  ctx.fillRect(0, 82, 256, 14);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'italic 900 28px "Bahnschrift", "Arial Narrow", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(textA, 128, 38);
  ctx.fillStyle = '#e2e8f0';
  ctx.font = 'italic 800 18px "Bahnschrift", sans-serif';
  ctx.fillText(textB, 128, 66);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeHelmetLiveryDecal(brand: string, numStr: string, primaryHex: string, accentHex: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = primaryHex;
  ctx.fillRect(0, 0, 512, 256);

  // Aggressive angular MotoGP racing slashes
  ctx.fillStyle = '#11151d';
  ctx.beginPath(); ctx.moveTo(0, 140); ctx.lineTo(180, 60); ctx.lineTo(332, 60); ctx.lineTo(512, 140); ctx.lineTo(512, 256); ctx.lineTo(0, 256); ctx.closePath(); ctx.fill();

  ctx.fillStyle = accentHex;
  ctx.beginPath(); ctx.moveTo(0, 108); ctx.lineTo(210, 28); ctx.lineTo(302, 28); ctx.lineTo(512, 108); ctx.lineTo(512, 134); ctx.lineTo(302, 54); ctx.lineTo(210, 54); ctx.lineTo(0, 134); ctx.closePath(); ctx.fill();

  ctx.fillStyle = '#ffffff';
  ctx.beginPath(); ctx.moveTo(195, 0); ctx.lineTo(317, 0); ctx.lineTo(286, 256); ctx.lineTo(226, 256); ctx.closePath(); ctx.fill();

  // Back/side helmet brand & race number
  ctx.fillStyle = '#0f172a';
  ctx.font = 'italic 900 44px "Bahnschrift", monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(numStr, 256, 178);

  ctx.fillStyle = '#f8fafc';
  ctx.font = 'italic 900 22px "Bahnschrift", sans-serif';
  ctx.fillText(brand, 108, 172);
  ctx.fillText('PISTA GP', 404, 172);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeTireSidewallDecal(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 256, 256);
  ctx.translate(128, 128);

  const r = 104;
  ctx.strokeStyle = 'rgba(245,158,11,0.85)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(0, 0, r, -0.45, 0.45);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, 0, r, Math.PI - 0.45, Math.PI + 0.45);
  ctx.stroke();

  ctx.fillStyle = 'rgba(248,250,252,0.88)';
  ctx.font = 'bold 17px "Bahnschrift", monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('CORSAC', 0, -r);
  ctx.rotate(Math.PI);
  ctx.fillText('SLICK R17', 0, -r);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeRadiatorTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#12151a';
  ctx.fillRect(0, 0, 128, 128);
  ctx.fillStyle = '#2d333d';
  for (let y = 0; y < 128; y += 8) ctx.fillRect(0, y, 128, 3);
  ctx.fillStyle = '#1d2229';
  for (let x = 0; x < 128; x += 6) ctx.fillRect(x, 0, 2, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

interface WheelAssembly {
  wheel: THREE.Group;
  spinGroup: THREE.Group;
  stockSpokes: THREE.Group;
  forgedSpokes: THREE.Group;
  carbonCover: THREE.Group;
  discMeshes: THREE.Mesh[];
  caliperMeshes: THREE.Mesh[];
  rimMesh: THREE.Mesh;
  hubMesh: THREE.Mesh;
}

function createWheelGroup(
  radius: number,
  tireWidth: number,
  tireMat: THREE.Material,
  rimMat: THREE.Material,
  rimAccentMat: THREE.Material,
  carbonMat: THREE.Material,
  goldMat: THREE.Material,
  discMat: THREE.Material,
  caliperMat: THREE.Material,
  sidewallMat: THREE.Material,
  isFront: boolean,
  disposables: Array<{ dispose: () => void }>
): WheelAssembly {
  const wheel = new THREE.Group();
  const spinGroup = new THREE.Group();
  wheel.add(spinGroup);

  const track = <T extends { dispose: () => void }>(d: T): T => {
    disposables.push(d);
    return d;
  };

  // Thick slick tire via TorusGeometry
  const tubeR = tireWidth * 0.48;
  const mainR = radius - tubeR * 0.85;
  const tireGeo = track(new THREE.TorusGeometry(mainR, tubeR, 16, 32));
  tireGeo.rotateY(Math.PI * 0.5);
  const tireMesh = new THREE.Mesh(tireGeo, tireMat);
  tireMesh.scale.set(isFront ? 1.08 : 1.24, 1, 1);
  tireMesh.castShadow = true;
  tireMesh.receiveShadow = true;
  spinGroup.add(tireMesh);

  // Outer alloy rim barrel
  const rimR = mainR - tubeR * 0.62;
  const rimGeo = track(new THREE.CylinderGeometry(rimR, rimR, tireWidth * 0.68, 24, 1, true));
  rimGeo.rotateZ(Math.PI * 0.5);
  const rimMesh = new THREE.Mesh(rimGeo, rimMat);
  spinGroup.add(rimMesh);

  // Rim pinstripe rings
  const rimStripeGeo = track(new THREE.TorusGeometry(rimR + 0.004, 0.0055, 6, 32));
  rimStripeGeo.rotateY(Math.PI * 0.5);
  const rsL = new THREE.Mesh(rimStripeGeo, rimAccentMat);
  rsL.position.x = tireWidth * 0.34;
  const rsR = new THREE.Mesh(rimStripeGeo, rimAccentMat);
  rsR.position.x = -tireWidth * 0.34;
  spinGroup.add(rsL, rsR);

  // Sidewall sponsor markings seated tightly against tire flank
  const swGeo = track(new THREE.PlaneGeometry(radius * 1.9, radius * 1.9));
  swGeo.rotateY(Math.PI * 0.5);
  const swOffset = isFront ? tubeR * 0.97 : tubeR * 1.26;
  const swL = new THREE.Mesh(swGeo, sidewallMat);
  swL.position.x = swOffset;
  const swR = new THREE.Mesh(swGeo, sidewallMat);
  swR.position.x = -swOffset;
  swR.rotation.y = Math.PI;
  spinGroup.add(swL, swR);

  // Center hub
  const hubGeo = track(new THREE.CylinderGeometry(0.056, 0.056, tireWidth * 0.72, 16));
  hubGeo.rotateZ(Math.PI * 0.5);
  const hubMesh = new THREE.Mesh(hubGeo, rimMat);
  spinGroup.add(hubMesh);

  // --- Spoke Set A: Stock 5-Pair Y-Spoke Alloy ---
  const stockSpokes = new THREE.Group();
  const spokeLen = rimR;
  const sGeo = track(new THREE.BoxGeometry(0.02, spokeLen, 0.024));
  for (let i = 0; i < 5; i++) {
    const baseAngle = (i / 5) * Math.PI * 2;
    for (const spread of [-0.14, 0.14]) {
      const sp = new THREE.Mesh(sGeo, rimMat);
      const a = baseAngle + spread;
      sp.position.set(0, Math.cos(a) * spokeLen * 0.49, Math.sin(a) * spokeLen * 0.49);
      sp.rotation.x = a;
      stockSpokes.add(sp);
    }
  }
  spinGroup.add(stockSpokes);

  // --- Spoke Set B: Forged 7-Spoke Magnesium Gold ---
  const forgedSpokes = new THREE.Group();
  const fGeo = track(new THREE.BoxGeometry(0.018, spokeLen, 0.017));
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    const sp = new THREE.Mesh(fGeo, goldMat);
    sp.position.set(0, Math.cos(a) * spokeLen * 0.5, Math.sin(a) * spokeLen * 0.5);
    sp.rotation.x = a;
    forgedSpokes.add(sp);
  }
  forgedSpokes.visible = false;
  spinGroup.add(forgedSpokes);

  // --- Spoke Set C: Carbon Aero Wheel Cover ---
  const carbonCover = new THREE.Group();
  const coverGeo = track(new THREE.CylinderGeometry(rimR * 0.98, rimR * 0.98, tireWidth * 0.48, 24));
  coverGeo.rotateZ(Math.PI * 0.5);
  const coverMesh = new THREE.Mesh(coverGeo, carbonMat);
  carbonCover.add(coverMesh);
  const cAccentGeo = track(new THREE.RingGeometry(rimR * 0.56, rimR * 0.64, 24));
  cAccentGeo.rotateY(Math.PI * 0.5);
  const caL = new THREE.Mesh(cAccentGeo, rimAccentMat);
  caL.position.x = tireWidth * 0.244;
  const caR = new THREE.Mesh(cAccentGeo, rimAccentMat);
  caR.position.x = -tireWidth * 0.244;
  caR.rotation.y = Math.PI;
  carbonCover.add(caL, caR);
  carbonCover.visible = false;
  spinGroup.add(carbonCover);

  // Brake discs & calipers
  const discMeshes: THREE.Mesh[] = [];
  const caliperMeshes: THREE.Mesh[] = [];

  if (isFront) {
    const discGeo = track(new THREE.RingGeometry(0.088, 0.165, 28));
    discGeo.rotateY(Math.PI * 0.5);
    const dL = new THREE.Mesh(discGeo, discMat);
    dL.position.x = 0.07;
    const dR = new THREE.Mesh(discGeo, discMat);
    dR.position.x = -0.07;
    spinGroup.add(dL, dR);
    discMeshes.push(dL, dR);

    // Static radial brake calipers mounted cleanly to fork lower axle area
    const calGeo = track(new THREE.BoxGeometry(0.04, 0.088, 0.056));
    const calL = new THREE.Mesh(calGeo, caliperMat);
    calL.position.set(0.074, 0.04, -0.145);
    const calR = new THREE.Mesh(calGeo, caliperMat);
    calR.position.set(-0.074, 0.04, -0.145);
    wheel.add(calL, calR);
    caliperMeshes.push(calL, calR);
  } else {
    const discGeo = track(new THREE.RingGeometry(0.074, 0.132, 24));
    discGeo.rotateY(Math.PI * 0.5);
    const dR = new THREE.Mesh(discGeo, discMat);
    dR.position.x = -0.10;
    spinGroup.add(dR);
    discMeshes.push(dR);

    // Rear chain sprocket on LEFT (+X) side
    const sprGeo = track(new THREE.RingGeometry(0.058, 0.115, 24));
    sprGeo.rotateY(Math.PI * 0.5);
    const spr = new THREE.Mesh(sprGeo, goldMat);
    spr.position.x = 0.118;
    spinGroup.add(spr);

    const calGeo = track(new THREE.BoxGeometry(0.036, 0.06, 0.05));
    const cal = new THREE.Mesh(calGeo, caliperMat);
    cal.position.set(-0.10, 0.09, -0.06);
    wheel.add(cal);
    caliperMeshes.push(cal);
  }

  return {
    wheel,
    spinGroup,
    stockSpokes,
    forgedSpokes,
    carbonCover,
    discMeshes,
    caliperMeshes,
    rimMesh,
    hubMesh,
  };
}

export function createSuperbikeRig(
  textures: ProceduralTextureSet,
  initialLivery: LiveryId,
  isPlayer: boolean,
  initialLoadout: BikeLoadout = DEFAULT_LOADOUT,
  initialModel: BikeModelId = 'ducati_v4s'
): SuperbikeRig {
  const disposables: Array<{ dispose: () => void }> = [];
  const track = <T extends { dispose: () => void }>(d: T): T => {
    disposables.push(d);
    return d;
  };
  let currentModelId: BikeModelId = initialModel;
  let currentWindscreenHeightScale = (WINDSCREEN_SPECS[initialLoadout.windscreen] ?? WINDSCREEN_SPECS.smoked).heightScale;

  const root = new THREE.Group();
  const leanPivot = new THREE.Group();
  const chassisPivot = new THREE.Group();
  // Chassis origin at y=0.34 => ground line is exactly y = -0.34!
  chassisPivot.position.y = 0.34;
  root.add(leanPivot);
  leanPivot.add(chassisPivot);

  // --- Contact Shadow Plane ---
  const shadowGeo = track(new THREE.PlaneGeometry(1.15, 2.55));
  shadowGeo.rotateX(-Math.PI * 0.5);
  const shadowMat = track(
    new THREE.MeshBasicMaterial({
      map: textures.contactShadow,
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    })
  );
  const shadowMesh = new THREE.Mesh(shadowGeo, shadowMat);
  shadowMesh.position.y = 0.02;
  root.add(shadowMesh);

  // --- PBR Materials ---
  const liv0: LiveryConfig = LIVERIES[initialLivery];

  const primaryMat = track(
    new THREE.MeshPhysicalMaterial({
      color: liv0.primary,
      metalness: liv0.metalness,
      roughness: liv0.roughness,
      clearcoat: liv0.clearcoat,
      clearcoatRoughness: 0.08,
    })
  );
  const accentMat = track(
    new THREE.MeshPhysicalMaterial({
      color: liv0.accent,
      metalness: 0.35,
      roughness: 0.22,
      clearcoat: 1.0,
    })
  );
  const carbonMat = track(
    new THREE.MeshStandardMaterial({
      map: textures.carbonAlbedo,
      roughnessMap: textures.carbonRoughness,
      roughness: 0.42,
      metalness: 0.28,
    })
  );
  const aluminumMat = track(
    new THREE.MeshStandardMaterial({
      map: textures.brushedMetal,
      color: BIKE_MODELS[initialModel].frameColor,
      metalness: 0.9,
      roughness: 0.24,
    })
  );
  const darkMetalMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x20242c,
      metalness: 0.8,
      roughness: 0.4,
    })
  );
  const goldMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xdca538,
      metalness: 0.92,
      roughness: 0.22,
    })
  );
  const forkMat = track(
    new THREE.MeshStandardMaterial({
      color: BIKE_MODELS[initialModel].forkColor,
      metalness: 0.92,
      roughness: 0.22,
    })
  );
  const titaniumMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xb2a89c,
      metalness: 0.92,
      roughness: 0.25,
    })
  );
  const bluedTipMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x4b74b8,
      metalness: 0.94,
      roughness: 0.18,
    })
  );
  const exhaustBoreMat = track(
    new THREE.MeshBasicMaterial({
      color: 0x050608,
    })
  );
  const tireMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x181a1e,
      roughness: 0.88,
      metalness: 0.05,
    })
  );
  const rimMat = track(
    new THREE.MeshStandardMaterial({
      color: liv0.wheelRim,
      metalness: 0.78,
      roughness: 0.26,
    })
  );
  const rimAccentMat = track(
    new THREE.MeshStandardMaterial({
      color: liv0.accent,
      metalness: 0.4,
      roughness: 0.28,
    })
  );
  const sidewallTex = track(makeTireSidewallDecal());
  const sidewallMat = track(
    new THREE.MeshBasicMaterial({
      map: sidewallTex,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
  );
  const radiatorTex = track(makeRadiatorTexture());
  const radiatorMat = track(
    new THREE.MeshStandardMaterial({
      map: radiatorTex,
      metalness: 0.65,
      roughness: 0.5,
    })
  );
  const discMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xbec5cf,
      metalness: 0.95,
      roughness: 0.3,
      side: THREE.DoubleSide,
    })
  );
  const caliperMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xc9962c,
      metalness: 0.85,
      roughness: 0.24,
    })
  );
  const glassMat = track(
    new THREE.MeshPhysicalMaterial({
      color: 0x141a24,
      roughness: 0.05,
      metalness: 0.15,
      transparent: true,
      opacity: 0.58,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      side: THREE.DoubleSide,
    })
  );
  const headlightMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0xeef5ff,
      emissiveIntensity: 2.0,
      roughness: 0.1,
    })
  );
  const tailLightMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x6b0b0e,
      emissive: 0xff1e24,
      emissiveIntensity: 1.1,
      roughness: 0.18,
    })
  );
  const seatMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x181a1d,
      roughness: 0.9,
      metalness: 0.0,
    })
  );
  const suitPrimaryMat = track(
    new THREE.MeshStandardMaterial({
      color: liv0.suitPrimary,
      roughness: 0.62,
      metalness: 0.08,
    })
  );
  const suitAccentMat = track(
    new THREE.MeshStandardMaterial({
      color: liv0.suitAccent,
      roughness: 0.48,
      metalness: 0.12,
    })
  );
  const helmetMat = track(
    new THREE.MeshPhysicalMaterial({
      color: liv0.primary,
      roughness: 0.16,
      metalness: 0.3,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
    })
  );
  const visorMat = track(
    new THREE.MeshPhysicalMaterial({
      color: 0x0b0f18,
      metalness: 0.85,
      roughness: 0.06,
      clearcoat: 1.0,
    })
  );

  const mod0 = BIKE_MODELS[initialModel];
  // Dynamic Decal Textures
  let numberTex = track(makeNumberDecal(mod0.number, '#f8fafc', '#111318', mod0.accentHex));
  const numberMat = track(new THREE.MeshStandardMaterial({ map: numberTex, roughness: 0.28, metalness: 0.05 }));

  let fairingDecalTex = track(
    makeFairingSponsorDecal(
      mod0.brand,
      mod0.shortName,
      mod0.primaryHex,
      mod0.secondaryHex,
      mod0.accentHex,
      mod0.number,
      initialModel
    )
  );
  const fairingDecalMat = track(
    new THREE.MeshStandardMaterial({
      map: fairingDecalTex,
      transparent: true,
      roughness: 0.22,
      metalness: 0.12,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    })
  );

  let bellyDecalTex = track(makeBellyPanDecal(mod0.accentHex));
  const bellyDecalMat = track(new THREE.MeshStandardMaterial({ map: bellyDecalTex, roughness: 0.34, metalness: 0.12 }));

  let suitPatchTex = track(makeSuitPatchDecal(mod0.number, mod0.accentHex));
  const suitPatchMat = track(new THREE.MeshStandardMaterial({ map: suitPatchTex, roughness: 0.44, metalness: 0.12 }));

  let suitSponsorTex = track(makeSuitSponsorStripDecal(mod0.brand, 'ÖHLINS · BREMBO', mod0.accentHex));
  const suitSponsorMat = track(new THREE.MeshStandardMaterial({ map: suitSponsorTex, roughness: 0.44, metalness: 0.12 }));

  let helmetLiveryTex = track(makeHelmetLiveryDecal(mod0.brand, mod0.number, mod0.primaryHex, mod0.accentHex));
  const helmetLiveryMat = track(
    new THREE.MeshPhysicalMaterial({
      map: helmetLiveryTex,
      roughness: 0.14,
      metalness: 0.28,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
    })
  );

  // =========================================================================
  // 1. 4 DRAMATICALLY DISTINCT SCULPTED MANUFACTURER BODYKITS
  //    Each bike has unique width, nose length, tank hump, tail angle & rear silhouette!
  // =========================================================================
  const makeSharpBodykit = (
    modelId: BikeModelId
  ): { group: THREE.Group; fairing: THREE.Mesh; tank: THREE.Mesh; tail: THREE.Mesh } => {
    const g = new THREE.Group();
    const fShape = new THREE.Shape();
    const tShape = new THREE.Shape();
    const tlShape = new THREE.Shape();
    let fDepth = 0.26;
    let fPosY = 0.25;
    let fPosZ = 0.19;
    let tDepth = 0.26;
    let tPosY = 0.48;
    let tPosZ = 0.11;
    let tlDepth = 0.16;
    let tlPosY = 0.56;
    let tlPosZ = -0.60;

    if (modelId === 'ducati_v4s') {
      // Panigale V4 S: ULTRA-SLIM Italian wasp waist, soaring razor-high tail, sharp beak nose
      fShape.moveTo(-0.32, -0.15);
      fShape.lineTo(0.42, -0.16);
      fShape.lineTo(0.72, 0.12);
      fShape.lineTo(0.84, 0.28); // long sharp needle beak
      fShape.lineTo(0.62, 0.44);
      fShape.quadraticCurveTo(0.30, 0.52, 0.12, 0.42);
      fShape.lineTo(-0.18, 0.22);
      fShape.lineTo(-0.34, 0.12);
      fShape.closePath();
      fDepth = 0.22; // razor slim!
      fPosY = 0.25;
      fPosZ = 0.21;

      tShape.moveTo(-0.36, 0);
      tShape.lineTo(0.28, 0);
      tShape.lineTo(0.32, 0.17);
      tShape.quadraticCurveTo(0.06, 0.34, -0.18, 0.24); // high muscular Panigale hump
      tShape.lineTo(-0.36, 0.05);
      tShape.closePath();
      tDepth = 0.23;
      tPosY = 0.50;
      tPosZ = 0.10;

      tlShape.moveTo(0, 0.02);
      tlShape.lineTo(0.56, 0.28);
      tlShape.lineTo(0.70, 0.41); // dramatically soaring tall tail peak
      tlShape.lineTo(0.46, 0.42);
      tlShape.lineTo(0.02, 0.20);
      tlShape.closePath();
      tlDepth = 0.14; // narrow stiletto tail
      tlPosY = 0.62;
      tlPosZ = -0.62;
    } else if (modelId === 'yamaha_r1') {
      // Yamaha YZF-R1: SHORT, BROAD, muscular GP bulldog, flat-shouldered wide tank, compact stubby upright tail
      fShape.moveTo(-0.22, -0.15);
      fShape.lineTo(0.36, -0.16);
      fShape.quadraticCurveTo(0.54, 0.0, 0.61, 0.26);
      fShape.lineTo(0.56, 0.42); // stubby blunt M1 nose
      fShape.lineTo(0.38, 0.50);
      fShape.lineTo(0.10, 0.46);
      fShape.lineTo(-0.10, 0.29);
      fShape.lineTo(-0.24, 0.16);
      fShape.closePath();
      fDepth = 0.33; // broad M1 chest
      fPosY = 0.27;
      fPosZ = 0.15;

      tShape.moveTo(-0.28, 0);
      tShape.lineTo(0.28, 0);
      tShape.lineTo(0.30, 0.21);
      tShape.lineTo(0.02, 0.26); // flat angular R1 shoulders
      tShape.lineTo(-0.22, 0.22);
      tShape.lineTo(-0.28, 0.06);
      tShape.closePath();
      tDepth = 0.36; // widest muscular tank!
      tPosY = 0.49;
      tPosZ = 0.12;

      tlShape.moveTo(0, 0.03);
      tlShape.lineTo(0.34, 0.15);
      tlShape.lineTo(0.43, 0.21); // ultra-short compact R1 tail
      tlShape.lineTo(0.26, 0.28);
      tlShape.lineTo(0.02, 0.20);
      tlShape.closePath();
      tlDepth = 0.24; // broad boxy R1 twin-tunnel tail
      tlPosY = 0.55;
      tlPosZ = -0.49;
    } else if (modelId === 'bmw_s1000rr') {
      // BMW S 1000 RR: ATHLETIC WIDE GERMAN STANCE, tall sharp brow, wide flared shoulder wings, split tail
      fShape.moveTo(-0.28, -0.15);
      fShape.lineTo(0.44, -0.15);
      fShape.lineTo(0.64, 0.05);
      fShape.lineTo(0.71, 0.30);
      fShape.lineTo(0.58, 0.48); // tall sharp brow
      fShape.lineTo(0.34, 0.54);
      fShape.lineTo(0.10, 0.44);
      fShape.lineTo(-0.12, 0.30);
      fShape.lineTo(-0.30, 0.18);
      fShape.closePath();
      fDepth = 0.35; // widest athletic fairing
      fPosY = 0.26;
      fPosZ = 0.20;

      tShape.moveTo(-0.32, 0);
      tShape.lineTo(0.28, 0);
      tShape.quadraticCurveTo(0.34, 0.24, 0.10, 0.30);
      tShape.lineTo(-0.16, 0.22);
      tShape.lineTo(-0.32, 0.07);
      tShape.closePath();
      tDepth = 0.30;
      tPosY = 0.51;
      tPosZ = 0.10;

      tlShape.moveTo(0, 0.02);
      tlShape.lineTo(0.44, 0.20);
      tlShape.lineTo(0.56, 0.30);
      tlShape.lineTo(0.38, 0.36);
      tlShape.lineTo(0.06, 0.22);
      tlShape.closePath();
      tlDepth = 0.26; // wide twin-blade split BMW tail
      tlPosY = 0.57;
      tlPosZ = -0.57;
    } else {
      // Honda CBR1000RR-R SP: LONGEST, LOWEST RC213V AERO MISSILE, flat wide duckbill tail
      fShape.moveTo(-0.34, -0.17);
      fShape.lineTo(0.52, -0.17);
      fShape.lineTo(0.80, 0.10);
      fShape.lineTo(0.88, 0.21); // longest low-drag arrow nose!
      fShape.lineTo(0.66, 0.35);
      fShape.lineTo(0.38, 0.44);
      fShape.lineTo(0.10, 0.40);
      fShape.lineTo(-0.16, 0.22);
      fShape.lineTo(-0.34, 0.14);
      fShape.closePath();
      fDepth = 0.30;
      fPosY = 0.21; // slung visibly lower!
      fPosZ = 0.24;

      tShape.moveTo(-0.34, 0);
      tShape.lineTo(0.32, 0);
      tShape.lineTo(0.24, 0.15);
      tShape.quadraticCurveTo(0.0, 0.21, -0.24, 0.14); // ultra-low tucked tank
      tShape.lineTo(-0.34, 0.04);
      tShape.closePath();
      tDepth = 0.27;
      tPosY = 0.44;
      tPosZ = 0.12;

      tlShape.moveTo(0, 0.02);
      tlShape.lineTo(0.56, 0.12);
      tlShape.lineTo(0.68, 0.17); // long flat duckbill aero tail!
      tlShape.lineTo(0.52, 0.24);
      tlShape.lineTo(0.06, 0.18);
      tlShape.closePath();
      tlDepth = 0.28; // wide horizontal duckbill
      tlPosY = 0.49;
      tlPosZ = -0.66;
    }

    const fGeo = track(
      new THREE.ExtrudeGeometry(fShape, {
        depth: fDepth,
        bevelEnabled: true,
        bevelThickness: modelId === 'ducati_v4s' ? 0.042 : 0.055,
        bevelSize: modelId === 'ducati_v4s' ? 0.02 : 0.028,
        bevelSegments: 3,
      })
    );
    fGeo.center();
    fGeo.rotateY(-Math.PI * 0.5);
    const fairing = new THREE.Mesh(fGeo, primaryMat);
    fairing.position.set(0, fPosY, fPosZ);
    fairing.castShadow = true;
    fairing.receiveShadow = true;
    g.add(fairing);

    const tGeo = track(
      new THREE.ExtrudeGeometry(tShape, {
        depth: tDepth,
        bevelEnabled: true,
        bevelThickness: 0.05,
        bevelSize: 0.028,
        bevelSegments: 3,
      })
    );
    tGeo.center();
    tGeo.rotateY(-Math.PI * 0.5);
    const tank = new THREE.Mesh(tGeo, primaryMat);
    tank.position.set(0, tPosY, tPosZ);
    tank.castShadow = true;
    g.add(tank);

    const tlGeo = track(
      new THREE.ExtrudeGeometry(tlShape, {
        depth: tlDepth,
        bevelEnabled: true,
        bevelThickness: 0.036,
        bevelSize: 0.018,
        bevelSegments: 3,
      })
    );
    tlGeo.center();
    tlGeo.rotateY(Math.PI * 0.5);
    const tail = new THREE.Mesh(tlGeo, primaryMat);
    tail.position.set(0, tlPosY, tlPosZ);
    tail.castShadow = true;
    g.add(tail);

    // Sculpted angular brand side fairing blades
    const sideAccentShape = new THREE.Shape();
    sideAccentShape.moveTo(-0.24, -0.05);
    sideAccentShape.lineTo(0.28, -0.02);
    sideAccentShape.lineTo(0.38, 0.08);
    sideAccentShape.lineTo(-0.08, 0.05);
    sideAccentShape.closePath();
    const saGeo = track(new THREE.ExtrudeGeometry(sideAccentShape, { depth: 0.016, bevelEnabled: false }));
    saGeo.rotateY(-Math.PI * 0.5);
    const offsetX = fDepth * 0.5 + (modelId === 'ducati_v4s' ? 0.044 : 0.056);
    for (const s of [-1, 1]) {
      const blade = new THREE.Mesh(
        saGeo,
        modelId === 'bmw_s1000rr' ? accentMat : modelId === 'honda_cbr1000rrr' ? goldMat : carbonMat
      );
      blade.position.set(s * offsetX, fPosY - 0.11, fPosZ + 0.05);
      g.add(blade);
    }

    return { group: g, fairing, tank, tail };
  };

  const bodykits: Record<BikeModelId, THREE.Group> = {
    ducati_v4s: makeSharpBodykit('ducati_v4s').group,
    yamaha_r1: makeSharpBodykit('yamaha_r1').group,
    bmw_s1000rr: makeSharpBodykit('bmw_s1000rr').group,
    honda_cbr1000rrr: makeSharpBodykit('honda_cbr1000rrr').group,
  };
  chassisPivot.add(bodykits.ducati_v4s, bodykits.yamaha_r1, bodykits.bmw_s1000rr, bodykits.honda_cbr1000rrr);

  // Tapered side decal panel sized strictly INSIDE flat fairing flank
  const decalPanelGeo = track(new THREE.PlaneGeometry(0.58, 0.26));
  const decalL = new THREE.Mesh(decalPanelGeo, fairingDecalMat);
  decalL.position.set(0.224, 0.21, 0.20);
  decalL.rotation.y = Math.PI * 0.5;
  const decalR = new THREE.Mesh(decalPanelGeo, fairingDecalMat);
  decalR.position.set(-0.224, 0.21, 0.20);
  decalR.rotation.y = -Math.PI * 0.5;
  chassisPivot.add(decalL, decalR);

  // Sharp tapered Carbon Fiber Belly Pan (ExtrudeGeometry wedge — zero boxy cube!)
  const bellyShape = new THREE.Shape();
  bellyShape.moveTo(-0.34, 0);
  bellyShape.lineTo(0.32, 0);
  bellyShape.lineTo(0.42, 0.11);
  bellyShape.lineTo(-0.28, 0.14);
  bellyShape.closePath();
  const bellyGeo = track(
    new THREE.ExtrudeGeometry(bellyShape, {
      depth: 0.30,
      bevelEnabled: true,
      bevelThickness: 0.03,
      bevelSize: 0.02,
      bevelSegments: 2,
    })
  );
  bellyGeo.center();
  bellyGeo.rotateY(-Math.PI * 0.5);
  const bellyMesh = new THREE.Mesh(bellyGeo, carbonMat);
  bellyMesh.position.set(0, 0.04, 0.16);
  bellyMesh.castShadow = true;
  chassisPivot.add(bellyMesh);

  const bellyStripGeo = track(new THREE.PlaneGeometry(0.62, 0.092));
  const bellyStripL = new THREE.Mesh(bellyStripGeo, bellyDecalMat);
  bellyStripL.position.set(0.184, 0.035, 0.16);
  bellyStripL.rotation.y = Math.PI * 0.5;
  const bellyStripR = new THREE.Mesh(bellyStripGeo, bellyDecalMat);
  bellyStripR.position.set(-0.184, 0.035, 0.16);
  bellyStripR.rotation.y = -Math.PI * 0.5;
  chassisPivot.add(bellyStripL, bellyStripR);

  // Angled recessed Radiator behind chin opening
  const radiatorMesh = new THREE.Mesh(track(new THREE.BoxGeometry(0.24, 0.21, 0.04)), radiatorMat);
  radiatorMesh.position.set(0, 0.15, 0.48);
  radiatorMesh.rotation.x = -0.26;
  chassisPivot.add(radiatorMesh);

  const frontNumPlate = new THREE.Mesh(track(new THREE.PlaneGeometry(0.15, 0.105)), numberMat);
  frontNumPlate.position.set(0, 0.47, 0.60);
  frontNumPlate.rotation.x = -0.66;
  chassisPivot.add(frontNumPlate);

  // Brand-specific aggressive front headlight, air intake & signature aero groups
  const brandGroups: Record<BikeModelId, THREE.Group> = {
    ducati_v4s: new THREE.Group(),
    yamaha_r1: new THREE.Group(),
    bmw_s1000rr: new THREE.Group(),
    honda_cbr1000rrr: new THREE.Group(),
  };

  // A) Ducati Panigale V4 S — razor-slit twin LEDs + shark gills + soaring V-boomerang hollow tail + open red rear rim ring
  {
    const g = brandGroups.ducati_v4s;
    const slitGeo = track(new THREE.BoxGeometry(0.14, 0.018, 0.04));
    for (const s of [-1, 1]) {
      const slit = new THREE.Mesh(slitGeo, headlightMat);
      slit.position.set(s * 0.10, 0.375, 0.725);
      slit.rotation.set(0.12, s * 0.34, s * -0.32);
      g.add(slit);
      for (const vy of [0.31, 0.24, 0.17]) {
        const gill = new THREE.Mesh(track(new THREE.BoxGeometry(0.014, 0.02, 0.15)), darkMetalMat);
        gill.position.set(s * 0.175, vy, 0.36);
        gill.rotation.x = 0.28;
        g.add(gill);
      }
      // Sharp swept twin Panigale GP aero winglets
      addStrutBetween(g, new THREE.Vector3(s * 0.13, 0.30, 0.56), new THREE.Vector3(s * 0.31, 0.26, 0.42), 0.016, 0.075, carbonMat, track);
      addStrutBetween(g, new THREE.Vector3(s * 0.14, 0.22, 0.54), new THREE.Vector3(s * 0.27, 0.19, 0.43), 0.014, 0.055, primaryMat, track);
      // Iconic Ducati high-slung hollow V-boomerang tail fins & wide red LED blade
      const tailWing = new THREE.Mesh(track(new THREE.BoxGeometry(0.028, 0.085, 0.34)), primaryMat);
      tailWing.position.set(s * 0.135, 0.72, -0.78);
      tailWing.rotation.set(0.32, s * -0.18, s * 0.22);
      g.add(tailWing);
      const vLed = new THREE.Mesh(track(new THREE.BoxGeometry(0.145, 0.022, 0.045)), tailLightMat);
      vLed.position.set(s * 0.075, 0.735, -0.94);
      vLed.rotation.set(0.1, 0, s * 0.36);
      g.add(vLed);
    }
    const intake = new THREE.Mesh(track(new THREE.BoxGeometry(0.11, 0.068, 0.09)), darkMetalMat);
    intake.position.set(0, 0.345, 0.735);
    g.add(intake);
    // Signature Ducati exposed red rear hub badge ring
    const hubRing = new THREE.Mesh(track(new THREE.TorusGeometry(0.085, 0.016, 10, 20)), primaryMat);
    hubRing.rotation.y = Math.PI * 0.5;
    hubRing.position.set(-0.145, -0.02, -0.72);
    g.add(hubRing);
    chassisPivot.add(g);
  }

  // B) Yamaha YZF-R1 — iconic giant central M1 snout + vertical center razor tail light + twin wide hollow R1 tail tunnels
  {
    const g = brandGroups.yamaha_r1;
    const m1Snout = new THREE.Mesh(track(new THREE.CylinderGeometry(0.072, 0.086, 0.14, 20)), darkMetalMat);
    m1Snout.rotation.x = Math.PI * 0.5;
    m1Snout.position.set(0, 0.365, 0.625);
    g.add(m1Snout);
    const drlGeo = track(new THREE.BoxGeometry(0.145, 0.016, 0.03));
    const projGeo = track(new THREE.CylinderGeometry(0.026, 0.026, 0.045, 14));
    projGeo.rotateX(Math.PI * 0.5);
    for (const s of [-1, 1]) {
      const drl = new THREE.Mesh(drlGeo, headlightMat);
      drl.position.set(s * 0.135, 0.42, 0.59);
      drl.rotation.set(0.10, s * 0.38, s * -0.22);
      const pod = new THREE.Mesh(projGeo, headlightMat);
      pod.position.set(s * 0.15, 0.315, 0.575);
      g.add(drl, pod);
      // Iconic R1 flanking tail wing arches leaving twin aero holes visible from chase cam!
      const r1Fin = new THREE.Mesh(track(new THREE.BoxGeometry(0.045, 0.075, 0.28)), accentMat);
      r1Fin.position.set(s * 0.145, 0.59, -0.60);
      r1Fin.rotation.set(0.12, 0, s * -0.24);
      g.add(r1Fin);
      const r1TailBar = new THREE.Mesh(track(new THREE.BoxGeometry(0.09, 0.022, 0.035)), tailLightMat);
      r1TailBar.position.set(s * 0.068, 0.60, -0.71);
      g.add(r1TailBar);
    }
    // Signature vertical center R1 brake light blade
    const r1CenterLed = new THREE.Mesh(track(new THREE.BoxGeometry(0.028, 0.115, 0.045)), tailLightMat);
    r1CenterLed.position.set(0, 0.58, -0.715);
    g.add(r1CenterLed);
    chassisPivot.add(g);
  }

  // C) BMW S 1000 RR — MASSIVE flared black M winglets + split brow nose + iconic twin vertical outer-fin LED brake lights + M stripes
  {
    const g = brandGroups.bmw_s1000rr;
    const noseBridge = new THREE.Mesh(track(new THREE.BoxGeometry(0.036, 0.11, 0.09)), darkMetalMat);
    noseBridge.position.set(0, 0.37, 0.675);
    g.add(noseBridge);
    const mBlueMat = track(new THREE.MeshStandardMaterial({ color: 0x0066b1, roughness: 0.25, metalness: 0.2 }));
    const mRedMat = track(new THREE.MeshStandardMaterial({ color: 0xe11d2f, roughness: 0.25, metalness: 0.2 }));
    const hlGeo = track(new THREE.BoxGeometry(0.14, 0.038, 0.045));
    for (const s of [-1, 1]) {
      const hl = new THREE.Mesh(hlGeo, headlightMat);
      hl.position.set(s * 0.125, 0.395, 0.65);
      hl.rotation.set(0.08, s * 0.22, s * -0.18);
      g.add(hl);
      // MASSIVE signature black BMW M Motorsport carbon wings clearly visible from BOTH rear & front!
      const mWing = addStrutBetween(
        g,
        new THREE.Vector3(s * 0.20, 0.31, 0.50),
        new THREE.Vector3(s * 0.52, 0.29, 0.38),
        0.026,
        0.16,
        carbonMat,
        track
      );
      mWing.rotation.x = -0.18;
      // Wingtip vertical endplate
      const mTip = new THREE.Mesh(track(new THREE.BoxGeometry(0.018, 0.10, 0.14)), mBlueMat);
      mTip.position.set(s * 0.52, 0.30, 0.38);
      g.add(mTip);
      // Bold M tri-color side fairing slash stripes
      const stripeB = new THREE.Mesh(track(new THREE.BoxGeometry(0.014, 0.045, 0.42)), mBlueMat);
      stripeB.position.set(s * 0.236, 0.29, 0.16);
      stripeB.rotation.x = -0.22;
      const stripeR = new THREE.Mesh(track(new THREE.BoxGeometry(0.014, 0.035, 0.38)), mRedMat);
      stripeR.position.set(s * 0.238, 0.24, 0.18);
      stripeR.rotation.x = -0.22;
      g.add(stripeB, stripeR);
      // Chunky twin front brake ducts
      const duct = new THREE.Mesh(track(new THREE.ConeGeometry(0.052, 0.17, 8)), carbonMat);
      duct.rotation.x = Math.PI * 0.5;
      duct.position.set(s * 0.175, -0.02, 0.70);
      g.add(duct);
      // ICONIC BMW S1000RR twin outer vertical blade brake lights on split tail!
      const bmwBlade = new THREE.Mesh(track(new THREE.BoxGeometry(0.028, 0.145, 0.05)), tailLightMat);
      bmwBlade.position.set(s * 0.155, 0.65, -0.84);
      bmwBlade.rotation.z = s * -0.18;
      g.add(bmwBlade);
    }
    chassisPivot.add(g);
  }

  // D) Honda CBR1000RR-R SP — wide RC213V ram-air mouth + GIANT enclosed tri-louvre GP wing pods + flat duckbill razor tail
  {
    const g = brandGroups.honda_cbr1000rrr;
    const hrcBlueMat = track(new THREE.MeshStandardMaterial({ color: 0x0c3da3, roughness: 0.24, metalness: 0.2 }));
    const rcDuct = new THREE.Mesh(track(new THREE.BoxGeometry(0.18, 0.075, 0.12)), darkMetalMat);
    rcDuct.position.set(0, 0.31, 0.76);
    g.add(rcDuct);
    const hlGeo = track(new THREE.BoxGeometry(0.125, 0.022, 0.04));
    for (const s of [-1, 1]) {
      const hl = new THREE.Mesh(hlGeo, headlightMat);
      hl.position.set(s * 0.135, 0.34, 0.74);
      hl.rotation.set(0.12, s * 0.32, s * -0.24);
      g.add(hl);
      // GIANT unmistakable enclosed HRC Fireblade winglet side pods (wide & tall!)
      const podOuter = new THREE.Mesh(track(new THREE.BoxGeometry(0.024, 0.195, 0.30)), hrcBlueMat);
      podOuter.position.set(s * 0.33, 0.23, 0.48);
      podOuter.rotation.y = s * -0.10;
      g.add(podOuter);
      for (const vy of [0.16, 0.23, 0.30]) {
        const vane = new THREE.Mesh(track(new THREE.BoxGeometry(0.145, 0.015, 0.24)), carbonMat);
        vane.position.set(s * 0.255, vy, 0.48);
        g.add(vane);
      }
      // HRC blue lower belly side wedge
      const hrcLower = new THREE.Mesh(track(new THREE.BoxGeometry(0.018, 0.09, 0.56)), hrcBlueMat);
      hrcLower.position.set(s * 0.205, 0.06, 0.22);
      g.add(hrcLower);
    }
    // Wide flat Fireblade duckbill spoiler & crisp horizontal full-width razor LED bar
    const duckWing = new THREE.Mesh(track(new THREE.BoxGeometry(0.32, 0.028, 0.18)), hrcBlueMat);
    duckWing.position.set(0, 0.555, -0.92);
    duckWing.rotation.x = 0.08;
    const hrcTailBar = new THREE.Mesh(track(new THREE.BoxGeometry(0.28, 0.026, 0.048)), tailLightMat);
    hrcTailBar.position.set(0, 0.535, -0.99);
    g.add(duckWing, hrcTailBar);
    chassisPivot.add(g);
  }

  const syncBrandGroupVisibility = (modelId: BikeModelId) => {
    bodykits.ducati_v4s.visible = modelId === 'ducati_v4s';
    bodykits.yamaha_r1.visible = modelId === 'yamaha_r1';
    bodykits.bmw_s1000rr.visible = modelId === 'bmw_s1000rr';
    bodykits.honda_cbr1000rrr.visible = modelId === 'honda_cbr1000rrr';

    brandGroups.ducati_v4s.visible = modelId === 'ducati_v4s';
    brandGroups.yamaha_r1.visible = modelId === 'yamaha_r1';
    brandGroups.bmw_s1000rr.visible = modelId === 'bmw_s1000rr';
    brandGroups.honda_cbr1000rrr.visible = modelId === 'honda_cbr1000rrr';
  };
  syncBrandGroupVisibility(initialModel);

  // Zero Gravity Corsa / MotoGP high Double-Bubble racing windscreen assembly
  const wsParts = buildCorsaWindscreenParts();
  const windGroup = new THREE.Group();
  const windMesh = new THREE.Mesh(track(wsParts.shellGeo), glassMat);
  windMesh.castShadow = false;
  const fritMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x0b0e14,
      roughness: 0.35,
      metalness: 0.25,
      side: THREE.DoubleSide,
    })
  );
  const fritMesh = new THREE.Mesh(track(wsParts.fritGeo), fritMat);
  const trimMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x101319,
      roughness: 0.72,
      metalness: 0.1,
    })
  );
  const trimMesh = new THREE.Mesh(track(wsParts.trimGeo), trimMat);
  const boltGeo = track(new THREE.SphereGeometry(0.0068, 8, 6));
  const boltMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xcbd5e1,
      metalness: 0.92,
      roughness: 0.22,
    })
  );
  windGroup.add(windMesh, fritMesh, trimMesh);
  for (const bp of wsParts.boltPositions) {
    const bolt = new THREE.Mesh(boltGeo, boltMat);
    bolt.position.copy(bp);
    windGroup.add(bolt);
  }
  windGroup.position.set(0, 0.44, 0.54);
  chassisPivot.add(windGroup);

  // Racing fuel cap
  const cap = new THREE.Mesh(track(new THREE.CylinderGeometry(0.042, 0.046, 0.015, 16)), aluminumMat);
  cap.position.set(0, 0.625, 0.14);
  chassisPivot.add(cap);

  // Contoured Alcantara racing saddle (curved wedge — zero boxy pad!)
  const seatShape = new THREE.Shape();
  seatShape.moveTo(-0.20, 0);
  seatShape.lineTo(0.18, 0.02);
  seatShape.quadraticCurveTo(0.22, 0.06, 0.12, 0.065);
  seatShape.lineTo(-0.18, 0.045);
  seatShape.closePath();
  const seatGeo = track(
    new THREE.ExtrudeGeometry(seatShape, {
      depth: 0.21,
      bevelEnabled: true,
      bevelThickness: 0.025,
      bevelSize: 0.015,
      bevelSegments: 2,
    })
  );
  seatGeo.center();
  seatGeo.rotateY(-Math.PI * 0.5);
  const seatMesh = new THREE.Mesh(seatGeo, seatMat);
  seatMesh.position.set(0, 0.43, -0.24);
  chassisPivot.add(seatMesh);

  // Tail number plates flush on sharp tail sides
  const plateGeo = track(new THREE.PlaneGeometry(0.20, 0.125));
  const pL = new THREE.Mesh(plateGeo, numberMat);
  pL.position.set(0.138, 0.54, -0.56);
  pL.rotation.y = Math.PI * 0.5 - 0.14;
  const pR = new THREE.Mesh(plateGeo, numberMat);
  pR.position.set(-0.138, 0.54, -0.56);
  pR.rotation.y = -Math.PI * 0.5 + 0.14;
  chassisPivot.add(pL, pR);

  // Brand-specific glowing LED tail lights are mounted inside each bike's brandGroup above!

  // Dark Inner Engine Block & Twin-Spar Aluminum Frame (connected mathematically!)
  const engineMesh = new THREE.Mesh(track(new THREE.BoxGeometry(0.32, 0.28, 0.44)), darkMetalMat);
  engineMesh.position.set(0, 0.18, 0.05);
  chassisPivot.add(engineMesh);

  for (const sx of [-0.195, 0.195]) {
    // Main frame spar: steering head -> swingarm pivot
    addStrutBetween(
      chassisPivot,
      new THREE.Vector3(sx, 0.44, 0.47),
      new THREE.Vector3(sx * 0.92, 0.10, -0.14),
      0.042,
      0.095,
      aluminumMat,
      track
    );
    // Rear subframe struts: frame -> tail cowl underside
    addCylBetween(
      chassisPivot,
      new THREE.Vector3(sx * 0.85, 0.28, -0.16),
      new THREE.Vector3(sx * 0.58, 0.50, -0.62),
      0.018,
      0.014,
      darkMetalMat,
      track,
      8
    );
    addCylBetween(
      chassisPivot,
      new THREE.Vector3(sx * 0.85, 0.16, -0.16),
      new THREE.Vector3(sx * 0.58, 0.44, -0.52),
      0.016,
      0.013,
      darkMetalMat,
      track,
      8
    );
    // Cast Aluminum Rear Swingarm: exact pivot -> exact rear axle (0, -0.02, -0.72)!
    addStrutBetween(
      chassisPivot,
      new THREE.Vector3(sx * 0.78, 0.08, -0.14),
      new THREE.Vector3(sx * 0.74, -0.02, -0.72),
      0.042,
      0.088,
      aluminumMat,
      track
    );
  }

  // Gold Drive Chain connecting engine sprocket (0.118, 0.06, -0.14) -> rear sprocket (0.118, -0.02, -0.72)
  addStrutBetween(
    chassisPivot,
    new THREE.Vector3(0.118, 0.085, -0.14),
    new THREE.Vector3(0.118, 0.09, -0.72),
    0.014,
    0.02,
    goldMat,
    track,
    false
  );
  addStrutBetween(
    chassisPivot,
    new THREE.Vector3(0.118, 0.01, -0.14),
    new THREE.Vector3(0.118, -0.125, -0.72),
    0.014,
    0.02,
    goldMat,
    track,
    false
  );
  // Carbon shark-fin rear sprocket guard rooted on left swingarm
  const sharkFin = new THREE.Mesh(track(new THREE.BoxGeometry(0.014, 0.075, 0.14)), carbonMat);
  sharkFin.position.set(0.122, -0.09, -0.58);
  chassisPivot.add(sharkFin);

  // Rear monoshock anchored cleanly between frame cross-member & swingarm
  addCylBetween(
    chassisPivot,
    new THREE.Vector3(0, 0.34, -0.22),
    new THREE.Vector3(0, 0.06, -0.34),
    0.036,
    0.036,
    goldMat,
    track,
    12
  );

  // Paddock spools attached right onto swingarm ends
  const spoolGeo = track(new THREE.CylinderGeometry(0.014, 0.014, 0.034, 10));
  spoolGeo.rotateZ(Math.PI * 0.5);
  const spoolL = new THREE.Mesh(spoolGeo, accentMat);
  spoolL.position.set(0.168, -0.025, -0.66);
  const spoolR = new THREE.Mesh(spoolGeo, accentMat);
  spoolR.position.set(-0.168, -0.025, -0.66);
  chassisPivot.add(spoolL, spoolR);

  // Gold CNC rear axle chain tensioner adjuster blocks on both swingarm ends
  const adjGeo = track(new THREE.BoxGeometry(0.022, 0.044, 0.068));
  const adjL = new THREE.Mesh(adjGeo, goldMat);
  adjL.position.set(0.145, -0.02, -0.72);
  const adjR = new THREE.Mesh(adjGeo, goldMat);
  adjR.position.set(-0.145, -0.02, -0.72);
  chassisPivot.add(adjL, adjR);

  // CNC aluminum rearset footpegs + carbon heel guards + toe shifter / rear brake levers
  const pegGeo = track(new THREE.CylinderGeometry(0.011, 0.011, 0.072, 10));
  pegGeo.rotateZ(Math.PI * 0.5);
  const heelGuardGeo = track(new THREE.BoxGeometry(0.008, 0.082, 0.074));
  for (const side of [-1, 1]) {
    const plate = addStrutBetween(
      chassisPivot,
      new THREE.Vector3(side * 0.145, 0.03, -0.22),
      new THREE.Vector3(side * 0.17, -0.015, -0.34),
      0.016,
      0.046,
      aluminumMat,
      track,
      false
    );
    plate.castShadow = true;
    const peg = new THREE.Mesh(pegGeo, darkMetalMat);
    peg.position.set(side * 0.206, -0.018, -0.345);
    const guard = new THREE.Mesh(heelGuardGeo, carbonMat);
    guard.position.set(side * 0.174, 0.04, -0.365);
    guard.rotation.x = 0.24;
    // Toe lever (left shifter / right rear brake pedal)
    addStrutBetween(
      chassisPivot,
      new THREE.Vector3(side * 0.188, -0.02, -0.32),
      new THREE.Vector3(side * 0.192, -0.032, -0.20),
      0.01,
      0.012,
      aluminumMat,
      track,
      false
    );
    chassisPivot.add(peg, guard);
  }

  // Subtle MotoGP glowing red LED rain light integrated flush into each bike's rear tail undertray
  const rainLightGroup = new THREE.Group();
  const rainLightMat = track(
    new THREE.MeshBasicMaterial({
      color: 0xff2218,
    })
  );
  const rainLightBracket = new THREE.Mesh(track(new THREE.BoxGeometry(0.036, 0.038, 0.032)), darkMetalMat);
  rainLightBracket.position.set(0, 0.018, 0.014);
  const rainLightBody = new THREE.Mesh(track(new THREE.BoxGeometry(0.062, 0.022, 0.022)), darkMetalMat);
  rainLightBody.position.set(0, 0, 0);
  const rainLightLens = new THREE.Mesh(track(new THREE.BoxGeometry(0.050, 0.013, 0.008)), rainLightMat);
  rainLightLens.position.set(0, 0, -0.012);
  rainLightGroup.add(rainLightBracket, rainLightBody, rainLightLens);
  rainLightGroup.position.set(0, 0.675, -0.935);
  chassisPivot.add(rainLightGroup);

  // =========================================================================
  // 2. UPGRADEABLE AERO KITS (Properly rooted inside fairing & tail — zero floating!)
  // =========================================================================
  const biplaneAeroGroup = new THREE.Group();
  const gpFullExtrasGroup = new THREE.Group();

  // Base winglet rooted INTO the fairing side at x = ±0.19 (no gap!)
  const buildWingPair = (yPos: number, zPos: number, span: number, mat: THREE.Material) => {
    const g = new THREE.Group();
    for (const side of [-1, 1]) {
      const wing = addStrutBetween(
        g,
        new THREE.Vector3(side * 0.18, yPos, zPos),
        new THREE.Vector3(side * (0.20 + span), yPos - 0.03, zPos - 0.035),
        0.02,
        0.11,
        mat,
        track
      );
      wing.rotation.z = side * -0.15;
    }
    return g;
  };
  biplaneAeroGroup.add(buildWingPair(0.32, 0.44, 0.16, carbonMat));
  chassisPivot.add(biplaneAeroGroup);

  // GP Full extra lower vanes, endplates, belly side scoops & tail aero fins
  gpFullExtrasGroup.add(buildWingPair(0.22, 0.42, 0.13, accentMat));
  for (const side of [-1, 1]) {
    // Endplate attached mathematically between upper & lower winglet outer tips
    addStrutBetween(
      gpFullExtrasGroup,
      new THREE.Vector3(side * 0.35, 0.34, 0.41),
      new THREE.Vector3(side * 0.33, 0.17, 0.39),
      0.014,
      0.11,
      carbonMat,
      track
    );
    // Tail aero fins rooted directly inside tail cowl top
    const fin = new THREE.Mesh(track(new THREE.BoxGeometry(0.016, 0.095, 0.11)), carbonMat);
    fin.position.set(side * 0.08, 0.67, -0.64);
    fin.rotation.set(-0.22, 0, side * -0.16);
    gpFullExtrasGroup.add(fin);
    // Rear swingarm spoon scoop rooted on underside of swingarm
    const scoop = new THREE.Mesh(track(new THREE.BoxGeometry(0.04, 0.07, 0.14)), carbonMat);
    scoop.position.set(side * 0.11, -0.12, -0.44);
    gpFullExtrasGroup.add(scoop);
  }
  const camPod = new THREE.Mesh(track(new THREE.BoxGeometry(0.046, 0.036, 0.09)), darkMetalMat);
  camPod.position.set(0, 0.665, -0.76);
  gpFullExtrasGroup.add(camPod);
  chassisPivot.add(gpFullExtrasGroup);

  // =========================================================================
  // 3. UPGRADEABLE EXHAUST SYSTEMS (100% Mathematically Connected via addCylBetween!)
  // =========================================================================
  const exhaustAnchor = new THREE.Object3D();
  chassisPivot.add(exhaustAnchor);

  // Compact vivid blue-red backfire flash right around exhaust outlet (clearly readable on upshifts!)
  const flameGroup = new THREE.Group();
  const outerFlameGeo = track(new THREE.ConeGeometry(0.044, 0.15, 10, 1, true));
  outerFlameGeo.rotateX(-Math.PI * 0.5);
  outerFlameGeo.translate(0, 0, -0.068);
  const outerFlameMat = track(
    new THREE.MeshBasicMaterial({
      color: 0xff1e0a,
      transparent: true,
      opacity: 0.0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
  );
  const blueFlameGeo = track(new THREE.ConeGeometry(0.032, 0.105, 10, 1, true));
  blueFlameGeo.rotateX(-Math.PI * 0.5);
  blueFlameGeo.translate(0, 0, -0.048);
  const innerFlameMat = track(
    new THREE.MeshBasicMaterial({
      color: 0x1e66ff,
      transparent: true,
      opacity: 0.0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
  );
  const boreFlashGeo = track(new THREE.SphereGeometry(0.039, 10, 8));
  const boreFlashMat = track(
    new THREE.MeshBasicMaterial({
      color: 0xe63a62,
      transparent: true,
      opacity: 0.0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  const flameLight = isPlayer ? new THREE.PointLight(0xe03d66, 0, 2.3, 2) : null;
  if (flameLight) {
    flameLight.position.set(0, 0.02, -0.075);
    flameGroup.add(flameLight);
  }

  const flameOuterSingle = new THREE.Mesh(outerFlameGeo, outerFlameMat);
  const flameInnerSingle = new THREE.Mesh(blueFlameGeo, innerFlameMat);
  const boreSingle = new THREE.Mesh(boreFlashGeo, boreFlashMat);
  boreSingle.position.set(0, 0, -0.008);
  const flameSingleGroup = new THREE.Group();
  flameSingleGroup.add(flameOuterSingle, flameInnerSingle, boreSingle);
  flameGroup.add(flameSingleGroup);

  const flameTwinGroup = new THREE.Group();
  const flameTwinPods: THREE.Group[] = [];
  for (const s of [-0.09, 0.09]) {
    const pod = new THREE.Group();
    const fO = new THREE.Mesh(outerFlameGeo, outerFlameMat);
    const fI = new THREE.Mesh(blueFlameGeo, innerFlameMat);
    const fB = new THREE.Mesh(boreFlashGeo, boreFlashMat);
    fB.position.set(0, 0, -0.008);
    fO.scale.set(0.76, 0.76, 0.80);
    fI.scale.set(0.76, 0.76, 0.80);
    fB.scale.set(0.76, 0.76, 0.76);
    pod.add(fO, fI, fB);
    pod.position.x = s;
    flameTwinGroup.add(pod);
    flameTwinPods.push(pod);
  }
  flameTwinGroup.visible = false;
  flameGroup.add(flameTwinGroup);
  exhaustAnchor.add(flameGroup);

  // Subtle heat-haze shimmer planes floating immediately behind exhaust tip
  const hazeTex = track(makeHeatHazeTexture());
  const hazeMat = track(
    new THREE.MeshBasicMaterial({
      map: hazeTex,
      transparent: true,
      opacity: 0.28,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
  );
  const hazePlanes: THREE.Mesh[] = [];
  const hazeGeo = track(new THREE.PlaneGeometry(0.28, 0.28));
  for (let i = 0; i < 3; i++) {
    const hp = new THREE.Mesh(hazeGeo, hazeMat);
    hp.position.set(0, 0.04 + i * 0.04, -0.14 - i * 0.16);
    hp.rotation.y = (i % 2) * 0.65;
    exhaustAnchor.add(hp);
    hazePlanes.push(hp);
  }

  const addExhaustBadge = (
    parent: THREE.Group,
    brand: string,
    bgHex: string,
    fgHex: string,
    x: number,
    y: number,
    z: number,
    rotX: number,
    w: number,
    h: number
  ) => {
    const tex = track(makeExhaustBrandDecal(brand, bgHex, fgHex));
    const mat = track(new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide }));
    const badge = new THREE.Mesh(track(new THREE.PlaneGeometry(w, h)), mat);
    badge.position.set(x, y, z);
    badge.rotation.set(rotX, -Math.PI * 0.5, 0);
    parent.add(badge);
  };

  // --- A) Stock OEM Bulky Canister ---
  const exhaustGroups: Record<ExhaustUpgrade, THREE.Group> = {
    stock: new THREE.Group(),
    akrapovic: new THREE.Group(),
    termignoni: new THREE.Group(),
    sc_project: new THREE.Group(),
    austin_racing: new THREE.Group(),
  };

  {
    const g = exhaustGroups.stock;
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.08, -0.02, 0.16),
      new THREE.Vector3(-0.17, -0.04, -0.14),
      new THREE.Vector3(-0.20, 0.01, -0.38),
      new THREE.Vector3(-0.21, 0.07, -0.52),
    ]);
    g.add(new THREE.Mesh(track(new THREE.TubeGeometry(curve, 16, 0.028, 12, false)), aluminumMat));
    const cA = new THREE.Vector3(-0.21, 0.07, -0.52);
    const cB = new THREE.Vector3(-0.22, 0.20, -0.82);
    addCylBetween(g, cA, cB, 0.056, 0.062, darkMetalMat, track, 14);
    addCylBetween(g, cB, new THREE.Vector3(-0.22, 0.22, -0.86), 0.056, 0.042, aluminumMat, track, 14);
    addCylBetween(g, new THREE.Vector3(-0.22, 0.215, -0.84), new THREE.Vector3(-0.22, 0.224, -0.87), 0.028, 0.028, exhaustBoreMat, track, 10, false);
    addStrutBetween(g, new THREE.Vector3(-0.215, 0.18, -0.74), new THREE.Vector3(-0.125, 0.45, -0.58), 0.016, 0.026, darkMetalMat, track);
    chassisPivot.add(g);
  }

  // --- B) Akrapovič Evolution Line (Long Hex Carbon/Titanium Canister — Deep Warm Tone) ---
  {
    const g = exhaustGroups.akrapovic;
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.08, -0.02, 0.16),
      new THREE.Vector3(-0.17, -0.04, -0.14),
      new THREE.Vector3(-0.195, 0.01, -0.36),
      new THREE.Vector3(-0.205, 0.08, -0.49),
    ]);
    g.add(new THREE.Mesh(track(new THREE.TubeGeometry(curve, 18, 0.029, 12, false)), titaniumMat));
    const canStart = new THREE.Vector3(-0.205, 0.08, -0.49);
    const canEnd = new THREE.Vector3(-0.216, 0.255, -0.86);
    const tipEnd = new THREE.Vector3(-0.219, 0.285, -0.925);
    addCylBetween(g, new THREE.Vector3(-0.203, 0.05, -0.44), canStart, 0.030, 0.050, titaniumMat, track, 14);
    // Hexagonal-feel long sleeve
    addCylBetween(g, canStart, canEnd, 0.048, 0.054, carbonMat, track, 6);
    const clamp1A = new THREE.Vector3().lerpVectors(canStart, canEnd, 0.10);
    const clamp1B = new THREE.Vector3().lerpVectors(canStart, canEnd, 0.16);
    const clamp2A = new THREE.Vector3().lerpVectors(canStart, canEnd, 0.80);
    const clamp2B = new THREE.Vector3().lerpVectors(canStart, canEnd, 0.86);
    addCylBetween(g, clamp1A, clamp1B, 0.054, 0.054, titaniumMat, track, 12);
    addCylBetween(g, clamp2A, clamp2B, 0.058, 0.058, titaniumMat, track, 12);
    addCylBetween(g, canEnd, tipEnd, 0.052, 0.036, bluedTipMat, track, 14);
    addCylBetween(g, new THREE.Vector3().lerpVectors(canEnd, tipEnd, 0.84), tipEnd.clone().add(new THREE.Vector3(0, 0.004, -0.01)), 0.026, 0.026, exhaustBoreMat, track, 10, false);
    addStrutBetween(g, new THREE.Vector3(-0.214, 0.225, -0.78), new THREE.Vector3(-0.125, 0.45, -0.58), 0.014, 0.022, carbonMat, track);
    addExhaustBadge(g, 'AKRAPOVIČ', '#1e293b', '#facc15', -0.268, 0.165, -0.68, -0.42, 0.145, 0.038);
    chassisPivot.add(g);
  }

  // --- C) Termignoni Full Twin Underseat (Classic Italian Dual Rumble) ---
  // Includes dedicated low/wide rear-exit twin mount for CBR1000RR-R so canisters clear its wide low duckbill tail!
  const termignoniStdGroup = new THREE.Group();
  const termignoniCbrGroup = new THREE.Group();
  {
    const g = exhaustGroups.termignoni;
    for (const side of [-1, 1]) {
      // Standard high underseat twin cans (Ducati, Yamaha R1, BMW S1000RR)
      const pipeCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(side * 0.06, -0.02, 0.08),
        new THREE.Vector3(side * 0.13, 0.04, -0.22),
        new THREE.Vector3(side * 0.125, 0.28, -0.40),
        new THREE.Vector3(side * 0.092, 0.44, -0.52),
      ]);
      termignoniStdGroup.add(new THREE.Mesh(track(new THREE.TubeGeometry(pipeCurve, 18, 0.024, 10, false)), titaniumMat));
      const cStart = new THREE.Vector3(side * 0.092, 0.44, -0.52);
      const cEnd = new THREE.Vector3(side * 0.090, 0.495, -0.84);
      const tEnd = new THREE.Vector3(side * 0.090, 0.506, -0.90);
      addCylBetween(termignoniStdGroup, cStart, cEnd, 0.039, 0.043, carbonMat, track, 14);
      addCylBetween(termignoniStdGroup, cEnd, tEnd, 0.042, 0.031, bluedTipMat, track, 14);
      addCylBetween(termignoniStdGroup, new THREE.Vector3().lerpVectors(cEnd, tEnd, 0.85), tEnd.clone().add(new THREE.Vector3(0, 0.002, -0.01)), 0.022, 0.022, exhaustBoreMat, track, 10, false);

      // CBR1000RR-R twin high-mount side-undertray cans (outside/below wide duckbill tail, clearly visible!)
      const cbrPipe = new THREE.CatmullRomCurve3([
        new THREE.Vector3(side * 0.065, -0.02, 0.08),
        new THREE.Vector3(side * 0.155, 0.01, -0.22),
        new THREE.Vector3(side * 0.195, 0.16, -0.42),
        new THREE.Vector3(side * 0.205, 0.31, -0.60),
      ]);
      termignoniCbrGroup.add(new THREE.Mesh(track(new THREE.TubeGeometry(cbrPipe, 18, 0.025, 10, false)), titaniumMat));
      const cbStart = new THREE.Vector3(side * 0.205, 0.31, -0.60);
      const cbEnd = new THREE.Vector3(side * 0.208, 0.355, -0.96);
      const cbTip = new THREE.Vector3(side * 0.208, 0.365, -1.035);
      addCylBetween(termignoniCbrGroup, cbStart, cbEnd, 0.042, 0.048, carbonMat, track, 14);
      addCylBetween(termignoniCbrGroup, cbEnd, cbTip, 0.047, 0.034, bluedTipMat, track, 14);
      addCylBetween(termignoniCbrGroup, new THREE.Vector3().lerpVectors(cbEnd, cbTip, 0.82), cbTip.clone().add(new THREE.Vector3(0, 0.002, -0.01)), 0.025, 0.025, exhaustBoreMat, track, 10, false);
      addStrutBetween(termignoniCbrGroup, new THREE.Vector3(side * 0.206, 0.34, -0.82), new THREE.Vector3(side * 0.145, 0.45, -0.76), 0.014, 0.024, darkMetalMat, track);
    }
    addExhaustBadge(termignoniStdGroup, 'TERMIGNONI', '#991b1b', '#ffffff', -0.136, 0.47, -0.69, -0.18, 0.135, 0.035);
    addExhaustBadge(termignoniCbrGroup, 'TERMIGNONI', '#991b1b', '#ffffff', -0.258, 0.335, -0.78, -0.14, 0.145, 0.036);
    termignoniCbrGroup.visible = false;
    g.add(termignoniStdGroup, termignoniCbrGroup);
    chassisPivot.add(g);
  }

  // --- D) SC-Project CR-T (Short Stubby MotoGP Titanium/Carbon Can — Loud Shriek!) ---
  {
    const g = exhaustGroups.sc_project;
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.08, -0.02, 0.16),
      new THREE.Vector3(-0.18, -0.05, -0.14),
      new THREE.Vector3(-0.205, -0.01, -0.37),
    ]);
    g.add(new THREE.Mesh(track(new THREE.TubeGeometry(curve, 14, 0.031, 12, false)), titaniumMat));
    const sA = new THREE.Vector3(-0.205, -0.01, -0.37);
    const sB = new THREE.Vector3(-0.228, 0.075, -0.59);
    const tB = new THREE.Vector3(-0.232, 0.09, -0.63);
    addCylBetween(g, sA, sB, 0.034, 0.048, carbonMat, track, 16);
    addCylBetween(g, sB, tB, 0.048, 0.044, titaniumMat, track, 16);
    addCylBetween(g, new THREE.Vector3().lerpVectors(sB, tB, 0.78), tB.clone().add(new THREE.Vector3(0, 0.003, -0.01)), 0.035, 0.035, exhaustBoreMat, track, 14, false);
    addStrutBetween(g, new THREE.Vector3(-0.218, 0.04, -0.51), new THREE.Vector3(-0.155, 0.12, -0.34), 0.012, 0.02, titaniumMat, track);
    addExhaustBadge(g, 'SC-PROJECT', '#0f172a', '#38bdf8', -0.275, 0.032, -0.49, -0.36, 0.135, 0.036);
    chassisPivot.add(g);
  }

  // --- E) Austin Racing GP1R Inconel (Ultra-Short stubby megaphone — Brutal Screamer!) ---
  {
    const g = exhaustGroups.austin_racing;
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.08, -0.02, 0.16),
      new THREE.Vector3(-0.18, -0.055, -0.14),
      new THREE.Vector3(-0.20, -0.04, -0.31),
    ]);
    g.add(new THREE.Mesh(track(new THREE.TubeGeometry(curve, 14, 0.031, 12, false)), bluedTipMat));
    const sA = new THREE.Vector3(-0.20, -0.04, -0.31);
    const sB = new THREE.Vector3(-0.23, 0.025, -0.49);
    const tB = new THREE.Vector3(-0.238, 0.04, -0.535);
    addCylBetween(g, sA, sB, 0.032, 0.062, bluedTipMat, track, 18);
    addCylBetween(g, sB, tB, 0.062, 0.056, titaniumMat, track, 18);
    addCylBetween(g, new THREE.Vector3().lerpVectors(sB, tB, 0.72), tB.clone().add(new THREE.Vector3(0, 0.003, -0.01)), 0.046, 0.046, exhaustBoreMat, track, 14, false);
    addStrutBetween(g, new THREE.Vector3(-0.215, 0.0, -0.42), new THREE.Vector3(-0.155, 0.08, -0.30), 0.012, 0.02, darkMetalMat, track);
    addExhaustBadge(g, 'AUSTIN GP1R', '#b91c1c', '#fde047', -0.285, -0.005, -0.42, -0.34, 0.12, 0.032);
    chassisPivot.add(g);
  }

  // =========================================================================
  // 4. REAR WHEEL (exact ground touch y = -0.34)
  // =========================================================================
  const rearWheelData = createWheelGroup(
    0.32,
    0.21,
    tireMat,
    rimMat,
    rimAccentMat,
    carbonMat,
    goldMat,
    discMat,
    caliperMat,
    sidewallMat,
    false,
    disposables
  );
  rearWheelData.wheel.position.set(0, -0.02, -0.72);
  chassisPivot.add(rearWheelData.wheel);

  const rearTireAnchor = new THREE.Object3D();
  rearTireAnchor.position.set(0, -0.34, -0.74);
  chassisPivot.add(rearTireAnchor);

  // =========================================================================
  // 5. FRONT FORKS, TRIPLE CLAMP, CLIP-ONS, DASH & FRONT WHEEL (Zero Gaps!)
  // =========================================================================
  const steeringPivot = new THREE.Group();
  steeringPivot.position.set(0, 0.44, 0.50);
  steeringPivot.rotation.x = -0.38; // realistic 22° fork rake
  chassisPivot.add(steeringPivot);

  // Working player headlight SpotLight for night / dusk & foggy riding!
  const headlightSpot = isPlayer ? new THREE.SpotLight(0xfff5e0, 0, 120, Math.PI * 0.24, 0.55, 1.0) : null;
  if (headlightSpot) {
    headlightSpot.position.set(0, 0.36, 0.72);
    headlightSpot.target.position.set(0, -0.15, 22);
    chassisPivot.add(headlightSpot, headlightSpot.target);
  }
  const setHeadlightOn = (on: boolean) => {
    if (headlightSpot) {
      headlightSpot.intensity = on ? 26 : 0;
    }
    headlightMat.emissiveIntensity = on ? 3.8 : 1.6;
  };

  const clampTop = new THREE.Mesh(track(new THREE.BoxGeometry(0.30, 0.032, 0.11)), darkMetalMat);
  clampTop.position.set(0, 0.11, 0.03);
  const clampBot = new THREE.Mesh(track(new THREE.BoxGeometry(0.30, 0.036, 0.11)), darkMetalMat);
  clampBot.position.set(0, -0.06, 0.03);
  steeringPivot.add(clampTop, clampBot);

  // Inverted Gold Front Fork Tubes spanning EXACTLY from clampTop to front wheel axle (y = -0.525)
  for (const sx of [-0.112, 0.112]) {
    addCylBetween(
      steeringPivot,
      new THREE.Vector3(sx, 0.125, 0.03),
      new THREE.Vector3(sx, -0.25, 0.03),
      0.027,
      0.025,
      forkMat,
      track,
      14
    );
    addCylBetween(
      steeringPivot,
      new THREE.Vector3(sx, -0.23, 0.03),
      new THREE.Vector3(sx, -0.525, 0.03),
      0.020,
      0.020,
      aluminumMat,
      track,
      12
    );
  }

  // Front carbon fender centered strictly around front wheel axle (0, -0.525, 0.03)
  const fenderGeo = track(new THREE.CylinderGeometry(0.326, 0.326, 0.15, 18, 1, true, -0.65, 1.4));
  fenderGeo.rotateZ(Math.PI * 0.5);
  const fender = new THREE.Mesh(fenderGeo, carbonMat);
  fender.position.set(0, -0.525, 0.03);
  steeringPivot.add(fender);

  // Clip-on handlebars anchored squarely to top fork legs (±0.112, 0.10, 0.03)
  for (const side of [-1, 1]) {
    const rootPt = new THREE.Vector3(side * 0.112, 0.10, 0.03);
    const midPt = new THREE.Vector3(side * 0.20, 0.09, -0.015);
    const gripEnd = new THREE.Vector3(side * 0.33, 0.075, -0.075);
    addCylBetween(steeringPivot, rootPt, midPt, 0.014, 0.014, darkMetalMat, track, 10);
    addCylBetween(steeringPivot, midPt, gripEnd, 0.018, 0.018, seatMat, track, 10);
    // Brake / clutch lever attached near midPt
    const leverEnd = new THREE.Vector3(side * 0.31, 0.078, 0.02);
    addStrutBetween(steeringPivot, new THREE.Vector3(side * 0.19, 0.09, 0.018), leverEnd, 0.014, 0.01, aluminumMat, track, false);
  }
  // Right-hand (-X) MotoGP brake lever guard attached straight to grip end
  addStrutBetween(
    steeringPivot,
    new THREE.Vector3(-0.33, 0.075, -0.075),
    new THREE.Vector3(-0.33, 0.075, 0.035),
    0.014,
    0.016,
    accentMat,
    track,
    false
  );
  addStrutBetween(
    steeringPivot,
    new THREE.Vector3(-0.33, 0.075, 0.035),
    new THREE.Vector3(-0.27, 0.075, 0.042),
    0.016,
    0.016,
    carbonMat,
    track,
    false
  );

  // Öhlins-style horizontal steering damper across upper triple clamp (visible in cockpit & garage!)
  addCylBetween(
    steeringPivot,
    new THREE.Vector3(-0.115, 0.12, 0.055),
    new THREE.Vector3(0.115, 0.12, 0.055),
    0.013,
    0.013,
    goldMat,
    track,
    10
  );
  addCylBetween(
    steeringPivot,
    new THREE.Vector3(0.08, 0.12, 0.055),
    new THREE.Vector3(0.155, 0.12, 0.055),
    0.0055,
    0.0055,
    forkMat,
    track,
    8
  );

  // Translucent Brembo front brake fluid reservoir cup + amber fluid on right clip-on
  const cupMat = track(
    new THREE.MeshPhysicalMaterial({
      color: 0xe2e8f0,
      roughness: 0.25,
      transmission: 0.45,
      transparent: true,
      opacity: 0.72,
    })
  );
  const fluidCup = new THREE.Mesh(track(new THREE.CylinderGeometry(0.017, 0.016, 0.034, 10)), cupMat);
  fluidCup.position.set(-0.195, 0.145, 0.01);
  const fluidCore = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.014, 0.013, 0.02, 10)),
    track(new THREE.MeshBasicMaterial({ color: 0xf59e0b }))
  );
  fluidCore.position.set(-0.195, 0.138, 0.01);
  const cupCap = new THREE.Mesh(track(new THREE.CylinderGeometry(0.0185, 0.0185, 0.009, 10)), darkMetalMat);
  cupCap.position.set(-0.195, 0.165, 0.01);
  steeringPivot.add(fluidCup, fluidCore, cupCap);

  // MotoGP carbon front brake caliper cooling ducts mounted next to fork lowers
  for (const side of [-1, 1]) {
    const duct = new THREE.Mesh(track(new THREE.BoxGeometry(0.038, 0.056, 0.092)), carbonMat);
    duct.position.set(side * 0.115, -0.515, -0.025);
    duct.rotation.x = 0.28;
    duct.rotation.y = side * -0.14;
    steeringPivot.add(duct);
  }

  // Live TFT Dashboard
  const [, dashCtx, dashTex] = makeTftDashCanvas();
  track(dashTex);
  const dashBody = new THREE.Mesh(track(new THREE.BoxGeometry(0.17, 0.098, 0.022)), darkMetalMat);
  dashBody.position.set(0, 0.17, 0.095);
  dashBody.rotation.x = 0.25;
  const dashScreenMat = track(new THREE.MeshBasicMaterial({ map: dashTex }));
  const dashScreen = new THREE.Mesh(track(new THREE.PlaneGeometry(0.155, 0.084)), dashScreenMat);
  dashScreen.position.set(0, 0.17, 0.082);
  dashScreen.rotation.set(-0.25, Math.PI, 0);
  steeringPivot.add(dashBody, dashScreen);

  // Front Wheel at exact bottom of fork legs (0, -0.525, 0.03)
  const frontWheelData = createWheelGroup(
    0.305,
    0.13,
    tireMat,
    rimMat,
    rimAccentMat,
    carbonMat,
    goldMat,
    discMat,
    caliperMat,
    sidewallMat,
    true,
    disposables
  );
  frontWheelData.wheel.position.set(0, -0.525, 0.03);
  steeringPivot.add(frontWheelData.wheel);

  // =========================================================================
  // 6. RACE-SPEC SCULPTED MOTOGP RIDER (Sharp Aero Suit, AGV-style Helmet & Sponsor Decals!)
  // =========================================================================
  const riderRoot = new THREE.Group();
  riderRoot.position.set(0, 0.47, -0.18);
  chassisPivot.add(riderRoot);

  // Sculpted angular pelvis & leather hip protectors
  const pelvisShape = new THREE.Shape();
  pelvisShape.moveTo(-0.15, -0.05);
  pelvisShape.lineTo(0.15, -0.05);
  pelvisShape.lineTo(0.17, 0.05);
  pelvisShape.lineTo(0.10, 0.09);
  pelvisShape.lineTo(-0.10, 0.09);
  pelvisShape.lineTo(-0.17, 0.05);
  pelvisShape.closePath();
  const pelvisGeo = track(new THREE.ExtrudeGeometry(pelvisShape, { depth: 0.21, bevelEnabled: true, bevelThickness: 0.025, bevelSize: 0.015, bevelSegments: 2 }));
  pelvisGeo.center();
  const pelvis = new THREE.Mesh(pelvisGeo, suitPrimaryMat);
  pelvis.position.set(0, 0.055, -0.015);
  pelvis.castShadow = true;
  riderRoot.add(pelvis);

  const torsoPivot = new THREE.Group();
  torsoPivot.position.set(0, 0.12, 0.02);
  riderRoot.add(torsoPivot);

  // Muscular V-tapered race leather chest (sharp angular ribcage & broad shoulders!)
  const torsoShape = new THREE.Shape();
  torsoShape.moveTo(-0.12, 0.0);
  torsoShape.lineTo(0.12, 0.0);
  torsoShape.lineTo(0.165, 0.22);
  torsoShape.lineTo(0.215, 0.39);
  torsoShape.lineTo(0.145, 0.475);
  torsoShape.lineTo(-0.145, 0.475);
  torsoShape.lineTo(-0.215, 0.39);
  torsoShape.lineTo(-0.165, 0.22);
  torsoShape.closePath();
  const chestGeo = track(
    new THREE.ExtrudeGeometry(torsoShape, {
      depth: 0.17,
      bevelEnabled: true,
      bevelThickness: 0.038,
      bevelSize: 0.018,
      bevelSegments: 2,
    })
  );
  chestGeo.center();
  chestGeo.translate(0, 0.24, 0.055);
  const chest = new THREE.Mesh(chestGeo, suitPrimaryMat);
  chest.castShadow = true;
  torsoPivot.add(chest);

  // Angled racing chest armor chevron panel & front sponsor banner
  const chestAccent = new THREE.Mesh(track(new THREE.BoxGeometry(0.32, 0.13, 0.035)), suitAccentMat);
  chestAccent.position.set(0, 0.34, 0.165);
  chestAccent.rotation.x = -0.18;
  torsoPivot.add(chestAccent);

  const chestSponsor = new THREE.Mesh(track(new THREE.PlaneGeometry(0.26, 0.092)), suitSponsorMat);
  chestSponsor.position.set(0, 0.34, 0.185);
  chestSponsor.rotation.x = -0.18;
  torsoPivot.add(chestSponsor);

  // Waist side flex panels
  for (const s of [-1, 1]) {
    const flank = new THREE.Mesh(track(new THREE.BoxGeometry(0.03, 0.22, 0.14)), suitAccentMat);
    flank.position.set(s * 0.162, 0.18, 0.055);
    flank.rotation.z = s * -0.18;
    torsoPivot.add(flank);
  }

  // Crisp full back sponsor number panel + race hump graphics
  const backPatch = new THREE.Mesh(track(new THREE.PlaneGeometry(0.22, 0.165)), suitPatchMat);
  backPatch.position.set(0, 0.195, -0.072);
  backPatch.rotation.y = Math.PI;
  torsoPivot.add(backPatch);

  // Aggressive sculpted MotoGP aero speed hump (sharp wedge + dark carbon rear vent scoop!)
  const humpShape = new THREE.Shape();
  humpShape.moveTo(0, 0);
  humpShape.lineTo(0.32, 0.03);
  humpShape.lineTo(0.24, 0.135);
  humpShape.lineTo(0.04, 0.115);
  humpShape.closePath();
  const humpGeo = track(
    new THREE.ExtrudeGeometry(humpShape, {
      depth: 0.115,
      bevelEnabled: true,
      bevelThickness: 0.024,
      bevelSize: 0.012,
      bevelSegments: 2,
    })
  );
  humpGeo.center();
  humpGeo.rotateY(Math.PI * 0.5);
  humpGeo.rotateX(Math.PI * 0.42);
  const hump = new THREE.Mesh(humpGeo, suitAccentMat);
  hump.position.set(0, 0.34, -0.102);
  torsoPivot.add(hump);

  const humpSponsor = new THREE.Mesh(track(new THREE.PlaneGeometry(0.11, 0.048)), suitSponsorMat);
  humpSponsor.position.set(0, 0.35, -0.172);
  humpSponsor.rotation.set(-0.34, Math.PI, 0);
  torsoPivot.add(humpSponsor);

  const humpVent = new THREE.Mesh(track(new THREE.BoxGeometry(0.076, 0.028, 0.02)), carbonMat);
  humpVent.position.set(0, 0.285, -0.135);
  torsoPivot.add(humpVent);

  // Sharp beveled shoulder carbon/titanium armor sliders (not round balls!)
  for (const s of [-1, 1]) {
    const shPad = new THREE.Mesh(track(new THREE.BoxGeometry(0.09, 0.075, 0.145)), suitAccentMat);
    shPad.position.set(s * 0.205, 0.405, 0.052);
    shPad.rotation.z = s * -0.34;
    const shTi = new THREE.Mesh(track(new THREE.BoxGeometry(0.026, 0.055, 0.095)), titaniumMat);
    shTi.position.set(s * 0.242, 0.415, 0.052);
    shTi.rotation.z = s * -0.34;
    torsoPivot.add(shPad, shTi);
  }

  // =========================================================================
  // AGGRESSIVE MOTOGP AERO HELMET (AGV Pista GP RR / Shoei X-Fifteen silhouette!)
  // =========================================================================
  const headPivot = new THREE.Group();
  headPivot.position.set(0, 0.565, 0.11);
  torsoPivot.add(headPivot);

  // Sculpted angular teardrop helmet profile via LatheGeometry (elongated racing rear!)
  const helmProfile = [
    new THREE.Vector2(0.0, -0.105),
    new THREE.Vector2(0.095, -0.095),
    new THREE.Vector2(0.118, -0.045),
    new THREE.Vector2(0.126, 0.025),
    new THREE.Vector2(0.114, 0.088),
    new THREE.Vector2(0.082, 0.124),
    new THREE.Vector2(0.0, 0.135),
  ];
  const helmGeo = track(new THREE.LatheGeometry(helmProfile, 18));
  helmGeo.scale(0.89, 0.96, 1.24);
  const helmetShell = new THREE.Mesh(helmGeo, helmetLiveryMat);
  helmetShell.castShadow = true;
  headPivot.add(helmetShell);

  // Sharp forward jaw/chinbar wedge & dark intake vent
  const chinShape = new THREE.Shape();
  chinShape.moveTo(-0.085, 0.0);
  chinShape.lineTo(0.085, 0.0);
  chinShape.lineTo(0.055, 0.075);
  chinShape.lineTo(-0.055, 0.075);
  chinShape.closePath();
  const chinGeo = track(new THREE.ExtrudeGeometry(chinShape, { depth: 0.09, bevelEnabled: true, bevelThickness: 0.014, bevelSize: 0.008, bevelSegments: 2 }));
  chinGeo.center();
  chinGeo.rotateX(Math.PI * 0.44);
  const chinBar = new THREE.Mesh(chinGeo, helmetLiveryMat);
  chinBar.position.set(0, -0.046, 0.124);
  const chinVent = new THREE.Mesh(track(new THREE.BoxGeometry(0.052, 0.022, 0.024)), carbonMat);
  chinVent.position.set(0, -0.055, 0.172);
  headPivot.add(chinBar, chinVent);

  // Swept curved iridium MotoGP racing visor + brow aero banner strip
  const visorGeo = track(
    new THREE.SphereGeometry(0.130, 18, 12, -Math.PI * 0.37, Math.PI * 0.74, Math.PI * 0.30, Math.PI * 0.28)
  );
  visorGeo.rotateY(Math.PI * 0.5);
  const visor = new THREE.Mesh(visorGeo, visorMat);
  visor.scale.set(0.92, 0.96, 1.22);
  visor.position.set(0, 0.008, 0.012);
  headPivot.add(visor);

  // Top racing intake ducts
  for (const s of [-0.036, 0.036]) {
    const scoop = new THREE.Mesh(track(new THREE.BoxGeometry(0.028, 0.018, 0.095)), carbonMat);
    scoop.position.set(s, 0.118, 0.015);
    scoop.rotation.x = 0.22;
    headPivot.add(scoop);
  }

  // Aggressive wide swept BIPLANO carbon MotoGP rear spoiler wing!
  const helmSpShape = new THREE.Shape();
  helmSpShape.moveTo(0, 0);
  helmSpShape.lineTo(0.21, 0.045);
  helmSpShape.lineTo(0.185, 0.068);
  helmSpShape.lineTo(0, 0.024);
  helmSpShape.closePath();
  const hspGeo = track(new THREE.ExtrudeGeometry(helmSpShape, { depth: 0.155, bevelEnabled: true, bevelThickness: 0.008, bevelSize: 0.006, bevelSegments: 2 }));
  hspGeo.center();
  hspGeo.rotateY(Math.PI * 0.5);
  const helmSpoiler = new THREE.Mesh(hspGeo, carbonMat);
  helmSpoiler.position.set(0, 0.065, -0.175);
  headPivot.add(helmSpoiler);
  for (const s of [-1, 1]) {
    const fin = new THREE.Mesh(track(new THREE.BoxGeometry(0.012, 0.062, 0.12)), helmetMat);
    fin.position.set(s * 0.082, 0.06, -0.17);
    fin.rotation.set(0.24, s * -0.14, 0);
    headPivot.add(fin);
  }

  // Articulated sharp racing arms + bicep sponsor stripes + blade elbow sliders + gauntlet gloves
  for (const side of [-1, 1]) {
    const shPt = new THREE.Vector3(side * 0.205, 0.395, 0.055);
    const elPt = new THREE.Vector3(side * 0.295, 0.22, 0.20);
    const wrPt = new THREE.Vector3(side * 0.275, 0.215, 0.44);
    addCylBetween(torsoPivot, shPt, elPt, 0.058, 0.044, suitPrimaryMat, track, 8);
    addCylBetween(torsoPivot, elPt, wrPt, 0.044, 0.034, suitAccentMat, track, 8);
    // Sharp angular elbow slider blade (MotoGP style)
    const elbowPuck = new THREE.Mesh(track(new THREE.BoxGeometry(0.022, 0.046, 0.082)), titaniumMat);
    elbowPuck.position.copy(elPt).add(new THREE.Vector3(side * 0.036, -0.012, 0.0));
    elbowPuck.rotation.x = 0.22;
    torsoPivot.add(elbowPuck);
    // Forearm sponsor decal badge
    const armPatch = new THREE.Mesh(track(new THREE.PlaneGeometry(0.11, 0.04)), suitSponsorMat);
    armPatch.position.copy(elPt).lerp(wrPt, 0.45).add(new THREE.Vector3(side * 0.042, 0.01, 0));
    armPatch.rotation.y = side * Math.PI * 0.5;
    torsoPivot.add(armPatch);
    // Gauntlet racing glove with carbon knuckle bar
    const glove = new THREE.Mesh(track(new THREE.BoxGeometry(0.058, 0.048, 0.11)), suitAccentMat);
    glove.position.set(side * 0.275, 0.215, 0.445);
    const knuckle = new THREE.Mesh(track(new THREE.BoxGeometry(0.062, 0.018, 0.036)), carbonMat);
    knuckle.position.set(side * 0.275, 0.242, 0.46);
    torsoPivot.add(glove, knuckle);
  }

  // Sculpted athletic legs, sponsor thigh panels, sharp molded knee sliders & MotoGP racing boots
  const thighGeo = track(new THREE.CylinderGeometry(0.052, 0.070, 0.28, 10));
  const calfGeo = track(new THREE.CylinderGeometry(0.038, 0.054, 0.27, 10));
  const sliderMat = track(new THREE.MeshStandardMaterial({ color: 0xf4f5f7, roughness: 0.38, metalness: 0.08 }));

  const buildLeg = (sideSign: number) => {
    const legPivot = new THREE.Group();
    legPivot.position.set(sideSign * 0.132, 0.02, 0.0);

    const thigh = new THREE.Mesh(thighGeo, suitPrimaryMat);
    thigh.position.set(sideSign * 0.055, -0.075, 0.145);
    thigh.rotation.set(1.18, 0, sideSign * -0.22);
    thigh.castShadow = true;

    // Thigh outer sponsor badge
    const thighPatch = new THREE.Mesh(track(new THREE.PlaneGeometry(0.14, 0.054)), suitSponsorMat);
    thighPatch.position.set(sideSign * 0.116, -0.062, 0.14);
    thighPatch.rotation.set(0.32, sideSign * Math.PI * 0.5, 0);

    // Molded sculpted racing knee puck
    const kneeSlider = new THREE.Mesh(track(new THREE.BoxGeometry(0.034, 0.068, 0.11)), sliderMat);
    kneeSlider.position.set(sideSign * 0.132, -0.138, 0.278);
    kneeSlider.rotation.set(0.28, sideSign * 0.24, sideSign * -0.18);
    const kneeBase = new THREE.Mesh(track(new THREE.BoxGeometry(0.046, 0.078, 0.115)), carbonMat);
    kneeBase.position.set(sideSign * 0.118, -0.138, 0.275);
    kneeBase.rotation.set(0.28, sideSign * 0.24, sideSign * -0.18);

    const kneeAnchor = new THREE.Object3D();
    kneeAnchor.position.set(sideSign * 0.148, -0.145, 0.28);

    // Athletic tapered shin + carbon shin armor
    const calf = new THREE.Mesh(calfGeo, suitAccentMat);
    calf.position.set(sideSign * 0.075, -0.235, 0.135);
    calf.rotation.set(-0.56, 0, sideSign * 0.12);

    // Angled MotoGP racing boot with metallic toe slider
    const boot = new THREE.Mesh(track(new THREE.BoxGeometry(0.072, 0.062, 0.165)), suitPrimaryMat);
    boot.position.set(sideSign * 0.068, -0.325, 0.045);
    boot.rotation.x = 0.24;
    const bootToe = new THREE.Mesh(track(new THREE.BoxGeometry(0.036, 0.024, 0.06)), titaniumMat);
    bootToe.position.set(sideSign * 0.095, -0.338, 0.11);
    const bootAnchor = new THREE.Object3D();
    bootAnchor.position.set(sideSign * 0.088, -0.355, 0.06);

    legPivot.add(thigh, thighPatch, kneeBase, kneeSlider, kneeAnchor, calf, boot, bootToe, bootAnchor);
    riderRoot.add(legPivot);
    return { legPivot, kneeAnchor, bootAnchor };
  };

  const leftLeg = buildLeg(1);
  const rightLeg = buildLeg(-1);
  const leftLegPivot = leftLeg.legPivot;
  const rightLegPivot = rightLeg.legPivot;
  const leftKneeAnchor = leftLeg.kneeAnchor;
  const rightKneeAnchor = rightLeg.kneeAnchor;
  const leftBootAnchor = leftLeg.bootAnchor;
  const rightBootAnchor = rightLeg.bootAnchor;

  // Cockpit camera anchor
  const cockpitAnchor = new THREE.Object3D();
  cockpitAnchor.position.set(0, 0.87, 0.20);
  chassisPivot.add(cockpitAnchor);

  let riderForcedHidden = false;

  const drawDash = (st: BikeAnimationState) => {
    const W = 1024;
    const H = 512;
    const rpmFrac = Math.max(0, Math.min(1, st.rpm / Math.max(1, st.maxRpm)));
    const redlineFrac = Math.min(1, st.redlineRpm / Math.max(1, st.maxRpm));
    const speedStr = String(Math.round(st.speedKmh)).padStart(3, '0');
    const rpmK = (st.rpm / 1000).toFixed(1);
    const leanDegAbs = Math.round(Math.abs(THREE.MathUtils.radToDeg(st.leanRad)));
    const leanSide = st.leanRad > 0.04 ? 'R' : st.leanRad < -0.04 ? 'L' : 'C';
    const leanNorm = THREE.MathUtils.clamp(st.leanRad / 1.02, -1, 1);
    const waterC = Math.round(82 + Math.min(14, (st.rpm / st.maxRpm) * 12));

    const accent =
      currentModelId === 'ducati_v4s'
        ? '#ef4444'
        : currentModelId === 'yamaha_r1'
          ? '#38bdf8'
          : currentModelId === 'bmw_s1000rr'
            ? '#0066b1'
            : '#f97316';

    // Background & top brand bar
    dashCtx.fillStyle = currentModelId === 'yamaha_r1' ? '#050a14' : '#0a0c12';
    dashCtx.fillRect(0, 0, W, H);
    if (currentModelId === 'bmw_s1000rr') {
      dashCtx.fillStyle = '#38bdf8';
      dashCtx.beginPath(); dashCtx.moveTo(0, 0); dashCtx.lineTo(120, 0); dashCtx.lineTo(44, H); dashCtx.lineTo(0, H); dashCtx.fill();
      dashCtx.fillStyle = '#0066b1';
      dashCtx.beginPath(); dashCtx.moveTo(120, 0); dashCtx.lineTo(165, 0); dashCtx.lineTo(89, H); dashCtx.lineTo(44, H); dashCtx.fill();
      dashCtx.fillStyle = '#e11d2f';
      dashCtx.beginPath(); dashCtx.moveTo(165, 0); dashCtx.lineTo(192, 0); dashCtx.lineTo(116, H); dashCtx.lineTo(89, H); dashCtx.fill();
    } else {
      dashCtx.fillStyle = accent;
      dashCtx.fillRect(0, 0, W, 12);
    }

    // Top shift LED strip
    for (let i = 0; i < 14; i++) {
      const th = 0.50 + (i / 14) * 0.48;
      const lit = rpmFrac >= th;
      dashCtx.fillStyle = lit ? (i > 10 ? '#ef4444' : i > 6 ? '#f59e0b' : '#22c55e') : '#1c2029';
      dashCtx.fillRect(46 + i * 67, 26, 52, 18);
    }

    // Numbered RPM scale bar (clear ticks 0..15K)
    const barCount = 40;
    const barLeft = currentModelId === 'bmw_s1000rr' ? 140 : 40;
    const barWidth = W - barLeft - 40;
    const stepX = barWidth / barCount;
    for (let i = 0; i < barCount; i++) {
      const f = i / barCount;
      const x = barLeft + i * stepX;
      const h = 34 + Math.pow(f, 1.25) * 44;
      const y = 158 - h;
      const lit = rpmFrac >= f;
      dashCtx.fillStyle = !lit
        ? '#1b202b'
        : f >= redlineFrac
          ? '#ef4444'
          : f > 0.76
            ? '#f59e0b'
            : accent;
      dashCtx.fillRect(x, y, stepX - 5, h);
    }
    dashCtx.fillStyle = '#cbd5e1';
    dashCtx.font = '700 26px "Bahnschrift", monospace';
    dashCtx.textAlign = 'center';
    dashCtx.textBaseline = 'top';
    for (const k of [0, 3, 6, 9, 12, 15]) {
      const f = Math.min(1, (k * 1000) / st.maxRpm);
      dashCtx.fillText(String(k), barLeft + f * barWidth, 166);
    }

    // Header brand line
    dashCtx.fillStyle = accent;
    dashCtx.font = 'italic 900 28px "Bahnschrift", sans-serif';
    dashCtx.textAlign = 'left';
    dashCtx.fillText(
      `${BIKE_MODELS[currentModelId].brand} ${BIKE_MODELS[currentModelId].shortName}  ·  ${rpmK}K RPM`,
      barLeft,
      204
    );

    // Big Speed readout (left)
    dashCtx.fillStyle = '#ffffff';
    dashCtx.font = '900 156px "Bahnschrift", monospace';
    dashCtx.textAlign = 'left';
    dashCtx.textBaseline = 'middle';
    dashCtx.fillText(speedStr, barLeft, 326);
    dashCtx.fillStyle = '#94a3b8';
    dashCtx.font = '700 30px "Bahnschrift", sans-serif';
    dashCtx.fillText('KM/H', barLeft + 295, 355);

    // Framed big Gear Box (right)
    const gx = W - 240;
    dashCtx.fillStyle = rpmFrac >= redlineFrac ? '#dc2626' : '#141923';
    dashCtx.fillRect(gx, 224, 198, 178);
    dashCtx.strokeStyle = accent;
    dashCtx.lineWidth = 6;
    dashCtx.strokeRect(gx, 224, 198, 178);
    dashCtx.fillStyle = '#94a3b8';
    dashCtx.font = '700 24px "Bahnschrift", sans-serif';
    dashCtx.textAlign = 'center';
    dashCtx.fillText('GEAR', gx + 99, 250);
    dashCtx.fillStyle = '#ffffff';
    dashCtx.font = '900 128px "Bahnschrift", monospace';
    dashCtx.fillText(String(st.gear), gx + 99, 328);

    // Center-bottom telemetry cards (Temp / Lean / Throttle / Brake)
    const cardY = 420;
    dashCtx.fillStyle = '#151924';
    dashCtx.fillRect(barLeft, cardY, W - barLeft - 42, 68);
    dashCtx.strokeStyle = 'rgba(255,255,255,0.16)';
    dashCtx.lineWidth = 2;
    dashCtx.strokeRect(barLeft, cardY, W - barLeft - 42, 68);

    dashCtx.textAlign = 'left';
    dashCtx.textBaseline = 'middle';
    dashCtx.font = '700 24px "Bahnschrift", monospace';
    dashCtx.fillStyle = '#38bdf8';
    dashCtx.fillText(`H2O ${waterC}°C`, barLeft + 22, cardY + 34);
    dashCtx.fillStyle = '#f8fafc';
    dashCtx.fillText(`LEAN ${leanSide}${leanDegAbs}°`, barLeft + 186, cardY + 34);
    dashCtx.fillStyle = '#22c55e';
    dashCtx.fillText(`THR ${Math.round(st.throttle * 100)}%`, barLeft + 360, cardY + 34);
    dashCtx.fillStyle = '#f87171';
    dashCtx.fillText(`BRK ${Math.round(st.brakeIntensity * 100)}%`, barLeft + 505, cardY + 34);
    dashCtx.fillStyle = '#facc15';
    dashCtx.fillText('MODE RACE · DTC 2 · ABS 1', barLeft + 650, cardY + 34);

    // Thin live lean indicator bar right above bottom strip
    dashCtx.fillStyle = '#1d2433';
    dashCtx.fillRect(barLeft, 402, 340, 10);
    dashCtx.fillStyle = accent;
    dashCtx.fillRect(barLeft + 170, 402, leanNorm * 165, 10);

    dashTex.needsUpdate = true;
  };

  if (isPlayer) {
    drawDash({
      leanRad: 0,
      pitchRad: 0,
      steerRad: 0,
      wheelSpinRad: 0,
      suspensionY: 0,
      speedKmh: 0,
      rpm: 1800,
      maxRpm: mod0.maxRpm,
      redlineRpm: mod0.redlineRpm,
      gear: 1,
      brakeIntensity: 0,
      throttle: 0,
    });
  }

  const refreshDecals = (
    brand: string,
    modelLine: string,
    primaryHex: string,
    secondaryHex: string,
    accentHex: string,
    numStr: string,
    modelId?: BikeModelId
  ) => {
    const oldNum = numberTex;
    numberTex = track(makeNumberDecal(numStr, '#f8fafc', '#111318', accentHex));
    numberMat.map = numberTex;
    numberMat.needsUpdate = true;
    oldNum.dispose();

    const oldFairing = fairingDecalTex;
    fairingDecalTex = track(
      makeFairingSponsorDecal(brand, modelLine, primaryHex, secondaryHex, accentHex, numStr, modelId)
    );
    fairingDecalMat.map = fairingDecalTex;
    fairingDecalMat.needsUpdate = true;
    oldFairing.dispose();

    const oldBelly = bellyDecalTex;
    bellyDecalTex = track(makeBellyPanDecal(accentHex));
    bellyDecalMat.map = bellyDecalTex;
    bellyDecalMat.needsUpdate = true;
    oldBelly.dispose();

    const oldPatch = suitPatchTex;
    suitPatchTex = track(makeSuitPatchDecal(numStr, accentHex));
    suitPatchMat.map = suitPatchTex;
    suitPatchMat.needsUpdate = true;
    oldPatch.dispose();

    const oldSuitSp = suitSponsorTex;
    suitSponsorTex = track(makeSuitSponsorStripDecal(brand, 'ÖHLINS · BREMBO', accentHex));
    suitSponsorMat.map = suitSponsorTex;
    suitSponsorMat.needsUpdate = true;
    oldSuitSp.dispose();

    const oldHelm = helmetLiveryTex;
    helmetLiveryTex = track(makeHelmetLiveryDecal(brand, numStr, primaryHex, accentHex));
    helmetLiveryMat.map = helmetLiveryTex;
    helmetLiveryMat.needsUpdate = true;
    oldHelm.dispose();
  };

  const setBikeModel = (modelId: BikeModelId) => {
    currentModelId = modelId;
    const m = BIKE_MODELS[modelId];
    syncBrandGroupVisibility(modelId);
    // Flush-align side decal panels & tail number plates with each bike's unique body width/height
    const dX =
      modelId === 'ducati_v4s'
        ? 0.156
        : modelId === 'yamaha_r1'
          ? 0.226
          : modelId === 'bmw_s1000rr'
            ? 0.236
            : 0.21;
    const dY = modelId === 'honda_cbr1000rrr' ? 0.185 : modelId === 'yamaha_r1' ? 0.23 : 0.215;
    const dZ = modelId === 'honda_cbr1000rrr' ? 0.25 : modelId === 'yamaha_r1' ? 0.16 : 0.21;
    decalL.position.set(dX, dY, dZ);
    decalR.position.set(-dX, dY, dZ);

    const pX =
      modelId === 'ducati_v4s'
        ? 0.112
        : modelId === 'yamaha_r1'
          ? 0.162
          : modelId === 'bmw_s1000rr'
            ? 0.172
            : 0.182;
    const pY =
      modelId === 'ducati_v4s'
        ? 0.63
        : modelId === 'honda_cbr1000rrr'
          ? 0.50
          : 0.56;
    const pZ =
      modelId === 'yamaha_r1'
        ? -0.50
        : modelId === 'honda_cbr1000rrr'
          ? -0.68
          : -0.59;
    pL.position.set(pX, pY, pZ);
    pR.position.set(-pX, pY, pZ);

    // Flush-align Corsa MotoGP windscreen per superbike fairing profile
    if (modelId === 'ducati_v4s') {
      windGroup.position.set(0, 0.445, 0.56);
      windGroup.rotation.set(0.06, 0, 0);
      windGroup.scale.set(0.88, 1.0 * currentWindscreenHeightScale, 1.02);
    } else if (modelId === 'yamaha_r1') {
      windGroup.position.set(0, 0.46, 0.495);
      windGroup.rotation.set(0.02, 0, 0);
      windGroup.scale.set(1.03, 1.02 * currentWindscreenHeightScale, 0.96);
    } else if (modelId === 'bmw_s1000rr') {
      windGroup.position.set(0, 0.475, 0.53);
      windGroup.rotation.set(0.01, 0, 0);
      windGroup.scale.set(1.07, 1.04 * currentWindscreenHeightScale, 0.98);
    } else {
      // Honda CBR1000RR-R SP low-drag swept arrow nose
      windGroup.position.set(0, 0.395, 0.595);
      windGroup.rotation.set(0.14, 0, 0);
      windGroup.scale.set(0.95, 0.98 * currentWindscreenHeightScale, 1.06);
    }

    // Flush-align MotoGP rear red rain light directly into each bike's actual tail undertray (zero floating!)
    if (modelId === 'ducati_v4s') {
      rainLightGroup.position.set(0, 0.678, -0.922);
      rainLightGroup.rotation.set(0.28, 0, 0);
    } else if (modelId === 'yamaha_r1') {
      rainLightGroup.position.set(0, 0.515, -0.695);
      rainLightGroup.rotation.set(0.18, 0, 0);
    } else if (modelId === 'bmw_s1000rr') {
      rainLightGroup.position.set(0, 0.562, -0.822);
      rainLightGroup.rotation.set(0.20, 0, 0);
    } else {
      rainLightGroup.position.set(0, 0.502, -0.985);
      rainLightGroup.rotation.set(0.12, 0, 0);
    }

    // Keep Termignoni sub-variant & exhaust tip anchor synced when switching bike model
    const isCbr = modelId === 'honda_cbr1000rrr';
    termignoniStdGroup.visible = !isCbr;
    termignoniCbrGroup.visible = isCbr;
    if (exhaustGroups.termignoni.visible) {
      exhaustAnchor.position.set(0, isCbr ? 0.365 : 0.508, isCbr ? -1.045 : -0.915);
      flameTwinPods[0].position.x = isCbr ? -0.208 : -0.090;
      flameTwinPods[1].position.x = isCbr ? 0.208 : 0.090;
    }

    primaryMat.color.setHex(m.primary);
    primaryMat.metalness = modelId === 'bmw_s1000rr' ? 0.14 : 0.28;
    primaryMat.roughness = 0.2;
    primaryMat.clearcoat = 1.0;
    accentMat.color.setHex(m.accent);
    rimMat.color.setHex(modelId === 'yamaha_r1' ? 0x0b39a8 : 0x181a1f);
    rimAccentMat.color.setHex(m.accent);
    aluminumMat.color.setHex(m.frameColor);
    forkMat.color.setHex(m.forkColor);
    suitPrimaryMat.color.setHex(m.suitPrimary);
    suitAccentMat.color.setHex(m.suitAccent);
    helmetMat.color.setHex(m.primary);
    refreshDecals(m.brand, m.shortName, m.primaryHex, m.secondaryHex, m.accentHex, m.number, modelId);
    if (isPlayer) {
      drawDash({
        leanRad: 0,
        pitchRad: 0,
        steerRad: 0,
        wheelSpinRad: 0,
        suspensionY: 0,
        speedKmh: 0,
        rpm: 1800,
        maxRpm: m.maxRpm,
        redlineRpm: m.redlineRpm,
        gear: 1,
        brakeIntensity: 0,
        throttle: 0,
      });
    }
  };

  const setLivery = (liveryId: LiveryId) => {
    const l = LIVERIES[liveryId];
    const m = BIKE_MODELS[currentModelId];
    primaryMat.color.setHex(l.primary);
    primaryMat.metalness = l.metalness;
    primaryMat.roughness = l.roughness;
    primaryMat.clearcoat = l.clearcoat;
    accentMat.color.setHex(l.accent);
    rimMat.color.setHex(l.wheelRim);
    rimAccentMat.color.setHex(l.accent);
    suitPrimaryMat.color.setHex(l.suitPrimary);
    suitAccentMat.color.setHex(l.suitAccent);
    helmetMat.color.setHex(l.primary);
    refreshDecals(m.brand, m.shortName, l.hex, m.secondaryHex, l.accentHex, l.number, currentModelId);
  };

  const setLoadout = (loadout: BikeLoadout) => {
    // 1. Real-brand exhaust style, anchor position & single/twin backfire toggle
    const exhId: ExhaustUpgrade = loadout.exhaust in EXHAUST_SPECS ? loadout.exhaust : 'stock';
    exhaustGroups.stock.visible = exhId === 'stock';
    exhaustGroups.akrapovic.visible = exhId === 'akrapovic';
    exhaustGroups.termignoni.visible = exhId === 'termignoni';
    exhaustGroups.sc_project.visible = exhId === 'sc_project';
    exhaustGroups.austin_racing.visible = exhId === 'austin_racing';
    const isCbr = currentModelId === 'honda_cbr1000rrr';
    termignoniStdGroup.visible = !isCbr;
    termignoniCbrGroup.visible = isCbr;
    flameSingleGroup.visible = exhId !== 'termignoni';
    flameTwinGroup.visible = exhId === 'termignoni';
    flameTwinPods[0].position.x = isCbr ? -0.208 : -0.090;
    flameTwinPods[1].position.x = isCbr ? 0.208 : 0.090;
    if (exhId === 'stock') {
      exhaustAnchor.position.set(-0.22, 0.22, -0.89);
    } else if (exhId === 'akrapovic') {
      exhaustAnchor.position.set(-0.22, 0.29, -0.95);
    } else if (exhId === 'termignoni') {
      exhaustAnchor.position.set(0, isCbr ? 0.365 : 0.508, isCbr ? -1.045 : -0.915);
    } else if (exhId === 'sc_project') {
      exhaustAnchor.position.set(-0.23, 0.095, -0.66);
    } else {
      exhaustAnchor.position.set(-0.24, 0.045, -0.56);
    }

    // 2. Aero kit
    biplaneAeroGroup.visible = loadout.aero !== 'stock';
    gpFullExtrasGroup.visible = loadout.aero === 'gp_full';

    // 3. Brakes (disc material/scale & caliper finish)
    const brakeScale = loadout.brakes === 'carbon_ceramic' ? 1.07 : loadout.brakes === 'brembo_gold' ? 1.03 : 0.96;
    if (loadout.brakes === 'carbon_ceramic') {
      discMat.color.setHex(0x3a3d42);
      discMat.metalness = 0.55;
      discMat.roughness = 0.48;
      caliperMat.color.setHex(0xdc2626);
    } else if (loadout.brakes === 'brembo_gold') {
      discMat.color.setHex(0xcbd2db);
      discMat.metalness = 0.95;
      discMat.roughness = 0.28;
      caliperMat.color.setHex(0xdca538);
    } else {
      discMat.color.setHex(0x9ca3af);
      discMat.metalness = 0.88;
      discMat.roughness = 0.36;
      caliperMat.color.setHex(0x2d323a);
    }
    for (const d of [...frontWheelData.discMeshes, ...rearWheelData.discMeshes]) {
      d.scale.set(1, brakeScale, brakeScale);
    }

    // 4. Wheels
    for (const w of [frontWheelData, rearWheelData]) {
      w.stockSpokes.visible = loadout.wheels === 'stock';
      w.forgedSpokes.visible = loadout.wheels === 'forged_mag';
      w.carbonCover.visible = loadout.wheels === 'carbon_aero';
      w.rimMesh.material = loadout.wheels === 'forged_mag' ? goldMat : rimMat;
      w.hubMesh.material = loadout.wheels === 'forged_mag' ? goldMat : rimMat;
    }

    // 5. Windscreen color tint & sharp height
    const ws = WINDSCREEN_SPECS[loadout.windscreen] ?? WINDSCREEN_SPECS.smoked;
    glassMat.color.setHex(ws.colorHex);
    glassMat.opacity = ws.opacity;
    glassMat.metalness = ws.metalness;
    glassMat.roughness = ws.roughness;
    glassMat.emissive.setHex(ws.emissiveTint);
    glassMat.emissiveIntensity = ws.emissiveTint > 0 ? 0.35 : 0;
    currentWindscreenHeightScale = ws.heightScale;
    const baseYScale =
      currentModelId === 'bmw_s1000rr'
        ? 1.04
        : currentModelId === 'yamaha_r1'
          ? 1.02
          : currentModelId === 'honda_cbr1000rrr'
            ? 0.98
            : 1.0;
    windGroup.scale.y = baseYScale * currentWindscreenHeightScale;
  };

  setBikeModel(initialModel);
  setLoadout(initialLoadout);

  const setRiderVisible = (visible: boolean) => {
    riderForcedHidden = !visible;
    riderRoot.visible = visible;
  };

  let dashSkip = 0;
  let riderLeanVisual = 0;
  const _kneeTmp = new THREE.Vector3();
  const updateVisuals = (st: BikeAnimationState, isCockpit: boolean, updateDash: boolean) => {
    const crashed = Boolean(st.crashed);
    const crashProg = st.crashProgress ?? 0;
    const crashSide = st.crashSide ?? 1;
    const t = st.time ?? 0;

    // Compact crisp blue-red exhaust backfire flash right around pipe outlet
    // Keep flameGroup.visible = true so WebGL shaders stay pre-compiled (eliminates 1->2 shift hitch!)
    const bf = THREE.MathUtils.clamp(st.backfireIntensity ?? 0, 0, 1);
    if (bf > 0.03) {
      const flicker = 0.8 + Math.sin(t * 130) * 0.2;
      outerFlameMat.opacity = Math.min(0.96, bf * 0.96 * flicker);
      innerFlameMat.opacity = Math.min(0.98, bf * 0.94 * flicker);
      boreFlashMat.opacity = Math.min(0.98, bf * 0.96 * flicker);
      const scXY = 0.8 + bf * 0.3;
      const scZ = 0.45 + bf * 0.56 * flicker;
      flameGroup.scale.set(scXY, scXY, scZ);
      if (flameLight) flameLight.intensity = bf * 2.5 * flicker;
    } else {
      outerFlameMat.opacity = 0;
      innerFlameMat.opacity = 0;
      boreFlashMat.opacity = 0;
      flameGroup.scale.setScalar(0.001);
      if (flameLight) flameLight.intensity = 0;
    }
    flameGroup.visible = true;

    // Subtle pulsing red glow on MotoGP under-tail rain light during racing/braking
    const rainPulse = 0.55 + 0.45 * Math.sin(t * 14);
    rainLightMat.color.setHex(rainPulse > 0.45 || (st.brakeIntensity ?? 0) > 0.15 ? 0xff2218 : 0x5c0c09);

    const rpmHeat = THREE.MathUtils.clamp((st.rpm - 2200) / 10000, 0.08, 1.0);
    hazeMat.opacity = crashed ? 0 : 0.09 + rpmHeat * 0.16;
    for (let i = 0; i < hazePlanes.length; i++) {
      const hp = hazePlanes[i];
      const wave = Math.sin(t * 14 + i * 2.1);
      hp.position.x = wave * 0.025;
      hp.position.y = 0.03 + i * 0.045 + Math.cos(t * 11 + i) * 0.018;
      const hs = 0.75 + i * 0.28 + Math.sin(t * 9 + i * 1.3) * 0.12;
      hp.scale.set(hs, hs, 1);
    }

    if (!crashed && (st.invulnTimer ?? 0) > 0) {
      root.visible = Math.floor((st.invulnTimer ?? 0) * 14) % 2 === 0;
    } else {
      root.visible = true;
    }

    if (crashed) {
      leanPivot.rotation.z = crashSide * THREE.MathUtils.lerp(0.65, 1.48, Math.min(1, crashProg * 3.5));
      chassisPivot.rotation.x = Math.sin(crashProg * 14) * 0.16;
      chassisPivot.rotation.y = crashSide * crashProg * 1.4;
      chassisPivot.position.y = 0.24 + Math.abs(Math.sin(crashProg * 9)) * 0.12 * (1 - crashProg);
      steeringPivot.rotation.y = -crashSide * 0.48;
      riderRoot.visible = !isCockpit && !riderForcedHidden;
      if (riderRoot.visible) {
        const sep = Math.min(1, crashProg * 2.2);
        riderRoot.position.set(
          -crashSide * (0.25 + sep * 1.65),
          0.35 + Math.abs(Math.sin(crashProg * 8)) * 0.45 * (1 - crashProg),
          -0.25 - sep * 1.9
        );
        riderRoot.rotation.set(
          crashProg * 5.2,
          crashSide * crashProg * 3.8,
          crashSide * crashProg * 4.5
        );
        torsoPivot.rotation.set(0.25, 0, 0);
        headPivot.rotation.set(0, 0, 0);
        leftLegPivot.rotation.set(0.3, 0, 0.45);
        rightLegPivot.rotation.set(-0.2, 0, -0.45);
      }
      frontWheelData.spinGroup.rotation.x = st.wheelSpinRad;
      rearWheelData.spinGroup.rotation.x = st.wheelSpinRad * 0.96;
      tailLightMat.emissiveIntensity = 0.4;
      return;
    }

    chassisPivot.rotation.y = 0;
    riderRoot.rotation.set(0, 0, 0);
    riderRoot.position.z = -0.18;

    // Exact ground-contact kinematics for BOTH extreme lean angles AND high wheelies/stoppies:
    // Prevents rear and front tires from EVER sinking below the road plane (y = 0)!
    const BASE_CHASSIS_Y = 0.355;
    const absLeanRad = Math.abs(st.leanRad);
    const cosL = Math.cos(absLeanRad);
    const sinL = Math.sin(absLeanRad);
    // Elliptical torus tire profile drop (rear: R=0.2343, a=0.125, b=0.1008; front: R=0.2520, a=0.0674, b=0.0624)
    const rearDrop = 0.2343 * cosL + Math.hypot(0.125 * sinL, 0.1008 * cosL);
    const frontDrop = 0.2520 * cosL + Math.hypot(0.0674 * sinL, 0.0624 * cosL);
    const rearLift = rearDrop - (BASE_CHASSIS_Y - 0.02) * cosL;
    const frontLift = frontDrop - (BASE_CHASSIS_Y - 0.0364) * cosL;
    const leanGroundLift = Math.max(0, rearLift, frontLift);

    // Keep lowest wheel glued to road when pitching nose-up (wheelie) or nose-down (brake dive)
    const cosP = Math.cos(st.pitchRad);
    const sinP = Math.sin(st.pitchRad);
    const rearRelY = -0.02 * cosP + 0.72 * sinP;
    const frontRelY = -0.0364 * cosP - 0.7226 * sinP;
    const pitchLift = Math.max(0, -0.02 - rearRelY, -0.0364 - frontRelY);

    leanPivot.position.y = leanGroundLift + pitchLift * cosL;
    leanPivot.rotation.z = st.leanRad;
    chassisPivot.rotation.x = st.pitchRad;
    chassisPivot.position.y = BASE_CHASSIS_Y + st.suspensionY;

    steeringPivot.rotation.y = st.steerRad;

    frontWheelData.spinGroup.rotation.x = st.wheelSpinRad;
    rearWheelData.spinGroup.rotation.x = st.wheelSpinRad * 0.96;

    tailLightMat.emissiveIntensity = 0.9 + st.brakeIntensity * 4.2;

    // Independent smoothly damped rider hang-off (prevents dizzy snap when tapping A/D!)
    riderLeanVisual += (st.leanRad - riderLeanVisual) * 0.14;

    riderRoot.visible = !isCockpit && !riderForcedHidden;
    if (riderRoot.visible) {
      const leanNorm = THREE.MathUtils.clamp(riderLeanVisual / 0.98, -1, 1);
      const absLean = Math.abs(leanNorm);
      riderRoot.position.x = -leanNorm * 0.23;
      riderRoot.position.y = 0.47 - absLean * 0.035;

      const speedTuck = THREE.MathUtils.clamp((st.speedKmh - 95) / 145, 0, 1) * (1 - absLean * 0.55);
      torsoPivot.rotation.x = 0.42 + speedTuck * 0.52;
      torsoPivot.rotation.z = leanNorm * 0.30;
      torsoPivot.rotation.y = -leanNorm * 0.18;

      headPivot.rotation.x = -0.32 - speedTuck * 0.22;
      headPivot.rotation.z = -leanNorm * 0.12;
      headPivot.rotation.y = -leanNorm * 0.20;

      const rightKneeOpen = Math.max(0, leanNorm);
      const leftKneeOpen = Math.max(0, -leanNorm);
      rightLegPivot.rotation.set(0, -rightKneeOpen * 0.26, -rightKneeOpen * 0.44);
      leftLegPivot.rotation.set(0, leftKneeOpen * 0.26, leftKneeOpen * 0.44);

      // EXACT RUNTIME ASPHALT FLOOR CONSTRAINT: mathematically keeps inner knee puck, shin & boot strictly ON/ABOVE road plane (y >= 0.04m)!
      const getHeightInRoot = (anchor: THREE.Object3D): number => {
        _kneeTmp.set(0, 0, 0);
        anchor.localToWorld(_kneeTmp);
        root.worldToLocal(_kneeTmp);
        return _kneeTmp.y;
      };
      const liftLegAboveRoad = (legPivot: THREE.Group, kAnchor: THREE.Object3D, bAnchor: THREE.Object3D, sideSign: number) => {
        const minClear = 0.042;
        root.updateMatrixWorld(true);
        for (let iter = 0; iter < 6; iter++) {
          const ky = getHeightInRoot(kAnchor);
          const by = getHeightInRoot(bAnchor);
          const lowest = Math.min(ky, by);
          if (lowest >= minClear) break;
          const deficit = minClear - lowest;
          // Move leg upward parallel to asphalt (sideSign * positive lifts inner leg OUT/UP when bike leans into sideSign!)
          legPivot.rotation.z += sideSign * Math.min(0.28, deficit * 2.5);
          // Slight hip lift if boot is still dipping
          if (by < ky && by < minClear) {
            riderRoot.position.y += Math.min(0.05, deficit * 0.65);
          }
          root.updateMatrixWorld(true);
        }
      };
      if (rightKneeOpen > 0.12) {
        liftLegAboveRoad(rightLegPivot, rightKneeAnchor, rightBootAnchor, -1);
      }
      if (leftKneeOpen > 0.12) {
        liftLegAboveRoad(leftLegPivot, leftKneeAnchor, leftBootAnchor, 1);
      }
    }

    if (isPlayer && updateDash) {
      dashSkip = (dashSkip + 1) % 2;
      if (dashSkip === 0) drawDash(st);
    }
  };

  return {
    root,
    leanPivot,
    chassisPivot,
    cockpitAnchor,
    exhaustAnchor,
    rearTireAnchor,
    leftKneeAnchor,
    rightKneeAnchor,
    setBikeModel,
    setLivery,
    setLoadout,
    setRiderVisible,
    setHeadlightOn,
    updateVisuals,
    dispose: () => {
      for (const d of disposables) d.dispose();
    },
  };
}
