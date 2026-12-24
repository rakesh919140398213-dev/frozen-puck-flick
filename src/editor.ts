import { RINK } from './levels';
import {
  BumperObstacle,
  CustomLevelEntry,
  LevelDef,
  MovingObstacle,
  SlickPatch,
  TeleporterPair,
  WallObstacle,
} from './types';

export type EditorTool =
  | 'select'
  | 'puck'
  | 'goal'
  | 'bumper'
  | 'wall_steel'
  | 'wall_defender'
  | 'teleporter'
  | 'mover'
  | 'slick'
  | 'delete';

export type EditorSelectionKind =
  | 'puck'
  | 'goal'
  | 'bumper'
  | 'wall'
  | 'teleporter_a'
  | 'teleporter_b'
  | 'mover'
  | 'slick';

export interface EditorSelection {
  kind: EditorSelectionKind;
  index: number;
}

const PORTAL_PALETTE: Array<{ colorHex: number; accentHex: string; label: string }> = [
  { colorHex: 0x22d3ee, accentHex: '#22d3ee', label: 'cyan' },
  { colorHex: 0xa855f7, accentHex: '#a855f7', label: 'violet' },
  { colorHex: 0xfacc15, accentHex: '#facc15', label: 'gold' },
  { colorHex: 0x34d399, accentHex: '#34d399', label: 'emerald' },
];

export const EDITOR_BOUNDS = {
  minX: RINK.left + 42,
  maxX: RINK.right - 42,
  minY: RINK.top + 38,
  maxY: RINK.bottom - 38,
};

export function clampRinkX(x: number, pad = 42): number {
  return Math.round(Math.max(RINK.left + pad, Math.min(RINK.right - pad, x)));
}

export function clampRinkY(y: number, pad = 38): number {
  return Math.round(Math.max(RINK.top + pad, Math.min(RINK.bottom - pad, y)));
}

export function snapEditorCoord(v: number, grid = 10): number {
  return Math.round(v / grid) * grid;
}

export function cloneLevelDef(lvl: LevelDef): LevelDef {
  return {
    id: lvl.id,
    name: lvl.name,
    subtitle: lvl.subtitle,
    par: lvl.par,
    maxShots: lvl.maxShots,
    puckStart: { x: lvl.puckStart.x, y: lvl.puckStart.y },
    goal: { ...lvl.goal },
    leftGoal: lvl.leftGoal ? { ...lvl.leftGoal } : undefined,
    walls: lvl.walls.map((w) => ({ ...w })),
    bumpers: lvl.bumpers.map((b) => ({ ...b })),
    movers: lvl.movers.map((m) => ({ ...m })),
    boosts: lvl.boosts.map((b) => ({ ...b })),
    slickPatches: (lvl.slickPatches ?? []).map((s) => ({ ...s })),
    teleporters: (lvl.teleporters ?? []).map((t) => ({
      ...t,
      a: { ...t.a },
      b: { ...t.b },
    })),
    hint: lvl.hint,
    minBounces: lvl.minBounces ?? 0,
    globalFrictionScale: lvl.globalFrictionScale,
  };
}

export function createBlankCustomLevel(name = 'My Trickshot'): LevelDef {
  return {
    id: 9801,
    name,
    subtitle: 'Community Trickshot',
    par: 1,
    maxShots: 6,
    puckStart: { x: 170, y: 270 },
    goal: {
      x: 832,
      y: 270,
      openingHeight: 112,
      depth: 40,
      postRadius: 7,
      side: 'right',
    },
    walls: [],
    bumpers: [{ x: 480, y: 270, radius: 24, restitution: 1.22 }],
    movers: [],
    boosts: [],
    slickPatches: [],
    teleporters: [],
    minBounces: 0,
    hint: 'Custom Community Trickshot — flick into the net!',
  };
}

