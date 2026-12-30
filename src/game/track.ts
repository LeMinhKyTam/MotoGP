import * as THREE from 'three';
import type { ProceduralTextureSet } from './textures';
import type { TrackId, TrackMapPoint, TrackSurface } from './types';

export interface TrackSample {
  index: number;
  t: number;
  s: number; // cumulative arc length (m)
  pos: THREE.Vector3;
  tangent: THREE.Vector3; // forward unit vector
  right: THREE.Vector3; // right unit vector (XZ-level perpendicular)
  normal: THREE.Vector3; // surface up unit vector
  curvature: number; // signed curvature: + = turning right, - = turning left
  idealOffset: number; // racing line lateral offset (m)
  targetSpeedMs: number; // ideal cornering speed (m/s)
  suggestedGear: number;
  brakingZone: number; // 0..1 intensity
}

export interface TrackQueryResult {
  index: number;
  s: number;
  lateral: number; // + = right of center, - = left
  groundY: number;
  normal: THREE.Vector3;
  tangent: THREE.Vector3;
  right: THREE.Vector3;
  curvature: number;
  surface: TrackSurface;
  idealOffset: number;
  targetSpeedMs: number;
  suggestedGear: number;
  brakingZone: number;
  barrierLimit: number;
}

export interface GantryLightsController {
  setLitCount: (count: number) => void; // 0..5 red lights on
  setGoFlash: (active: boolean) => void;
}

export interface CircuitData {
  trackId: TrackId;
  isClosed: boolean;
  group: THREE.Group;
  curve: THREE.CatmullRomCurve3;
  samples: TrackSample[];
  totalLength: number;
  roadHalfWidth: number;
  curbWidth: number;
  runoffWidth: number;
  gravelWidth: number;
  barrierHalfWidth: number;
  sectorLengths: [number, number, number];
  grandstandS: number[];
  minimapPoints: TrackMapPoint[];
  minimapBounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  gantryLights: GantryLightsController;
  setNightLights: (enabled: boolean) => void;
  queryAt: (x: number, z: number, hintIdx?: number) => TrackQueryResult;
  sampleAtS: (s: number) => TrackSample;
  getWorldPosAtSD: (s: number, lateral: number, out?: THREE.Vector3) => THREE.Vector3;
  dispose: () => void;
}

const _tmpV = new THREE.Vector3();
const _tmpN = new THREE.Vector3();
const _worldUp = new THREE.Vector3(0, 1, 0);

const TRACK_CONTROL_POINTS: Array<[number, number, number]> = [
  // Main straight (heading -Z)
  [0, 0.0, 190],
  [0, 0.1, 70],
  [0, 0.9, -65],
  [0, 2.2, -195],
  // Turn 1: hard braking right hairpin
  [18, 2.5, -268],
  [68, 1.8, -298],
  [124, 0.2, -265],
  // Turn 2-3: downhill sweeping S-curves
  [152, -2.2, -195],
  [192, -4.0, -125],
  [262, -3.2, -92],
  // Turn 4: fast uphill right sweep
  [306, -0.4, -18],
  [284, 3.0, 74],
  [222, 4.4, 132],
  // Turn 5-6: technical chicane
  [164, 3.2, 166],
  [186, 2.2, 234],
  [140, 1.2, 290],
  // Turn 7: final sweeping carousel
  [68, 0.5, 310],
  [14, 0.0, 274],
];

function computeSpeedGear(speedMs: number): number {
  const kmh = speedMs * 3.6;
  if (kmh < 88) return 1;
  if (kmh < 132) return 2;
  if (kmh < 175) return 3;
  if (kmh < 218) return 4;
  if (kmh < 258) return 5;
  return 6;
}

const PRACTICE_CONTROL_POINTS: Array<[number, number, number]> = [
  // Wide forgiving main straight (heading -Z)
  [0, 0.0, 210],
  [0, 0.0, 40],
  [0, 0.0, -140],
  // Smooth wide Turn 1
  [42, 0.2, -265],
  [145, 0.4, -290],
  [245, 0.2, -225],
  // Gentle flowing S-section for lean angle practice
  [265, 0.0, -90],
  [210, 0.0, 35],
  [255, 0.0, 150],
  // Wide sweeping final bend back onto straight
  [195, 0.0, 268],
  [90, 0.0, 290],
  [16, 0.0, 268],
];

