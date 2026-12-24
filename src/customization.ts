import { BOSS_LEVEL_IDS } from './levels';
import {
  CustomPuckColors,
  PuckDecalId,
  PuckSkinId,
  SaveData,
  TrailColorId,
  TrailEffectId,
} from './types';

export interface PuckSkinDef {
  id: PuckSkinId;
  name: string;
  tagline: string;
  unlockHint: string;
  accentColor: number;
  accentHex: string;
  rimColor: number;
  bodyColor: number;
  metalness: number;
  roughness: number;
  emissiveIntensity: number;
  isUnlocked: (save: SaveData) => boolean;
}

export interface TrailColorDef {
  id: TrailColorId;
  name: string;
  unlockHint: string;
  primary: number;
  secondary: number;
  core: number;
  hex: string;
  isUnlocked: (save: SaveData) => boolean;
}

export interface TrailEffectDef {
  id: TrailEffectId;
  name: string;
  tagline: string;
  icon: string;
  unlockHint: string;
  isUnlocked: (save: SaveData) => boolean;
}

export interface PuckDecalDef {
  id: PuckDecalId;
  name: string;
  tagline: string;
  flair: string;
  unlockHint: string;
  isUnlocked: (save: SaveData) => boolean;
}

export interface NeonPalettePreset {
  id: string;
  name: string;
  primaryHex: string;
  glowHex: string;
  intensity: number;
}

export const DEFAULT_CUSTOM_PUCK: CustomPuckColors = {
  primaryHex: '#0f172a',
  glowHex: '#00f5ff',
  intensity: 1.55,
};

export const NEON_PALETTE_PRESETS: NeonPalettePreset[] = [
  { id: 'cyber_cyan', name: 'Cyber Cyan', primaryHex: '#0c1b33', glowHex: '#00f5ff', intensity: 1.6 },
  { id: 'hyper_magenta', name: 'Hyper Pink', primaryHex: '#230b33', glowHex: '#f472b6', intensity: 1.7 },
  { id: 'acid_lime', name: 'Acid Lime', primaryHex: '#0d2618', glowHex: '#84cc16', intensity: 1.65 },
  { id: 'plasma_amber', name: 'Plasma Gold', primaryHex: '#2b1608', glowHex: '#fbbf24', intensity: 1.6 },
  { id: 'laser_crimson', name: 'Laser Red', primaryHex: '#2c0a14', glowHex: '#fb7185', intensity: 1.7 },
  { id: 'ultraviolet', name: 'Ultraviolet', primaryHex: '#1b1140', glowHex: '#a855f7', intensity: 1.65 },
  { id: 'arctic_pulse', name: 'Arctic White', primaryHex: '#102a43', glowHex: '#e0f2fe', intensity: 1.45 },
  { id: 'stealth_carbon', name: 'Stealth Mint', primaryHex: '#090d16', glowHex: '#2dd4bf', intensity: 1.5 },
];

export function hexToColorInt(hex: string, fallback = 0x38bdf8): number {
  if (typeof hex !== 'string') return fallback;
  const clean = hex.trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return fallback;
  return parseInt(clean, 16);
}

function getTotalStars(save: SaveData): number {
  return Object.values(save.records ?? {}).reduce((sum, r) => sum + (r.stars || 0), 0);
}

function hasClearedDaily(save: SaveData): boolean {
  return Object.values(save.dailyRecords ?? {}).some((r) => Boolean(r?.completed));
}

function hasBeatenBoss(save: SaveData): boolean {
  return BOSS_LEVEL_IDS.some((id) => Boolean(save.records?.[id]));
}

