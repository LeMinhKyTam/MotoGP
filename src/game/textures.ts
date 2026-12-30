import * as THREE from 'three';

function seededRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  return [c, ctx];
}

function finalizeTexture(
  canvas: HTMLCanvasElement,
  repeatX: number,
  repeatY: number,
  isColor: boolean,
  maxAnisotropy: number,
  wrap = true
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = wrap ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.wrapT = wrap ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

export interface ProceduralTextureSet {
  asphaltAlbedo: THREE.CanvasTexture;
  asphaltRoughness: THREE.CanvasTexture;
  asphaltBump: THREE.CanvasTexture;
  curbAlbedo: THREE.CanvasTexture;
  curbBump: THREE.CanvasTexture;
  grassAlbedo: THREE.CanvasTexture;
  grassBump: THREE.CanvasTexture;
  gravelAlbedo: THREE.CanvasTexture;
  gravelBump: THREE.CanvasTexture;
  runoffAlbedo: THREE.CanvasTexture;
  carbonAlbedo: THREE.CanvasTexture;
  carbonRoughness: THREE.CanvasTexture;
  brushedMetal: THREE.CanvasTexture;
  startFinishLine: THREE.CanvasTexture;
  tireBarrier: THREE.CanvasTexture;
  grandstandRoof: THREE.CanvasTexture;
  grandstandSeats: THREE.CanvasTexture;
  bridgeBanner: THREE.CanvasTexture;
  gantryBanner: THREE.CanvasTexture;
  sponsorBoardA: THREE.CanvasTexture;
  sponsorBoardB: THREE.CanvasTexture;
  marker200: THREE.CanvasTexture;
  marker100: THREE.CanvasTexture;
  marker50: THREE.CanvasTexture;
  contactShadow: THREE.CanvasTexture;
  particleSoft: THREE.CanvasTexture;
  fenceMesh: THREE.CanvasTexture;
  dispose: () => void;
}

export function createProceduralTextures(maxAnisotropy: number): ProceduralTextureSet {
  const rand = seededRandom(1000);
  const all: THREE.CanvasTexture[] = [];
  const track = <T extends THREE.CanvasTexture>(t: T): T => {
    all.push(t);
    return t;
  };

  // 1. Asphalt Albedo / Roughness / Bump (512x512 high-grit real-road tarmac tileable)
  const [aspC, aspCtx] = makeCanvas(512, 512);
  const [aspRC, aspRCtx] = makeCanvas(512, 512);
  const [aspBC, aspBCtx] = makeCanvas(512, 512);

  aspCtx.fillStyle = '#36393f';
  aspCtx.fillRect(0, 0, 512, 512);
  aspRCtx.fillStyle = '#c4c4c4';
  aspRCtx.fillRect(0, 0, 512, 512);
  aspBCtx.fillStyle = '#7e7e7e';
  aspBCtx.fillRect(0, 0, 512, 512);

  // Subtle longitudinal tarmac streaks & tire-polish wear bands
  for (let i = 0; i < 64; i++) {
    const x = rand() * 512;
    const w = 3 + rand() * 20;
    const shade = 40 + Math.floor(rand() * 28);
    aspCtx.fillStyle = `rgba(${shade},${shade + 2},${shade + 4},0.18)`;
    aspCtx.fillRect(x, 0, w, 512);
    const rVal = 155 + Math.floor(rand() * 75);
    aspRCtx.fillStyle = `rgba(${rVal},${rVal},${rVal},0.18)`;
    aspRCtx.fillRect(x, 0, w, 512);
  }

  // Coarse crushed-stone aggregate blotches (gives unmistakably gritty road feel!)
  for (let i = 0; i < 9500; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    const w = 2 + Math.floor(rand() * 3);
    const h = 2 + Math.floor(rand() * 3);
    const isLight = rand() < 0.42;
    const v = isLight ? 78 + Math.floor(rand() * 44) : 22 + Math.floor(rand() * 32);
    aspCtx.fillStyle = `rgba(${v},${v + 1},${v + 3},0.68)`;
    aspCtx.fillRect(x, y, w, h);

    const b = isLight ? 165 + Math.floor(rand() * 80) : 20 + Math.floor(rand() * 65);
    aspBCtx.fillStyle = `rgba(${b},${b},${b},0.85)`;
    aspBCtx.fillRect(x, y, w, h);

    const rg = isLight ? 140 + Math.floor(rand() * 65) : 210 + Math.floor(rand() * 45);
    aspRCtx.fillStyle = `rgba(${rg},${rg},${rg},0.5)`;
    aspRCtx.fillRect(x, y, w, h);
  }

  // Sharp fine mineral & quartz micro-grit speckle
  for (let i = 0; i < 42000; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    const sz = rand() < 0.78 ? 1 : 2;
    const v = rand() < 0.14 ? 112 + Math.floor(rand() * 48) : 28 + Math.floor(rand() * 72);
    aspCtx.fillStyle = `rgba(${v},${v + 1},${v + 3},0.78)`;
    aspCtx.fillRect(x, y, sz, sz);

    const b = rand() < 0.5 ? 20 + Math.floor(rand() * 70) : 175 + Math.floor(rand() * 80);
    aspBCtx.fillStyle = `rgba(${b},${b},${b},0.85)`;
    aspBCtx.fillRect(x, y, sz, sz);

    const rg = 135 + Math.floor(rand() * 115);
    aspRCtx.fillStyle = `rgba(${rg},${rg},${rg},0.5)`;
    aspRCtx.fillRect(x, y, sz, sz);
  }

  // Subtle white painted edge lines baked near U edges
  aspCtx.fillStyle = 'rgba(232,235,238,0.9)';
  aspCtx.fillRect(10, 0, 10, 512);
  aspCtx.fillRect(492, 0, 10, 512);

  // Subtle micro-cracks & tar seam lines
  aspCtx.strokeStyle = 'rgba(14,16,19,0.58)';
  aspCtx.lineWidth = 1.2;
  aspBCtx.strokeStyle = 'rgba(18,18,18,0.85)';
  aspBCtx.lineWidth = 1.5;
  for (let c = 0; c < 8; c++) {
    let cx = 56 + rand() * 400;
    let cy = rand() * 512;
    aspCtx.beginPath();
    aspBCtx.beginPath();
    aspCtx.moveTo(cx, cy);
    aspBCtx.moveTo(cx, cy);
    for (let s = 0; s < 12; s++) {
      cx += (rand() - 0.5) * 24;
      cy += (rand() - 0.5) * 32;
      aspCtx.lineTo(cx, cy);
      aspBCtx.lineTo(cx, cy);
    }
    aspCtx.stroke();
    aspBCtx.stroke();
  }

  const asphaltAlbedo = track(finalizeTexture(aspC, 1, 320, true, maxAnisotropy));
  const asphaltRoughness = track(finalizeTexture(aspRC, 1, 320, false, maxAnisotropy));
  const asphaltBump = track(finalizeTexture(aspBC, 1, 320, false, maxAnisotropy));

  // 2. Red-White Rumble Curb
  const [curbC, curbCtx] = makeCanvas(256, 256);
  const [curbBC, curbBCtx] = makeCanvas(256, 256);
  for (let i = 0; i < 4; i++) {
    curbCtx.fillStyle = i % 2 === 0 ? '#cf2328' : '#e8eaed';
    curbCtx.fillRect(0, i * 64, 256, 64);
    // slight weathering & tire scuffs
    curbCtx.fillStyle = 'rgba(30,30,32,0.16)';
    for (let k = 0; k < 28; k++) {
      curbCtx.fillRect(rand() * 256, i * 64 + rand() * 64, 4 + rand() * 16, 2 + rand() * 4);
    }
    curbBCtx.fillStyle = '#999';
    curbBCtx.fillRect(0, i * 64, 256, 56);
    curbBCtx.fillStyle = '#404040';
    curbBCtx.fillRect(0, i * 64 + 56, 256, 8);
  }
  const curbAlbedo = track(finalizeTexture(curbC, 1, 1, true, maxAnisotropy));
  const curbBump = track(finalizeTexture(curbBC, 1, 1, false, maxAnisotropy));

  // 3. Grass
  const [grC, grCtx] = makeCanvas(512, 512);
  const [grBC, grBCtx] = makeCanvas(512, 512);
  grCtx.fillStyle = '#3f5f32';
  grCtx.fillRect(0, 0, 512, 512);
  grBCtx.fillStyle = '#808080';
  grBCtx.fillRect(0, 0, 512, 512);
  // mowed stripe bands
  for (let i = 0; i < 8; i++) {
    grCtx.fillStyle = i % 2 === 0 ? 'rgba(92,130,62,0.18)' : 'rgba(36,56,28,0.16)';
    grCtx.fillRect(i * 64, 0, 64, 512);
  }
  for (let i = 0; i < 20000; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    const g = 75 + Math.floor(rand() * 55);
    const r = Math.floor(g * (0.62 + rand() * 0.22));
    const b = Math.floor(g * 0.42);
    grCtx.fillStyle = `rgba(${r},${g},${b},0.65)`;
    grCtx.fillRect(x, y, 2, 3);
    const bv = 60 + Math.floor(rand() * 140);
    grBCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
    grBCtx.fillRect(x, y, 2, 2);
  }
  const grassAlbedo = track(finalizeTexture(grC, 44, 44, true, maxAnisotropy));
  const grassBump = track(finalizeTexture(grBC, 44, 44, false, maxAnisotropy));

  // 4. Gravel Trap
  const [gvC, gvCtx] = makeCanvas(512, 512);
  const [gvBC, gvBCtx] = makeCanvas(512, 512);
  gvCtx.fillStyle = '#b4a58a';
  gvCtx.fillRect(0, 0, 512, 512);
  gvBCtx.fillStyle = '#808080';
  gvBCtx.fillRect(0, 0, 512, 512);
  // raked gravel furrows
  for (let x = 0; x < 512; x += 12) {
    gvCtx.fillStyle = 'rgba(72,62,48,0.14)';
    gvCtx.fillRect(x, 0, 4, 512);
    gvBCtx.fillStyle = '#555';
    gvBCtx.fillRect(x, 0, 4, 512);
  }
  for (let i = 0; i < 16000; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    const v = 135 + Math.floor(rand() * 90);
    gvCtx.fillStyle = `rgb(${v},${v - 14},${v - 34})`;
    gvCtx.fillRect(x, y, 2 + (rand() < 0.35 ? 2 : 0), 2 + (rand() < 0.35 ? 1 : 0));
    const b = 50 + Math.floor(rand() * 160);
    gvBCtx.fillStyle = `rgb(${b},${b},${b})`;
    gvBCtx.fillRect(x, y, 2, 2);
  }
  const gravelAlbedo = track(finalizeTexture(gvC, 2, 90, true, maxAnisotropy));
  const gravelBump = track(finalizeTexture(gvBC, 2, 90, false, maxAnisotropy));

  // 5. Runoff tarmac (slightly lighter dusty asphalt with blue/grey GP edge feel)
  const [roC, roCtx] = makeCanvas(256, 256);
  roCtx.fillStyle = '#474c54';
  roCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 6500; i++) {
    const v = 56 + Math.floor(rand() * 42);
    roCtx.fillStyle = `rgba(${v},${v + 3},${v + 8},0.55)`;
    roCtx.fillRect(rand() * 256, rand() * 256, 2, 2);
  }
  // diagonal grip paint stripes
  roCtx.strokeStyle = 'rgba(205,212,222,0.16)';
  roCtx.lineWidth = 6;
  for (let y = -256; y < 512; y += 36) {
    roCtx.beginPath();
    roCtx.moveTo(0, y);
    roCtx.lineTo(256, y + 64);
    roCtx.stroke();
  }
  const runoffAlbedo = track(finalizeTexture(roC, 1, 140, true, maxAnisotropy));

  // 6. Carbon Fiber Weave
  const [cfC, cfCtx] = makeCanvas(128, 128);
  const [cfRC, cfRCtx] = makeCanvas(128, 128);
  cfCtx.fillStyle = '#141619';
  cfCtx.fillRect(0, 0, 128, 128);
  cfRCtx.fillStyle = '#555';
  cfRCtx.fillRect(0, 0, 128, 128);
  for (let y = 0; y < 128; y += 8) {
    for (let x = 0; x < 128; x += 8) {
      const parity = ((x + y) / 8) % 2;
      cfCtx.fillStyle = parity === 0 ? '#242930' : '#12151a';
      cfCtx.fillRect(x, y, 7, 7);
      cfCtx.fillStyle = parity === 0 ? '#323842' : '#191d23';
      cfCtx.fillRect(x + 1, y + 1, 4, 2);
      cfRCtx.fillStyle = parity === 0 ? '#404040' : '#858585';
      cfRCtx.fillRect(x, y, 8, 8);
    }
  }
  const carbonAlbedo = track(finalizeTexture(cfC, 3, 3, true, maxAnisotropy));
  const carbonRoughness = track(finalizeTexture(cfRC, 3, 3, false, maxAnisotropy));

  // 7. Brushed Metal
  const [bmC, bmCtx] = makeCanvas(256, 256);
  bmCtx.fillStyle = '#b9bec7';
  bmCtx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y++) {
    const shade = 165 + Math.floor(rand() * 50);
    bmCtx.fillStyle = `rgba(${shade},${shade + 2},${shade + 5},0.55)`;
    bmCtx.fillRect(0, y, 256, 1);
  }
  const brushedMetal = track(finalizeTexture(bmC, 2, 2, true, maxAnisotropy));

  // 8. Start/Finish Checkered Line
  const [sfC, sfCtx] = makeCanvas(512, 128);
  sfCtx.fillStyle = '#eceef0';
  sfCtx.fillRect(0, 0, 512, 128);
  const sq = 32;
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 16; c++) {
      if ((r + c) % 2 === 0) {
        sfCtx.fillStyle = '#181a1f';
        sfCtx.fillRect(c * sq, r * sq, sq, sq);
      }
    }
  }
  const startFinishLine = track(finalizeTexture(sfC, 1, 1, true, maxAnisotropy, false));

  // 9. Tire Barrier
  const [tbC, tbCtx] = makeCanvas(256, 128);
  tbCtx.fillStyle = '#1e2024';
  tbCtx.fillRect(0, 0, 256, 128);
  for (let i = 0; i < 4; i++) {
    tbCtx.fillStyle = i % 2 === 0 ? '#cc242b' : '#f0f1f3';
    tbCtx.fillRect(i * 64, 0, 64, 128);
    tbCtx.strokeStyle = 'rgba(0,0,0,0.4)';
    tbCtx.lineWidth = 4;
    for (let y = 16; y < 128; y += 26) {
      tbCtx.beginPath();
      tbCtx.moveTo(i * 64, y);
      tbCtx.lineTo(i * 64 + 64, y);
      tbCtx.stroke();
    }
  }
  const tireBarrier = track(finalizeTexture(tbC, 6, 1, true, maxAnisotropy));

  // 10. Grandstand Roof & Seats
  const [gsRC, gsRCtx] = makeCanvas(256, 256);
  gsRCtx.fillStyle = '#dce0e6';
  gsRCtx.fillRect(0, 0, 256, 256);
  for (let x = 0; x < 256; x += 16) {
    gsRCtx.fillStyle = 'rgba(130,140,155,0.28)';
    gsRCtx.fillRect(x, 0, 3, 256);
  }
  const grandstandRoof = track(finalizeTexture(gsRC, 4, 1, true, maxAnisotropy));

  const [gsSC, gsSCtx] = makeCanvas(512, 256);
  gsSCtx.fillStyle = '#252930';
  gsSCtx.fillRect(0, 0, 512, 256);
  const crowdColors = ['#d91c22', '#f4f5f7', '#1d4ed8', '#eab308', '#374151', '#10b981', '#94a3b8'];
  for (let row = 0; row < 12; row++) {
    gsSCtx.fillStyle = '#1b1f26';
    gsSCtx.fillRect(0, row * 21, 512, 18);
    for (let col = 0; col < 64; col++) {
      const x = col * 8 + 1;
      const y = row * 21 + 3;
      if (rand() < 0.72) {
        gsSCtx.fillStyle = crowdColors[Math.floor(rand() * crowdColors.length)];
        gsSCtx.fillRect(x, y + 3, 6, 11);
        gsSCtx.fillStyle = rand() < 0.5 ? '#d8b498' : '#7e5c45';
        gsSCtx.fillRect(x + 1, y, 4, 4);
      } else {
        gsSCtx.fillStyle = row % 3 === 0 ? '#7f1d1d' : '#334155';
        gsSCtx.fillRect(x, y + 5, 6, 8);
      }
    }
  }
  const grandstandSeats = track(finalizeTexture(gsSC, 3, 1, true, maxAnisotropy));

  // 11. Bridge & Gantry Banners
  const drawBanner = (bg: string, accent: string, title: string, sub: string) => {
    const [c, ctx] = makeCanvas(1024, 256);
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 1024, 256);
    ctx.fillStyle = accent;
    ctx.fillRect(0, 0, 1024, 14);
    ctx.fillRect(0, 242, 1024, 14);
    // racing diagonal stripe
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.moveTo(0, 256);
    ctx.lineTo(130, 0);
    ctx.lineTo(190, 0);
    ctx.lineTo(60, 256);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(834, 256);
    ctx.lineTo(964, 0);
    ctx.lineTo(1024, 0);
    ctx.lineTo(894, 256);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#f8fafc';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = 'bold 92px "Bahnschrift", "Arial Narrow", sans-serif';
    ctx.fillText(title, 512, 112);
    ctx.fillStyle = '#cbd5e1';
    ctx.font = '600 34px "Bahnschrift", "Segoe UI", sans-serif';
    ctx.fillText(sub, 512, 188);
    return track(finalizeTexture(c, 1, 1, true, maxAnisotropy, false));
  };

  const gantryBanner = drawBanner('#101318', '#d91c22', 'APEX 1000', 'VALE INTERNATIONAL CIRCUIT');
  const bridgeBanner = drawBanner('#0f172a', '#f59e0b', 'SUPERBIKE GP', 'SECTOR 2 · 1000CC CHAMPIONSHIP');
  const sponsorBoardA = drawBanner('#16181d', '#d91c22', 'CORSAC', 'RACING TIRES');
  const sponsorBoardB = drawBanner('#0f2342', '#00b4d8', 'VALE OIL', 'SYNTHETIC 10W-50');

  // 12. Braking Marker Boards (200 / 100 / 50)
  const drawMarker = (dist: string, accent: string) => {
    const [c, ctx] = makeCanvas(256, 384);
    ctx.fillStyle = '#f4f5f7';
    ctx.fillRect(0, 0, 256, 384);
    ctx.strokeStyle = '#181a1f';
    ctx.lineWidth = 14;
    ctx.strokeRect(7, 7, 242, 370);
    ctx.fillStyle = accent;
    ctx.fillRect(14, 14, 228, 72);
    ctx.fillStyle = '#111318';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = 'bold 124px "Bahnschrift", "Arial Narrow", sans-serif';
    ctx.fillText(dist, 128, 215);
    ctx.fillStyle = '#475569';
    ctx.font = 'bold 42px "Bahnschrift", sans-serif';
    ctx.fillText('METERS', 128, 315);
    return track(finalizeTexture(c, 1, 1, true, maxAnisotropy, false));
  };
  const marker200 = drawMarker('200', '#16a34a');
  const marker100 = drawMarker('100', '#eab308');
  const marker50 = drawMarker('50', '#dc2626');

  // 13. Soft Contact Shadow
  const [csC, csCtx] = makeCanvas(256, 256);
  const grad = csCtx.createRadialGradient(128, 128, 12, 128, 128, 122);
  grad.addColorStop(0, 'rgba(0,0,0,0.72)');
  grad.addColorStop(0.55, 'rgba(0,0,0,0.34)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  csCtx.fillStyle = grad;
  csCtx.fillRect(0, 0, 256, 256);
  const contactShadow = track(finalizeTexture(csC, 1, 1, true, maxAnisotropy, false));

  // 14. Soft Particle Sprite
  const [pC, pCtx] = makeCanvas(64, 64);
  const pg = pCtx.createRadialGradient(32, 32, 2, 32, 32, 30);
  pg.addColorStop(0, 'rgba(255,255,255,1)');
  pg.addColorStop(0.4, 'rgba(255,255,255,0.65)');
  pg.addColorStop(1, 'rgba(255,255,255,0)');
  pCtx.fillStyle = pg;
  pCtx.fillRect(0, 0, 64, 64);
  const particleSoft = track(finalizeTexture(pC, 1, 1, true, maxAnisotropy, false));

  // 15. Catch Fence Wire Mesh
  const [fC, fCtx] = makeCanvas(128, 128);
  fCtx.clearRect(0, 0, 128, 128);
  fCtx.strokeStyle = 'rgba(200,206,214,0.65)';
  fCtx.lineWidth = 2;
  for (let i = -128; i < 256; i += 16) {
    fCtx.beginPath();
    fCtx.moveTo(i, 0);
    fCtx.lineTo(i + 128, 128);
    fCtx.stroke();
    fCtx.beginPath();
    fCtx.moveTo(i + 128, 0);
    fCtx.lineTo(i, 128);
    fCtx.stroke();
  }
  const fenceMesh = track(finalizeTexture(fC, 12, 2, true, maxAnisotropy));

  return {
    asphaltAlbedo,
    asphaltRoughness,
    asphaltBump,
    curbAlbedo,
    curbBump,
    grassAlbedo,
    grassBump,
    gravelAlbedo,
    gravelBump,
    runoffAlbedo,
    carbonAlbedo,
    carbonRoughness,
    brushedMetal,
    startFinishLine,
    tireBarrier,
    grandstandRoof,
    grandstandSeats,
    bridgeBanner,
    gantryBanner,
    sponsorBoardA,
    sponsorBoardB,
    marker200,
    marker100,
    marker50,
    contactShadow,
    particleSoft,
    fenceMesh,
    dispose: () => {
      for (const t of all) t.dispose();
    },
  };
}