function makeDistanceBannerTex(label: string, accent: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, 512, 128);
  ctx.fillStyle = accent;
  ctx.fillRect(0, 0, 512, 14);
  ctx.fillRect(0, 114, 512, 14);
  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 66px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, 256, 66);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function buildStraightStrip(textures: ProceduralTextureSet, isSoftwareGl: boolean): CircuitData {
  const group = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];
  const trackDisp = <T extends { dispose: () => void }>(d: T): T => {
    disposables.push(d);
    return d;
  };

  const totalLength = 5000; // 5.0 km dead-straight runway!
  const roadHalfWidth = 9.0; // 18m wide 3-lane tarmac strip
  const curbWidth = 0;
  const runoffWidth = 4.0;
  const gravelWidth = 5.0;
  const barrierHalfWidth = 18.2;
  const sampleCount = 500;
  const stepS = totalLength / sampleCount;

  const ctrlVecs = [new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, -totalLength)];
  const curve = new THREE.CatmullRomCurve3(ctrlVecs, false);

  const tangentConst = new THREE.Vector3(0, 0, -1);
  const rightConst = new THREE.Vector3(1, 0, 0);
  const normalConst = new THREE.Vector3(0, 1, 0);

  const samples: TrackSample[] = [];
  for (let i = 0; i < sampleCount; i++) {
    const s = i * stepS;
    samples.push({
      index: i,
      t: i / sampleCount,
      s,
      pos: new THREE.Vector3(0, 0, -s),
      tangent: tangentConst.clone(),
      right: rightConst.clone(),
      normal: normalConst.clone(),
      curvature: 0,
      idealOffset: 0,
      targetSpeedMs: 110,
      suggestedGear: 6,
      brakingZone: 0,
    });
  }

  // Main asphalt strip (high repeat + crisp bump/roughness for realistic gritty road grain!)
  const roadGeo = trackDisp(new THREE.PlaneGeometry(roadHalfWidth * 2, totalLength + 80, 1, 20));
  roadGeo.rotateX(-Math.PI * 0.5);
  const asphaltTex = trackDisp(textures.asphaltAlbedo.clone());
  asphaltTex.needsUpdate = true;
  asphaltTex.repeat.set(1, 680);
  const asphaltRough = trackDisp(textures.asphaltRoughness.clone());
  asphaltRough.needsUpdate = true;
  asphaltRough.repeat.set(1, 680);
  const asphaltB = trackDisp(textures.asphaltBump.clone());
  asphaltB.needsUpdate = true;
  asphaltB.repeat.set(1, 680);
  const roadMat = trackDisp(
    new THREE.MeshStandardMaterial({
      color: 0xa4aab4,
      map: asphaltTex,
      roughnessMap: asphaltRough,
      bumpMap: asphaltB,
      bumpScale: 0.095,
      roughness: 0.96,
      metalness: 0.0,
      envMapIntensity: 0.14,
    })
  );
  const roadMesh = new THREE.Mesh(roadGeo, roadMat);
  roadMesh.position.set(0, 0.04, -totalLength * 0.5);
  roadMesh.receiveShadow = true;
  group.add(roadMesh);

  // Subtle dashed lane divider lines & yellow edge lines (strong sense of insane speed!)
  const whiteLineMat = trackDisp(new THREE.MeshBasicMaterial({ color: 0xe2e8f0, polygonOffset: true, polygonOffsetFactor: -2 }));
  const amberLineMat = trackDisp(new THREE.MeshBasicMaterial({ color: 0xf59e0b, polygonOffset: true, polygonOffsetFactor: -2 }));
  const edgeGeo = trackDisp(new THREE.PlaneGeometry(0.28, totalLength));
  edgeGeo.rotateX(-Math.PI * 0.5);
  for (const ex of [-roadHalfWidth + 0.65, roadHalfWidth - 0.65]) {
    const edge = new THREE.Mesh(edgeGeo, amberLineMat);
    edge.position.set(ex, 0.048, -totalLength * 0.5);
    group.add(edge);
  }
  const dashGeo = trackDisp(new THREE.PlaneGeometry(0.22, 6.0));
  dashGeo.rotateX(-Math.PI * 0.5);
  const dashCountPerLane = Math.floor(totalLength / 18);
  const dashInst = new THREE.InstancedMesh(dashGeo, whiteLineMat, dashCountPerLane * 2);
  const dObj = new THREE.Object3D();
  let di = 0;
  for (let z = 0; z < dashCountPerLane; z++) {
    const wz = -(z * 18 + 6);
    for (const lx of [-3.0, 3.0]) {
      dObj.position.set(lx, 0.05, wz);
      dObj.rotation.set(0, 0, 0);
      dObj.scale.set(1, 1, 1);
      dObj.updateMatrix();
      dashInst.setMatrixAt(di++, dObj.matrix);
    }
  }
  dashInst.instanceMatrix.needsUpdate = true;
  dashInst.computeBoundingSphere();
  group.add(dashInst);

  // Runoff flanks + endless grass horizon
  const runoffMat = trackDisp(
    new THREE.MeshStandardMaterial({
      color: 0x8f959e,
      roughness: 0.98,
      metalness: 0.0,
    })
  );
  const rGeo = trackDisp(new THREE.PlaneGeometry(runoffWidth + gravelWidth, totalLength + 120));
  rGeo.rotateX(-Math.PI * 0.5);
  for (const side of [-1, 1]) {
    const m = new THREE.Mesh(rGeo, runoffMat);
    m.position.set(side * (roadHalfWidth + (runoffWidth + gravelWidth) * 0.5), 0.01, -totalLength * 0.5);
    m.receiveShadow = true;
    group.add(m);
  }
  const grassGeo = trackDisp(new THREE.PlaneGeometry(900, totalLength + 1000));
  grassGeo.rotateX(-Math.PI * 0.5);
  const grassTex = trackDisp(textures.grassAlbedo.clone());
  grassTex.needsUpdate = true;
  grassTex.repeat.set(30, 180);
  const grassMat = trackDisp(new THREE.MeshStandardMaterial({ color: 0xb0ba9f, map: grassTex, roughness: 0.99 }));
  const grassMesh = new THREE.Mesh(grassGeo, grassMat);
  grassMesh.position.set(0, -0.05, -totalLength * 0.5);
  grassMesh.receiveShadow = true;
  group.add(grassMesh);

  // Start / Finish line at s = 25
  const sfGeo = trackDisp(new THREE.PlaneGeometry(roadHalfWidth * 2 - 0.6, 3.0));
  sfGeo.rotateX(-Math.PI * 0.5);
  const sfMat = trackDisp(new THREE.MeshStandardMaterial({ map: textures.startFinishLine, roughness: 0.72, polygonOffset: true, polygonOffsetFactor: -3 }));
  const sfMesh = new THREE.Mesh(sfGeo, sfMat);
  sfMesh.position.set(0, 0.055, -25);
  group.add(sfMesh);

  // Side barriers (instanced low concrete walls)
  const steelMat = trackDisp(new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.45, metalness: 0.75 }));
  const barMat = trackDisp(new THREE.MeshStandardMaterial({ map: textures.tireBarrier, roughness: 0.85 }));
  const segLen = 50;
  const segCount = Math.ceil(totalLength / segLen);
  const barGeo = trackDisp(new THREE.BoxGeometry(0.9, 1.15, segLen + 0.5));
  const barInst = new THREE.InstancedMesh(barGeo, barMat, segCount * 2);
  let bi = 0;
  for (let i = 0; i < segCount; i++) {
    const wz = -(i * segLen + segLen * 0.5);
    for (const side of [-1, 1]) {
      dObj.position.set(side * (barrierHalfWidth + 0.45), 0.55, wz);
      dObj.rotation.set(0, 0, 0);
      dObj.scale.set(1, 1, 1);
      dObj.updateMatrix();
      barInst.setMatrixAt(bi++, dObj.matrix);
    }
  }
  barInst.instanceMatrix.needsUpdate = true;
  barInst.computeBoundingSphere();
  group.add(barInst);

  // Overhead Start Gantry with working 5 red countdown lights
  const gantry = new THREE.Group();
  gantry.position.set(0, 0, -25);
  const gSpan = roadHalfWidth * 2 + 8;
  const gHeight = 8.4;
  const pGeo = trackDisp(new THREE.BoxGeometry(0.9, gHeight, 0.9));
  const gL = new THREE.Mesh(pGeo, steelMat);
  gL.position.set(-gSpan * 0.5, gHeight * 0.5, 0);
  const gR = new THREE.Mesh(pGeo, steelMat);
  gR.position.set(gSpan * 0.5, gHeight * 0.5, 0);
  const startBannerMat = trackDisp(new THREE.MeshStandardMaterial({ map: trackDisp(makeDistanceBannerTex('TOP SPEED STRIP · 5 KM', '#ef4444')), roughness: 0.5 }));
  const gBeam = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(gSpan + 1, 2.0, 1.2)), [steelMat, steelMat, steelMat, steelMat, startBannerMat, startBannerMat]);
  gBeam.position.set(0, gHeight - 0.9, 0);
  gantry.add(gL, gR, gBeam);

  const lightPodsMat: THREE.MeshStandardMaterial[] = [];
  const podHousingGeo = trackDisp(new THREE.BoxGeometry(0.75, 1.4, 0.45));
  const bulbGeo = trackDisp(new THREE.CircleGeometry(0.22, 14));
  for (let i = 0; i < 5; i++) {
    const px = (i - 2) * 1.15;
    const housing = new THREE.Mesh(podHousingGeo, steelMat);
    housing.position.set(px, gHeight - 2.6, 0.35);
    const lMat = trackDisp(new THREE.MeshStandardMaterial({ color: 0x220808, emissive: 0xff1e1e, emissiveIntensity: 0.0, roughness: 0.25 }));
    lightPodsMat.push(lMat);
    const b1 = new THREE.Mesh(bulbGeo, lMat);
    b1.position.set(px, gHeight - 2.28, 0.6);
    const b2 = new THREE.Mesh(bulbGeo, lMat);
    b2.position.set(px, gHeight - 2.9, 0.6);
    gantry.add(housing, b1, b2);
  }
  group.add(gantry);

  // Distance overhead arches every 500 m (500M, 1000M, ..., 4500M, FINISH!)
  const archBeamGeo = trackDisp(new THREE.BoxGeometry(gSpan + 1, 1.9, 1.0));
  for (let d = 500; d <= 4500; d += 500) {
    const arch = new THREE.Group();
    arch.position.set(0, 0, -d);
    const al = new THREE.Mesh(pGeo, steelMat);
    al.position.set(-gSpan * 0.5, gHeight * 0.5, 0);
    const ar = new THREE.Mesh(pGeo, steelMat);
    ar.position.set(gSpan * 0.5, gHeight * 0.5, 0);
    const isFinish = d === 4500;
    const bTex = trackDisp(makeDistanceBannerTex(isFinish ? '4.5 KM · FINISH TRAP' : `${d} M`, isFinish ? '#22c55e' : '#f59e0b'));
    const bMat = trackDisp(new THREE.MeshStandardMaterial({ map: bTex, roughness: 0.45 }));
    const beam = new THREE.Mesh(archBeamGeo, [steelMat, steelMat, steelMat, steelMat, bMat, bMat]);
    beam.position.set(0, gHeight - 0.8, 0);
    arch.add(al, ar, beam);
    group.add(arch);
  }

  // Roadside lamp poles every 160m for screaming speed parallax + night floodlight pools
  const lampGeo = trackDisp(new THREE.CylinderGeometry(0.18, 0.28, 12, 6));
  const lampGlowMat = trackDisp(new THREE.MeshStandardMaterial({ color: 0xfff3db, emissive: 0xffdfab, emissiveIntensity: 1.6 }));
  const lampCount = Math.floor(totalLength / 160);
  const lampInst = new THREE.InstancedMesh(lampGeo, steelMat, lampCount * 2);
  const bulbInst = new THREE.InstancedMesh(trackDisp(new THREE.BoxGeometry(2.6, 0.45, 0.6)), lampGlowMat, lampCount * 2);
  let li = 0;
  for (let i = 0; i < lampCount; i++) {
    const wz = -(i * 160 + 80);
    for (const side of [-1, 1]) {
      dObj.position.set(side * 22.5, 6, wz);
      dObj.rotation.set(0, 0, 0);
      dObj.scale.set(1, 1, 1);
      dObj.updateMatrix();
      lampInst.setMatrixAt(li, dObj.matrix);
      dObj.position.set(side * 21.0, 12.1, wz);
      dObj.updateMatrix();
      bulbInst.setMatrixAt(li, dObj.matrix);
      li++;
    }
  }
  lampInst.instanceMatrix.needsUpdate = true;
  bulbInst.instanceMatrix.needsUpdate = true;
  lampInst.computeBoundingSphere();
  bulbInst.computeBoundingSphere();
  group.add(lampInst, bulbInst);

  // Real overhead lights for night/dusk runs on straight strip
  const straightNightLights: THREE.PointLight[] = [];
  if (!isSoftwareGl) {
    for (let z = 40; z <= 4600; z += 420) {
      const pl = new THREE.PointLight(0xffeed4, 0, 180, 1.0);
      pl.position.set(0, 14, -z);
      group.add(pl);
      straightNightLights.push(pl);
    }
  }
  const setNightLights = (enabled: boolean) => {
    lampGlowMat.emissiveIntensity = enabled ? 4.2 : 0.9;
    for (const pl of straightNightLights) {
      pl.intensity = enabled ? 22 : 0;
    }
  };

  // Spectator grandstands flanking start/launch zone & 4.5km speed trap
  const straightGrandstandS = [45, 130, 2250, 4490];
  {
    const concreteMat = trackDisp(new THREE.MeshStandardMaterial({ color: 0x3b414c, roughness: 0.85 }));
    const seatMat = trackDisp(new THREE.MeshStandardMaterial({ map: textures.grandstandSeats, roughness: 0.78 }));
    const roofMat = trackDisp(new THREE.MeshStandardMaterial({ map: textures.grandstandRoof, roughness: 0.5, metalness: 0.25 }));
    for (const gsS of straightGrandstandS) {
      const side = gsS === 2250 ? 1 : -1;
      const len = gsS < 300 ? 64 : 58;
      const gs = new THREE.Group();
      gs.position.set(side * 30, -0.1, -gsS);
      gs.rotation.y = side === -1 ? Math.PI * 0.5 : -Math.PI * 0.5;
      const base = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(len, 2.6, 12)), concreteMat);
      base.position.set(0, 1.3, 0);
      const tier = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(len, 6.2, 10)), seatMat);
      tier.position.set(0, 5.2, -1.5);
      tier.rotation.x = 0.42;
      const roof = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(len + 2, 0.45, 15)), roofMat);
      roof.position.set(0, 11.4, -0.5);
      roof.rotation.x = 0.12;
      gs.add(base, tier, roof);
      group.add(gs);
    }
  }

  // Flanking trees along the 5km straight corridor
  const treeCount = isSoftwareGl ? 60 : 120;
  const trunkMat = trackDisp(new THREE.MeshStandardMaterial({ color: 0x4b382a, roughness: 0.96 }));
  const leafMat = trackDisp(new THREE.MeshStandardMaterial({ color: 0x3b633c, roughness: 0.9 }));
  const tInst = new THREE.InstancedMesh(trackDisp(new THREE.CylinderGeometry(0.32, 0.48, 4.5, 6)), trunkMat, treeCount);
  const cInst = new THREE.InstancedMesh(trackDisp(new THREE.ConeGeometry(3.5, 11, 7)), leafMat, treeCount);
  for (let i = 0; i < treeCount; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const wz = -((i / treeCount) * totalLength);
    const wx = side * (36 + ((i * 17) % 34));
    const sc = 0.85 + ((i * 23) % 10) * 0.08;
    dObj.rotation.set(0, i * 1.1, 0);
    dObj.scale.set(sc, sc, sc);
    dObj.position.set(wx, 2.2 * sc, wz);
    dObj.updateMatrix();
    tInst.setMatrixAt(i, dObj.matrix);
    dObj.position.set(wx, 8.2 * sc, wz);
    dObj.updateMatrix();
    cInst.setMatrixAt(i, dObj.matrix);
  }
  tInst.instanceMatrix.needsUpdate = true;
  cInst.instanceMatrix.needsUpdate = true;
  tInst.computeBoundingSphere();
  cInst.computeBoundingSphere();
  group.add(tInst, cInst);

  const gantryLights: GantryLightsController = {
    setLitCount: (count: number) => {
      for (let i = 0; i < 5; i++) {
        const on = i < count;
        lightPodsMat[i].emissive.setHex(0xff1e1e);
        lightPodsMat[i].emissiveIntensity = on ? 3.2 : 0.0;
        lightPodsMat[i].color.setHex(on ? 0xff4444 : 0x220808);
      }
    },
    setGoFlash: (active: boolean) => {
      for (let i = 0; i < 5; i++) {
        lightPodsMat[i].emissive.setHex(0x22ff66);
        lightPodsMat[i].emissiveIntensity = active ? 3.0 : 0.0;
        lightPodsMat[i].color.setHex(active ? 0x44ff77 : 0x16241b);
      }
    },
  };

  const sampleAtS = (s: number): TrackSample => {
    const clamped = THREE.MathUtils.clamp(s, 0, totalLength - 0.1);
    const idx = Math.min(sampleCount - 1, Math.floor((clamped / totalLength) * sampleCount));
    return samples[idx];
  };

  const getWorldPosAtSD = (s: number, lateral: number, out = new THREE.Vector3()): THREE.Vector3 => {
    const clamped = THREE.MathUtils.clamp(s, 0, totalLength);
    return out.set(lateral, 0.04, -clamped);
  };

  const queryAt = (x: number, z: number): TrackQueryResult => {
    const s = THREE.MathUtils.clamp(-z, 0, totalLength);
    const idx = Math.min(sampleCount - 1, Math.floor((s / totalLength) * sampleCount));
    const lateral = x;
    const absLat = Math.abs(lateral);
    let surface: TrackSurface = 'asphalt';
    if (absLat <= roadHalfWidth - 0.15) surface = 'asphalt';
    else if (absLat <= roadHalfWidth + runoffWidth) surface = 'runoff';
    else if (absLat <= roadHalfWidth + runoffWidth + gravelWidth) surface = 'gravel';
    else surface = 'grass';
    const groundY = surface === 'asphalt' ? 0.04 : surface === 'runoff' ? 0.02 : -0.02;
    return {
      index: idx,
      s,
      lateral,
      groundY,
      normal: normalConst.clone(),
      tangent: tangentConst,
      right: rightConst,
      curvature: 0,
      surface,
      idealOffset: 0,
      targetSpeedMs: 110,
      suggestedGear: 6,
      brakingZone: 0,
      barrierLimit: barrierHalfWidth - 0.65,
    };
  };

  const minimapPoints: TrackMapPoint[] = [
    { x: 0, z: 0 },
    { x: 0, z: -totalLength },
  ];

  return {
    trackId: 'straight_strip',
    isClosed: false,
    group,
    curve,
    samples,
    totalLength,
    roadHalfWidth,
    curbWidth,
    runoffWidth,
    gravelWidth,
    barrierHalfWidth,
    sectorLengths: [1500, 3000, 4500],
    grandstandS: straightGrandstandS,
    minimapPoints,
    minimapBounds: { minX: -250, maxX: 250, minZ: -totalLength, maxZ: 0 },
    gantryLights,
    setNightLights,
    queryAt,
    sampleAtS,
    getWorldPosAtSD,
    dispose: () => {
      for (const d of disposables) d.dispose();
    },
  };
}

