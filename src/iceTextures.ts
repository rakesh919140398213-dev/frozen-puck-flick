import * as THREE from 'three';
import { RINK } from './levels';

export interface IceTextureBundle {
  albedo: THREE.CanvasTexture;
  roughness: THREE.CanvasTexture;
  normal: THREE.CanvasTexture;
  netAlpha: THREE.CanvasTexture;
  ledRibbon: THREE.CanvasTexture;
  boardAlbedo: THREE.CanvasTexture;
  boardRoughness: THREE.CanvasTexture;
}

/**
 * Generates ultra-crisp 8K-grade PBR textures for the 3D hockey rink:
 * - 2048x1152 Ice Albedo with pro markings, subsurface depth glow, faceoff hash marks, creases & layered skate carves
 * - 2048x1152 Ice Roughness map (mirror-glossy Zamboni lanes, organic frost crystal breakup & scuffed skate tracks)
 * - 2048x1152 Tangent-Space Ice Normal map (fast 3x3 Sobel etched double-edge skate grooves & resurfacing ripples)
 * - 512x512 Anisotropic Diamond-weave Goal Netting alpha texture
 * - 2048x128 Glowing Stadium LED Fascia Ribbon texture
 * - 1024x256 Scuffed Pro Dasher Board Albedo & Roughness maps
 */