export const COMMUNITY_SAMPLE_LEVELS: CustomLevelEntry[] = [
  {
    id: 'sample_portal_bank',
    name: 'Portal Bank Shot',
    createdAt: 1735000000000,
    level: {
      id: 9811,
      name: 'Portal Bank Shot',
      subtitle: 'Community Sample · 1+ Bank',
      par: 1,
      maxShots: 6,
      puckStart: { x: 170, y: 370 },
      goal: { x: 832, y: 270, openingHeight: 112, depth: 40, postRadius: 7, side: 'right' },
      walls: [
        { x: 470, y: 270, width: 320, height: 32, angleDeg: 90, style: 'defender', restitution: 0.92 },
        { x: 640, y: 120, width: 125, height: 24, angleDeg: 28, style: 'steel', restitution: 0.96 },
      ],
      bumpers: [{ x: 330, y: 200, radius: 24, restitution: 1.22 }],
      movers: [
        { x: 755, y: 270, width: 28, height: 68, axis: 'y', range: 78, speed: 2.0, phase: 0, kind: 'goalie' },
      ],
      boosts: [],
      slickPatches: [{ x: 560, y: 390, width: 180, height: 58, speedBoost: 270, frictionScale: 0.14 }],
      teleporters: [
        {
          id: 'sample_tp_1',
          colorHex: 0x22d3ee,
          accentHex: '#22d3ee',
          a: { x: 320, y: 120, radius: 26 },
          b: { x: 580, y: 380, radius: 26, exitAngleDeg: -22, speedScale: 1.08 },
        },
      ],
      minBounces: 1,
      hint: 'Bank off the bumper into the Cyan Portal to launch across the slick patch!',
    },
  },
  {
    id: 'sample_pinball_alley',
    name: 'Pinball Slalom',
    createdAt: 1735000001000,
    level: {
      id: 9812,
      name: 'Pinball Slalom',
      subtitle: 'Community Sample · 2+ Banks',
      par: 2,
      maxShots: 7,
      puckStart: { x: 160, y: 270 },
      goal: { x: 832, y: 270, openingHeight: 114, depth: 40, postRadius: 7, side: 'right' },
      walls: [
        { x: 420, y: 140, width: 120, height: 24, angleDeg: -24, style: 'steel', restitution: 0.96 },
        { x: 420, y: 400, width: 120, height: 24, angleDeg: 24, style: 'steel', restitution: 0.96 },
      ],
      bumpers: [
        { x: 340, y: 270, radius: 26, restitution: 1.24 },
        { x: 550, y: 170, radius: 25, restitution: 1.24 },
        { x: 550, y: 370, radius: 25, restitution: 1.24 },
      ],
      movers: [
        { x: 660, y: 270, width: 26, height: 78, axis: 'y', range: 96, speed: 2.15, phase: 0.4, kind: 'blocker' },
      ],
      boosts: [],
      slickPatches: [],
      teleporters: [],
      minBounces: 2,
      hint: 'Chain 2+ bumper and steel wall banks past the patrolling center blocker!',
    },
  },
];

export function nextPortalPalette(existingCount: number): { colorHex: number; accentHex: string; label: string } {
  return PORTAL_PALETTE[existingCount % PORTAL_PALETTE.length];
}