export function buildCircuit(
  textures: ProceduralTextureSet,
  isSoftwareGl: boolean,
  trackId: TrackId = 'gp_circuit'
): CircuitData {
  if (trackId === 'straight_strip') {
    return buildStraightStrip(textures, isSoftwareGl);
  }

  const group = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];
  const trackDisp = <T extends { dispose: () => void }>(d: T): T => {
    disposables.push(d);
    return d;
  };

  const isPractice = trackId === 'practice';
  const roadHalfWidth = isPractice ? 9.0 : 6.5; // Extra wide 18m tarmac for practice!
  const curbWidth = 1.65;
  const runoffWidth = isPractice ? 4.2 : 3.2;
  const gravelWidth = isPractice ? 8.2 : 7.2;
  const barrierHalfWidth = isPractice ? 22.8 : 18.8;

  const ctrlPts = isPractice ? PRACTICE_CONTROL_POINTS : TRACK_CONTROL_POINTS;
  const ctrlVecs = ctrlPts.map(([x, y, z]) => new THREE.Vector3(x, y, z));
  const curve = new THREE.CatmullRomCurve3(ctrlVecs, true, 'catmullrom', 0.5);
  const totalLength = curve.getLength();

  const sampleCount = 720;
  const samples: TrackSample[] = [];
  const stepS = totalLength / sampleCount;

  // First pass: positions, tangents, rights, normals
  for (let i = 0; i < sampleCount; i++) {
    const t = i / sampleCount;
    const pos = curve.getPointAt(t);
    const tangent = curve.getTangentAt(t).normalize();
    const right = new THREE.Vector3().crossVectors(tangent, _worldUp).normalize();
    const normal = new THREE.Vector3().crossVectors(right, tangent).normalize();
    samples.push({
      index: i,
      t,
      s: i * stepS,
      pos,
      tangent,
      right,
      normal,
      curvature: 0,
      idealOffset: 0,
      targetSpeedMs: 85,
      suggestedGear: 6,
      brakingZone: 0,
    });
  }

  // Second pass: signed curvature (smoothed)
  const rawCurv = new Float32Array(sampleCount);
  for (let i = 0; i < sampleCount; i++) {
    const prev = samples[(i - 3 + sampleCount) % sampleCount];
    const next = samples[(i + 3) % sampleCount];
    const dt = (next.tangent.x - prev.tangent.x) * samples[i].right.x + (next.tangent.z - prev.tangent.z) * samples[i].right.z;
    const ds = stepS * 6;
    rawCurv[i] = dt / Math.max(ds, 1);
  }
  for (let i = 0; i < sampleCount; i++) {
    let sum = 0;
    for (let k = -4; k <= 4; k++) {
      sum += rawCurv[(i + k + sampleCount) % sampleCount];
    }
    samples[i].curvature = sum / 9;
  }

  // Third pass: ideal racing line offset & speed profile (forward/backward pass)
  for (let i = 0; i < sampleCount; i++) {
    const c = samples[i].curvature;
    // Shift toward inside apex of sharp turns, gently outward on approach
    const apexShift = THREE.MathUtils.clamp(c * 240, -roadHalfWidth + 1.8, roadHalfWidth - 1.8);
    samples[i].idealOffset = apexShift;
  }
  // Smooth ideal line
  const smoothedOffset = new Float32Array(sampleCount);
  for (let i = 0; i < sampleCount; i++) {
    let sOff = 0;
    for (let k = -10; k <= 10; k++) {
      sOff += samples[(i + k + sampleCount) % sampleCount].idealOffset;
    }
    smoothedOffset[i] = sOff / 21;
  }
  for (let i = 0; i < sampleCount; i++) {
    samples[i].idealOffset = smoothedOffset[i];
    const absC = Math.abs(samples[i].curvature);
    const maxLatA = 13.8; // realistic slick cornering ~1.4g
    const cornerSpeed = absC > 0.0005 ? Math.sqrt(maxLatA / absC) : 88;
    samples[i].targetSpeedMs = Math.min(86, Math.max(21, cornerSpeed));
  }
  // Backward braking pass (realistic heavy braking decel ~11.5 m/s^2)
  for (let pass = 0; pass < 3; pass++) {
    for (let i = sampleCount - 1; i >= 0; i--) {
      const next = samples[(i + 1) % sampleCount];
      const maxBrakeV = Math.sqrt(next.targetSpeedMs * next.targetSpeedMs + 2 * 11.2 * stepS);
      if (maxBrakeV < samples[i].targetSpeedMs) {
        samples[i].targetSpeedMs = maxBrakeV;
      }
    }
  }
  // Forward accel pass
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < sampleCount; i++) {
      const prev = samples[(i - 1 + sampleCount) % sampleCount];
      const maxAccV = Math.sqrt(prev.targetSpeedMs * prev.targetSpeedMs + 2 * 7.8 * stepS);
      if (maxAccV < samples[i].targetSpeedMs) {
        samples[i].targetSpeedMs = maxAccV;
      }
    }
  }
  for (let i = 0; i < sampleCount; i++) {
    samples[i].suggestedGear = computeSpeedGear(samples[i].targetSpeedMs);
    const ahead = samples[(i + 14) % sampleCount];
    const drop = samples[i].targetSpeedMs - ahead.targetSpeedMs;
    samples[i].brakingZone = THREE.MathUtils.clamp(drop / 24, 0, 1);
  }

  // Minimap data
  const minimapPoints: TrackMapPoint[] = [];
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (let i = 0; i < sampleCount; i += 6) {
    const p = samples[i].pos;
    minimapPoints.push({ x: p.x, z: p.z });
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.z < minZ) minZ = p.z;
    if (p.z > maxZ) maxZ = p.z;
  }

  const sectorLengths: [number, number, number] = [
    totalLength / 3,
    (totalLength * 2) / 3,
    totalLength,
  ];

  // --- Helper for ribbon BufferGeometry ---
  const buildRibbon = (
    offsetInner: number,
    offsetOuter: number,
    yLiftInner: number,
    yLiftOuter: number,
    uRepeat: number,
    vRepeat: number,
    colorFn?: (sIdx: number, side: number) => [number, number, number]
  ): THREE.BufferGeometry => {
    const cols = colorFn ? 5 : 2;
    const positions = new Float32Array((sampleCount + 1) * cols * 3);
    const normals = new Float32Array((sampleCount + 1) * cols * 3);
    const uvs = new Float32Array((sampleCount + 1) * cols * 2);
    const colors = colorFn ? new Float32Array((sampleCount + 1) * cols * 3) : null;
    const indices: number[] = [];

    for (let i = 0; i <= sampleCount; i++) {
      const smp = samples[i % sampleCount];
      const vCoord = (i / sampleCount) * vRepeat;
      for (let c = 0; c < cols; c++) {
        const frac = c / (cols - 1);
        const lat = THREE.MathUtils.lerp(offsetInner, offsetOuter, frac);
        const yOff = THREE.MathUtils.lerp(yLiftInner, yLiftOuter, frac);
        const idx = i * cols + c;
        positions[idx * 3] = smp.pos.x + smp.right.x * lat;
        positions[idx * 3 + 1] = smp.pos.y + yOff;
        positions[idx * 3 + 2] = smp.pos.z + smp.right.z * lat;

        normals[idx * 3] = smp.normal.x;
        normals[idx * 3 + 1] = smp.normal.y;
        normals[idx * 3 + 2] = smp.normal.z;

        uvs[idx * 2] = frac * uRepeat;
        uvs[idx * 2 + 1] = vCoord;

        if (colors && colorFn) {
          const [r, g, b] = colorFn(i % sampleCount, frac);
          colors[idx * 3] = r;
          colors[idx * 3 + 1] = g;
          colors[idx * 3 + 2] = b;
        }
      }
    }

    for (let i = 0; i < sampleCount; i++) {
      for (let c = 0; c < cols - 1; c++) {
        const a = i * cols + c;
        const b = a + 1;
        const d = (i + 1) * cols + c;
        const e = d + 1;
        // Upward-facing winding (tangent is forward, right is +right => (b-a) x (d-a) points +Y)
        indices.push(a, b, d);
        indices.push(b, e, d);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    if (colors) geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.setIndex(indices);
    return trackDisp(geo);
  };

  // --- 1. Road Asphalt with Baked Darkened Rubber Racing Line ---
  const roadGeo = buildRibbon(
    -roadHalfWidth,
    roadHalfWidth,
    0.04,
    0.04,
    1,
    1,
    (sIdx, frac) => {
      const smp = samples[sIdx];
      const lat = THREE.MathUtils.lerp(-roadHalfWidth, roadHalfWidth, frac);
      const distIdeal = Math.abs(lat - smp.idealOffset);
      const rubberMask = Math.exp(-(distIdeal * distIdeal) / 2.2);
      // Darker glossy rubber strip along racing line + braking zone marble darkening
      const brakeDark = smp.brakingZone * 0.14 * Math.exp(-(distIdeal * distIdeal) / 5.0);
      const shade = 1.0 - rubberMask * 0.28 - brakeDark;
      return [shade, shade * 0.99, shade * 0.98];
    }
  );
  const roadMat = trackDisp(
    new THREE.MeshStandardMaterial({
      color: 0xaab0ba,
      map: textures.asphaltAlbedo,
      roughnessMap: textures.asphaltRoughness,
      bumpMap: textures.asphaltBump,
      bumpScale: 0.095,
      roughness: 0.96,
      metalness: 0.0,
      envMapIntensity: 0.15,
      vertexColors: true,
    })
  );
  const roadMesh = new THREE.Mesh(roadGeo, roadMat);
  roadMesh.receiveShadow = true;
  group.add(roadMesh);

  // --- 2. Tarmac Runoff Borders (both sides) ---
  const runoffMat = trackDisp(
    new THREE.MeshStandardMaterial({
      color: 0x9aa0a8,
      map: textures.runoffAlbedo,
      bumpMap: textures.asphaltBump,
      bumpScale: 0.025,
      roughness: 0.98,
      metalness: 0.0,
      envMapIntensity: 0.12,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
    })
  );
  const runoffLeft = new THREE.Mesh(
    buildRibbon(-(roadHalfWidth + runoffWidth), -roadHalfWidth, 0.01, 0.03, 1, 1),
    runoffMat
  );
  runoffLeft.receiveShadow = true;
  const runoffRight = new THREE.Mesh(
    buildRibbon(roadHalfWidth, roadHalfWidth + runoffWidth, 0.03, 0.01, 1, 1),
    runoffMat
  );
  runoffRight.receiveShadow = true;
  group.add(runoffLeft, runoffRight);

  // --- 3. Gravel Traps (wide pebble strips flanking runoff) ---
  const gravelMat = trackDisp(
    new THREE.MeshStandardMaterial({
      color: 0xbcb3a4,
      map: textures.gravelAlbedo,
      bumpMap: textures.gravelBump,
      bumpScale: 0.08,
      roughness: 1.0,
      metalness: 0.0,
      envMapIntensity: 0.1,
    })
  );
  const gravelLeft = new THREE.Mesh(
    buildRibbon(-(roadHalfWidth + runoffWidth + gravelWidth), -(roadHalfWidth + runoffWidth), -0.04, 0.0, 1, 1),
    gravelMat
  );
  gravelLeft.receiveShadow = true;
  const gravelRight = new THREE.Mesh(
    buildRibbon(roadHalfWidth + runoffWidth, roadHalfWidth + runoffWidth + gravelWidth, 0.0, -0.04, 1, 1),
    gravelMat
  );
  gravelRight.receiveShadow = true;
  group.add(gravelLeft, gravelRight);

  // --- 4. Raised 3D Red-White Rumble Curbs on Curves ---
  const curbMat = trackDisp(
    new THREE.MeshStandardMaterial({
      color: 0xd0d4da,
      map: textures.curbAlbedo,
      bumpMap: textures.curbBump,
      bumpScale: 0.04,
      roughness: 0.9,
      metalness: 0.0,
      envMapIntensity: 0.16,
    })
  );

  const buildCurbSegments = (side: -1 | 1) => {
    const positions: number[] = [];
    const normals: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    let vertOffset = 0;

    const pushQuad = (
      p0: THREE.Vector3,
      p1: THREE.Vector3,
      p2: THREE.Vector3,
      p3: THREE.Vector3,
      n: THREE.Vector3,
      v0: number,
      v1: number
    ) => {
      positions.push(p0.x, p0.y, p0.z, p1.x, p1.y, p1.z, p2.x, p2.y, p2.z, p3.x, p3.y, p3.z);
      for (let k = 0; k < 4; k++) normals.push(n.x, n.y, n.z);
      uvs.push(0, v0, 1, v0, 0, v1, 1, v1);
      indices.push(vertOffset, vertOffset + 1, vertOffset + 2, vertOffset + 1, vertOffset + 3, vertOffset + 2);
      vertOffset += 4;
    };

    for (let i = 0; i < sampleCount; i++) {
      const s0 = samples[i];
      const s1 = samples[(i + 1) % sampleCount];
      // Show curb on inside apex OR sharp outer exit
      const c = s0.curvature;
      const onInside = side === 1 ? c > 0.0028 : c < -0.0028;
      const onExit = side === 1 ? c < -0.0042 : c > 0.0042;
      if (!onInside && !onExit) continue;

      const innerLat = side * (roadHalfWidth - 0.12);
      const outerLat = side * (roadHalfWidth + curbWidth);
      const aLat = Math.min(innerLat, outerLat);
      const bLat = Math.max(innerLat, outerLat);
      const hA = side === 1 ? 0.055 : 0.12;
      const hB = side === 1 ? 0.12 : 0.055;

      const p0 = new THREE.Vector3(s0.pos.x + s0.right.x * aLat, s0.pos.y + hA, s0.pos.z + s0.right.z * aLat);
      const p1 = new THREE.Vector3(s0.pos.x + s0.right.x * bLat, s0.pos.y + hB, s0.pos.z + s0.right.z * bLat);
      const p2 = new THREE.Vector3(s1.pos.x + s1.right.x * aLat, s1.pos.y + hA, s1.pos.z + s1.right.z * aLat);
      const p3 = new THREE.Vector3(s1.pos.x + s1.right.x * bLat, s1.pos.y + hB, s1.pos.z + s1.right.z * bLat);
      const v0 = s0.s * 0.18;
      const v1 = s1.s * 0.18;
      pushQuad(p0, p1, p2, p3, s0.normal, v0, v1);
    }

    if (indices.length === 0) return;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    const mesh = new THREE.Mesh(trackDisp(geo), curbMat);
    mesh.receiveShadow = true;
    mesh.castShadow = true;
    group.add(mesh);
  };
  buildCurbSegments(-1);
  buildCurbSegments(1);

  // --- 5. Undulating Surrounding Terrain (seamless match to track heights) ---
  const terrSize = 1400;
  const terrSegs = isSoftwareGl ? 72 : 112;
  const terrGeo = new THREE.PlaneGeometry(terrSize, terrSize, terrSegs, terrSegs);
  terrGeo.rotateX(-Math.PI / 2);
  const tPos = terrGeo.attributes.position as THREE.BufferAttribute;

  // Center terrain over circuit bounding box
  const centerX = (minX + maxX) * 0.5;
  const centerZ = (minZ + maxZ) * 0.5;

  for (let i = 0; i < tPos.count; i++) {
    const wx = tPos.getX(i) + centerX;
    const wz = tPos.getZ(i) + centerZ;
    // Find nearest track sample (stride 4 for fast generation)
    let bestD2 = Infinity;
    let bestY = 0;
    for (let k = 0; k < sampleCount; k += 4) {
      const sp = samples[k].pos;
      const dx = wx - sp.x;
      const dz = wz - sp.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestD2) {
        bestD2 = d2;
        bestY = sp.y;
      }
    }
    const dist = Math.sqrt(bestD2);
    // Keep terrain cleanly below road & gravel within 24m, then gently roll into hills toward horizon
    const hillWave =
      Math.sin(wx * 0.0085) * Math.cos(wz * 0.0075) * 26 +
      Math.sin(wx * 0.019 + wz * 0.014) * 9 +
      Math.max(0, (dist - 190) * 0.14);
    const blend = THREE.MathUtils.smoothstep(dist, 24, 95);
    const wy = THREE.MathUtils.lerp(bestY - 0.18, bestY - 0.18 + Math.max(-2.5, hillWave), blend);
    tPos.setXYZ(i, wx, wy, wz);
  }
  terrGeo.computeVertexNormals();
  trackDisp(terrGeo);

  const grassMat = trackDisp(
    new THREE.MeshStandardMaterial({
      color: 0xbec5b8,
      map: textures.grassAlbedo,
      bumpMap: textures.grassBump,
      bumpScale: 0.06,
      roughness: 0.99,
      metalness: 0.0,
      envMapIntensity: 0.1,
    })
  );
  const terrainMesh = new THREE.Mesh(terrGeo, grassMat);
  terrainMesh.receiveShadow = true;
  group.add(terrainMesh);

  // --- 6. Start / Finish Line & Grid Boxes ---
  const sfSample = samples[0];
  const sfGeo = trackDisp(new THREE.PlaneGeometry(roadHalfWidth * 2 - 0.4, 3.2));
  sfGeo.rotateX(-Math.PI / 2);
  const sfMat = trackDisp(
    new THREE.MeshStandardMaterial({
      map: textures.startFinishLine,
      roughness: 0.72,
      metalness: 0.0,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    })
  );
  const sfMesh = new THREE.Mesh(sfGeo, sfMat);
  sfMesh.position.set(sfSample.pos.x, sfSample.pos.y + 0.06, sfSample.pos.z);
  sfMesh.rotation.y = Math.atan2(sfSample.tangent.x, sfSample.tangent.z);
  sfMesh.receiveShadow = true;
  group.add(sfMesh);

  // Helper to get world pos at (s, lateral)
  const sampleAtS = (s: number): TrackSample => {
    const wrapped = ((s % totalLength) + totalLength) % totalLength;
    const fIdx = (wrapped / totalLength) * sampleCount;
    const i = Math.floor(fIdx) % sampleCount;
    return samples[i];
  };

  const getWorldPosAtSD = (s: number, lateral: number, out = new THREE.Vector3()): THREE.Vector3 => {
    const wrapped = ((s % totalLength) + totalLength) % totalLength;
    const fIdx = (wrapped / totalLength) * sampleCount;
    const i0 = Math.floor(fIdx) % sampleCount;
    const i1 = (i0 + 1) % sampleCount;
    const frac = fIdx - Math.floor(fIdx);
    const s0 = samples[i0];
    const s1 = samples[i1];
    const px = THREE.MathUtils.lerp(s0.pos.x, s1.pos.x, frac);
    const py = THREE.MathUtils.lerp(s0.pos.y, s1.pos.y, frac);
    const pz = THREE.MathUtils.lerp(s0.pos.z, s1.pos.z, frac);
    const rx = THREE.MathUtils.lerp(s0.right.x, s1.right.x, frac);
    const rz = THREE.MathUtils.lerp(s0.right.z, s1.right.z, frac);
    return out.set(px + rx * lateral, py + 0.04, pz + rz * lateral);
  };

  // Painted starting grid brackets behind S/F line
  const gridMat = trackDisp(
    new THREE.MeshBasicMaterial({
      color: 0xf1f5f9,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    })
  );
  const gridSlots: Array<[number, number]> = [
    [totalLength - 8, 2.2],
    [totalLength - 13.5, -2.2],
    [totalLength - 19, 2.2],
    [totalLength - 24.5, -2.2],
    [totalLength - 30, 0.0],
  ];
  const barGeoH = trackDisp(new THREE.PlaneGeometry(1.5, 0.14));
  barGeoH.rotateX(-Math.PI / 2);
  const barGeoV = trackDisp(new THREE.PlaneGeometry(0.14, 1.4));
  barGeoV.rotateX(-Math.PI / 2);
  for (const [gs, gl] of gridSlots) {
    const smp = sampleAtS(gs);
    const box = new THREE.Group();
    const wp = getWorldPosAtSD(gs, gl);
    box.position.set(wp.x, wp.y + 0.025, wp.z);
    box.rotation.y = Math.atan2(smp.tangent.x, smp.tangent.z);
    const front = new THREE.Mesh(barGeoH, gridMat);
    front.position.set(0, 0, 1.15);
    const left = new THREE.Mesh(barGeoV, gridMat);
    left.position.set(-0.7, 0, 0.48);
    const right = new THREE.Mesh(barGeoV, gridMat);
    right.position.set(0.7, 0, 0.48);
    box.add(front, left, right);
    group.add(box);
  }

  // Starting grid now uses the exact same matte gritty asphalt (fake mirror Reflector removed!)

  // --- 7. Start / Finish Gantry with 5 Starting Lights ---
  const steelMat = trackDisp(
    new THREE.MeshStandardMaterial({
      color: 0x2a303a,
      roughness: 0.42,
      metalness: 0.8,
    })
  );
  const gantry = new THREE.Group();
  const gantryPos = sfSample.pos.clone();
  gantry.position.set(gantryPos.x, gantryPos.y, gantryPos.z);
  gantry.rotation.y = Math.atan2(sfSample.tangent.x, sfSample.tangent.z);

  const gSpan = roadHalfWidth * 2 + 12;
  const gHeight = 8.4;
  const pillarGeo = trackDisp(new THREE.BoxGeometry(0.9, gHeight, 0.9));
  const leftPillar = new THREE.Mesh(pillarGeo, steelMat);
  leftPillar.position.set(-gSpan * 0.5, gHeight * 0.5, 0);
  leftPillar.castShadow = true;
  const rightPillar = new THREE.Mesh(pillarGeo, steelMat);
  rightPillar.position.set(gSpan * 0.5, gHeight * 0.5, 0);
  rightPillar.castShadow = true;

  const trussGeo = trackDisp(new THREE.BoxGeometry(gSpan + 1.2, 2.1, 1.35));
  const gantryBannerMat = trackDisp(
    new THREE.MeshStandardMaterial({
      map: textures.gantryBanner,
      roughness: 0.55,
      metalness: 0.15,
    })
  );
  const gantryBeam = new THREE.Mesh(trussGeo, [steelMat, steelMat, steelMat, steelMat, gantryBannerMat, gantryBannerMat]);
  gantryBeam.position.set(0, gHeight - 0.9, 0);
  gantryBeam.castShadow = true;
  gantry.add(leftPillar, rightPillar, gantryBeam);

  // 5 Starting Light Pods (facing backwards toward the grid, i.e., -Z in gantry local space since tangent is +Z forward)
  const lightPodsMat: THREE.MeshStandardMaterial[] = [];
  const podHousingGeo = trackDisp(new THREE.BoxGeometry(0.75, 1.5, 0.45));
  const bulbGeo = trackDisp(new THREE.CircleGeometry(0.22, 16));
  for (let i = 0; i < 5; i++) {
    const px = (i - 2) * 1.15;
    const housing = new THREE.Mesh(podHousingGeo, steelMat);
    housing.position.set(px, gHeight - 2.65, -0.35);
    const lMat = trackDisp(
      new THREE.MeshStandardMaterial({
        color: 0x220808,
        emissive: 0xff1e1e,
        emissiveIntensity: 0.0,
        roughness: 0.25,
      })
    );
    lightPodsMat.push(lMat);
    const bulbTop = new THREE.Mesh(bulbGeo, lMat);
    bulbTop.rotation.y = Math.PI;
    bulbTop.position.set(px, gHeight - 2.32, -0.59);
    const bulbBot = new THREE.Mesh(bulbGeo, lMat);
    bulbBot.rotation.y = Math.PI;
    bulbBot.position.set(px, gHeight - 2.95, -0.59);
    gantry.add(housing, bulbTop, bulbBot);
  }
  group.add(gantry);

  const gantryLights: GantryLightsController = {
    setLitCount: (count: number) => {
      for (let i = 0; i < 5; i++) {
        const on = i < count;
        lightPodsMat[i].emissive.setHex(0xff1e1e);
        lightPodsMat[i].emissiveIntensity = on ? 3.2 : 0.0;
        lightPodsMat[i].color.setHex(on ? 0xff4444 : 0x220808);
      }
    },
    setGoFlash: (active: boolean) => {
      for (let i = 0; i < 5; i++) {
        lightPodsMat[i].emissive.setHex(0x22ff66);
        lightPodsMat[i].emissiveIntensity = active ? 3.0 : 0.0;
        lightPodsMat[i].color.setHex(active ? 0x44ff77 : 0x16241b);
      }
    },
  };

  // --- 8. Overhead Circuit Bridge (Sector 2) ---
  const brSmp = sampleAtS(totalLength * 0.44);
  const bridge = new THREE.Group();
  bridge.position.set(brSmp.pos.x, brSmp.pos.y, brSmp.pos.z);
  bridge.rotation.y = Math.atan2(brSmp.tangent.x, brSmp.tangent.z);
  const brSpan = roadHalfWidth * 2 + 16;
  const brMat = trackDisp(
    new THREE.MeshStandardMaterial({
      map: textures.bridgeBanner,
      roughness: 0.5,
      metalness: 0.2,
    })
  );
  const brDeck = new THREE.Mesh(
    trackDisp(new THREE.BoxGeometry(brSpan, 2.3, 3.2)),
    [steelMat, steelMat, steelMat, steelMat, brMat, brMat]
  );
  brDeck.position.set(0, 8.2, 0);
  brDeck.castShadow = true;
  const brPillarGeo = trackDisp(new THREE.BoxGeometry(1.4, 8.4, 2.4));
  const brPL = new THREE.Mesh(brPillarGeo, steelMat);
  brPL.position.set(-brSpan * 0.5, 4.2, 0);
  brPL.castShadow = true;
  const brPR = new THREE.Mesh(brPillarGeo, steelMat);
  brPR.position.set(brSpan * 0.5, 4.2, 0);
  brPR.castShadow = true;
  bridge.add(brDeck, brPL, brPR);
  group.add(bridge);

  // --- 9. Grandstands & Pit Garages Along Main Straight ---
  const buildGrandstand = (sCenter: number, side: -1 | 1, length: number) => {
    const gsSmp = sampleAtS(sCenter);
    const gs = new THREE.Group();
    const wp = getWorldPosAtSD(sCenter, side * 30);
    gs.position.set(wp.x, wp.y - 0.1, wp.z);
    gs.rotation.y = Math.atan2(gsSmp.tangent.x, gsSmp.tangent.z) + (side === -1 ? Math.PI * 0.5 : -Math.PI * 0.5);

    const concreteMat = trackDisp(new THREE.MeshStandardMaterial({ color: 0x3b414c, roughness: 0.85 }));
    const seatMat = trackDisp(new THREE.MeshStandardMaterial({ map: textures.grandstandSeats, roughness: 0.78 }));
    const roofMat = trackDisp(new THREE.MeshStandardMaterial({ map: textures.grandstandRoof, roughness: 0.5, metalness: 0.25 }));

    const base = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(length, 2.6, 12)), concreteMat);
    base.position.set(0, 1.3, 0);
    base.receiveShadow = true;
    base.castShadow = true;

    const tier = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(length, 6.2, 10)), seatMat);
    tier.position.set(0, 5.2, -1.5);
    tier.rotation.x = 0.42;
    tier.receiveShadow = true;
    tier.castShadow = true;

    const roof = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(length + 2, 0.45, 15)), roofMat);
    roof.position.set(0, 11.4, -0.5);
    roof.rotation.x = 0.12;
    roof.castShadow = true;

    gs.add(base, tier, roof);
    // Support columns
    for (let x = -length * 0.45; x <= length * 0.45; x += length * 0.225) {
      const col = new THREE.Mesh(trackDisp(new THREE.CylinderGeometry(0.25, 0.28, 11.2, 8)), steelMat);
      col.position.set(x, 5.6, -5.8);
      gs.add(col);
    }

    // Colorful instanced seated spectators packed along the grandstand tiers!
    const rows = 5;
    const cols = Math.floor(length / 1.85);
    const totalFans = rows * cols;
    const fanGeo = trackDisp(new THREE.CapsuleGeometry(0.22, 0.42, 4, 6));
    const fanMat = trackDisp(new THREE.MeshStandardMaterial({ roughness: 0.85 }));
    const fansInst = new THREE.InstancedMesh(fanGeo, fanMat, totalFans);
    const fanDummy = new THREE.Object3D();
    const fanPalette = [0xe11d48, 0xf8fafc, 0x2563eb, 0xfacc15, 0x16a34a, 0xef4444, 0x0ea5e9, 0x1e293b, 0xf97316];
    const tmpCol = new THREE.Color();
    let fi = 0;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const fx = -length * 0.47 + c * (length * 0.94 / Math.max(1, cols - 1)) + (((r * 13 + c * 7) % 5) - 2) * 0.08;
        const fy = 3.15 + r * 1.12;
        const fz = 1.9 - r * 1.75;
        fanDummy.position.set(fx, fy, fz);
        fanDummy.rotation.set(0.08, 0, 0);
        const hScale = 0.86 + (((r * 17 + c * 11) % 7) * 0.045);
        fanDummy.scale.set(1, hScale, 1);
        fanDummy.updateMatrix();
        fansInst.setMatrixAt(fi, fanDummy.matrix);
        tmpCol.setHex(fanPalette[(r * 7 + c * 13) % fanPalette.length]);
        fansInst.setColorAt(fi, tmpCol);
        fi++;
      }
    }
    fansInst.instanceMatrix.needsUpdate = true;
    if (fansInst.instanceColor) fansInst.instanceColor.needsUpdate = true;
    gs.add(fansInst);

    group.add(gs);
  };
  const grandstandConfigs: Array<{ s: number; side: -1 | 1; length: number }> = [
    { s: 45, side: -1, length: 78 },
    { s: 155, side: -1, length: 66 },
    { s: totalLength * 0.25, side: -1, length: 72 }, // Turn 1 outer stadium bowl
    { s: totalLength * 0.48, side: 1, length: 64 },  // Sector 2 sweeping S-curves
    { s: totalLength * 0.68, side: 1, length: 68 },  // Turn 4 uphill grandstand
    { s: totalLength * 0.88, side: -1, length: 74 }, // Final carousel stadium
  ];
  for (const cfg of grandstandConfigs) {
    // Automatically pick the outside edge of sharp corners so grandstands never block apex view
    const cornerC = sampleAtS(cfg.s).curvature;
    const autoSide: -1 | 1 = cfg.s < 200 ? cfg.side : Math.abs(cornerC) > 0.002 ? (cornerC > 0 ? -1 : 1) : cfg.side;
    buildGrandstand(cfg.s, autoSide, cfg.length);
  }
  const grandstandS = grandstandConfigs.map((c) => c.s);

  // Pit lane garages on right side of main straight
  const pitBuilding = new THREE.Group();
  const pitSmp = sampleAtS(80);
  const pitWp = getWorldPosAtSD(80, 26.5);
  pitBuilding.position.set(pitWp.x, pitWp.y - 0.1, pitWp.z);
  pitBuilding.rotation.y = Math.atan2(pitSmp.tangent.x, pitSmp.tangent.z) - Math.PI * 0.5;
  const pitWallMat = trackDisp(new THREE.MeshStandardMaterial({ color: 0xd8dce3, roughness: 0.62, metalness: 0.1 }));
  const pitDarkMat = trackDisp(new THREE.MeshStandardMaterial({ color: 0x1a1e24, roughness: 0.72 }));
  const pitRedMat = trackDisp(new THREE.MeshStandardMaterial({ color: 0xc81e24, roughness: 0.45, metalness: 0.2 }));
  const pitMain = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(108, 7.6, 13)), pitWallMat);
  pitMain.position.set(0, 3.8, 0);
  pitMain.castShadow = true;
  pitMain.receiveShadow = true;
  const pitStripe = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(108.4, 1.0, 13.4)), pitRedMat);
  pitStripe.position.set(0, 6.2, 0);
  const pitRoof = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(110, 0.6, 15.5)), pitDarkMat);
  pitRoof.position.set(0, 7.8, 0);
  pitBuilding.add(pitMain, pitStripe, pitRoof);
  for (let i = -4; i <= 4; i++) {
    const door = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(7.2, 3.6, 0.3)), pitDarkMat);
    door.position.set(i * 11, 1.8, 6.52);
    pitBuilding.add(door);
  }
  // Rooftop VIP hospitality glass box + pit-wall timing monitor perches
  const vipMat = trackDisp(new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.15, metalness: 0.8 }));
  const vipBox = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(46, 3.1, 7.2)), vipMat);
  vipBox.position.set(-16, 9.6, -1.2);
  const vipRoof = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(48.5, 0.35, 9.0)), pitWallMat);
  vipRoof.position.set(-16, 11.3, -1.2);
  pitBuilding.add(vipBox, vipRoof);
  for (const bx of [-34, -12, 10, 32]) {
    const booth = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(4.2, 2.3, 1.8)), pitDarkMat);
    booth.position.set(bx, 1.15, 11.8);
    const boothRoof = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(4.8, 0.18, 2.4)), pitRedMat);
    boothRoof.position.set(bx, 2.38, 11.8);
    pitBuilding.add(booth, boothRoof);
  }
  group.add(pitBuilding);

  // Colorful paddock hospitality A-frame tents flanking the straight apron
  const tentColors = [0xdc2626, 0xf8fafc, 0x1d4ed8, 0x0f172a];
  for (let ti = 0; ti < 4; ti++) {
    const tS = 18 + ti * 38;
    const tSmp = sampleAtS(tS);
    const tWp = getWorldPosAtSD(tS, 44);
    const tent = new THREE.Group();
    tent.position.set(tWp.x, tWp.y - 0.1, tWp.z);
    tent.rotation.y = Math.atan2(tSmp.tangent.x, tSmp.tangent.z);
    const tBody = new THREE.Mesh(
      trackDisp(new THREE.BoxGeometry(7.5, 2.8, 10.5)),
      trackDisp(new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.72 }))
    );
    tBody.position.y = 1.4;
    const tRoof = new THREE.Mesh(
      trackDisp(new THREE.ConeGeometry(7.6, 2.6, 4)),
      trackDisp(new THREE.MeshStandardMaterial({ color: tentColors[ti % tentColors.length], roughness: 0.58 }))
    );
    tRoof.position.y = 4.1;
    tRoof.rotation.y = Math.PI * 0.25;
    tRoof.castShadow = true;
    tent.add(tBody, tRoof);
    group.add(tent);
  }

  // --- 10. Braking Marker Boards (200m / 100m / 50m) before sharp turns ---
  const markerMats = [
    trackDisp(new THREE.MeshStandardMaterial({ map: textures.marker200, roughness: 0.5 })),
    trackDisp(new THREE.MeshStandardMaterial({ map: textures.marker100, roughness: 0.5 })),
    trackDisp(new THREE.MeshStandardMaterial({ map: textures.marker50, roughness: 0.5 })),
  ];
  const boardGeo = trackDisp(new THREE.BoxGeometry(1.4, 2.1, 0.12));
  const postGeo = trackDisp(new THREE.CylinderGeometry(0.06, 0.06, 2.4, 6));
  const postMat = trackDisp(new THREE.MeshStandardMaterial({ color: 0x333a44, roughness: 0.6, metalness: 0.6 }));

  // Detect sharp braking zone entries (local maxima of braking transition)
  const placedMarkersS: number[] = [];
  for (let i = 0; i < sampleCount; i++) {
    const prev = samples[(i - 2 + sampleCount) % sampleCount];
    const curr = samples[i];
    if (curr.brakingZone > 0.48 && prev.brakingZone <= 0.48) {
      // Avoid clustering
      if (placedMarkersS.some((ps) => Math.abs(ps - curr.s) < 220)) continue;
      placedMarkersS.push(curr.s);
      // Put boards on the outside of approaching turn
      const apexSample = sampleAtS(curr.s + 95);
      const side = apexSample.curvature >= 0 ? -1 : 1;
      const dists = [130, 75, 35]; // visually readable spacing relative to entry
      dists.forEach((d, idx) => {
        const ms = curr.s - d + 40;
        const mSmp = sampleAtS(ms);
        const wp = getWorldPosAtSD(ms, side * (roadHalfWidth + 4.4));
        const brd = new THREE.Group();
        brd.position.set(wp.x, wp.y, wp.z);
        brd.rotation.y = Math.atan2(mSmp.tangent.x, mSmp.tangent.z) + Math.PI;
        const face = new THREE.Mesh(boardGeo, [postMat, postMat, postMat, postMat, markerMats[idx], markerMats[idx]]);
        face.position.y = 1.65;
        face.castShadow = true;
        const post = new THREE.Mesh(postGeo, postMat);
        post.position.y = 0.8;
        brd.add(face, post);
        group.add(brd);
      });
    }
  }

  // --- 11. Tire Barriers & Catch Fence Perimeter ---
  const barrierMat = trackDisp(
    new THREE.MeshStandardMaterial({
      map: textures.tireBarrier,
      roughness: 0.84,
      metalness: 0.05,
    })
  );
  const fenceMat = trackDisp(
    new THREE.MeshBasicMaterial({
      map: textures.fenceMesh,
      transparent: true,
      opacity: 0.45,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );

  // Continuous low barrier walls on both sides using simple stride-4 ribbon boxes
  const barrierStride = 4;
  const barCount = Math.floor(sampleCount / barrierStride) * 2;
  const barSegLen = stepS * barrierStride * 1.06;
  const barGeo = trackDisp(new THREE.BoxGeometry(0.95, 1.15, barSegLen));
  const barInst = new THREE.InstancedMesh(barGeo, barrierMat, barCount);
  barInst.receiveShadow = true;
  barInst.castShadow = !isSoftwareGl;

  const fenceGeo = trackDisp(new THREE.PlaneGeometry(barSegLen, 2.8));
  fenceGeo.rotateY(Math.PI * 0.5);
  const fenceInst = new THREE.InstancedMesh(fenceGeo, fenceMat, barCount);

  const dummy = new THREE.Object3D();
  let bi = 0;
  for (let i = 0; i < sampleCount; i += barrierStride) {
    const smp = samples[i];
    const yaw = Math.atan2(smp.tangent.x, smp.tangent.z);
    for (const side of [-1, 1] as const) {
      const bx = smp.pos.x + smp.right.x * (side * (barrierHalfWidth + 0.45));
      const bz = smp.pos.z + smp.right.z * (side * (barrierHalfWidth + 0.45));
      dummy.position.set(bx, smp.pos.y + 0.55, bz);
      dummy.rotation.set(0, yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      barInst.setMatrixAt(bi, dummy.matrix);

      dummy.position.set(bx, smp.pos.y + 2.45, bz);
      dummy.updateMatrix();
      fenceInst.setMatrixAt(bi, dummy.matrix);
      bi++;
    }
  }
  barInst.instanceMatrix.needsUpdate = true;
  barInst.computeBoundingSphere();
  fenceInst.instanceMatrix.needsUpdate = true;
  fenceInst.computeBoundingSphere();
  group.add(barInst, fenceInst);

  // Trackside sponsor boards placed around major curves
  const sponsorMats = [
    trackDisp(new THREE.MeshStandardMaterial({ map: textures.sponsorBoardA, roughness: 0.45 })),
    trackDisp(new THREE.MeshStandardMaterial({ map: textures.sponsorBoardB, roughness: 0.45 })),
  ];
  const spGeo = trackDisp(new THREE.BoxGeometry(8.5, 1.45, 0.25));
  for (let i = 20; i < sampleCount; i += 32) {
    const smp = samples[i];
    const side = smp.curvature >= 0 ? -1 : 1;
    const wp = getWorldPosAtSD(smp.s, side * (barrierHalfWidth - 0.6));
    const board = new THREE.Mesh(spGeo, sponsorMats[(i / 32) % 2 | 0]);
    board.position.set(wp.x, wp.y + 0.9, wp.z);
    board.rotation.y = Math.atan2(smp.tangent.x, smp.tangent.z) + Math.PI * 0.5;
    group.add(board);
  }

  // --- 12. Stadium Light Towers (real night floodlights illuminating the ENTIRE circuit!) ---
  const lampEmissiveMat = trackDisp(
    new THREE.MeshStandardMaterial({
      color: 0xfff3db,
      emissive: 0xffdfab,
      emissiveIntensity: 1.5,
      roughness: 0.2,
    })
  );
  const poleGeo = trackDisp(new THREE.CylinderGeometry(0.28, 0.48, 22, 8));
  const headGeo = trackDisp(new THREE.BoxGeometry(4.8, 1.6, 0.8));
  const circuitNightLights: THREE.PointLight[] = [];
  const towerCount = 12;
  for (let ti = 0; ti < towerCount; ti++) {
    const ls = (ti / towerCount) * totalLength;
    const smp = sampleAtS(ls);
    const side = ti % 2 === 0 ? -1 : 1;
    const wp = getWorldPosAtSD(ls, side * 34);
    const tower = new THREE.Group();
    tower.position.set(wp.x, wp.y - 0.2, wp.z);
    tower.lookAt(smp.pos.x, wp.y - 0.2, smp.pos.z);
    const pole = new THREE.Mesh(poleGeo, steelMat);
    pole.position.y = 11;
    const head = new THREE.Mesh(headGeo, lampEmissiveMat);
    head.position.set(0, 21.8, 0.4);
    head.rotation.x = 0.28;
    tower.add(pole, head);
    group.add(tower);

    if (!isSoftwareGl) {
      // Cast bright warm-white floodlight pool straight onto the track surface below
      const pl = new THREE.PointLight(0xfff0d6, 0, 175, 1.0);
      pl.position.set(smp.pos.x, smp.pos.y + 18, smp.pos.z);
      group.add(pl);
      circuitNightLights.push(pl);
    }
  }
  const setNightLights = (enabled: boolean) => {
    lampEmissiveMat.emissiveIntensity = enabled ? 4.4 : 0.8;
    for (const pl of circuitNightLights) {
      pl.intensity = enabled ? 28 : 0;
    }
  };

  // --- 12b. Marshal Flag Towers & Digital LED Flag Panels at key corners ---
  const mTowerMat = trackDisp(new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.6 }));
  const mAccentMat = trackDisp(new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.45 }));
  const mGreenFlagMat = trackDisp(
    new THREE.MeshStandardMaterial({
      color: 0x22c55e,
      emissive: 0x16a34a,
      emissiveIntensity: 0.85,
      side: THREE.DoubleSide,
      roughness: 0.4,
    })
  );
  const mLedPanelMat = trackDisp(
    new THREE.MeshStandardMaterial({
      color: 0x0b1220,
      emissive: 0x22c55e,
      emissiveIntensity: 1.5,
      roughness: 0.2,
    })
  );
  for (let i = 0; i < placedMarkersS.length; i++) {
    const ms = placedMarkersS[i] + 55;
    if (ms >= totalLength - 60) continue;
    const mSmp = sampleAtS(ms);
    const side = mSmp.curvature >= 0 ? -1 : 1;
    const wp = getWorldPosAtSD(ms, side * (barrierHalfWidth + 4.8));
    const booth = new THREE.Group();
    booth.position.set(wp.x, wp.y - 0.1, wp.z);
    booth.rotation.y = Math.atan2(mSmp.tangent.x, mSmp.tangent.z) + Math.PI;
    const basePost = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(2.6, 3.8, 2.6)), steelMat);
    basePost.position.y = 1.9;
    const cabin = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(3.2, 2.2, 3.2)), mTowerMat);
    cabin.position.y = 4.9;
    cabin.castShadow = true;
    const cap = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(3.6, 0.35, 3.6)), mAccentMat);
    cap.position.y = 6.18;
    const flagPole = new THREE.Mesh(trackDisp(new THREE.CylinderGeometry(0.05, 0.05, 2.6, 6)), steelMat);
    flagPole.position.set(1.3, 6.2, 1.3);
    const flag = new THREE.Mesh(trackDisp(new THREE.PlaneGeometry(1.3, 0.85)), mGreenFlagMat);
    flag.position.set(1.95, 7.05, 1.3);
    // Digital LED marshal panel on opposite/inner edge
    const ledWp = getWorldPosAtSD(ms - 18, -side * (roadHalfWidth + 3.2));
    const ledPost = new THREE.Group();
    ledPost.position.set(ledWp.x, ledWp.y, ledWp.z);
    ledPost.rotation.y = Math.atan2(mSmp.tangent.x, mSmp.tangent.z) + Math.PI;
    const lpPole = new THREE.Mesh(trackDisp(new THREE.CylinderGeometry(0.08, 0.1, 3.1, 6)), steelMat);
    lpPole.position.y = 1.55;
    const lpBox = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(1.25, 1.25, 0.2)), mLedPanelMat);
    lpBox.position.y = 3.25;
    ledPost.add(lpPole, lpBox);
    booth.add(basePost, cabin, cap, flagPole, flag);
    group.add(booth, ledPost);
  }

  // --- 12c. Overhead Sponsor Truss Arches across key straights/sectors ---
  for (const frac of [0.34, 0.68]) {
    const aS = totalLength * frac;
    const aSmp = sampleAtS(aS);
    const arch = new THREE.Group();
    arch.position.set(aSmp.pos.x, aSmp.pos.y, aSmp.pos.z);
    arch.rotation.y = Math.atan2(aSmp.tangent.x, aSmp.tangent.z);
    const span = roadHalfWidth + 3.6;
    const pL = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(0.85, 8.2, 0.85)), steelMat);
    pL.position.set(-span, 4.1, 0);
    const pR = pL.clone();
    pR.position.x = span;
    const beamMat = trackDisp(new THREE.MeshStandardMaterial({ map: frac < 0.5 ? textures.sponsorBoardA : textures.sponsorBoardB, roughness: 0.42 }));
    const beam = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(span * 2 + 1.0, 1.85, 0.95)), [steelMat, steelMat, steelMat, steelMat, beamMat, beamMat]);
    beam.position.set(0, 7.6, 0);
    beam.castShadow = true;
    arch.add(pL, pR, beam);
    group.add(arch);
  }

  // --- 13. Composite Instanced Trackside Trees (Multi-tier Pine/Cypress) ---
  const treePositions: Array<{ x: number; y: number; z: number; s: number; rot: number; tint: number }> = [];
  let seed = 4242;
  const rng = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const maxTrees = 180;
  for (let tries = 0; tries < 950 && treePositions.length < maxTrees; tries++) {
    const wx = centerX + (rng() - 0.5) * 980;
    const wz = centerZ + (rng() - 0.5) * 920;
    let minD2 = Infinity;
    let nearY = 0;
    for (let k = 0; k < sampleCount; k += 5) {
      const sp = samples[k].pos;
      const dx = wx - sp.x;
      const dz = wz - sp.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < minD2) {
        minD2 = d2;
        nearY = sp.y;
      }
    }
    const d = Math.sqrt(minD2);
    if (d < 44 || d > 430) continue;
    const hillWave =
      Math.sin(wx * 0.0085) * Math.cos(wz * 0.0075) * 26 +
      Math.sin(wx * 0.019 + wz * 0.014) * 9 +
      Math.max(0, (d - 190) * 0.14);
    const blend = THREE.MathUtils.smoothstep(d, 24, 95);
    const wy = THREE.MathUtils.lerp(nearY - 0.18, nearY - 0.18 + Math.max(-2.5, hillWave), blend);
    treePositions.push({
      x: wx,
      y: wy,
      z: wz,
      s: 0.78 + rng() * 0.85,
      rot: rng() * Math.PI * 2,
      tint: rng(),
    });
  }

  const trunkMat = trackDisp(new THREE.MeshStandardMaterial({ color: 0x4b382a, roughness: 0.96 }));
  const leafMat = trackDisp(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.88 }));
  const trunkGeo = trackDisp(new THREE.CylinderGeometry(0.28, 0.45, 4.2, 6));
  const coneLowGeo = trackDisp(new THREE.ConeGeometry(3.2, 6.2, 7));
  const coneMidGeo = trackDisp(new THREE.ConeGeometry(2.4, 5.4, 7));
  const coneTopGeo = trackDisp(new THREE.ConeGeometry(1.5, 4.2, 7));

  const tCount = treePositions.length;
  const trunkInst = new THREE.InstancedMesh(trunkGeo, trunkMat, tCount);
  const cLowInst = new THREE.InstancedMesh(coneLowGeo, leafMat, tCount);
  const cMidInst = new THREE.InstancedMesh(coneMidGeo, leafMat, tCount);
  const cTopInst = new THREE.InstancedMesh(coneTopGeo, leafMat, tCount);
  const col = new THREE.Color();

  for (let i = 0; i < tCount; i++) {
    const tp = treePositions[i];
    dummy.rotation.set(0, tp.rot, 0);
    dummy.scale.set(tp.s, tp.s, tp.s);

    dummy.position.set(tp.x, tp.y + 2.0 * tp.s, tp.z);
    dummy.updateMatrix();
    trunkInst.setMatrixAt(i, dummy.matrix);

    dummy.position.set(tp.x, tp.y + 5.8 * tp.s, tp.z);
    dummy.updateMatrix();
    cLowInst.setMatrixAt(i, dummy.matrix);

    dummy.position.set(tp.x, tp.y + 9.2 * tp.s, tp.z);
    dummy.updateMatrix();
    cMidInst.setMatrixAt(i, dummy.matrix);

    dummy.position.set(tp.x, tp.y + 12.1 * tp.s, tp.z);
    dummy.updateMatrix();
    cTopInst.setMatrixAt(i, dummy.matrix);

    // Subtle per-instance botanical color variation
    col.setHSL(0.27 + (tp.tint - 0.5) * 0.05, 0.34 + tp.tint * 0.14, 0.22 + tp.tint * 0.12);
    cLowInst.setColorAt(i, col);
    col.offsetHSL(0, 0, 0.04);
    cMidInst.setColorAt(i, col);
    col.offsetHSL(0, 0, 0.04);
    cTopInst.setColorAt(i, col);
  }
  for (const inst of [trunkInst, cLowInst, cMidInst, cTopInst]) {
    inst.instanceMatrix.needsUpdate = true;
    inst.computeBoundingSphere();
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    group.add(inst);
  }

  // --- Fast Spatial Query ---
  const queryAt = (x: number, z: number, hintIdx?: number): TrackQueryResult => {
    let bestIdx = 0;
    let bestD2 = Infinity;

    if (hintIdx !== undefined && hintIdx >= 0 && hintIdx < sampleCount) {
      const window = 42;
      for (let k = -window; k <= window; k++) {
        const idx = (hintIdx + k + sampleCount) % sampleCount;
        const p = samples[idx].pos;
        const dx = x - p.x;
        const dz = z - p.z;
        const d2 = dx * dx + dz * dz;
        if (d2 < bestD2) {
          bestD2 = d2;
          bestIdx = idx;
        }
      }
      // Fallback full scan if far from hint
      if (bestD2 > 2200) {
        for (let i = 0; i < sampleCount; i++) {
          const p = samples[i].pos;
          const dx = x - p.x;
          const dz = z - p.z;
          const d2 = dx * dx + dz * dz;
          if (d2 < bestD2) {
            bestD2 = d2;
            bestIdx = i;
          }
        }
      }
    } else {
      for (let i = 0; i < sampleCount; i++) {
        const p = samples[i].pos;
        const dx = x - p.x;
        const dz = z - p.z;
        const d2 = dx * dx + dz * dz;
        if (d2 < bestD2) {
          bestD2 = d2;
          bestIdx = i;
        }
      }
    }

    const s0 = samples[bestIdx];
    const sNext = samples[(bestIdx + 1) % sampleCount];
    const dx = x - s0.pos.x;
    const dz = z - s0.pos.z;
    const along = dx * s0.tangent.x + dz * s0.tangent.z;
    const frac = THREE.MathUtils.clamp(along / stepS, 0, 1);

    _tmpV.lerpVectors(s0.pos, sNext.pos, frac);
    _tmpN.lerpVectors(s0.normal, sNext.normal, frac).normalize();

    const relX = x - _tmpV.x;
    const relZ = z - _tmpV.z;
    const lateral = relX * s0.right.x + relZ * s0.right.z;
    const absLat = Math.abs(lateral);

    let surface: TrackSurface = 'asphalt';
    const curbSidePresent =
      (lateral > 0 && (s0.curvature > 0.0028 || s0.curvature < -0.0042)) ||
      (lateral < 0 && (s0.curvature < -0.0028 || s0.curvature > 0.0042));

    if (absLat <= roadHalfWidth - 0.15) {
      const distIdeal = Math.abs(lateral - s0.idealOffset);
      surface = distIdeal < 1.85 ? 'rubber' : 'asphalt';
    } else if (absLat <= roadHalfWidth + curbWidth && curbSidePresent) {
      surface = 'curb';
    } else if (absLat <= roadHalfWidth + runoffWidth) {
      surface = 'runoff';
    } else if (absLat <= roadHalfWidth + runoffWidth + gravelWidth) {
      surface = 'gravel';
    } else {
      surface = 'grass';
    }

    const groundY =
      _tmpV.y +
      (surface === 'asphalt' || surface === 'rubber'
        ? 0.04
        : surface === 'curb'
          ? 0.085
          : surface === 'runoff'
            ? 0.02
            : -0.02);

    return {
      index: bestIdx,
      s: ((s0.s + frac * stepS) % totalLength + totalLength) % totalLength,
      lateral,
      groundY,
      normal: _tmpN.clone(),
      tangent: s0.tangent,
      right: s0.right,
      curvature: s0.curvature,
      surface,
      idealOffset: s0.idealOffset,
      targetSpeedMs: s0.targetSpeedMs,
      suggestedGear: s0.suggestedGear,
      brakingZone: s0.brakingZone,
      barrierLimit: barrierHalfWidth - 0.65,
    };
  };

  return {
    trackId,
    isClosed: true,
    group,
    curve,
    samples,
    totalLength,
    roadHalfWidth,
    curbWidth,
    runoffWidth,
    gravelWidth,
    barrierHalfWidth,
    sectorLengths,
    grandstandS,
    minimapPoints,
    minimapBounds: { minX, maxX, minZ, maxZ },
    gantryLights,
    setNightLights,
    queryAt,
    sampleAtS,
    getWorldPosAtSD,
    dispose: () => {
      for (const d of disposables) d.dispose();
    },
  };
}
