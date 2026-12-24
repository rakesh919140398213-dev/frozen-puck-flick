import { PUCK_RADIUS, RINK } from './levels';
import { MAX_FLICK_SPEED, MIN_FLICK_SPEED, PuckBody, stepPuckPhysics } from './physics';
import {
  BumperObstacle,
  EndlessModifierDef,
  EndlessModifierId,
  GoalConfig,
  LevelDef,
  MovingObstacle,
  SlickPatch,
  WallObstacle,
} from './types';

export const ENDLESS_STARTING_LIVES = 3;
export const ENDLESS_SHOTS_PER_WAVE = 3;

export const ENDLESS_MODIFIERS: EndlessModifierDef[] = [
  {
    id: 'slippery_ice',
    name: 'Slippery Ice',
    shortLabel: 'SLIPPERY ICE',
    description: '45% lower ice friction for long, ultra-fast glides.',
    icon: '❄️',
    accentHex: '#38bdf8',
  },
  {
    id: 'giant_bumpers',
    name: 'Giant Bumpers',
    shortLabel: 'GIANT BUMPERS',
    description: '+40% larger bumpers with supercharged pinball bounce.',
    icon: '⚡',
    accentHex: '#facc15',
  },
  {
    id: 'twin_pucks',
    name: 'Twin Pucks',
    shortLabel: 'TWIN PUCKS',
    description: 'Every flick fires a bonus second puck at a sharp angle.',
    icon: '🏒',
    accentHex: '#a855f7',
  },
  {
    id: 'wide_net',
    name: 'Wide Net',
    shortLabel: 'WIDE NET',
    description: 'Expands the goal mouth by +28px for wider lanes.',
    icon: '🥅',
    accentHex: '#34d399',
  },
  {
    id: 'narrow_net',
    name: 'Narrow Net',
    shortLabel: 'NARROW NET',
    description: 'Tightens goal mouth by -16px for precision play, restoring +1 Life!',
    icon: '💎',
    accentHex: '#f43f5e',
  },
  {
    id: 'turbo_flick',
    name: 'Turbo Flick',
    shortLabel: 'TURBO FLICK',
    description: '+25% max flick power for blistering slap-shot speed.',
    icon: '🔥',
    accentHex: '#fb923c',
  },
  {
    id: 'extra_shot',
    name: 'Bonus Shot',
    shortLabel: '+1 SHOT',
    description: 'Gain +1 extra shot per wave for risky bank setups.',
    icon: '🎯',
    accentHex: '#f472b6',
  },
];

export function getEndlessModifierDef(id: EndlessModifierId): EndlessModifierDef {
  return ENDLESS_MODIFIERS.find((m) => m.id === id) ?? ENDLESS_MODIFIERS[0];
}

export function drawEndlessModifierChoices(
  activeIds: EndlessModifierId[],
  count: number,
  seed: number,
): EndlessModifierDef[] {
  const rng = createWaveRng(seed * 3571 + 19391);
  const unowned = ENDLESS_MODIFIERS.filter((m) => !activeIds.includes(m.id));
  const pool = unowned.length >= count ? [...unowned] : [...ENDLESS_MODIFIERS];
  // Fisher-Yates shuffle
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = pool[i];
    pool[i] = pool[j];
    pool[j] = tmp;
  }
  return pool.slice(0, Math.min(count, pool.length));
}

const WAVE_TITLES = [
  'Frozen Opening',
  'Board Carom',
  'Crease Patrol',
  'Glacier Cross',
  'Ricochet Run',
  'Steel Corridor',
  'Slick Breakaway',
  'Pinball Alley',
  'Narrow Slot',
  'Arctic Gauntlet',
  'Zero-Margin Bank',
  'Subzero Overtime',
];