export function addEditorObject(
  level: LevelDef,
  tool: EditorTool,
  rx: number,
  ry: number,
): EditorSelection | null {
  const x = clampRinkX(snapEditorCoord(rx));
  const y = clampRinkY(snapEditorCoord(ry));

  if (tool === 'puck') {
    level.puckStart.x = clampRinkX(x, 60);
    level.puckStart.y = clampRinkY(y, 50);
    return { kind: 'puck', index: 0 };
  }
  if (tool === 'goal') {
    level.goal.x = Math.round(Math.max(540, Math.min(836, x)));
    level.goal.y = clampRinkY(y, 92);
    return { kind: 'goal', index: 0 };
  }
  if (tool === 'bumper') {
    if (level.bumpers.length >= 16) return null;
    level.bumpers.push({ x, y, radius: 24, restitution: 1.22 });
    return { kind: 'bumper', index: level.bumpers.length - 1 };
  }
  if (tool === 'wall_steel' || tool === 'wall_defender') {
    if (level.walls.length >= 16) return null;
    const isSteel = tool === 'wall_steel';
    level.walls.push({
      x,
      y,
      width: isSteel ? 120 : 140,
      height: isSteel ? 24 : 30,
      angleDeg: isSteel ? 25 : 90,
      style: isSteel ? 'steel' : 'defender',
      restitution: isSteel ? 0.96 : 0.92,
    });
    return { kind: 'wall', index: level.walls.length - 1 };
  }
  if (tool === 'teleporter') {
    if (!level.teleporters) level.teleporters = [];
    if (level.teleporters.length >= 4) return null;
    const pal = nextPortalPalette(level.teleporters.length);
    const exitX = clampRinkX(x + (x > 520 ? -170 : 170), 65);
    const exitY = clampRinkY(y > 270 ? y - 110 : y + 110, 60);
    level.teleporters.push({
      id: `custom_tp_${Date.now().toString(36)}_${level.teleporters.length}`,
      colorHex: pal.colorHex,
      accentHex: pal.accentHex,
      a: { x: clampRinkX(x, 65), y: clampRinkY(y, 60), radius: 25 },
      b: { x: exitX, y: exitY, radius: 25, exitAngleDeg: 0, speedScale: 1.06 },
    });
    return { kind: 'teleporter_a', index: level.teleporters.length - 1 };
  }
  if (tool === 'mover') {
    if (level.movers.length >= 8) return null;
    level.movers.push({
      x: clampRinkX(x, 65),
      y: clampRinkY(y, 65),
      width: 28,
      height: 70,
      axis: 'y',
      range: 80,
      speed: 2.0,
      phase: 0,
      kind: 'blocker',
    });
    return { kind: 'mover', index: level.movers.length - 1 };
  }
  if (tool === 'slick') {
    if (!level.slickPatches) level.slickPatches = [];
    if (level.slickPatches.length >= 8) return null;
    level.slickPatches.push({
      x: clampRinkX(x, 90),
      y: clampRinkY(y, 65),
      width: 170,
      height: 60,
      speedBoost: 270,
      frictionScale: 0.14,
    });
    return { kind: 'slick', index: level.slickPatches.length - 1 };
  }
  return null;
}

export function hitTestEditorObject(level: LevelDef, rx: number, ry: number): EditorSelection | null {
  // 1. Puck start
  if (Math.hypot(rx - level.puckStart.x, ry - level.puckStart.y) <= 32) {
    return { kind: 'puck', index: 0 };
  }

  // 2. Teleporters (A and B)
  if (level.teleporters) {
    for (let i = level.teleporters.length - 1; i >= 0; i--) {
      const tp = level.teleporters[i];
      if (Math.hypot(rx - tp.a.x, ry - tp.a.y) <= tp.a.radius + 14) {
        return { kind: 'teleporter_a', index: i };
      }
      if (Math.hypot(rx - tp.b.x, ry - tp.b.y) <= tp.b.radius + 14) {
        return { kind: 'teleporter_b', index: i };
      }
    }
  }

  // 3. Bumpers
  for (let i = level.bumpers.length - 1; i >= 0; i--) {
    const b = level.bumpers[i];
    if (Math.hypot(rx - b.x, ry - b.y) <= b.radius + 14) {
      return { kind: 'bumper', index: i };
    }
  }

  // 4. Movers (hit test at their anchor center)
  for (let i = level.movers.length - 1; i >= 0; i--) {
    const m = level.movers[i];
    const hw = Math.max(24, m.width * 0.5 + 12);
    const hh = Math.max(24, m.height * 0.5 + 12);
    if (Math.abs(rx - m.x) <= hw && Math.abs(ry - m.y) <= hh) {
      return { kind: 'mover', index: i };
    }
  }

  // 5. Walls (oriented box hit test)
  for (let i = level.walls.length - 1; i >= 0; i--) {
    const w = level.walls[i];
    const rad = (-w.angleDeg * Math.PI) / 180;
    const dx = rx - w.x;
    const dy = ry - w.y;
    const lx = dx * Math.cos(rad) - dy * Math.sin(rad);
    const ly = dx * Math.sin(rad) + dy * Math.cos(rad);
    if (Math.abs(lx) <= w.width * 0.5 + 12 && Math.abs(ly) <= w.height * 0.5 + 14) {
      return { kind: 'wall', index: i };
    }
  }

  // 6. Goal
  if (
    Math.abs(rx - (level.goal.x + level.goal.depth * 0.4)) <= level.goal.depth + 28 &&
    Math.abs(ry - level.goal.y) <= level.goal.openingHeight * 0.5 + 18
  ) {
    return { kind: 'goal', index: 0 };
  }

  // 7. Slick ice patches (lowest priority since they're flat on ice)
  if (level.slickPatches) {
    for (let i = level.slickPatches.length - 1; i >= 0; i--) {
      const s = level.slickPatches[i];
      if (Math.abs(rx - s.x) <= s.width * 0.5 + 8 && Math.abs(ry - s.y) <= s.height * 0.5 + 8) {
        return { kind: 'slick', index: i };
      }
    }
  }

  return null;
}

