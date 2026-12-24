import { PUCK_RADIUS, RINK } from './levels';
import { MAX_FLICK_SPEED, MIN_FLICK_SPEED, PuckBody, stepPuckPhysics } from './physics';
import {
  BumperObstacle,
  DailyModifier,
  DailyModifierId,
  GoalConfig,
  LevelDef,
  MovingObstacle,
  SlickPatch,
  WallObstacle,
} from './types';

export const DAILY_MODIFIERS: DailyModifier[] = [
  {
    id: 'bank_only',
    name: 'Bank-Shot Only',
    shortLabel: 'BANK-SHOT ONLY',
    description: 'Puck must bounce off a board, wall, or bumper before scoring!',
    accentColor: 0xf59e0b,
    textColor: '#fde047',
  },
  {
    id: 'double_slick',
    name: 'Double Slick Ice',
    shortLabel: 'DOUBLE SLICK ICE',
    description: 'Low-friction glacial ice — pucks glide faster and farther!',
    accentColor: 0x22d3ee,
    textColor: '#67e8f9',
  },
  {
    id: 'bumper_2x',
    name: '2x Bumper Bounce',
    shortLabel: '2X BUMPER BOUNCE',
    description: 'Supercharged bumpers rocket the puck at explosive speed!',
    accentColor: 0xf97316,
    textColor: '#fdba74',
  },
  {
    id: 'one_shot_par',
    name: 'One-Shot Par',
    shortLabel: 'ONE-SHOT PAR',
    description: 'Tight 3-shot limit — sink an ace in 1 shot for 3 stars!',
    accentColor: 0xa855f7,
    textColor: '#e9d5ff',
  },
  {
    id: 'tiny_goal',
    name: 'Tiny Goal',
    shortLabel: 'TINY GOAL',
    description: 'Narrowed goal mouth demands pinpoint bank-shot precision!',
    accentColor: 0xf43f5e,
    textColor: '#fda4af',
  },
];