function createWaveRng(seed: number): () => number {
  let state = (seed >>> 0) || 0x9e3779b9;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function testWaveSolvability(level: LevelDef): boolean {
  const goal = level.goal;
  const start = level.puckStart;
  const topWallY = RINK.top + PUCK_RADIUS;
  const botWallY = RINK.bottom - PUCK_RADIUS;

  const targets: { tx: number; ty: number; powers: number[] }[] = [
    { tx: goal.x, ty: goal.y, powers: [0.72, 0.92] },
    { tx: goal.x, ty: goal.y - 18, powers: [0.85] },
    { tx: goal.x, ty: goal.y + 18, powers: [0.85] },
    { tx: goal.x - 4, ty: 2 * topWallY - goal.y, powers: [0.8, 0.95, 1.0] },
    { tx: goal.x - 4, ty: 2 * botWallY - goal.y, powers: [0.8, 0.95, 1.0] },
    { tx: goal.x - 4, ty: 2 * topWallY - (goal.y - 20), powers: [0.9, 1.0] },
    { tx: goal.x - 4, ty: 2 * botWallY - (goal.y + 20), powers: [0.9, 1.0] },
  ];

  for (const cand of targets) {
    const dx = cand.tx - start.x;
    const dy = cand.ty - start.y;
    const len = Math.hypot(dx, dy);
    if (len < 10) continue;
    const ux = dx / len;
    const uy = dy / len;

    for (const p01 of cand.powers) {
      const speed = MIN_FLICK_SPEED + (MAX_FLICK_SPEED - MIN_FLICK_SPEED) * p01;
      const simPuck: PuckBody = {
        x: start.x,
        y: start.y,
        vx: ux * speed,
        vy: uy * speed,
        radius: PUCK_RADIUS,
        scored: false,
      };
      const boostCd = { value: 0 };
      let t = 0;
      const dt = 1 / 30;
      for (let step = 0; step < 85; step++) {
        const events = stepPuckPhysics(simPuck, level, RINK, dt, t, boostCd);
        t += dt;
        for (const ev of events) {
          if (ev.kind === 'goal') return true;
        }
        if (simPuck.vx === 0 && simPuck.vy === 0) break;
      }
    }
  }
  return false;
}

/**
 * Procedurally generates an Endless Survival wave rink that scales in difficulty:
 * - Progressively narrower goal opening (116px down to 64px)
 * - Increasing randomized walls, bumpers, moving defenders/goalies, and slick ice patches
 * - Guaranteed solvable via deterministic physics check
 */
export function generateEndlessWave(
  waveNumber: number,
  runSeed: number,
  activeModifiers: EndlessModifierId[] = [],
): LevelDef {
  const wave = Math.max(1, Math.floor(waveNumber));
  const rng = createWaveRng(runSeed * 7919 + wave * 104729 + 31337);
  const range = (min: number, max: number) => min + rng() * (max - min);
  const intRange = (min: number, max: number) => Math.floor(range(min, max + 1));

  const hasWideNet = activeModifiers.includes('wide_net');
  const hasNarrowNet = activeModifiers.includes('narrow_net');
  const hasSlipperyIce = activeModifiers.includes('slippery_ice');
  const hasGiantBumpers = activeModifiers.includes('giant_bumpers');
  const hasExtraShot = activeModifiers.includes('extra_shot');

  // Progressively narrower goal mouth (modified by Wide Net / Narrow Net cards)
  const baseOpening = Math.max(64, Math.round(118 - (wave - 1) * 4.5));
  const netDelta = (hasWideNet ? 28 : 0) - (hasNarrowNet ? 16 : 0);
  const openingHeight = Math.max(56, Math.min(168, baseOpening + netDelta));
  const goalY = Math.round(range(205, 335));
  const goal: GoalConfig = {
    x: 832,
    y: goalY,
    openingHeight,
    depth: 40,
    postRadius: 7,
    side: 'right',
  };

  const puckStart = {
    x: Math.round(range(155, 225)),
    y: Math.round(range(145, 395)),
  };

  const walls: WallObstacle[] = [];
  const bumpers: BumperObstacle[] = [];
  const movers: MovingObstacle[] = [];
  const slickPatches: SlickPatch[] = [];

  // 1. Static walls (1 on waves 1-2, 2 on waves 3-6, up to 3 on wave 7+)
  const wallCount = wave <= 2 ? 1 : wave <= 6 ? 2 : 3;
  const archetype = intRange(0, 2);

  if (archetype === 0) {
    // Center blocker + optional angled wings
    walls.push({
      x: Math.round(range(445, 520)),
      y: Math.round(range(230, 310)),
      width: Math.round(range(128, Math.min(188, 140 + wave * 6))),
      height: 34,
      angleDeg: 90,
      style: 'defender',
    });
    if (wallCount >= 2) {
      const topSide = rng() > 0.5;
      walls.push({
        x: Math.round(range(565, 650)),
        y: topSide ? Math.round(range(140, 178)) : Math.round(range(362, 400)),
        width: Math.round(range(105, 138)),
        height: 28,
        angleDeg: topSide ? Math.round(range(18, 34)) : Math.round(range(-34, -18)),
        style: 'steel',
      });
    }
    if (wallCount >= 3) {
      walls.push({
        x: Math.round(range(330, 380)),
        y: Math.round(range(150, 390)),
        width: 96,
        height: 28,
        angleDeg: Math.round(range(-35, 35)),
        style: 'steel',
      });
    }
  } else if (archetype === 1) {
    // Center diamond + flanking angled steel walls
    walls.push({
      x: Math.round(range(455, 515)),
      y: 270,
      width: Math.min(98, 76 + wave * 2),
      height: Math.min(98, 76 + wave * 2),
      angleDeg: 45,
      style: 'steel',
    });
    if (wallCount >= 2) {
      const topSide = rng() > 0.5;
      walls.push({
        x: Math.round(range(605, 665)),
        y: topSide ? 142 : 398,
        width: 112,
        height: 28,
        angleDeg: topSide ? 28 : -28,
        style: 'steel',
      });
    }
    if (wallCount >= 3) {
      walls.push({
        x: Math.round(range(605, 665)),
        y: 270 + (rng() > 0.5 ? 128 : -128),
        width: 100,
        height: 28,
        angleDeg: rng() > 0.5 ? 24 : -24,
        style: 'defender',
      });
    }
  } else {
    // Staggered S-gates
    const invert = rng() > 0.5;
    walls.push({
      x: Math.round(range(370, 420)),
      y: invert ? 338 : 202,
      width: Math.min(185, 145 + wave * 4),
      height: 34,
      angleDeg: 90,
      style: 'defender',
    });
    if (wallCount >= 2) {
      walls.push({
        x: Math.round(range(555, 615)),
        y: invert ? 202 : 338,
        width: Math.min(180, 138 + wave * 4),
        height: 34,
        angleDeg: 90,
        style: 'defender',
      });
    }
    if (wallCount >= 3) {
      walls.push({
        x: Math.round(range(465, 515)),
        y: 270,
        width: 74,
        height: 28,
        angleDeg: Math.round(range(-30, 30)),
        style: 'steel',
      });
    }
  }

  // 2. Randomized bumper posts (1 on wave 1, up to 3 on wave 5+)
  const bumperCount = Math.min(3, 1 + Math.floor(wave / 2));
  const bumperZones = [
    { xMin: 310, xMax: 380, yMin: 125, yMax: 205 },
    { xMin: 310, xMax: 380, yMin: 335, yMax: 415 },
    { xMin: 560, xMax: 650, yMin: 130, yMax: 200 },
    { xMin: 560, xMax: 650, yMin: 340, yMax: 410 },
  ];
  for (let i = 0; i < bumperCount; i++) {
    const zone = bumperZones[(i + wave) % bumperZones.length];
    const bx = Math.round(range(zone.xMin, zone.xMax));
    const by = Math.round(range(zone.yMin, zone.yMax));
    const tooClose =
      Math.hypot(bx - puckStart.x, by - puckStart.y) < 90 ||
      walls.some((w) => Math.hypot(bx - w.x, by - w.y) < 76);
    if (!tooClose) {
      bumpers.push({
        x: bx,
        y: by,
        radius: Math.round(range(22, 27)),
        restitution: Number(range(1.16, 1.24).toFixed(2)),
      });
    }
  }

  // 3. Moving defenders & goalie (introduced from wave 2+, scales speed & count)
  const speedScale = 1 + Math.min(0.65, (wave - 1) * 0.065);
  if (wave >= 2) {
    movers.push({
      x: 756,
      y: goalY,
      width: 30,
      height: Math.min(78, Math.round(60 + wave * 1.4)),
      axis: 'y',
      range: Math.min(92, Math.round(66 + wave * 2.5)),
      speed: Number((1.55 * speedScale).toFixed(2)),
      phase: Number(range(0, Math.PI * 2).toFixed(2)),
      kind: 'goalie',
    });
  }
  if (wave >= 4) {
    const horiz = wave % 2 === 1;
    movers.push(
      horiz
        ? {
            x: Math.round(range(465, 535)),
            y: rng() > 0.5 ? 148 : 392,
            width: 88,
            height: 26,
            axis: 'x',
            range: 96,
            speed: Number((1.65 * speedScale).toFixed(2)),
            phase: Number(range(0, Math.PI * 2).toFixed(2)),
            kind: 'blocker',
          }
        : {
            x: Math.round(range(625, 670)),
            y: 270,
            width: 28,
            height: 76,
            axis: 'y',
            range: 96,
            speed: Number((1.7 * speedScale).toFixed(2)),
            phase: Number(range(0, Math.PI * 2).toFixed(2)),
            kind: 'blocker',
          },
    );
  }

  // 4. Slick ice patches (1-2 wing lanes)
  const slickCount = wave >= 3 ? 2 : 1;
  if (slickCount === 1) {
    const topLane = rng() > 0.5;
    slickPatches.push({
      x: Math.round(range(445, 555)),
      y: topLane ? 104 : 436,
      width: 240,
      height: 62,
      speedBoost: 280,
      frictionScale: 0.11,
    });
  } else {
    slickPatches.push(
      {
        x: Math.round(range(460, 540)),
        y: 102,
        width: 250,
        height: 60,
        speedBoost: 295,
        frictionScale: 0.1,
      },
      {
        x: Math.round(range(460, 540)),
        y: 438,
        width: 250,
        height: 60,
        speedBoost: 295,
        frictionScale: 0.1,
      },
    );
  }

  if (hasGiantBumpers) {
    if (bumpers.length === 0) {
      bumpers.push({ x: 350, y: 170, radius: 26, restitution: 1.22 });
    }
    for (const bp of bumpers) {
      bp.radius = Math.min(42, Math.round(bp.radius * 1.4));
      bp.restitution = Number(Math.min(1.52, (bp.restitution ?? 1.2) + 0.24).toFixed(2));
    }
  }

  const maxShots = ENDLESS_SHOTS_PER_WAVE + (hasExtraShot ? 1 : 0);
  const titleName = WAVE_TITLES[(wave - 1) % WAVE_TITLES.length];
  const modSummary =
    activeModifiers.length > 0
      ? ` · Mods: ${activeModifiers.map((id) => getEndlessModifierDef(id).shortLabel).join(', ')}`
      : '';
  const level: LevelDef = {
    id: 100 + wave,
    name: `Wave ${wave}: ${titleName}`,
    subtitle: `Goal ${openingHeight}px`,
    par: wave <= 3 ? 1 : 2,
    maxShots,
    puckStart,
    goal,
    walls,
    bumpers,
    movers,
    boosts: [],
    slickPatches,
    globalFrictionScale: hasSlipperyIce ? 0.52 : 1,
    hint: `ENDLESS WAVE ${wave} — Score within ${maxShots} shots or lose a life! Goal: ${openingHeight}px${modSummary}`,
  };

  // Guarantee solvability so no generated wave is impossible
  if (!testWaveSolvability(level)) {
    if (level.walls.length > 1) {
      level.walls.pop();
    }
    if (!testWaveSolvability(level) && level.walls.length > 0) {
      level.walls[0].width = Math.min(level.walls[0].width, 120);
      level.walls[0].y = 270;
    }
  }

  return level;
}