export const PUCK_SKINS: PuckSkinDef[] = [
  {
    id: 'custom_neon',
    name: 'Custom Neon',
    tagline: 'Your custom neon rig',
    unlockHint: 'Unlocked by default',
    accentColor: 0x00f5ff,
    accentHex: '#00f5ff',
    rimColor: 0x00f5ff,
    bodyColor: 0x0f172a,
    metalness: 0.58,
    roughness: 0.18,
    emissiveIntensity: 1.55,
    isUnlocked: () => true,
  },
  {
    id: 'classic_black',
    name: 'Classic Black',
    tagline: 'Pro vulcanised rubber',
    unlockHint: 'Unlocked by default',
    accentColor: 0x38bdf8,
    accentHex: '#cbd5e1',
    rimColor: 0x38bdf8,
    bodyColor: 0x0f172a,
    metalness: 0.18,
    roughness: 0.36,
    emissiveIntensity: 0.65,
    isUnlocked: () => true,
  },
  {
    id: 'glacial_frost',
    name: 'Glacial Frost',
    tagline: 'Crystalline arctic core',
    unlockHint: 'Unlocked by default',
    accentColor: 0x38bdf8,
    accentHex: '#7dd3fc',
    rimColor: 0x7dd3fc,
    bodyColor: 0x0369a1,
    metalness: 0.52,
    roughness: 0.16,
    emissiveIntensity: 1.15,
    isUnlocked: () => true,
  },
  {
    id: 'solar_flare',
    name: 'Solar Flare',
    tagline: 'Molten plasma ring',
    unlockHint: 'Earn 6★ or 3+ Arcade',
    accentColor: 0xf97316,
    accentHex: '#fdba74',
    rimColor: 0xfb923c,
    bodyColor: 0x7c2d12,
    metalness: 0.45,
    roughness: 0.22,
    emissiveIntensity: 1.45,
    isUnlocked: (save) => getTotalStars(save) >= 6 || (save.arcadeBestScore ?? 0) >= 3,
  },
  {
    id: 'neon_cyber',
    name: 'Neon Cyber',
    tagline: 'Synth-grid hex core',
    unlockHint: 'Clear Daily or Wave 3',
    accentColor: 0xe879f9,
    accentHex: '#f0abfc',
    rimColor: 0x22d3ee,
    bodyColor: 0x0f172a,
    metalness: 0.62,
    roughness: 0.2,
    emissiveIntensity: 1.65,
    isUnlocked: (save) => hasClearedDaily(save) || (save.endlessBestWave ?? 0) >= 3,
  },
  {
    id: 'golden_trophy',
    name: 'Golden Trophy',
    tagline: '24K champion crest',
    unlockHint: 'Defeat Boss Stage',
    accentColor: 0xfacc15,
    accentHex: '#fef08a',
    rimColor: 0xfde047,
    bodyColor: 0x854d0e,
    metalness: 0.9,
    roughness: 0.16,
    emissiveIntensity: 1.1,
    isUnlocked: (save) => hasBeatenBoss(save),
  },
  {
    id: 'void_prism',
    name: 'Void Prism',
    tagline: 'Iridescent nebula facet',
    unlockHint: 'Wave 5 Endless or 18★',
    accentColor: 0x818cf8,
    accentHex: '#c7d2fe',
    rimColor: 0xc084fc,
    bodyColor: 0x1e1b4b,
    metalness: 0.72,
    roughness: 0.14,
    emissiveIntensity: 1.5,
    isUnlocked: (save) => (save.endlessBestWave ?? 0) >= 5 || getTotalStars(save) >= 18,
  },
];

export const TRAIL_COLORS: TrailColorDef[] = [
  {
    id: 'ice_cyan',
    name: 'Ice Cyan',
    unlockHint: 'Unlocked by default',
    primary: 0x38bdf8,
    secondary: 0x00f5ff,
    core: 0xe0f2fe,
    hex: '#38bdf8',
    isUnlocked: () => true,
  },
  {
    id: 'ember_orange',
    name: 'Ember Orange',
    unlockHint: 'Unlocked by default',
    primary: 0xf97316,
    secondary: 0xfb923c,
    core: 0xfef08a,
    hex: '#f97316',
    isUnlocked: () => true,
  },
  {
    id: 'electric_violet',
    name: 'Electric Violet',
    unlockHint: 'Earn 3★ or 2+ Arcade',
    primary: 0xa855f7,
    secondary: 0xe879f9,
    core: 0xf5d0fe,
    hex: '#c084fc',
    isUnlocked: (save) => getTotalStars(save) >= 3 || (save.arcadeBestScore ?? 0) >= 2,
  },
  {
    id: 'emerald_neon',
    name: 'Emerald Neon',
    unlockHint: 'Clear Daily or Wave 2',
    primary: 0x10b981,
    secondary: 0x34d399,
    core: 0xd1fae5,
    hex: '#34d399',
    isUnlocked: (save) => hasClearedDaily(save) || (save.endlessBestWave ?? 0) >= 2,
  },
  {
    id: 'solar_gold',
    name: 'Solar Gold',
    unlockHint: 'Beat Boss or 6+ Arcade',
    primary: 0xfacc15,
    secondary: 0xfde047,
    core: 0xfefce8,
    hex: '#fde047',
    isUnlocked: (save) => hasBeatenBoss(save) || (save.arcadeBestScore ?? 0) >= 6,
  },
  {
    id: 'crimson_blaze',
    name: 'Crimson Blaze',
    unlockHint: 'Wave 4 Endless or 12★',
    primary: 0xf43f5e,
    secondary: 0xfb7185,
    core: 0xffe4e6,
    hex: '#fb7185',
    isUnlocked: (save) => (save.endlessBestWave ?? 0) >= 4 || getTotalStars(save) >= 12,
  },
];