export function createIceTextures(maxAnisotropy: number): IceTextureBundle {
  const w = 2048;
  const h = 1152;
  const sx = w / RINK.width;
  const sy = h / RINK.height;

  // Deterministic PRNG for consistent skate-scratch placement across albedo/roughness/normal
  let seed = 1337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  interface ScratchArc {
    x: number;
    y: number;
    r: number;
    a0: number;
    a1: number;
    strength: number;
    doubleEdge: boolean;
  }

  const scratches: ScratchArc[] = [];
  const left = RINK.left * sx;
  const right = RINK.right * sx;
  const top = RINK.top * sy;
  const bottom = RINK.bottom * sy;
  const cr = RINK.cornerRadius * sx;

  for (let i = 0; i < 1280; i++) {
    // Concentrate extra skate carves near creases, slot & center ice
    let x0 = left + rand() * (right - left);
    let y0 = top + rand() * (bottom - top);
    if (i < 400) {
      const zone = i % 3;
      const zx = zone === 0 ? 175 * sx : zone === 1 ? 785 * sx : w * 0.5;
      x0 = zx + (rand() - 0.5) * 260;
      y0 = h * 0.5 + (rand() - 0.5) * 340;
    }
    const rArc = 18 + rand() * 165;
    const a0 = rand() * Math.PI * 2;
    const a1 = a0 + 0.16 + rand() * 0.84;
    scratches.push({
      x: x0,
      y: y0,
      r: rArc,
      a0,
      a1,
      strength: 0.38 + rand() * 0.62,
      doubleEdge: rand() > 0.55,
    });
  }

  // Hockey-stop frost fan clusters (short sharp parallel carve bursts)
  interface StopCluster {
    x: number;
    y: number;
    angle: number;
    len: number;
    strength: number;
  }
  const stopClusters: StopCluster[] = [];
  for (let i = 0; i < 64; i++) {
    stopClusters.push({
      x: left + 120 + rand() * (right - left - 240),
      y: top + 90 + rand() * (bottom - top - 180),
      angle: rand() * Math.PI * 2,
      len: 18 + rand() * 38,
      strength: 0.45 + rand() * 0.55,
    });
  }

  const configurePbrTex = (tex: THREE.CanvasTexture, isColor: boolean): THREE.CanvasTexture => {
    tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tex.anisotropy = maxAnisotropy;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.generateMipmaps = true;
    tex.needsUpdate = true;
    return tex;
  };

  // -------------------------------------------------------------------------
  // 1. Ultra-Crisp Rink Markings & Ice Albedo (2048 x 1152)
  // -------------------------------------------------------------------------
  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = w;
  albedoCanvas.height = h;
  const ctx = albedoCanvas.getContext('2d')!;

  // Deep glacial white-blue ice base with overhead arena light pool
  const baseGrad = ctx.createRadialGradient(w * 0.5, h * 0.48, 80, w * 0.5, h * 0.5, w * 0.64);
  baseGrad.addColorStop(0, '#f8fdff');
  baseGrad.addColorStop(0.45, '#e3f3fe');
  baseGrad.addColorStop(0.82, '#c5e3f9');
  baseGrad.addColorStop(1, '#9fc7eb');
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, w, h);

  // Subtle Zamboni resurfacing sheen strips
  for (let i = 0; i < 16; i++) {
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255, 255, 255, 0.16)' : 'rgba(155, 208, 248, 0.13)';
    ctx.fillRect(0, (i * h) / 16, w, h / 16);
  }

  // Soft reflected overhead stadium light pools on the ice
  const poolCenters = [
    [w * 0.28, h * 0.35],
    [w * 0.5, h * 0.35],
    [w * 0.72, h * 0.35],
    [w * 0.28, h * 0.65],
    [w * 0.5, h * 0.65],
    [w * 0.72, h * 0.65],
  ];
  for (const [px, py] of poolCenters) {
    const g = ctx.createRadialGradient(px, py, 10, px, py, 260);
    g.addColorStop(0, 'rgba(255, 255, 255, 0.25)');
    g.addColorStop(0.55, 'rgba(224, 242, 254, 0.09)');
    g.addColorStop(1, 'rgba(224, 242, 254, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(px - 260, py - 260, 520, 520);
  }

  ctx.save();
  ctx.beginPath();
  ctx.roundRect(left, top, right - left, bottom - top, cr);
  ctx.clip();

  const cx = w * 0.5;
  const cy = h * 0.5;

  // Goal lines (crisp pro red with subtle embedded-ice bleed)
  const leftGoalLineX = 128 * sx;
  const rightGoalLineX = 832 * sx;
  ctx.fillStyle = 'rgba(220, 38, 38, 0.22)';
  ctx.fillRect(leftGoalLineX - 6, top, 12, bottom - top);
  ctx.fillRect(rightGoalLineX - 6, top, 12, bottom - top);
  ctx.fillStyle = 'rgba(220, 38, 38, 0.88)';
  ctx.fillRect(leftGoalLineX - 3.5, top, 7, bottom - top);
  ctx.fillRect(rightGoalLineX - 3.5, top, 7, bottom - top);

  // Pro goalie trapezoid lines behind both goals
  ctx.strokeStyle = 'rgba(220, 38, 38, 0.68)';
  ctx.lineWidth = 5;
  const trapInnerY = 86 * sy;
  const trapOuterY = 128 * sy;
  ctx.beginPath();
  ctx.moveTo(leftGoalLineX, cy - trapInnerY);
  ctx.lineTo(left, cy - trapOuterY);
  ctx.moveTo(leftGoalLineX, cy + trapInnerY);
  ctx.lineTo(left, cy + trapOuterY);
  ctx.moveTo(rightGoalLineX, cy - trapInnerY);
  ctx.lineTo(right, cy - trapOuterY);
  ctx.moveTo(rightGoalLineX, cy + trapInnerY);
  ctx.lineTo(right, cy + trapOuterY);
  ctx.stroke();

  // Blue zone lines
  const blueOffset = 152 * sx;
  ctx.fillStyle = 'rgba(29, 78, 216, 0.22)';
  ctx.fillRect(cx - blueOffset - 12, top, 24, bottom - top);
  ctx.fillRect(cx + blueOffset - 12, top, 24, bottom - top);
  ctx.fillStyle = 'rgba(29, 78, 216, 0.88)';
  ctx.fillRect(cx - blueOffset - 9, top, 18, bottom - top);
  ctx.fillRect(cx + blueOffset - 9, top, 18, bottom - top);

  // Center red line with dashed white pro pattern
  ctx.fillStyle = 'rgba(220, 38, 38, 0.90)';
  ctx.fillRect(cx - 9, top, 18, bottom - top);
  ctx.fillStyle = 'rgba(241, 249, 255, 0.95)';
  for (let y = top + 16; y < bottom - 16; y += 42) {
    ctx.fillRect(cx - 4.5, y, 9, 19);
  }

  // Center ice faceoff circle + sharp frozen apex crest
  ctx.beginPath();
  ctx.arc(cx, cy, 78 * sx, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(14, 165, 233, 0.16)';
  ctx.fill();
  ctx.lineWidth = 7;
  ctx.strokeStyle = 'rgba(29, 78, 216, 0.86)';
  ctx.stroke();

  // Inner concentric ring + crystalline geometric snowflake crest
  ctx.beginPath();
  ctx.arc(cx, cy, 56 * sx, 0, Math.PI * 2);
  ctx.lineWidth = 2.8;
  ctx.strokeStyle = 'rgba(2, 132, 199, 0.46)';
  ctx.stroke();

  ctx.save();
  ctx.translate(cx, cy);
  ctx.strokeStyle = 'rgba(2, 132, 199, 0.44)';
  ctx.lineWidth = 4.5;
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3;
    const tx = Math.cos(a) * 54 * sx;
    const ty = Math.sin(a) * 54 * sx;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(tx, ty);
    ctx.stroke();
    const bx = Math.cos(a) * 34 * sx;
    const by = Math.sin(a) * 34 * sx;
    for (const sgn of [-1, 1]) {
      const ba = a + sgn * 0.65;
      ctx.beginPath();
      ctx.moveTo(bx, by);
      ctx.lineTo(bx + Math.cos(ba) * 14 * sx, by + Math.sin(ba) * 14 * sx);
      ctx.stroke();
    }
  }
  ctx.fillStyle = 'rgba(29, 78, 216, 0.94)';
  ctx.beginPath();
  ctx.arc(0, 0, 11 * sx, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(224, 242, 254, 0.96)';
  ctx.beginPath();
  ctx.arc(0, 0, 4.5 * sx, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Neutral-zone faceoff dots (4 red dots near blue lines)
  const neutralDots = [
    { x: cx - blueOffset + 34 * sx, y: 155 * sy },
    { x: cx - blueOffset + 34 * sx, y: 385 * sy },
    { x: cx + blueOffset - 34 * sx, y: 155 * sy },
    { x: cx + blueOffset - 34 * sx, y: 385 * sy },
  ];
  for (const nd of neutralDots) {
    ctx.beginPath();
    ctx.arc(nd.x, nd.y, 7.5 * sx, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(220, 38, 38, 0.86)';
    ctx.fill();
  }

  // 4 End-zone faceoff circles + dots + pro hash marks
  const faceoffPositions = [
    { x: 248 * sx, y: 155 * sy },
    { x: 248 * sx, y: 385 * sy },
    { x: 712 * sx, y: 155 * sy },
    { x: 712 * sx, y: 385 * sy },
  ];
  for (const fp of faceoffPositions) {
    const rad = 58 * sx;
    ctx.beginPath();
    ctx.arc(fp.x, fp.y, rad, 0, Math.PI * 2);
    ctx.lineWidth = 5.5;
    ctx.strokeStyle = 'rgba(220, 38, 38, 0.76)';
    ctx.stroke();

    ctx.lineWidth = 4.5;
    for (const sgnY of [-1, 1]) {
      for (const offX of [-16, 16]) {
        ctx.beginPath();
        ctx.moveTo(fp.x + offX, fp.y + sgnY * rad);
        ctx.lineTo(fp.x + offX, fp.y + sgnY * (rad + 15));
        ctx.stroke();
      }
    }

    ctx.beginPath();
    ctx.arc(fp.x, fp.y, 9 * sx, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(220, 38, 38, 0.88)';
    ctx.fill();
  }

  // Goal creases (translucent sky blue semi-circles with crisp red border)
  const drawCrease = (gx: number, dir: number) => {
    ctx.beginPath();
    ctx.arc(
      gx,
      cy,
      58 * sx,
      dir > 0 ? -Math.PI * 0.5 : Math.PI * 0.5,
      dir > 0 ? Math.PI * 0.5 : Math.PI * 1.5,
    );
    ctx.closePath();
    ctx.fillStyle = 'rgba(56, 189, 248, 0.38)';
    ctx.fill();
    ctx.lineWidth = 5.5;
    ctx.strokeStyle = 'rgba(220, 38, 38, 0.90)';
    ctx.stroke();
  };
  drawCrease(leftGoalLineX, 1);
  drawCrease(rightGoalLineX, -1);

  // Subtle translucent frost glaze over painted markings so they look embedded under thick clear ice
  ctx.fillStyle = 'rgba(240, 249, 255, 0.14)';
  ctx.fillRect(left, top, right - left, bottom - top);

  // Fine bright skate-blade scratches & double-edge hollow grooves etched across the ice surface
  for (const sc of scratches) {
    ctx.strokeStyle = `rgba(255, 255, 255, ${(0.20 + sc.strength * 0.36).toFixed(2)})`;
    ctx.lineWidth = 0.95 + sc.strength * 0.85;
    ctx.beginPath();
    ctx.arc(sc.x, sc.y, sc.r, sc.a0, sc.a1);
    ctx.stroke();
    if (sc.doubleEdge) {
      ctx.strokeStyle = `rgba(214, 240, 255, ${(0.14 + sc.strength * 0.22).toFixed(2)})`;
      ctx.lineWidth = 0.7;
      ctx.beginPath();
      ctx.arc(sc.x, sc.y, sc.r + 2.4, sc.a0 + 0.03, sc.a1 - 0.02);
      ctx.stroke();
    }
  }

  // Hockey-stop snow-spray carve clusters
  for (const cl of stopClusters) {
    const dx = Math.cos(cl.angle);
    const dy = Math.sin(cl.angle);
    const px = -dy;
    const py = dx;
    ctx.strokeStyle = `rgba(255, 255, 255, ${(0.22 + cl.strength * 0.28).toFixed(2)})`;
    ctx.lineWidth = 1.1;
    for (let k = -2; k <= 2; k++) {
      const ox = cl.x + px * k * 2.8;
      const oy = cl.y + py * k * 2.8;
      ctx.beginPath();
      ctx.moveTo(ox, oy);
      ctx.lineTo(ox + dx * cl.len * (1 - Math.abs(k) * 0.14), oy + dy * cl.len * (1 - Math.abs(k) * 0.14));
      ctx.stroke();
    }
  }

  // Subtle frost crystal micro-glints near creases & neutral zone
  for (let i = 0; i < 680; i++) {
    const fx = left + rand() * (right - left);
    const fy = top + rand() * (bottom - top);
    const fr = 0.75 + rand() * 1.9;
    ctx.fillStyle = `rgba(255, 255, 255, ${(0.14 + rand() * 0.26).toFixed(2)})`;
    ctx.fillRect(fx, fy, fr, fr);
  }

  // Soft icy ambient occlusion shadow along the perimeter boards
  ctx.lineWidth = 44;
  ctx.strokeStyle = 'rgba(10, 66, 128, 0.26)';
  ctx.beginPath();
  ctx.roundRect(left, top, right - left, bottom - top, cr);
  ctx.stroke();

  ctx.restore();

  const albedo = configurePbrTex(new THREE.CanvasTexture(albedoCanvas), true);

  // -------------------------------------------------------------------------
  // 2. High-Contrast Roughness Map (1024 x 576)
  // Mirror-glossy Zamboni lanes (~0.05) + organic frost clouds + bright skate scuffs (~0.62)
  // -------------------------------------------------------------------------
  const rw = 1024;
  const rh = 576;
  const rScale = rw / w;
  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = rw;
  roughCanvas.height = rh;
  const rctx = roughCanvas.getContext('2d')!;
  rctx.fillStyle = '#0e0e0e';
  rctx.fillRect(0, 0, rw, rh);

  // Subtle Zamboni water-film gloss bands
  for (let i = 0; i < 16; i++) {
    rctx.fillStyle = i % 2 === 0 ? '#090909' : '#191919';
    rctx.fillRect(0, (i * rh) / 16, rw, rh / 16);
  }

  // Subtle organic frost roughness patches across the rink so reflections break up naturally
  for (let i = 0; i < 72; i++) {
    const fx = (left + rand() * (right - left)) * rScale;
    const fy = (top + rand() * (bottom - top)) * rScale;
    const fr = (36 + rand() * 90) * rScale;
    const fg = rctx.createRadialGradient(fx, fy, 2, fx, fy, fr);
    fg.addColorStop(0, `rgba(74, 74, 74, ${(0.12 + rand() * 0.14).toFixed(2)})`);
    fg.addColorStop(1, 'rgba(0, 0, 0, 0)');
    rctx.fillStyle = fg;
    rctx.fillRect(fx - fr, fy - fr, fr * 2, fr * 2);
  }

  // Crease ice-wear matte frost clouds where goalies shuffle
  for (const cxPos of [158 * sx * rScale, 802 * sx * rScale]) {
    const cg = rctx.createRadialGradient(cxPos, rh * 0.5, 4, cxPos, rh * 0.5, 74);
    cg.addColorStop(0, 'rgba(148, 148, 148, 0.46)');
    cg.addColorStop(0.62, 'rgba(100, 100, 100, 0.18)');
    cg.addColorStop(1, 'rgba(0, 0, 0, 0)');
    rctx.fillStyle = cg;
    rctx.fillRect(cxPos - 78, rh * 0.5 - 78, 156, 156);
  }

  // Crisp skate blade scuff marks (high roughness contrast for specular glints)
  for (const sc of scratches) {
    const shade = Math.round(130 + sc.strength * 112);
    rctx.strokeStyle = `rgba(${shade}, ${shade}, ${shade}, 0.72)`;
    rctx.lineWidth = 0.85 + sc.strength * 0.65;
    rctx.beginPath();
    rctx.arc(sc.x * rScale, sc.y * rScale, sc.r * rScale, sc.a0, sc.a1);
    rctx.stroke();
    if (sc.doubleEdge) {
      rctx.lineWidth = 0.65;
      rctx.beginPath();
      rctx.arc(sc.x * rScale, sc.y * rScale, (sc.r + 2.4) * rScale, sc.a0 + 0.03, sc.a1 - 0.02);
      rctx.stroke();
    }
  }

  // Hockey-stop matte frost streaks
  for (const cl of stopClusters) {
    const dx = Math.cos(cl.angle);
    const dy = Math.sin(cl.angle);
    const px = -dy;
    const py = dx;
    rctx.strokeStyle = `rgba(188, 188, 188, ${(0.34 + cl.strength * 0.34).toFixed(2)})`;
    rctx.lineWidth = 1.1;
    for (let k = -2; k <= 2; k++) {
      const ox = (cl.x + px * k * 2.8) * rScale;
      const oy = (cl.y + py * k * 2.8) * rScale;
      const lScaled = cl.len * rScale * (1 - Math.abs(k) * 0.14);
      rctx.beginPath();
      rctx.moveTo(ox, oy);
      rctx.lineTo(ox + dx * lScaled, oy + dy * lScaled);
      rctx.stroke();
    }
  }

  const roughness = configurePbrTex(new THREE.CanvasTexture(roughCanvas), false);

  // -------------------------------------------------------------------------
  // 3. Tangent-Space Normal Map (1024 x 576) with fast 3x3 Sobel filter
  // -------------------------------------------------------------------------
  const heightCanvas = document.createElement('canvas');
  heightCanvas.width = rw;
  heightCanvas.height = rh;
  const hctx = heightCanvas.getContext('2d')!;
  hctx.fillStyle = '#808080';
  hctx.fillRect(0, 0, rw, rh);

  // Subtle Zamboni micro-waves
  for (let i = 0; i < 16; i++) {
    const g = hctx.createLinearGradient(0, (i * rh) / 16, 0, ((i + 1) * rh) / 16);
    g.addColorStop(0, '#787878');
    g.addColorStop(0.5, '#888888');
    g.addColorStop(1, '#787878');
    hctx.fillStyle = g;
    hctx.fillRect(0, (i * rh) / 16, rw, rh / 16);
  }

  // Etched skate grooves (recessed blade groove + raised frost shaving ridge)
  for (const sc of scratches) {
    hctx.strokeStyle = `rgba(32, 32, 32, ${(0.40 + sc.strength * 0.48).toFixed(2)})`;
    hctx.lineWidth = 1.25;
    hctx.beginPath();
    hctx.arc(sc.x * rScale, sc.y * rScale, sc.r * rScale, sc.a0, sc.a1);
    hctx.stroke();

    hctx.strokeStyle = `rgba(232, 232, 232, ${(0.28 + sc.strength * 0.40).toFixed(2)})`;
    hctx.lineWidth = 0.85;
    hctx.beginPath();
    hctx.arc(sc.x * rScale + 0.9, sc.y * rScale + 0.9, sc.r * rScale, sc.a0, sc.a1);
    hctx.stroke();
  }

  for (const cl of stopClusters) {
    const dx = Math.cos(cl.angle);
    const dy = Math.sin(cl.angle);
    const px = -dy;
    const py = dx;
    hctx.strokeStyle = `rgba(42, 42, 42, ${(0.35 + cl.strength * 0.35).toFixed(2)})`;
    hctx.lineWidth = 1.2;
    for (let k = -2; k <= 2; k++) {
      const ox = (cl.x + px * k * 2.8) * rScale;
      const oy = (cl.y + py * k * 2.8) * rScale;
      const lScaled = cl.len * rScale * (1 - Math.abs(k) * 0.14);
      hctx.beginPath();
      hctx.moveTo(ox, oy);
      hctx.lineTo(ox + dx * lScaled, oy + dy * lScaled);
      hctx.stroke();
    }
  }

  const hData = hctx.getImageData(0, 0, rw, rh).data;
  const normalCanvas = document.createElement('canvas');
  normalCanvas.width = rw;
  normalCanvas.height = rh;
  const nctx = normalCanvas.getContext('2d')!;
  const nImg = nctx.createImageData(rw, rh);
  const nd = nImg.data;
  const strength = 2.85 / 255;

  // Flat-indexed Sobel loop for fast 1024x576 normal generation
  for (let y = 0; y < rh; y++) {
    const y0 = (y > 0 ? y - 1 : 0) * rw;
    const y1 = y * rw;
    const y2 = (y < rh - 1 ? y + 1 : rh - 1) * rw;
    for (let x = 0; x < rw; x++) {
      const x0 = x > 0 ? x - 1 : 0;
      const x2 = x < rw - 1 ? x + 1 : rw - 1;

      const tl = hData[(y0 + x0) * 4];
      const t = hData[(y0 + x) * 4];
      const tr = hData[(y0 + x2) * 4];
      const l = hData[(y1 + x0) * 4];
      const r = hData[(y1 + x2) * 4];
      const bl = hData[(y2 + x0) * 4];
      const b = hData[(y2 + x) * 4];
      const br = hData[(y2 + x2) * 4];

      const dx = ((tl + 2 * l + bl) - (tr + 2 * r + br)) * 0.25 * strength;
      const dy = ((tl + 2 * t + tr) - (bl + 2 * b + br)) * 0.25 * strength;
      const invLen = 1 / Math.sqrt(dx * dx + dy * dy + 1.0);

      const idx = (y1 + x) * 4;
      nd[idx] = (dx * invLen * 0.5 + 0.5) * 255;
      nd[idx + 1] = (dy * invLen * 0.5 + 0.5) * 255;
      nd[idx + 2] = (invLen * 0.5 + 0.5) * 255;
      nd[idx + 3] = 255;
    }
  }
  nctx.putImageData(nImg, 0, 0);

  const normal = configurePbrTex(new THREE.CanvasTexture(normalCanvas), false);

  // -------------------------------------------------------------------------
  // 4. Crisp Hockey Goal Netting Diamond Mesh Texture (256 x 256)
  // -------------------------------------------------------------------------
  const netCanvas = document.createElement('canvas');
  netCanvas.width = 256;
  netCanvas.height = 256;
  const netCtx = netCanvas.getContext('2d')!;
  netCtx.clearRect(0, 0, 256, 256);
  netCtx.strokeStyle = '#ffffff';
  netCtx.lineWidth = 4.5;
  const step = 32;
  for (let i = -256; i <= 512; i += step) {
    netCtx.beginPath();
    netCtx.moveTo(i, 0);
    netCtx.lineTo(i + 256, 256);
    netCtx.stroke();

    netCtx.beginPath();
    netCtx.moveTo(i + 256, 0);
    netCtx.lineTo(i, 256);
    netCtx.stroke();
  }
  const netAlpha = configurePbrTex(new THREE.CanvasTexture(netCanvas), false);
  netAlpha.wrapS = THREE.RepeatWrapping;
  netAlpha.wrapT = THREE.RepeatWrapping;
  netAlpha.repeat.set(4, 2.5);

  // -------------------------------------------------------------------------
  // 5. Crisp Stadium LED Fascia Ribbon Texture (1024 x 64)
  // -------------------------------------------------------------------------
  const ledCanvas = document.createElement('canvas');
  ledCanvas.width = 1024;
  ledCanvas.height = 64;
  const lctx = ledCanvas.getContext('2d')!;
  const ledGrad = lctx.createLinearGradient(0, 0, 1024, 0);
  ledGrad.addColorStop(0, '#031c3d');
  ledGrad.addColorStop(0.25, '#07407a');
  ledGrad.addColorStop(0.5, '#04254d');
  ledGrad.addColorStop(0.75, '#07407a');
  ledGrad.addColorStop(1, '#031c3d');
  lctx.fillStyle = ledGrad;
  lctx.fillRect(0, 0, 1024, 64);

  lctx.fillStyle = '#38bdf8';
  lctx.fillRect(0, 2, 1024, 3);
  lctx.fillStyle = '#0ea5e9';
  lctx.fillRect(0, 59, 1024, 3);

  lctx.fillStyle = 'rgba(2, 6, 23, 0.30)';
  for (let y = 0; y < 64; y += 4) {
    lctx.fillRect(0, y, 1024, 1.5);
  }
  lctx.font = 'bold 21px sans-serif';
  lctx.textAlign = 'center';
  lctx.textBaseline = 'middle';
  const slogans = ['FROZEN LEAGUE 3D', 'APEX ICE ARENA', 'PRO BANK CIRCUIT', 'POWER PLAY'];
  for (let i = 0; i < slogans.length; i++) {
    const xPos = i * 256 + 128;
    lctx.fillStyle = i % 2 === 0 ? '#f8fafc' : '#fde047';
    lctx.fillText(slogans[i], xPos, 33);
    lctx.fillStyle = '#38bdf8';
    lctx.beginPath();
    lctx.moveTo(i * 256 + 6, 14);
    lctx.lineTo(i * 256 + 14, 14);
    lctx.lineTo(i * 256 + 8, 50);
    lctx.lineTo(i * 256, 50);
    lctx.closePath();
    lctx.fill();
  }

  const ledRibbon = configurePbrTex(new THREE.CanvasTexture(ledCanvas), true);
  ledRibbon.wrapS = THREE.RepeatWrapping;
  ledRibbon.wrapT = THREE.ClampToEdgeWrapping;
  ledRibbon.repeat.set(3, 1);

  // -------------------------------------------------------------------------
  // 6. Pro Dasher Board PBR Albedo & Roughness (512 x 128, seamlessly tileable)
  // Crisp fiberglass panels with subtle vertical seam lines & authentic puck scuffs
  // -------------------------------------------------------------------------
  const bw = 512;
  const bh = 128;
  const boardCanvas = document.createElement('canvas');
  boardCanvas.width = bw;
  boardCanvas.height = bh;
  const bctx = boardCanvas.getContext('2d')!;
  const bGrad = bctx.createLinearGradient(0, 0, 0, bh);
  bGrad.addColorStop(0, '#f8fbff');
  bGrad.addColorStop(0.7, '#eaf3fc');
  bGrad.addColorStop(1, '#dce9f7');
  bctx.fillStyle = bGrad;
  bctx.fillRect(0, 0, bw, bh);

  const bRoughCanvas = document.createElement('canvas');
  bRoughCanvas.width = bw;
  bRoughCanvas.height = bh;
  const brctx = bRoughCanvas.getContext('2d')!;
  brctx.fillStyle = '#363636';
  brctx.fillRect(0, 0, bw, bh);

  // Vertical fiberglass panel joints
  for (let x = 0; x < bw; x += 128) {
    bctx.fillStyle = 'rgba(148, 179, 214, 0.35)';
    bctx.fillRect(x, 0, 2, bh);
    brctx.fillStyle = '#8a8a8a';
    brctx.fillRect(x, 0, 2, bh);
  }

  // Subtle puck-impact scuff marks along the boards
  for (let i = 0; i < 48; i++) {
    const sxPos = rand() * bw;
    const syPos = bh * (0.28 + rand() * 0.66);
    const sw = 6 + rand() * 14;
    const sh = 2 + rand() * 3;
    const rot = (rand() - 0.5) * 0.5;
    bctx.save();
    bctx.translate(sxPos, syPos);
    bctx.rotate(rot);
    bctx.fillStyle = `rgba(30, 41, 59, ${(0.06 + rand() * 0.14).toFixed(2)})`;
    bctx.beginPath();
    bctx.ellipse(0, 0, sw * 0.5, sh * 0.5, 0, 0, Math.PI * 2);
    bctx.fill();
    bctx.restore();

    brctx.save();
    brctx.translate(sxPos, syPos);
    brctx.rotate(rot);
    brctx.fillStyle = 'rgba(175, 175, 175, 0.55)';
    brctx.beginPath();
    brctx.ellipse(0, 0, sw * 0.6, sh * 0.6, 0, 0, Math.PI * 2);
    brctx.fill();
    brctx.restore();
  }

  const boardAlbedo = configurePbrTex(new THREE.CanvasTexture(boardCanvas), true);
  boardAlbedo.wrapS = THREE.RepeatWrapping;
  boardAlbedo.wrapT = THREE.RepeatWrapping;
  boardAlbedo.repeat.set(0.35, 0.35);

  const boardRoughness = configurePbrTex(new THREE.CanvasTexture(bRoughCanvas), false);
  boardRoughness.wrapS = THREE.RepeatWrapping;
  boardRoughness.wrapT = THREE.RepeatWrapping;
  boardRoughness.repeat.set(0.35, 0.35);

  return { albedo, roughness, normal, netAlpha, ledRibbon, boardAlbedo, boardRoughness };
}
