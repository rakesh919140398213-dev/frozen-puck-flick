import {
  MAX_FLICK_SPEED,
  MIN_FLICK_SPEED,
  PuckBody,
  stepPuckPhysics,
} from './physics';
import { AiDifficulty, LevelDef, RinkConfig } from './types';

export interface AiShotPlan {
  dirX: number;
  dirY: number;
  power01: number;
  kind: 'direct' | 'bank_top' | 'bank_bottom' | 'setup';
}

export interface AiDifficultyConfig {
  id: AiDifficulty;
  label: string;
  shortLabel: string;
  accentColor: number;
  textColor: string;
  aimDuration: number;
  angleJitterRad: number;
  powerJitter: number;
  suboptimalChance: number;
  bankStyleBonus: number;
  maxSteps: number;
  fineSearch: boolean;
}

export const AI_DIFFICULTY_ORDER: AiDifficulty[] = ['easy', 'medium', 'hard'];

export const AI_DIFFICULTY_CONFIGS: Record<AiDifficulty, AiDifficultyConfig> = {
  easy: {
    id: 'easy',
    label: 'EASY',
    shortLabel: 'AI: EASY',
    accentColor: 0x22c55e,
    textColor: '#86efac',
    aimDuration: 0.92,
    angleJitterRad: 0.175, // ~±5.0 deg
    powerJitter: 0.18,
    suboptimalChance: 0.48,
    bankStyleBonus: -18,
    maxSteps: 42,
    fineSearch: false,
  },
  medium: {
    id: 'medium',
    label: 'MEDIUM',
    shortLabel: 'AI: MED',
    accentColor: 0x38bdf8,
    textColor: '#7dd3fc',
    aimDuration: 0.65,
    angleJitterRad: 0.062, // ~±1.8 deg
    powerJitter: 0.085,
    suboptimalChance: 0.3,
    bankStyleBonus: 12,
    maxSteps: 56,
    fineSearch: false,
  },
  hard: {
    id: 'hard',
    label: 'HARD',
    shortLabel: 'AI: HARD',
    accentColor: 0xf43f5e,
    textColor: '#fda4af',
    aimDuration: 0.44,
    angleJitterRad: 0.016, // ~±0.45 deg
    powerJitter: 0.028,
    suboptimalChance: 0.06,
    bankStyleBonus: 24,
    maxSteps: 68,
    fineSearch: true,
  },
};

export function nextAiDifficulty(current: AiDifficulty): AiDifficulty {
  const idx = AI_DIFFICULTY_ORDER.indexOf(current);
  return AI_DIFFICULTY_ORDER[(idx + 1) % AI_DIFFICULTY_ORDER.length];
}

interface CandidateShot {
  dirX: number;
  dirY: number;
  power01: number;
  kind: AiShotPlan['kind'];
  score: number;
  scoresGoal: boolean;
}

function evaluateCandidate(
  startX: number,
  startY: number,
  dirX: number,
  dirY: number,
  power01: number,
  puckRadius: number,
  arena: LevelDef,
  rink: RinkConfig,
  fireTimeSec: number,
  kind: AiShotPlan['kind'],
  cfg: AiDifficultyConfig,
): CandidateShot {
  const len = Math.hypot(dirX, dirY) || 1;
  const ux = dirX / len;
  const uy = dirY / len;
  const speed = MIN_FLICK_SPEED + (MAX_FLICK_SPEED - MIN_FLICK_SPEED) * power01;

  const simPuck: PuckBody = {
    x: startX,
    y: startY,
    vx: ux * speed,
    vy: uy * speed,
    radius: puckRadius,
    scored: false,
  };

  const boostCd = { value: 0 };
  const targetGoal = arena.leftGoal ?? arena.goal;
  const dt = 1 / 30;
  const maxSteps = cfg.maxSteps;
  let t = fireTimeSec;
  let minGoalDist = Number.POSITIVE_INFINITY;
  let scoresGoal = false;
  let ownGoal = false;
  let goalStep = maxSteps;

  for (let i = 0; i < maxSteps; i++) {
    const events = stepPuckPhysics(simPuck, arena, rink, dt, t, boostCd);
    t += dt;

    for (const ev of events) {
      if (ev.kind === 'goal') {
        if (ev.goalSide === 'left') {
          scoresGoal = true;
          goalStep = i;
        } else {
          ownGoal = true;
        }
        break;
      }
    }

    if (scoresGoal || ownGoal) break;

    const d = Math.hypot(simPuck.x - targetGoal.x, simPuck.y - targetGoal.y);
    if (d < minGoalDist) minGoalDist = d;

    if (simPuck.vx === 0 && simPuck.vy === 0) break;
  }

  let score = 0;
  if (ownGoal) {
    score = -2500;
  } else if (scoresGoal) {
    // Prefer crisp, faster goals; Hard rewards smart bank angles more strongly
    score = 1200 - goalStep * 4 + (kind === 'direct' ? 0 : cfg.bankStyleBonus);
  } else {
    // Reward getting close to the player's goal mouth and ending in the attacking half
    score = 450 - minGoalDist * 1.1;
    // Penalize leaving puck dangerously close to AI's own right goal
    const distOwnGoal = Math.hypot(simPuck.x - arena.goal.x, simPuck.y - arena.goal.y);
    if (distOwnGoal < 220) {
      score -= (220 - distOwnGoal) * 1.6;
    }
    // Slight bonus for ending in front of the left goal rather than behind it
    if (simPuck.x > targetGoal.x + 24 && simPuck.x < 460) {
      score += 45;
    }
  }

  return { dirX: ux, dirY: uy, power01, kind, score, scoresGoal };
}