export const TRAIL_EFFECTS: TrailEffectDef[] = [
  {
    id: 'neon_ribbon',
    name: 'Neon Ribbon',
    tagline: 'Sleek glowing plasma wake',
    icon: '⚡',
    unlockHint: 'Unlocked by default',
    isUnlocked: () => true,
  },
  {
    id: 'ice_sparks',
    name: 'Ice Sparks',
    tagline: 'Crackling cryo-crystal spray',
    icon: '✨',
    unlockHint: 'Unlocked by default',
    isUnlocked: () => true,
  },
  {
    id: 'plasma_rings',
    name: 'Plasma Rings',
    tagline: 'Pulsing 3D holo shock rings',
    icon: '◎',
    unlockHint: 'Unlocked by default',
    isUnlocked: () => true,
  },
  {
    id: 'frost_dust',
    name: 'Frost Dust',
    tagline: 'Billowing sub-zero frost mist',
    icon: '❄️',
    unlockHint: 'Unlocked by default',
    isUnlocked: () => true,
  },
];

export const PUCK_DECALS: PuckDecalDef[] = [
  {
    id: 'none',
    name: 'Clean Top',
    tagline: 'Pure skin emblem',
    flair: 'Minimalist glide finish',
    unlockHint: 'Unlocked by default',
    isUnlocked: () => true,
  },
  {
    id: 'starburst',
    name: 'Starburst',
    tagline: '8-point radiant nova',
    flair: 'Bright bank-impact flare',
    unlockHint: 'Unlocked by default',
    isUnlocked: () => true,
  },
  {
    id: 'cyber_grid',
    name: 'Cyber Grid',
    tagline: 'Synthwave hex reticle',
    flair: 'Precision spin telemetry',
    unlockHint: 'Unlocked by default',
    isUnlocked: () => true,
  },
  {
    id: 'lightning_bolt',
    name: 'Lightning Bolt',
    tagline: 'High-voltage surge core',
    flair: 'Overdrive spin burst on banks',
    unlockHint: 'Unlocked by default',
    isUnlocked: () => true,
  },
  {
    id: 'target_crosshair',
    name: 'Target Crosshair',
    tagline: 'Sniper rangefinder rings',
    flair: 'Locks & spins on fast flicks',
    unlockHint: 'Unlocked by default',
    isUnlocked: () => true,
  },
  {
    id: 'vortex',
    name: 'Vortex',
    tagline: 'Hypnotic turbine spiral',
    flair: 'High-RPM vortex glide spin',
    unlockHint: 'Unlocked by default',
    isUnlocked: () => true,
  },
];

export const VALID_SKIN_IDS = new Set<PuckSkinId>(PUCK_SKINS.map((s) => s.id));
export const VALID_TRAIL_IDS = new Set<TrailColorId>(TRAIL_COLORS.map((t) => t.id));
export const VALID_TRAIL_EFFECT_IDS = new Set<TrailEffectId>(TRAIL_EFFECTS.map((t) => t.id));
export const VALID_DECAL_IDS = new Set<PuckDecalId>(PUCK_DECALS.map((d) => d.id));

export function getPuckSkinDef(skinId: PuckSkinId): PuckSkinDef {
  return PUCK_SKINS.find((s) => s.id === skinId) ?? PUCK_SKINS[1];
}