export function moveEditorSelection(
  level: LevelDef,
  sel: EditorSelection,
  rx: number,
  ry: number,
): void {
  const sx = snapEditorCoord(rx, 5);
  const sy = snapEditorCoord(ry, 5);

  switch (sel.kind) {
    case 'puck':
      level.puckStart.x = clampRinkX(sx, 55);
      level.puckStart.y = clampRinkY(sy, 48);
      break;
    case 'goal':
      level.goal.x = Math.round(Math.max(540, Math.min(836, sx)));
      level.goal.y = clampRinkY(sy, Math.round(level.goal.openingHeight * 0.5 + 26));
      break;
    case 'bumper': {
      const b = level.bumpers[sel.index];
      if (b) {
        b.x = clampRinkX(sx, b.radius + 16);
        b.y = clampRinkY(sy, b.radius + 16);
      }
      break;
    }
    case 'wall': {
      const w = level.walls[sel.index];
      if (w) {
        w.x = clampRinkX(sx, 36);
        w.y = clampRinkY(sy, 36);
      }
      break;
    }
    case 'teleporter_a': {
      const tp = level.teleporters?.[sel.index];
      if (tp) {
        tp.a.x = clampRinkX(sx, tp.a.radius + 20);
        tp.a.y = clampRinkY(sy, tp.a.radius + 20);
      }
      break;
    }
    case 'teleporter_b': {
      const tp = level.teleporters?.[sel.index];
      if (tp) {
        tp.b.x = clampRinkX(sx, tp.b.radius + 20);
        tp.b.y = clampRinkY(sy, tp.b.radius + 20);
      }
      break;
    }
    case 'mover': {
      const m = level.movers[sel.index];
      if (m) {
        m.x = clampRinkX(sx, 55);
        m.y = clampRinkY(sy, 55);
      }
      break;
    }
    case 'slick': {
      const s = level.slickPatches?.[sel.index];
      if (s) {
        s.x = clampRinkX(sx, Math.round(s.width * 0.5 + 10));
        s.y = clampRinkY(sy, Math.round(s.height * 0.5 + 10));
      }
      break;
    }
  }
}