/**
 * Evaluates direct shots and top/bottom wall bank shots toward the player's left goal,
 * then applies difficulty-tuned selection and variance.
 */
export function planAiShot(
  puck: PuckBody,
  arena: LevelDef,
  rink: RinkConfig,
  fireTimeSec: number,
  difficulty: AiDifficulty = 'medium',
  customCfg?: AiDifficultyConfig,
): AiShotPlan {
  const cfg = customCfg ?? AI_DIFFICULTY_CONFIGS[difficulty] ?? AI_DIFFICULTY_CONFIGS.medium;
  const target = arena.leftGoal ?? arena.goal;
  const candidates: CandidateShot[] = [];

  const addAimTarget = (
    tx: number,
    ty: number,
    powers: number[],
    kind: AiShotPlan['kind'],
  ) => {
    const dx = tx - puck.x;
    const dy = ty - puck.y;
    if (Math.hypot(dx, dy) < 8) return;
    for (const p of powers) {
      candidates.push(
        evaluateCandidate(puck.x, puck.y, dx, dy, p, puck.radius, arena, rink, fireTimeSec, kind, cfg),
      );
    }
  };

  // 1. Direct shots at multiple points across the player's goal mouth
  const directOffsets = cfg.fineSearch
    ? [-46, -30, -15, 0, 15, 30, 46]
    : difficulty === 'easy'
      ? [-36, 0, 36]
      : [-42, -22, 0, 22, 42];
  const directPowers = cfg.fineSearch ? [0.72, 0.86, 0.98] : [0.76, 0.95];
  for (const off of directOffsets) {
    addAimTarget(target.x - 10, target.y + off, directPowers, 'direct');
  }

  // 2. Bank shots off the top board (mirror target across top ice edge)
  const topWallY = rink.top + puck.radius;
  const bankOffsets = cfg.fineSearch
    ? [-38, -20, 0, 20, 38]
    : difficulty === 'easy'
      ? [-24, 24]
      : [-28, 0, 28];
  const bankPowers = cfg.fineSearch ? [0.78, 0.9, 1.0] : [0.84, 1.0];
  for (const off of bankOffsets) {
    const ty = target.y + off;
    const mirrorTopY = 2 * topWallY - ty;
    addAimTarget(target.x - 8, mirrorTopY, bankPowers, 'bank_top');
  }

  // 3. Bank shots off the bottom board (mirror target across bottom ice edge)
  const botWallY = rink.bottom - puck.radius;
  for (const off of bankOffsets) {
    const ty = target.y + off;
    const mirrorBotY = 2 * botWallY - ty;
    addAimTarget(target.x - 8, mirrorBotY, bankPowers, 'bank_bottom');
  }

  // 4. Setup / escape shots if puck is tucked behind the left goal or in a corner
  if (puck.x < target.x + 24) {
    addAimTarget(310, 170, [0.58], 'setup');
    addAimTarget(310, 370, [0.58], 'setup');
  }

  candidates.sort((a, b) => b.score - a.score);

  const scoring = candidates.filter((c) => c.scoresGoal);
  const safePool = candidates.filter((c) => c.score > -1000);
  let chosen: CandidateShot;

  if (difficulty === 'easy') {
    // Easy occasionally passes up a scoring line for a suboptimal bank/setup shot
    if (safePool.length >= 4 && Math.random() < cfg.suboptimalChance) {
      const pickIdx = 1 + Math.floor(Math.random() * Math.min(4, safePool.length - 1));
      chosen = safePool[pickIdx];
    } else if (scoring.length >= 2 && Math.random() < 0.5) {
      chosen = scoring[Math.floor(Math.random() * Math.min(3, scoring.length))];
    } else {
      chosen = candidates[0] ?? {
        dirX: -1,
        dirY: 0,
        power01: 0.72,
        kind: 'direct',
        score: 0,
        scoresGoal: false,
      };
    }
  } else if (difficulty === 'hard') {
    // Hard almost always picks the highest-scoring optimal shot (including crisp bank shots)
    if (scoring.length >= 2 && Math.random() < cfg.suboptimalChance) {
      chosen = scoring[1];
    } else {
      chosen = scoring[0] ?? candidates[0] ?? {
        dirX: -1,
        dirY: 0,
        power01: 0.88,
        kind: 'direct',
        score: 0,
        scoresGoal: false,
      };
    }
  } else {
    // Medium: balanced selection among top scoring options
    if (scoring.length >= 2 && Math.random() < cfg.suboptimalChance) {
      chosen = scoring[1];
    } else {
      chosen = candidates[0] ?? {
        dirX: -1,
        dirY: 0,
        power01: 0.78,
        kind: 'direct',
        score: 0,
        scoresGoal: false,
      };
    }
  }

  // Apply difficulty-scaled angle and power variance
  const baseAngle = Math.atan2(chosen.dirY, chosen.dirX);
  const angleJitter = (Math.random() - 0.5) * cfg.angleJitterRad;
  const powerJitter = (Math.random() - 0.5) * cfg.powerJitter;
  const finalAngle = baseAngle + angleJitter;
  const finalPower = Math.max(0.38, Math.min(1.0, chosen.power01 + powerJitter));

  return {
    dirX: Math.cos(finalAngle),
    dirY: Math.sin(finalAngle),
    power01: finalPower,
    kind: chosen.kind,
  };
}