export function resolvePuckSkinVisual(
  skinId: PuckSkinId,
  customPuck?: CustomPuckColors,
): PuckSkinDef {
  const base = getPuckSkinDef(skinId);
  if (skinId !== 'custom_neon') return base;
  const cfg = customPuck ?? DEFAULT_CUSTOM_PUCK;
  const bodyInt = hexToColorInt(cfg.primaryHex, 0x0f172a);
  const glowInt = hexToColorInt(cfg.glowHex, 0x00f5ff);
  const intensity = Number.isFinite(cfg.intensity)
    ? Math.max(0.6, Math.min(2.4, cfg.intensity))
    : DEFAULT_CUSTOM_PUCK.intensity;
  return {
    ...base,
    bodyColor: bodyInt,
    rimColor: glowInt,
    accentColor: glowInt,
    accentHex: cfg.glowHex || DEFAULT_CUSTOM_PUCK.glowHex,
    emissiveIntensity: intensity,
  };
}

export function getTrailColorDef(trailId: TrailColorId): TrailColorDef {
  return TRAIL_COLORS.find((t) => t.id === trailId) ?? TRAIL_COLORS[0];
}

export function getTrailEffectDef(effectId: TrailEffectId): TrailEffectDef {
  return TRAIL_EFFECTS.find((t) => t.id === effectId) ?? TRAIL_EFFECTS[0];
}

export function getPuckDecalDef(decalId: PuckDecalId): PuckDecalDef {
  return PUCK_DECALS.find((d) => d.id === decalId) ?? PUCK_DECALS[0];
}

export function isSkinUnlocked(skinId: PuckSkinId, save: SaveData): boolean {
  return getPuckSkinDef(skinId).isUnlocked(save);
}

export function isTrailUnlocked(trailId: TrailColorId, save: SaveData): boolean {
  return getTrailColorDef(trailId).isUnlocked(save);
}

export function getEquippedSkin(save?: SaveData): PuckSkinId {
  if (!save) return 'classic_black';
  const id = save.equippedSkin ?? 'classic_black';
  return VALID_SKIN_IDS.has(id) && isSkinUnlocked(id, save) ? id : 'classic_black';
}

export function getEquippedTrail(save?: SaveData): TrailColorDef {
  if (!save) return TRAIL_COLORS[0];
  const id = save.equippedTrail ?? 'ice_cyan';
  return VALID_TRAIL_IDS.has(id) && isTrailUnlocked(id, save)
    ? getTrailColorDef(id)
    : TRAIL_COLORS[0];
}

export function getEquippedTrailStyle(save?: SaveData): TrailEffectId {
  if (!save) return 'neon_ribbon';
  const id = save.equippedTrailStyle ?? 'neon_ribbon';
  return VALID_TRAIL_EFFECT_IDS.has(id) ? id : 'neon_ribbon';
}

export function getEquippedDecal(save?: SaveData): PuckDecalId {
  if (!save) return 'none';
  const id = save.equippedDecal ?? 'none';
  return VALID_DECAL_IDS.has(id) ? id : 'none';
}

export function getCustomPuckColors(save?: SaveData): CustomPuckColors {
  if (!save?.customPuck) return { ...DEFAULT_CUSTOM_PUCK };
  return {
    primaryHex: /^#[0-9a-fA-F]{6}$/.test(save.customPuck.primaryHex)
      ? save.customPuck.primaryHex
      : DEFAULT_CUSTOM_PUCK.primaryHex,
    glowHex: /^#[0-9a-fA-F]{6}$/.test(save.customPuck.glowHex)
      ? save.customPuck.glowHex
      : DEFAULT_CUSTOM_PUCK.glowHex,
    intensity: Number.isFinite(save.customPuck.intensity)
      ? Math.max(0.6, Math.min(2.4, save.customPuck.intensity))
      : DEFAULT_CUSTOM_PUCK.intensity,
  };
}

const skinCanvasCache = new Map<string, HTMLCanvasElement>();

/**
 * Generates crisp high-resolution HTMLCanvas textures for every 3D puck skin
 * (used both on the 3D puck top cap and in Puck Lab swatches).
 */