export function deleteEditorSelection(level: LevelDef, sel: EditorSelection): boolean {
  switch (sel.kind) {
    case 'bumper':
      if (sel.index >= 0 && sel.index < level.bumpers.length) {
        level.bumpers.splice(sel.index, 1);
        return true;
      }
      return false;
    case 'wall':
      if (sel.index >= 0 && sel.index < level.walls.length) {
        level.walls.splice(sel.index, 1);
        return true;
      }
      return false;
    case 'teleporter_a':
    case 'teleporter_b':
      if (level.teleporters && sel.index >= 0 && sel.index < level.teleporters.length) {
        level.teleporters.splice(sel.index, 1);
        return true;
      }
      return false;
    case 'mover':
      if (sel.index >= 0 && sel.index < level.movers.length) {
        level.movers.splice(sel.index, 1);
        return true;
      }
      return false;
    case 'slick':
      if (level.slickPatches && sel.index >= 0 && sel.index < level.slickPatches.length) {
        level.slickPatches.splice(sel.index, 1);
        return true;
      }
      return false;
    default:
      // Puck & Goal cannot be deleted, only moved
      return false;
  }
}

export function getSelectionWorldPos(
  level: LevelDef,
  sel: EditorSelection | null,
): { x: number; y: number; radius: number } | null {
  if (!sel) return null;
  switch (sel.kind) {
    case 'puck':
      return { x: level.puckStart.x, y: level.puckStart.y, radius: 30 };
    case 'goal':
      return { x: level.goal.x + 14, y: level.goal.y, radius: level.goal.openingHeight * 0.52 };
    case 'bumper': {
      const b = level.bumpers[sel.index];
      return b ? { x: b.x, y: b.y, radius: b.radius + 10 } : null;
    }
    case 'wall': {
      const w = level.walls[sel.index];
      return w ? { x: w.x, y: w.y, radius: Math.max(w.width, w.height) * 0.5 + 8 } : null;
    }
    case 'teleporter_a': {
      const tp = level.teleporters?.[sel.index];
      return tp ? { x: tp.a.x, y: tp.a.y, radius: tp.a.radius + 12 } : null;
    }
    case 'teleporter_b': {
      const tp = level.teleporters?.[sel.index];
      return tp ? { x: tp.b.x, y: tp.b.y, radius: tp.b.radius + 12 } : null;
    }
    case 'mover': {
      const m = level.movers[sel.index];
      return m ? { x: m.x, y: m.y, radius: Math.max(m.width, m.height) * 0.55 + 10 } : null;
    }
    case 'slick': {
      const s = level.slickPatches?.[sel.index];
      return s ? { x: s.x, y: s.y, radius: Math.max(s.width, s.height) * 0.45 } : null;
    }
  }
}

// --- Share Code Encoding / Decoding (FPF1-<base64url> or raw JSON) ---

interface CompactSharePayload {
  v: 1;
  n: string;
  p: number; // par
  ms: number; // maxShots
  mb?: number; // minBounces
  ps: [number, number]; // puckStart
  g: [number, number, number]; // goal x, y, openingHeight
  w?: Array<[number, number, number, number, number, number]>; // x,y,w,h,ang,style(0=def,1=steel)
  b?: Array<[number, number, number]>; // x,y,r
  m?: Array<[number, number, number, number, number, number, number, number]>; // x,y,w,h,axis(0=x,1=y),range,speed,kind(0=blocker,1=goalie)
  s?: Array<[number, number, number, number]>; // slick x,y,w,h
  t?: Array<[number, number, number, number, number, number]>; // tp ax,ay,bx,by,exitAng,paletteIdx
}