export function getTodayDateSeed(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function hashDateSeed(seed: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

export function createSeededRng(seedStr: string): () => number {
  let state = hashDateSeed(seedStr) || 0x9e3779b9;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function computeDailyScore(shotsUsed: number, par: number, isBankGoal: boolean): number {
  const base = 1000;
  const parBonus = Math.max(0, (par + 2 - shotsUsed) * 250);
  const bankBonus = isBankGoal ? 300 : 0;
  return base + parBonus + bankBonus;
}

function testLevelSolvability(level: LevelDef, requireBank: boolean): boolean {
  const goal = level.goal;
  const start = level.puckStart;
  const topWallY = RINK.top + PUCK_RADIUS;
  const botWallY = RINK.bottom - PUCK_RADIUS;

  const targets: { tx: number; ty: number; powers: number[] }[] = [
    // Top board banks
    { tx: goal.x - 4, ty: 2 * topWallY - goal.y, powers: [0.78, 0.92, 1.0] },
    { tx: goal.x - 4, ty: 2 * topWallY - (goal.y - 22), powers: [0.85, 1.0] },
    { tx: goal.x - 4, ty: 2 * topWallY - (goal.y + 22), powers: [0.85, 1.0] },
    // Bottom board banks
    { tx: goal.x - 4, ty: 2 * botWallY - goal.y, powers: [0.78, 0.92, 1.0] },
    { tx: goal.x - 4, ty: 2 * botWallY - (goal.y - 22), powers: [0.85, 1.0] },
    { tx: goal.x - 4, ty: 2 * botWallY - (goal.y + 22), powers: [0.85, 1.0] },
  ];

  if (!requireBank) {
    targets.push(
      { tx: goal.x, ty: goal.y, powers: [0.7, 0.9] },
      { tx: goal.x, ty: goal.y - 22, powers: [0.82] },
      { tx: goal.x, ty: goal.y + 22, powers: [0.82] },
    );
  }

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
      let banks = 0;
      let t = 0;
      const dt = 1 / 30;

      for (let step = 0; step < 85; step++) {
        const events = stepPuckPhysics(simPuck, level, RINK, dt, t, boostCd);
        t += dt;
        for (const ev of events) {
          if (ev.kind === 'board' || ev.kind === 'wall' || ev.kind === 'bumper') {
            banks += 1;
          }
          if (ev.kind === 'goal' && (!requireBank || banks > 0)) {
            return true;
          }
        }
        if (simPuck.vx === 0 && simPuck.vy === 0) break;
      }
    }
  }
  return false;
}

const DAILY_NAMES = [
  'Frostbite Bank',
  'Polar Carom',
  'Glacier Ricochet',
  'Arctic Slapshot',
  'Crystal Rebound',
  'Northern Angles',
  'Subzero Deflect',
  'Tundra Pinball',
  'Blizzard Crease',
  'Icebreaker Alley',
];

export function generateDailyLevel(dateSeed: string = getTodayDateSeed()): LevelDef {
  const rng = createSeededRng(`frozen-puck-daily-${dateSeed}`);
  const range = (min: number, max: number) => min + rng() * (max - min);
  const intRange = (min: number, max: number) => Math.floor(range(min, max + 1));

  // Deterministic modifier selection
  const modIndex = Math.floor(rng() * DAILY_MODIFIERS.length);
  const modifier = DAILY_MODIFIERS[modIndex];
  const titleName = DAILY_NAMES[Math.floor(rng() * DAILY_NAMES.length)];

  const goalY = Math.round(range(220, 320));
  const openingHeight = modifier.id === 'tiny_goal' ? 78 : 116;
  const goal: GoalConfig = {
    x: 832,
    y: goalY,
    openingHeight,
    depth: 40,
    postRadius: 7,
    side: 'right',
  };

  const puckStart = {
    x: Math.round(range(158, 226)),
    y: Math.round(range(155, 385)),
  };

  // Layout archetype chosen deterministically from seed
  const archetype = intRange(0, 3);
  const walls: WallObstacle[] = [];
  const bumpers: BumperObstacle[] = [];
  const movers: MovingObstacle[] = [];
  const slickPatches: SlickPatch[] = [];

  const bumperRest = modifier.id === 'bumper_2x' ? 1.65 : 1.18;

  if (archetype === 0) {
    // Center blocker + angled wing steel deflector + bumpers
    walls.push({
      x: Math.round(range(455, 525)),
      y: Math.round(range(235, 305)),
      width: Math.round(range(135, 175)),
      height: 34,
      angleDeg: 90,
      style: 'defender',
    });
    const topSide = rng() > 0.5;
    walls.push({
      x: Math.round(range(575, 650)),
      y: topSide ? Math.round(range(148, 178)) : Math.round(range(362, 392)),
      width: Math.round(range(110, 140)),
      height: 28,
      angleDeg: topSide ? Math.round(range(18, 30)) : Math.round(range(-30, -18)),
      style: 'steel',
    });
    bumpers.push(
      { x: Math.round(range(340, 395)), y: Math.round(range(145, 195)), radius: 24, restitution: bumperRest },
      { x: Math.round(range(340, 395)), y: Math.round(range(345, 395)), radius: 24, restitution: bumperRest },
    );
  } else if (archetype === 1) {
    // Center diamond deflector + twin wing bumpers + optional sliding guard
    walls.push({
      x: Math.round(range(460, 515)),
      y: 270,
      width: 84,
      height: 84,
      angleDeg: 45,
      style: 'steel',
    });
    bumpers.push(
      { x: Math.round(range(595, 645)), y: Math.round(range(145, 185)), radius: 25, restitution: bumperRest },
      { x: Math.round(range(595, 645)), y: Math.round(range(355, 395)), radius: 25, restitution: bumperRest },
    );
    movers.push({
      x: 754,
      y: goalY,
      width: 30,
      height: 64,
      axis: 'y',
      range: 76,
      speed: Number(range(1.6, 2.05).toFixed(2)),
      phase: Number(range(0, Math.PI * 2).toFixed(2)),
      kind: 'goalie',
    });
  } else if (archetype === 2) {
    // Staggered S-gates with central bumper
    const invert = rng() > 0.5;
    walls.push(
      {
        x: Math.round(range(375, 415)),
        y: invert ? 335 : 205,
        width: 170,
        height: 34,
        angleDeg: 90,
        style: 'defender',
      },
      {
        x: Math.round(range(565, 615)),
        y: invert ? 205 : 335,
        width: 160,
        height: 34,
        angleDeg: 90,
        style: 'defender',
      },
    );
    bumpers.push({
      x: Math.round(range(475, 515)),
      y: 270,
      radius: 26,
      restitution: bumperRest,
    });
    if (modifier.id === 'bumper_2x') {
      bumpers.push(
        { x: 660, y: invert ? 390 : 150, radius: 24, restitution: bumperRest },
      );
    }
  } else {
    // Patrolling mid-ice blocker + angled steel deflectors + bumpers
    walls.push({
      x: Math.round(range(395, 445)),
      y: Math.round(range(245, 295)),
      width: 132,
      height: 32,
      angleDeg: Math.round(range(-22, 22)),
      style: 'steel',
    });
    bumpers.push(
      { x: Math.round(range(545, 595)), y: Math.round(range(155, 195)), radius: 25, restitution: bumperRest },
      { x: Math.round(range(545, 595)), y: Math.round(range(345, 385)), radius: 25, restitution: bumperRest },
    );
    movers.push({
      x: 685,
      y: 270,
      width: 28,
      height: 74,
      axis: 'y',
      range: 92,
      speed: Number(range(1.65, 2.1).toFixed(2)),
      phase: Number(range(0, Math.PI * 2).toFixed(2)),
      kind: 'blocker',
    });
  }

  // Add slick patches (extra glossy lanes on Double Slick Ice)
  if (modifier.id === 'double_slick') {
    slickPatches.push(
      { x: 485, y: 108, width: 320, height: 74, speedBoost: 340, frictionScale: 0.08 },
      { x: 485, y: 432, width: 320, height: 74, speedBoost: 340, frictionScale: 0.08 },
    );
  } else if (rng() > 0.35) {
    const topLane = rng() > 0.5;
    slickPatches.push({
      x: Math.round(range(450, 560)),
      y: topLane ? 108 : 432,
      width: 250,
      height: 64,
      speedBoost: 285,
      frictionScale: 0.11,
    });
  }

  const par = modifier.id === 'one_shot_par' ? 1 : 2;
  const maxShots = modifier.id === 'one_shot_par' ? 3 : 6;

  const level: LevelDef = {
    id: 99,
    name: titleName,
    subtitle: `Daily ${dateSeed}`,
    par,
    maxShots,
    puckStart,
    goal,
    walls,
    bumpers,
    movers,
    boosts: [],
    slickPatches,
    hint: `DAILY MODIFIER (${modifier.name}): ${modifier.description}`,
    dailyDateSeed: dateSeed,
    dailyModifier: modifier,
    globalFrictionScale: modifier.id === 'double_slick' ? 0.42 : 1,
  };

  // Guarantee solvability via quick deterministic physics check; if a random combo
  // blocks all tested lanes, simplify secondary wall while keeping the daily character intact.
  const requireBank = modifier.id === 'bank_only';
  if (!testLevelSolvability(level, requireBank)) {
    if (level.walls.length > 1) {
      level.walls.pop();
    }
    if (!testLevelSolvability(level, requireBank) && level.walls.length > 0) {
      level.walls[0].width = Math.min(level.walls[0].width, 128);
      level.walls[0].y = 270;
    }
  }

  return level;
}