export function createPuckSkinCanvas(
  skinId: PuckSkinId,
  size = 256,
  customPuck?: CustomPuckColors,
): HTMLCanvasElement {
  const customKey =
    skinId === 'custom_neon'
      ? `_${customPuck?.primaryHex ?? DEFAULT_CUSTOM_PUCK.primaryHex}_${customPuck?.glowHex ?? DEFAULT_CUSTOM_PUCK.glowHex}`
      : '';
  const cacheKey = `${skinId}_${size}${customKey}`;
  const cached = skinCanvasCache.get(cacheKey);
  if (cached) return cached;

  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  const s = size / 128;
  ctx.scale(s, s);
  const cx = 64;
  const cy = 64;
  const r = 60;

  if (skinId === 'custom_neon') {
    const primary = customPuck?.primaryHex ?? DEFAULT_CUSTOM_PUCK.primaryHex;
    const glow = customPuck?.glowHex ?? DEFAULT_CUSTOM_PUCK.glowHex;

    const grad = ctx.createRadialGradient(cx - 10, cy - 12, 8, cx, cy, r);
    grad.addColorStop(0, primary);
    grad.addColorStop(0.76, '#090f1d');
    grad.addColorStop(1, '#020617');
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = grad;
    ctx.fill();

    // Glowing outer neon ring
    ctx.save();
    ctx.shadowColor = glow;
    ctx.shadowBlur = 10;
    ctx.lineWidth = 5.5;
    ctx.strokeStyle = glow;
    ctx.beginPath();
    ctx.arc(cx, cy, r - 3, 0, Math.PI * 2);
    ctx.stroke();

    // Precision inner segmented arc
    ctx.lineWidth = 3;
    for (let i = 0; i < 6; i++) {
      const a0 = (i * Math.PI) / 3 + 0.14;
      ctx.beginPath();
      ctx.arc(cx, cy, r - 15, a0, a0 + Math.PI / 3 - 0.28);
      ctx.stroke();
    }

    // Center neon ring & core
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(cx, cy, 18, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(cx, cy, 5.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    if (skinCanvasCache.size > 36) skinCanvasCache.clear();
    skinCanvasCache.set(cacheKey, canvas);
    return canvas;
  }

  if (skinId === 'classic_black') {
    const outerGrad = ctx.createRadialGradient(cx - 14, cy - 16, 8, cx, cy, r);
    outerGrad.addColorStop(0, '#334155');
    outerGrad.addColorStop(0.55, '#111827');
    outerGrad.addColorStop(1, '#020617');
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = outerGrad;
    ctx.fill();

    ctx.strokeStyle = 'rgba(148, 163, 184, 0.42)';
    ctx.lineWidth = 3;
    for (let i = 0; i < 24; i++) {
      const a = (i * Math.PI * 2) / 24;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * (r - 8), cy + Math.sin(a) * (r - 8));
      ctx.lineTo(cx + Math.cos(a) * (r - 2), cy + Math.sin(a) * (r - 2));
      ctx.stroke();
    }

    ctx.beginPath();
    ctx.arc(cx, cy, r - 12, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(203, 213, 225, 0.5)';
    ctx.lineWidth = 2.5;
    ctx.stroke();

    ctx.save();
    ctx.translate(cx, cy);
    ctx.fillStyle = '#38bdf8';
    ctx.beginPath();
    ctx.moveTo(0, -20);
    ctx.lineTo(17, 0);
    ctx.lineTo(0, 20);
    ctx.lineTo(-17, 0);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#e0f2fe';
    ctx.beginPath();
    ctx.arc(0, 0, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  } else if (skinId === 'glacial_frost') {
    const grad = ctx.createRadialGradient(cx - 12, cy - 14, 6, cx, cy, r);
    grad.addColorStop(0, '#e0f2fe');
    grad.addColorStop(0.42, '#38bdf8');
    grad.addColorStop(0.82, '#0369a1');
    grad.addColorStop(1, '#082f49');
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = grad;
    ctx.fill();

    ctx.lineWidth = 5;
    ctx.strokeStyle = '#bae6fd';
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx, cy, r - 14, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255,255,255,0.68)';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 3.5;
    ctx.lineCap = 'round';
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(a) * 30, cy + Math.sin(a) * 30);
      ctx.stroke();
    }
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(cx, cy, 8, 0, Math.PI * 2);
    ctx.fill();
  } else if (skinId === 'solar_flare') {
    const grad = ctx.createRadialGradient(cx, cy, 6, cx, cy, r);
    grad.addColorStop(0, '#fef08a');
    grad.addColorStop(0.38, '#f97316');
    grad.addColorStop(0.78, '#b91c1c');
    grad.addColorStop(1, '#450a0a');
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = grad;
    ctx.fill();

    ctx.lineWidth = 5;
    ctx.strokeStyle = '#fb923c';
    ctx.stroke();

    ctx.fillStyle = '#fef08a';
    ctx.beginPath();
    const spikes = 10;
    for (let i = 0; i < spikes * 2; i++) {
      const rr = i % 2 === 0 ? 36 : 18;
      const a = (i * Math.PI) / spikes;
      const px = cx + Math.cos(a) * rr;
      const py = cy + Math.sin(a) * rr;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#7c2d12';
    ctx.beginPath();
    ctx.arc(cx, cy, 12, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fde047';
    ctx.beginPath();
    ctx.arc(cx, cy, 5.5, 0, Math.PI * 2);
    ctx.fill();
  } else if (skinId === 'neon_cyber') {
    const grad = ctx.createRadialGradient(cx, cy, 10, cx, cy, r);
    grad.addColorStop(0, '#1e1b4b');
    grad.addColorStop(0.7, '#0f172a');
    grad.addColorStop(1, '#020617');
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = grad;
    ctx.fill();

    ctx.lineWidth = 5;
    ctx.strokeStyle = '#22d3ee';
    ctx.stroke();

    ctx.strokeStyle = '#e879f9';
    ctx.lineWidth = 4;
    for (let i = 0; i < 4; i++) {
      const a0 = i * (Math.PI * 0.5) + 0.18;
      ctx.beginPath();
      ctx.arc(cx, cy, r - 12, a0, a0 + Math.PI * 0.32);
      ctx.stroke();
    }

    ctx.strokeStyle = '#67e8f9';
    ctx.lineWidth = 3;
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3 - Math.PI / 6;
      const px = cx + Math.cos(a) * 26;
      const py = cy + Math.sin(a) * 26;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.stroke();

    ctx.fillStyle = '#f0abfc';
    ctx.beginPath();
    ctx.arc(cx, cy, 8, 0, Math.PI * 2);
    ctx.fill();
  } else if (skinId === 'golden_trophy') {
    const grad = ctx.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
    grad.addColorStop(0, '#fef9c3');
    grad.addColorStop(0.32, '#facc15');
    grad.addColorStop(0.65, '#ca8a04');
    grad.addColorStop(1, '#713f12');
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = grad;
    ctx.fill();

    ctx.lineWidth = 5;
    ctx.strokeStyle = '#fef08a';
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx, cy, r - 14, 0, Math.PI * 2);
    ctx.fillStyle = '#422006';
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = '#facc15';
    ctx.stroke();

    ctx.fillStyle = '#fef08a';
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const rr = i % 2 === 0 ? 29 : 13;
      const a = (i * Math.PI) / 5 - Math.PI * 0.5;
      const px = cx + Math.cos(a) * rr;
      const py = cy + Math.sin(a) * rr;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
  } else {
    const grad = ctx.createRadialGradient(cx - 10, cy - 10, 6, cx, cy, r);
    grad.addColorStop(0, '#c084fc');
    grad.addColorStop(0.38, '#4f46e5');
    grad.addColorStop(0.75, '#1e1b4b');
    grad.addColorStop(1, '#09071a');
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = grad;
    ctx.fill();

    const rimGrad = ctx.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
    rimGrad.addColorStop(0, '#38bdf8');
    rimGrad.addColorStop(0.5, '#e879f9');
    rimGrad.addColorStop(1, '#facc15');
    ctx.lineWidth = 5.5;
    ctx.strokeStyle = rimGrad;
    ctx.stroke();

    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    ctx.moveTo(cx, cy - 30);
    ctx.lineTo(cx + 28, cy + 19);
    ctx.lineTo(cx - 28, cy + 19);
    ctx.closePath();
    ctx.fillStyle = 'rgba(224, 231, 255, 0.25)';
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(cx, cy + 3, 6.5, 0, Math.PI * 2);
    ctx.fill();
  }

  skinCanvasCache.set(cacheKey, canvas);
  return canvas;
}

const decalCanvasCache = new Map<string, HTMLCanvasElement>();

/**
 * Renders crisp transparent holographic physics decals for the 3D puck top face
 * and Puck Lab preview cards.
 */
export function createPuckDecalCanvas(
  decalId: PuckDecalId,
  glowHex = '#38bdf8',
  size = 256,
): HTMLCanvasElement {
  const cacheKey = `${decalId}_${glowHex}_${size}`;
  const cached = decalCanvasCache.get(cacheKey);
  if (cached) return cached;

  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx || decalId === 'none') return canvas;

  const s = size / 128;
  ctx.scale(s, s);
  const cx = 64;
  const cy = 64;

  ctx.save();
  ctx.shadowColor = glowHex;
  ctx.shadowBlur = 9;
  ctx.strokeStyle = glowHex;
  ctx.fillStyle = glowHex;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (decalId === 'starburst') {
    // 8-point holographic nova starburst with white-hot core
    ctx.beginPath();
    const pts = 8;
    for (let i = 0; i < pts * 2; i++) {
      const rr = i % 2 === 0 ? 50 : 18;
      const a = (i * Math.PI) / pts - Math.PI * 0.5;
      const px = cx + Math.cos(a) * rr;
      const py = cy + Math.sin(a) * rr;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fillStyle = `${glowHex}55`;
    ctx.fill();
    ctx.lineWidth = 3.2;
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(cx, cy, 8, 0, Math.PI * 2);
    ctx.fill();
  } else if (decalId === 'cyber_grid') {
    // Precision synthwave hex lattice + segmented telemetry ring
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.arc(cx, cy, 48, 0, Math.PI * 2);
    ctx.stroke();

    for (let ring = 1; ring <= 2; ring++) {
      const rad = ring * 20;
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = (i * Math.PI) / 3 - Math.PI / 6;
        const px = cx + Math.cos(a) * rad;
        const py = cy + Math.sin(a) * rad;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.stroke();
    }

    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3 - Math.PI / 6;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * 14, cy + Math.sin(a) * 14);
      ctx.lineTo(cx + Math.cos(a) * 48, cy + Math.sin(a) * 48);
      ctx.stroke();
    }

    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(cx, cy, 5, 0, Math.PI * 2);
    ctx.fill();
  } else if (decalId === 'lightning_bolt') {
    // High-voltage arc emblem framed by surge arcs
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    ctx.arc(cx, cy, 48, 0.35, Math.PI - 0.35);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy, 48, Math.PI + 0.35, Math.PI * 2 - 0.35);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(cx + 8, cy - 42);
    ctx.lineTo(cx - 22, cy + 4);
    ctx.lineTo(cx - 2, cy + 4);
    ctx.lineTo(cx - 10, cy + 42);
    ctx.lineTo(cx + 24, cy - 6);
    ctx.lineTo(cx + 4, cy - 6);
    ctx.closePath();
    ctx.fillStyle = `${glowHex}88`;
    ctx.fill();
    ctx.lineWidth = 3.2;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();
  } else if (decalId === 'target_crosshair') {
    // Sniper rangefinder concentric rings + cardinal reticles
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(cx, cy, 44, 0, Math.PI * 2);
    ctx.stroke();

    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(cx, cy, 24, 0, Math.PI * 2);
    ctx.stroke();

    ctx.lineWidth = 3.4;
    const ticks: Array<[number, number, number, number]> = [
      [cx, cy - 54, cx, cy - 16],
      [cx, cy + 16, cx, cy + 54],
      [cx - 54, cy, cx - 16, cy],
      [cx + 16, cy, cx + 54, cy],
    ];
    for (const [x1, y1, x2, y2] of ticks) {
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    }

    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(cx, cy, 5.5, 0, Math.PI * 2);
    ctx.fill();
  } else if (decalId === 'vortex') {
    // Hypnotic 4-blade spiral turbine that looks razor-sharp when spinning
    for (let arm = 0; arm < 4; arm++) {
      const baseAngle = (arm * Math.PI) / 2;
      ctx.beginPath();
      for (let step = 0; step <= 26; step++) {
        const t = step / 26;
        const rad = 7 + t * 43;
        const ang = baseAngle + t * 2.15;
        const px = cx + Math.cos(ang) * rad;
        const py = cy + Math.sin(ang) * rad;
        if (step === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.lineWidth = 4.2;
      ctx.strokeStyle = arm % 2 === 0 ? glowHex : '#ffffff';
      ctx.stroke();
    }
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(cx, cy, 7, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();

  if (decalCanvasCache.size > 48) decalCanvasCache.clear();
  decalCanvasCache.set(cacheKey, canvas);
  return canvas;
}