function toBase64Url(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(b64: string): string {
  const norm = b64.replace(/-/g, '+').replace(/_/g, '/');
  const padded = norm + '='.repeat((4 - (norm.length % 4)) % 4);
  const bin = atob(padded);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

export function encodeLevelShareCode(level: LevelDef): string {
  const payload: CompactSharePayload = {
    v: 1,
    n: (level.name || 'Custom Trickshot').slice(0, 32),
    p: Math.max(1, Math.min(6, Math.round(level.par || 1))),
    ms: Math.max(2, Math.min(12, Math.round(level.maxShots || 6))),
    mb: level.minBounces ? Math.max(0, Math.min(5, Math.round(level.minBounces))) : 0,
    ps: [Math.round(level.puckStart.x), Math.round(level.puckStart.y)],
    g: [Math.round(level.goal.x), Math.round(level.goal.y), Math.round(level.goal.openingHeight)],
  };

  if (level.walls.length > 0) {
    payload.w = level.walls.slice(0, 16).map((w) => [
      Math.round(w.x),
      Math.round(w.y),
      Math.round(w.width),
      Math.round(w.height),
      Math.round(w.angleDeg),
      w.style === 'steel' ? 1 : 0,
    ]);
  }
  if (level.bumpers.length > 0) {
    payload.b = level.bumpers.slice(0, 16).map((b) => [
      Math.round(b.x),
      Math.round(b.y),
      Math.round(b.radius),
    ]);
  }
  if (level.movers.length > 0) {
    payload.m = level.movers.slice(0, 8).map((m) => [
      Math.round(m.x),
      Math.round(m.y),
      Math.round(m.width),
      Math.round(m.height),
      m.axis === 'y' ? 1 : 0,
      Math.round(m.range),
      Math.round(m.speed * 10) / 10,
      m.kind === 'goalie' ? 1 : 0,
    ]);
  }
  if (level.slickPatches && level.slickPatches.length > 0) {
    payload.s = level.slickPatches.slice(0, 8).map((s) => [
      Math.round(s.x),
      Math.round(s.y),
      Math.round(s.width),
      Math.round(s.height),
    ]);
  }
  if (level.teleporters && level.teleporters.length > 0) {
    payload.t = level.teleporters.slice(0, 4).map((tp, idx) => [
      Math.round(tp.a.x),
      Math.round(tp.a.y),
      Math.round(tp.b.x),
      Math.round(tp.b.y),
      Math.round(tp.b.exitAngleDeg ?? 0),
      idx % PORTAL_PALETTE.length,
    ]);
  }

  return `FPF1-${toBase64Url(JSON.stringify(payload))}`;
}

export function sanitizeCustomLevelDef(raw: unknown): LevelDef | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const name =
    typeof obj.name === 'string' && obj.name.trim()
      ? obj.name.trim().slice(0, 32)
      : 'Community Trickshot';
  const par = Number.isFinite(Number(obj.par))
    ? Math.max(1, Math.min(6, Math.round(Number(obj.par))))
    : 1;
  const maxShots = Number.isFinite(Number(obj.maxShots))
    ? Math.max(par, Math.min(12, Math.round(Number(obj.maxShots))))
    : 6;
  const minBounces = Number.isFinite(Number(obj.minBounces))
    ? Math.max(0, Math.min(5, Math.round(Number(obj.minBounces))))
    : 0;

  const psRaw = (obj.puckStart as Record<string, unknown>) || {};
  const puckStart = {
    x: clampRinkX(Number.isFinite(Number(psRaw.x)) ? Number(psRaw.x) : 170, 55),
    y: clampRinkY(Number.isFinite(Number(psRaw.y)) ? Number(psRaw.y) : 270, 48),
  };

  const gRaw = (obj.goal as Record<string, unknown>) || {};
  const openingHeight = Number.isFinite(Number(gRaw.openingHeight))
    ? Math.max(82, Math.min(150, Math.round(Number(gRaw.openingHeight))))
    : 112;
  const goal = {
    x: Math.round(Math.max(540, Math.min(836, Number.isFinite(Number(gRaw.x)) ? Number(gRaw.x) : 832))),
    y: clampRinkY(Number.isFinite(Number(gRaw.y)) ? Number(gRaw.y) : 270, Math.round(openingHeight * 0.5 + 24)),
    openingHeight,
    depth: 40,
    postRadius: 7,
    side: 'right' as const,
  };

  const walls: WallObstacle[] = [];
  if (Array.isArray(obj.walls)) {
    for (const wRaw of obj.walls.slice(0, 16)) {
      if (!wRaw || typeof wRaw !== 'object') continue;
      const w = wRaw as Record<string, unknown>;
      const style = w.style === 'steel' ? 'steel' : 'defender';
      walls.push({
        x: clampRinkX(Number(w.x) || 480, 34),
        y: clampRinkY(Number(w.y) || 270, 34),
        width: Math.max(40, Math.min(360, Math.round(Number(w.width) || 120))),
        height: Math.max(18, Math.min(120, Math.round(Number(w.height) || 26))),
        angleDeg: Math.round(Number(w.angleDeg) || 0) % 360,
        style,
        restitution: style === 'steel' ? 0.96 : 0.92,
      });
    }
  }

  const bumpers: BumperObstacle[] = [];
  if (Array.isArray(obj.bumpers)) {
    for (const bRaw of obj.bumpers.slice(0, 16)) {
      if (!bRaw || typeof bRaw !== 'object') continue;
      const b = bRaw as Record<string, unknown>;
      const radius = Math.max(16, Math.min(40, Math.round(Number(b.radius) || 24)));
      bumpers.push({
        x: clampRinkX(Number(b.x) || 480, radius + 16),
        y: clampRinkY(Number(b.y) || 270, radius + 16),
        radius,
        restitution: 1.22,
      });
    }
  }

  const movers: MovingObstacle[] = [];
  if (Array.isArray(obj.movers)) {
    for (const mRaw of obj.movers.slice(0, 8)) {
      if (!mRaw || typeof mRaw !== 'object') continue;
      const m = mRaw as Record<string, unknown>;
      movers.push({
        x: clampRinkX(Number(m.x) || 560, 55),
        y: clampRinkY(Number(m.y) || 270, 55),
        width: Math.max(20, Math.min(130, Math.round(Number(m.width) || 28))),
        height: Math.max(20, Math.min(130, Math.round(Number(m.height) || 70))),
        axis: m.axis === 'x' ? 'x' : 'y',
        range: Math.max(20, Math.min(160, Math.round(Number(m.range) || 80))),
        speed: Math.max(0.5, Math.min(4.5, Number(m.speed) || 2.0)),
        phase: Number.isFinite(Number(m.phase)) ? Number(m.phase) : 0,
        kind: m.kind === 'goalie' ? 'goalie' : 'blocker',
      });
    }
  }

  const slickPatches: SlickPatch[] = [];
  if (Array.isArray(obj.slickPatches)) {
    for (const sRaw of obj.slickPatches.slice(0, 8)) {
      if (!sRaw || typeof sRaw !== 'object') continue;
      const s = sRaw as Record<string, unknown>;
      const width = Math.max(70, Math.min(340, Math.round(Number(s.width) || 170)));
      const height = Math.max(36, Math.min(180, Math.round(Number(s.height) || 60)));
      slickPatches.push({
        x: clampRinkX(Number(s.x) || 480, Math.round(width * 0.5 + 8)),
        y: clampRinkY(Number(s.y) || 270, Math.round(height * 0.5 + 8)),
        width,
        height,
        speedBoost: 270,
        frictionScale: 0.14,
      });
    }
  }

  const teleporters: TeleporterPair[] = [];
  if (Array.isArray(obj.teleporters)) {
    for (let i = 0; i < Math.min(4, obj.teleporters.length); i++) {
      const tRaw = obj.teleporters[i] as Record<string, unknown>;
      if (!tRaw || typeof tRaw !== 'object') continue;
      const aRaw = (tRaw.a as Record<string, unknown>) || {};
      const bRaw = (tRaw.b as Record<string, unknown>) || {};
      const pal = nextPortalPalette(i);
      teleporters.push({
        id: typeof tRaw.id === 'string' && tRaw.id ? tRaw.id : `tp_${i}`,
        colorHex: typeof tRaw.colorHex === 'number' ? tRaw.colorHex : pal.colorHex,
        accentHex: typeof tRaw.accentHex === 'string' ? tRaw.accentHex : pal.accentHex,
        a: {
          x: clampRinkX(Number(aRaw.x) || 340, 45),
          y: clampRinkY(Number(aRaw.y) || 150, 45),
          radius: 25,
        },
        b: {
          x: clampRinkX(Number(bRaw.x) || 600, 45),
          y: clampRinkY(Number(bRaw.y) || 360, 45),
          radius: 25,
          exitAngleDeg: Number.isFinite(Number(bRaw.exitAngleDeg))
            ? Math.round(Number(bRaw.exitAngleDeg)) % 360
            : 0,
          speedScale: 1.06,
        },
      });
    }
  }

  const hint =
    minBounces > 0
      ? `CUSTOM TRICKSHOT (${minBounces}+ BANKS): ${name} — Par ${par}`
      : `CUSTOM TRICKSHOT: ${name} — Par ${par}`;

  return {
    id: 9801,
    name,
    subtitle: minBounces > 0 ? `Community · ${minBounces}+ Banks` : 'Community Trickshot',
    par,
    maxShots,
    puckStart,
    goal,
    walls,
    bumpers,
    movers,
    boosts: [],
    slickPatches,
    teleporters,
    minBounces,
    hint,
  };
}

export function decodeLevelShareCode(rawInput: string): LevelDef | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;

  try {
    if (trimmed.startsWith('FPF1-')) {
      const jsonStr = fromBase64Url(trimmed.slice(5));
      const p = JSON.parse(jsonStr) as CompactSharePayload;
      if (!p || p.v !== 1 || !Array.isArray(p.ps) || !Array.isArray(p.g)) return null;

      const level: LevelDef = {
        id: 9801,
        name: typeof p.n === 'string' ? p.n : 'Shared Trickshot',
        subtitle: 'Community Trickshot',
        par: Number(p.p) || 1,
        maxShots: Number(p.ms) || 6,
        minBounces: Number(p.mb) || 0,
        puckStart: { x: Number(p.ps[0]) || 170, y: Number(p.ps[1]) || 270 },
        goal: {
          x: Number(p.g[0]) || 832,
          y: Number(p.g[1]) || 270,
          openingHeight: Number(p.g[2]) || 112,
          depth: 40,
          postRadius: 7,
          side: 'right',
        },
        walls: (p.w ?? []).map((arr) => ({
          x: arr[0],
          y: arr[1],
          width: arr[2],
          height: arr[3],
          angleDeg: arr[4],
          style: arr[5] === 1 ? 'steel' : 'defender',
          restitution: arr[5] === 1 ? 0.96 : 0.92,
        })),
        bumpers: (p.b ?? []).map((arr) => ({
          x: arr[0],
          y: arr[1],
          radius: arr[2],
          restitution: 1.22,
        })),
        movers: (p.m ?? []).map((arr) => ({
          x: arr[0],
          y: arr[1],
          width: arr[2],
          height: arr[3],
          axis: arr[4] === 1 ? 'y' : 'x',
          range: arr[5],
          speed: arr[6],
          phase: 0,
          kind: arr[7] === 1 ? 'goalie' : 'blocker',
        })),
        boosts: [],
        slickPatches: (p.s ?? []).map((arr) => ({
          x: arr[0],
          y: arr[1],
          width: arr[2],
          height: arr[3],
          speedBoost: 270,
          frictionScale: 0.14,
        })),
        teleporters: (p.t ?? []).map((arr, idx) => {
          const pal = nextPortalPalette(arr[5] ?? idx);
          return {
            id: `shared_tp_${idx}`,
            colorHex: pal.colorHex,
            accentHex: pal.accentHex,
            a: { x: arr[0], y: arr[1], radius: 25 },
            b: { x: arr[2], y: arr[3], radius: 25, exitAngleDeg: arr[4], speedScale: 1.06 },
          };
        }),
        hint: 'Shared Community Trickshot',
      };
      return sanitizeCustomLevelDef(level);
    }

    // Fallback: allow pasting raw JSON LevelDef directly
    const parsed = JSON.parse(trimmed);
    return sanitizeCustomLevelDef(parsed);
  } catch {
    return null;
  }
}
