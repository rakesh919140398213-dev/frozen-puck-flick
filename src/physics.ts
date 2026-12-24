import {
  BoostPad,
  BossGoalieConfig,
  BossGoalieState,
  BumperObstacle,
  GoalConfig,
  GoalSide,
  LevelDef,
  MovingObstacle,
  PhysicsPowerupContext,
  RinkConfig,
  SlickPatch,
  Vec2,
  WallObstacle,
} from './types';

export interface PuckBody {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  scored: boolean;
  hitBackNet?: boolean;
  teleportCooldown?: number;
}

export type CollisionKind =
  | 'wall'
  | 'board'
  | 'bumper'
  | 'goalie'
  | 'boss_swipe'
  | 'post'
  | 'net'
  | 'net_back'
  | 'boost'
  | 'slick'
  | 'teleport'
  | 'goal';

export interface CollisionEvent {
  kind: CollisionKind;
  x: number;
  y: number;
  nx: number;
  ny: number;
  impactSpeed: number;
  obstacleIndex?: number;
  isMover?: boolean;
  goalSide?: GoalSide;
  exitX?: number;
  exitY?: number;
  colorHex?: number;
  portalId?: string;
}

export interface MoverPose {
  x: number;
  y: number;
  vx: number;
  vy: number;
  width: number;
  height: number;
  kind: 'goalie' | 'blocker';
}

export interface AimPreview {
  segments: Vec2[];
  bouncePoint: Vec2 | null;
  bounceNormal: Vec2 | null;
  teleportEntry?: Vec2 | null;
  teleportExit?: Vec2 | null;
  teleportColorHex?: number;
  postTeleportSegments?: Vec2[];
}

export const MAX_FLICK_SPEED = 1180;
export const MIN_FLICK_SPEED = 110;
export const MAX_PUCK_SPEED = 1560;
export const STOP_SPEED = 10;
export const NORMAL_ICE_EXP_DAMP = 0.9922;
export const NORMAL_ICE_LINEAR_DRAG = 22;
export const SLICK_EDGE_FEATHER = 22;
export const SLICK_TARGET_CRUISE_SPEED = 1320;

export function getMoverPose(mover: MovingObstacle, timeSec: number): MoverPose {
  const s = Math.sin(timeSec * mover.speed + mover.phase);
  const ds = Math.cos(timeSec * mover.speed + mover.phase) * mover.speed * mover.range;
  if (mover.axis === 'y') {
    return {
      x: mover.x,
      y: mover.y + s * mover.range,
      vx: 0,
      vy: ds,
      width: mover.width,
      height: mover.height,
      kind: mover.kind,
    };
  }
  return {
    x: mover.x + s * mover.range,
    y: mover.y,
    vx: ds,
    vy: 0,
    width: mover.width,
    height: mover.height,
    kind: mover.kind,
  };
}

function resolveCircleVsCircle(
  puck: PuckBody,
  cx: number,
  cy: number,
  cr: number,
  restitution: number,
): { hit: boolean; nx: number; ny: number; impactSpeed: number; hitX: number; hitY: number } {
  const dx = puck.x - cx;
  const dy = puck.y - cy;
  const minDist = puck.radius + cr;
  const distSq = dx * dx + dy * dy;
  if (distSq >= minDist * minDist) {
    return { hit: false, nx: 0, ny: 0, impactSpeed: 0, hitX: cx, hitY: cy };
  }
  const dist = Math.sqrt(distSq) || 0.0001;
  const nx = dx / dist;
  const ny = dy / dist;
  const overlap = minDist - dist;
  puck.x += nx * overlap;
  puck.y += ny * overlap;

  const vn = puck.vx * nx + puck.vy * ny;
  if (vn < 0) {
    const impactSpeed = -vn;
    const j = -(1 + restitution) * vn;
    puck.vx += j * nx;
    puck.vy += j * ny;
    return {
      hit: true,
      nx,
      ny,
      impactSpeed,
      hitX: cx + nx * cr,
      hitY: cy + ny * cr,
    };
  }
  return { hit: false, nx, ny, impactSpeed: 0, hitX: cx + nx * cr, hitY: cy + ny * cr };
}

function resolveCircleVsOBB(
  puck: PuckBody,
  cx: number,
  cy: number,
  width: number,
  height: number,
  angleRad: number,
  restitution: number,
  bodyVx = 0,
  bodyVy = 0,
): { hit: boolean; nx: number; ny: number; impactSpeed: number; hitX: number; hitY: number } {
  const cos = Math.cos(-angleRad);
  const sin = Math.sin(-angleRad);
  const dx = puck.x - cx;
  const dy = puck.y - cy;

  const localX = dx * cos - dy * sin;
  const localY = dx * sin + dy * cos;

  const hw = width * 0.5;
  const hh = height * 0.5;

  const clampedX = Math.max(-hw, Math.min(hw, localX));
  const clampedY = Math.max(-hh, Math.min(hh, localY));

  let diffX = localX - clampedX;
  let diffY = localY - clampedY;
  const distSq = diffX * diffX + diffY * diffY;

  if (distSq >= puck.radius * puck.radius) {
    return { hit: false, nx: 0, ny: 0, impactSpeed: 0, hitX: cx, hitY: cy };
  }

  let lnx = 0;
  let lny = 0;
  let penetration = 0;

  if (distSq > 0.00001) {
    const dist = Math.sqrt(distSq);
    lnx = diffX / dist;
    lny = diffY / dist;
    penetration = puck.radius - dist;
  } else {
    // Puck center is inside OBB — push out along shallowest axis
    const penX = hw - Math.abs(localX);
    const penY = hh - Math.abs(localY);
    if (penX < penY) {
      lnx = localX >= 0 ? 1 : -1;
      lny = 0;
      penetration = penX + puck.radius;
    } else {
      lnx = 0;
      lny = localY >= 0 ? 1 : -1;
      penetration = penY + puck.radius;
    }
  }

  const wCos = Math.cos(angleRad);
  const wSin = Math.sin(angleRad);
  const nx = lnx * wCos - lny * wSin;
  const ny = lnx * wSin + lny * wCos;

  puck.x += nx * penetration;
  puck.y += ny * penetration;

  const relVx = puck.vx - bodyVx;
  const relVy = puck.vy - bodyVy;
  const vn = relVx * nx + relVy * ny;

  if (vn < 0) {
    const impactSpeed = -vn;
    const j = -(1 + restitution) * vn;
    puck.vx += j * nx;
    puck.vy += j * ny;
    // Slight velocity transfer from moving obstacle
    puck.vx += bodyVx * 0.18;
    puck.vy += bodyVy * 0.18;
    const hitX = cx + (clampedX * wCos - clampedY * wSin);
    const hitY = cy + (clampedX * wSin + clampedY * wCos);
    return { hit: true, nx, ny, impactSpeed, hitX, hitY };
  }

  return { hit: false, nx, ny, impactSpeed: 0, hitX: puck.x, hitY: puck.y };
}

function resolveCircleVsRink(
  puck: PuckBody,
  rink: RinkConfig,
  restitution: number,
): { hit: boolean; nx: number; ny: number; impactSpeed: number; hitX: number; hitY: number } {
  const r = puck.radius;
  const cr = rink.cornerRadius;
  const innerLeft = rink.left + cr;
  const innerRight = rink.right - cr;
  const innerTop = rink.top + cr;
  const innerBottom = rink.bottom - cr;

  // Check if puck is inside one of the 4 corner quadrants
  const inLeft = puck.x < innerLeft;
  const inRight = puck.x > innerRight;
  const inTop = puck.y < innerTop;
  const inBottom = puck.y > innerBottom;

  if ((inLeft || inRight) && (inTop || inBottom)) {
    const cornerCx = inLeft ? innerLeft : innerRight;
    const cornerCy = inTop ? innerTop : innerBottom;
    const dx = puck.x - cornerCx;
    const dy = puck.y - cornerCy;
    const maxDist = cr - r;
    const distSq = dx * dx + dy * dy;
    if (distSq > maxDist * maxDist) {
      const dist = Math.sqrt(distSq) || 0.0001;
      const nx = -dx / dist; // inward normal
      const ny = -dy / dist;
      const overlap = dist - maxDist;
      puck.x += nx * overlap;
      puck.y += ny * overlap;
      const vn = puck.vx * nx + puck.vy * ny;
      if (vn < 0) {
        const j = -(1 + restitution) * vn;
        puck.vx += j * nx;
        puck.vy += j * ny;
        return {
          hit: true,
          nx,
          ny,
          impactSpeed: -vn,
          hitX: cornerCx - nx * cr,
          hitY: cornerCy - ny * cr,
        };
      }
    }
    return { hit: false, nx: 0, ny: 0, impactSpeed: 0, hitX: puck.x, hitY: puck.y };
  }

  // Straight board edges
  let hit = false;
  let nx = 0;
  let ny = 0;
  let impactSpeed = 0;
  let hitX = puck.x;
  let hitY = puck.y;

  if (puck.x - r < rink.left) {
    puck.x = rink.left + r;
    if (puck.vx < 0) {
      impactSpeed = Math.max(impactSpeed, -puck.vx);
      puck.vx = -puck.vx * restitution;
      hit = true;
      nx = 1;
      ny = 0;
      hitX = rink.left;
      hitY = puck.y;
    }
  } else if (puck.x + r > rink.right) {
    puck.x = rink.right - r;
    if (puck.vx > 0) {
      impactSpeed = Math.max(impactSpeed, puck.vx);
      puck.vx = -puck.vx * restitution;
      hit = true;
      nx = -1;
      ny = 0;
      hitX = rink.right;
      hitY = puck.y;
    }
  }

  if (puck.y - r < rink.top) {
    puck.y = rink.top + r;
    if (puck.vy < 0) {
      impactSpeed = Math.max(impactSpeed, -puck.vy);
      puck.vy = -puck.vy * restitution;
      hit = true;
      nx = 0;
      ny = 1;
      hitX = puck.x;
      hitY = rink.top;
    }
  } else if (puck.y + r > rink.bottom) {
    puck.y = rink.bottom - r;
    if (puck.vy > 0) {
      impactSpeed = Math.max(impactSpeed, puck.vy);
      puck.vy = -puck.vy * restitution;
      hit = true;
      nx = 0;
      ny = -1;
      hitX = puck.x;
      hitY = rink.bottom;
    }
  }

  return { hit, nx, ny, impactSpeed, hitX, hitY };
}

function resolveGoalAndNet(
  puck: PuckBody,
  prevX: number,
  goal: GoalConfig,
  events: CollisionEvent[],
): void {
  const side: GoalSide = goal.side ?? 'right';
  const dir = side === 'left' ? -1 : 1;
  const halfH = goal.openingHeight * 0.5;
  const topY = goal.y - halfH;
  const botY = goal.y + halfH;
  const backX = goal.x + dir * goal.depth;
  const netCenterX = goal.x + dir * goal.depth * 0.5;
  const wallThick = 8;

  // 1. Two solid metallic goal posts
  const topPost = resolveCircleVsCircle(puck, goal.x, topY, goal.postRadius, 0.86);
  if (topPost.hit) {
    events.push({
      kind: 'post',
      x: topPost.hitX,
      y: topPost.hitY,
      nx: topPost.nx,
      ny: topPost.ny,
      impactSpeed: topPost.impactSpeed,
      goalSide: side,
    });
  }
  const botPost = resolveCircleVsCircle(puck, goal.x, botY, goal.postRadius, 0.86);
  if (botPost.hit) {
    events.push({
      kind: 'post',
      x: botPost.hitX,
      y: botPost.hitY,
      nx: botPost.nx,
      ny: botPost.ny,
      impactSpeed: botPost.impactSpeed,
      goalSide: side,
    });
  }

  // 2. Top, bottom, and back net walls
  const netRestitution = puck.scored ? 0.25 : 0.48;
  const topWall = resolveCircleVsOBB(
    puck,
    netCenterX,
    topY,
    goal.depth,
    wallThick,
    0,
    netRestitution,
  );
  if (topWall.hit && !puck.scored) {
    events.push({
      kind: 'net',
      x: topWall.hitX,
      y: topWall.hitY,
      nx: topWall.nx,
      ny: topWall.ny,
      impactSpeed: topWall.impactSpeed,
      goalSide: side,
    });
  }

  const botWall = resolveCircleVsOBB(
    puck,
    netCenterX,
    botY,
    goal.depth,
    wallThick,
    0,
    netRestitution,
  );
  if (botWall.hit && !puck.scored) {
    events.push({
      kind: 'net',
      x: botWall.hitX,
      y: botWall.hitY,
      nx: botWall.nx,
      ny: botWall.ny,
      impactSpeed: botWall.impactSpeed,
      goalSide: side,
    });
  }

  const backWall = resolveCircleVsOBB(
    puck,
    backX,
    goal.y,
    wallThick,
    goal.openingHeight + wallThick,
    0,
    netRestitution,
  );
  if (backWall.hit) {
    if (puck.scored && !puck.hitBackNet) {
      puck.hitBackNet = true;
      events.push({
        kind: 'net_back',
        x: backWall.hitX,
        y: backWall.hitY,
        nx: backWall.nx,
        ny: backWall.ny,
        impactSpeed: backWall.impactSpeed,
        goalSide: side,
      });
    } else if (!puck.scored) {
      events.push({
        kind: 'net',
        x: backWall.hitX,
        y: backWall.hitY,
        nx: backWall.nx,
        ny: backWall.ny,
        impactSpeed: backWall.impactSpeed,
        goalSide: side,
      });
    }
  }

  // 3. Goal line crossing check (front entry into net)
  if (!puck.scored) {
    const insideMouthY = puck.y > topY + 6 && puck.y < botY - 6;
    const enteredFromFront =
      dir === 1
        ? puck.x > goal.x + 6 && puck.x < backX - 4 && (prevX <= goal.x + 10 || puck.vx > 0)
        : puck.x < goal.x - 6 && puck.x > backX + 4 && (prevX >= goal.x - 10 || puck.vx < 0);
    if (insideMouthY && enteredFromFront) {
      puck.scored = true;
      events.push({
        kind: 'goal',
        x: puck.x,
        y: puck.y,
        nx: -dir,
        ny: 0,
        impactSpeed: Math.hypot(puck.vx, puck.vy),
        goalSide: side,
      });
    }
  }
}

function clampMaxSpeed(puck: PuckBody): void {
  const speed = Math.hypot(puck.vx, puck.vy);
  if (speed > MAX_PUCK_SPEED) {
    const s = MAX_PUCK_SPEED / speed;
    puck.vx *= s;
    puck.vy *= s;
  }
}

export function createBossGoalieState(cfg: BossGoalieConfig): BossGoalieState {
  return {
    x: cfg.x,
    y: cfg.y,
    vx: 0,
    vy: 0,
    targetY: cfg.y,
    hp: cfg.hp,
    maxHp: cfg.hp,
    phase: 'idle',
    phaseTimer: 0,
    swipeCooldown: 0.4,
    swipeDirY: 1,
    swipeProgress: 0,
    hitFlashTimer: 0,
    enraged: false,
  };
}

export function stepBossGoalie(
  boss: BossGoalieState,
  cfg: BossGoalieConfig,
  puck: PuckBody,
  rink: RinkConfig,
  dt: number,
  timeSec: number,
): { startedWindup: boolean; startedSwipe: boolean } {
  let startedWindup = false;
  let startedSwipe = false;

  boss.enraged = boss.hp <= 1;
  if (boss.hitFlashTimer > 0) {
    boss.hitFlashTimer = Math.max(0, boss.hitFlashTimer - dt);
  }
  if (boss.swipeCooldown > 0) {
    boss.swipeCooldown = Math.max(0, boss.swipeCooldown - dt);
  }

  // Predict incoming puck trajectory intersection with crease plane (including 1 board bounce)
  let desiredY = cfg.y + Math.sin(timeSec * (boss.enraged ? 2.4 : 1.7)) * 46;
  const puckIncoming = !puck.scored && puck.vx > 25 && puck.x < boss.x + 16;

  if (puckIncoming) {
    const timeToCrease = Math.max(0, Math.min(1.4, (boss.x - puck.x) / puck.vx));
    let predY = puck.y + puck.vy * timeToCrease;
    const minIceY = rink.top + puck.radius;
    const maxIceY = rink.bottom - puck.radius;
    // Mirror once across top or bottom boards to anticipate simple board banks
    if (predY < minIceY) {
      predY = minIceY + (minIceY - predY) * 0.88;
    } else if (predY > maxIceY) {
      predY = maxIceY - (predY - maxIceY) * 0.88;
    }
    desiredY = Math.max(cfg.minY, Math.min(cfg.maxY, predY));
  } else if (!puck.scored && Math.hypot(puck.vx, puck.vy) > 40 && puck.x > 420) {
    desiredY = Math.max(cfg.minY, Math.min(cfg.maxY, puck.y));
  }

  boss.targetY = desiredY;

  // Trigger telegraphed stick swipe / lunge when puck approaches the crease
  if (
    boss.phase === 'idle' &&
    boss.swipeCooldown <= 0 &&
    puckIncoming &&
    puck.x > boss.x - cfg.swipeReachX &&
    puck.x < boss.x + 8 &&
    Math.abs(puck.y - boss.y) < cfg.swipeReachY
  ) {
    boss.phase = 'telegraph';
    boss.phaseTimer = boss.enraged ? 0.14 : 0.18;
    boss.swipeDirY = puck.y >= boss.y ? 1 : -1;
    boss.swipeProgress = 0;
    startedWindup = true;
  }

  // Advance swipe state machine
  let speedScale = 1;
  let targetX = cfg.x;
  if (boss.phase === 'telegraph') {
    boss.phaseTimer -= dt;
    speedScale = 0.55;
    targetX = cfg.x + 7; // Slight coil back before lunge
    if (boss.phaseTimer <= 0) {
      boss.phase = 'swipe';
      boss.phaseTimer = 0.22;
      boss.swipeProgress = 0;
      startedSwipe = true;
    }
  } else if (boss.phase === 'swipe') {
    boss.phaseTimer -= dt;
    boss.swipeProgress = Math.min(1, 1 - boss.phaseTimer / 0.22);
    speedScale = 1.25;
    targetX = cfg.x - 22; // Aggressive forward lunge into the slot
    if (boss.phaseTimer <= 0) {
      boss.phase = 'recover';
      boss.phaseTimer = boss.enraged ? 0.42 : 0.54;
      boss.swipeCooldown = boss.enraged ? cfg.swipeCooldown * 0.78 : cfg.swipeCooldown;
      boss.swipeProgress = 0;
    }
  } else if (boss.phase === 'recover') {
    boss.phaseTimer -= dt;
    speedScale = 0.48; // Tactical counter-window after whiffing a swipe
    targetX = cfg.x;
    if (boss.phaseTimer <= 0) {
      boss.phase = 'idle';
      boss.phaseTimer = 0;
    }
  }

  // Lateral Y tracking with capped agility so sharp bank angles can beat him
  const maxSpeed = (boss.enraged ? cfg.enragedSpeed : cfg.baseSpeed) * speedScale;
  const dy = boss.targetY - boss.y;
  const desiredVy = Math.max(-maxSpeed, Math.min(maxSpeed, dy * (boss.enraged ? 7.2 : 5.6)));
  const accelLerp = Math.min(1, dt * (boss.enraged ? 13 : 10));
  boss.vy += (desiredVy - boss.vy) * accelLerp;
  boss.y = Math.max(cfg.minY, Math.min(cfg.maxY, boss.y + boss.vy * dt));

  const prevX = boss.x;
  boss.x += (targetX - boss.x) * Math.min(1, dt * 18);
  boss.vx = dt > 0 ? (boss.x - prevX) / dt : 0;

  return { startedWindup, startedSwipe };
}

export function stepPuckPhysics(
  puck: PuckBody,
  level: LevelDef,
  rink: RinkConfig,
  dt: number,
  timeSec: number,
  boostCooldownRef: { value: number },
  bossState?: BossGoalieState | null,
  powerupCtx?: PhysicsPowerupContext | null,
): CollisionEvent[] {
  const events: CollisionEvent[] = [];
  const substeps = 4;
  const subDt = dt / substeps;

  if (boostCooldownRef.value > 0) {
    boostCooldownRef.value = Math.max(0, boostCooldownRef.value - dt);
  }
  if (puck.teleportCooldown && puck.teleportCooldown > 0) {
    puck.teleportCooldown = Math.max(0, puck.teleportCooldown - dt);
  }

  for (let step = 0; step < substeps; step++) {
    const stepTime = timeSec + step * subDt;
    const prevX = puck.x;

    // Magnetic Puck Pull power-up: smoothly curves moving puck toward target goal (and away from own net)
    if (!puck.scored && powerupCtx?.magneticTarget) {
      const mag = powerupCtx.magneticTarget;
      const spd = Math.hypot(puck.vx, puck.vy);
      if (spd > 35) {
        const dx = mag.x - puck.x;
        const dy = mag.y - puck.y;
        const dist = Math.hypot(dx, dy);
        if (dist > 14 && dist < 560) {
          const proximity = 0.45 + 0.55 * (1 - dist / 560);
          const pull = mag.strength * proximity;
          puck.vx += (dx / dist) * pull * subDt;
          puck.vy += (dy / dist) * pull * subDt;
          clampMaxSpeed(puck);
        }
        if (mag.repelX !== undefined && mag.repelY !== undefined) {
          const rdx = puck.x - mag.repelX;
          const rdy = puck.y - mag.repelY;
          const rDist = Math.hypot(rdx, rdy);
          if (rDist > 8 && rDist < 220) {
            const rep = mag.strength * 0.65 * (1 - rDist / 220);
            puck.vx += (rdx / rDist) * rep * subDt;
            puck.vy += (rdy / rDist) * rep * subDt;
            clampMaxSpeed(puck);
          }
        }
      }
    }

    // Integrate position
    puck.x += puck.vx * subDt;
    puck.y += puck.vy * subDt;

    // Paired Ice Teleporters (warp puck while preserving or redirecting velocity + cooldown)
    if (!puck.scored && (!puck.teleportCooldown || puck.teleportCooldown <= 0) && level.teleporters && level.teleporters.length > 0) {
      for (const pair of level.teleporters) {
        const triggerR_A = pair.a.radius + puck.radius * 0.35;
        const triggerR_B = pair.b.radius + puck.radius * 0.35;
        const dA = Math.hypot(puck.x - pair.a.x, puck.y - pair.a.y);
        const dB = Math.hypot(puck.x - pair.b.x, puck.y - pair.b.y);
        let entry = null as typeof pair.a | null;
        let exit = null as typeof pair.b | null;
        if (dA <= triggerR_A) {
          entry = pair.a;
          exit = pair.b;
        } else if (dB <= triggerR_B) {
          entry = pair.b;
          exit = pair.a;
        }
        if (entry && exit) {
          const spd = Math.max(180, Math.hypot(puck.vx, puck.vy)) * (exit.speedScale ?? 1.05);
          let dirX = puck.vx;
          let dirY = puck.vy;
          const dLen = Math.hypot(dirX, dirY) || 1;
          dirX /= dLen;
          dirY /= dLen;
          if (exit.exitAngleDeg !== undefined) {
            const rad = (exit.exitAngleDeg * Math.PI) / 180;
            dirX = Math.cos(rad);
            dirY = Math.sin(rad);
          }
          puck.vx = dirX * spd;
          puck.vy = dirY * spd;
          clampMaxSpeed(puck);
          puck.x = exit.x + dirX * (exit.radius * 0.45);
          puck.y = exit.y + dirY * (exit.radius * 0.45);
          puck.teleportCooldown = 0.32;
          events.push({
            kind: 'teleport',
            x: entry.x,
            y: entry.y,
            nx: dirX,
            ny: dirY,
            impactSpeed: spd,
            exitX: exit.x,
            exitY: exit.y,
            colorHex: pair.colorHex,
            portalId: pair.id,
          });
          break;
        }
      }
    }

    // Boost pads
    if (!puck.scored) {
      for (let i = 0; i < level.boosts.length; i++) {
        const b: BoostPad = level.boosts[i];
        if (
          Math.abs(puck.x - b.x) <= b.width * 0.5 + puck.radius * 0.3 &&
          Math.abs(puck.y - b.y) <= b.height * 0.5 + puck.radius * 0.3
        ) {
          const len = Math.hypot(b.dirX, b.dirY) || 1;
          const dx = b.dirX / len;
          const dy = b.dirY / len;
          puck.vx += dx * b.accel * subDt;
          puck.vy += dy * b.accel * subDt;
          clampMaxSpeed(puck);
          if (boostCooldownRef.value <= 0) {
            boostCooldownRef.value = 0.28;
            events.push({
              kind: 'boost',
              x: puck.x,
              y: puck.y,
              nx: dx,
              ny: dy,
              impactSpeed: Math.hypot(puck.vx, puck.vy),
              obstacleIndex: i,
            });
          }
        }
      }
    }

    // Rink boards + rounded corners
    const boardRes = resolveCircleVsRink(puck, rink, 0.88);
    if (boardRes.hit) {
      events.push({
        kind: 'board',
        x: boardRes.hitX,
        y: boardRes.hitY,
        nx: boardRes.nx,
        ny: boardRes.ny,
        impactSpeed: boardRes.impactSpeed,
      });
    }

    // Static walls / angled deflectors
    for (let i = 0; i < level.walls.length; i++) {
      const w: WallObstacle = level.walls[i];
      const res = resolveCircleVsOBB(
        puck,
        w.x,
        w.y,
        w.width,
        w.height,
        (w.angleDeg * Math.PI) / 180,
        w.restitution ?? 0.9,
      );
      if (res.hit) {
        events.push({
          kind: 'wall',
          x: res.hitX,
          y: res.hitY,
          nx: res.nx,
          ny: res.ny,
          impactSpeed: res.impactSpeed,
          obstacleIndex: i,
        });
      }
    }

    // Temporary Giant Blocking Pad barrier (Endless Survival power-up)
    if (powerupCtx?.tempPadWall) {
      const pw = powerupCtx.tempPadWall;
      const res = resolveCircleVsOBB(
        puck,
        pw.x,
        pw.y,
        pw.width,
        pw.height,
        (pw.angleDeg * Math.PI) / 180,
        pw.restitution ?? 1.24,
      );
      if (res.hit) {
        clampMaxSpeed(puck);
        events.push({
          kind: 'goalie',
          x: res.hitX,
          y: res.hitY,
          nx: res.nx,
          ny: res.ny,
          impactSpeed: res.impactSpeed,
        });
      }
    }

    // Circular bumper posts
    for (let i = 0; i < level.bumpers.length; i++) {
      const bp: BumperObstacle = level.bumpers[i];
      const res = resolveCircleVsCircle(puck, bp.x, bp.y, bp.radius, bp.restitution ?? 1.18);
      if (res.hit) {
        clampMaxSpeed(puck);
        events.push({
          kind: 'bumper',
          x: res.hitX,
          y: res.hitY,
          nx: res.nx,
          ny: res.ny,
          impactSpeed: res.impactSpeed,
          obstacleIndex: i,
        });
      }
    }

    // Moving goalie & sliding blockers
    for (let i = 0; i < level.movers.length; i++) {
      const m = level.movers[i];
      const pose = getMoverPose(m, stepTime);
      const heightScale = powerupCtx?.moverHeightScales?.[i] ?? 1;
      const effHeight = pose.height * heightScale;
      const res = resolveCircleVsOBB(
        puck,
        pose.x,
        pose.y,
        pose.width,
        effHeight,
        0,
        m.kind === 'goalie' ? (heightScale > 1.05 ? 0.96 : 0.72) : 0.88,
        pose.vx,
        pose.vy,
      );
      if (res.hit) {
        events.push({
          kind: m.kind === 'goalie' ? 'goalie' : 'wall',
          x: res.hitX,
          y: res.hitY,
          nx: res.nx,
          ny: res.ny,
          impactSpeed: res.impactSpeed,
          obstacleIndex: i,
          isMover: true,
        });
      }
    }

    // Aggressive Boss Goalie body & active stick-swipe lunge
    if (bossState && level.bossConfig && bossState.hp > 0 && !puck.scored) {
      const bCfg = level.bossConfig;
      const bodyRes = resolveCircleVsOBB(
        puck,
        bossState.x,
        bossState.y,
        bCfg.width,
        bCfg.height,
        0,
        0.92,
        bossState.vx,
        bossState.vy,
      );
      if (bodyRes.hit) {
        // Boss pads actively deflect incoming shots away from the crease
        if (bossState.phase === 'swipe') {
          puck.vx = -Math.max(540, Math.abs(puck.vx) * 1.18);
          puck.vy += bossState.swipeDirY * 220;
          clampMaxSpeed(puck);
        }
        events.push({
          kind: bossState.phase === 'swipe' ? 'boss_swipe' : 'goalie',
          x: bodyRes.hitX,
          y: bodyRes.hitY,
          nx: bodyRes.nx,
          ny: bodyRes.ny,
          impactSpeed: Math.max(420, bodyRes.impactSpeed),
        });
      } else if (bossState.phase === 'swipe') {
        // Extended stick-swipe blade sweeping in front of the boss goalie
        const stickX = bossState.x - bCfg.width * 0.5 - 24;
        const stickY = bossState.y + bossState.swipeDirY * (-24 + bossState.swipeProgress * 56);
        const swipeRes = resolveCircleVsOBB(
          puck,
          stickX,
          stickY,
          34,
          64,
          bossState.swipeDirY * (-0.35 + bossState.swipeProgress * 0.7),
          1.15,
          -360,
          bossState.swipeDirY * 260,
        );
        if (swipeRes.hit) {
          puck.vx = -Math.max(620, Math.abs(puck.vx) * 1.24);
          puck.vy = Math.max(-520, Math.min(520, puck.vy + bossState.swipeDirY * 260));
          clampMaxSpeed(puck);
          events.push({
            kind: 'boss_swipe',
            x: swipeRes.hitX,
            y: swipeRes.hitY,
            nx: -1,
            ny: swipeRes.ny,
            impactSpeed: Math.max(620, swipeRes.impactSpeed),
          });
        }
      }
    }

    // Goal net & scoring
    resolveGoalAndNet(puck, prevX, level.goal, events);
    if (level.leftGoal) {
      resolveGoalAndNet(puck, prevX, level.leftGoal, events);
    }

    // Ice friction (or heavy net damping once scored) + smooth feathered slick patches
    let bestSlick: SlickPatch | null = null;
    let bestSlickInfluence = 0;
    let bestSlickIndex = -1;
    if (!puck.scored && level.slickPatches && level.slickPatches.length > 0) {
      for (let i = 0; i < level.slickPatches.length; i++) {
        const sp = level.slickPatches[i];
        const hw = sp.width * 0.5 + puck.radius * 0.25;
        const hh = sp.height * 0.5 + puck.radius * 0.25;
        const ox = Math.max(0, Math.abs(puck.x - sp.x) - hw);
        const oy = Math.max(0, Math.abs(puck.y - sp.y) - hh);
        const edgeDist = Math.hypot(ox, oy);
        if (edgeDist < SLICK_EDGE_FEATHER) {
          // Smoothstep falloff across the feather zone so entering/exiting never snaps speed
          const raw = 1 - edgeDist / SLICK_EDGE_FEATHER;
          const influence = raw * raw * (3 - 2 * raw);
          if (influence > bestSlickInfluence) {
            bestSlickInfluence = influence;
            bestSlick = sp;
            bestSlickIndex = i;
          }
        }
      }
    }

    if (bestSlick && bestSlickInfluence > 0.01) {
      const spd = Math.hypot(puck.vx, puck.vy);
      if (spd > STOP_SPEED) {
        const ux = puck.vx / spd;
        const uy = puck.vy / spd;
        // Speed-aware glide boost: brisk acceleration at low/mid speeds, silky momentum carry at high speeds
        const headroom = Math.max(0.14, Math.min(1, (SLICK_TARGET_CRUISE_SPEED - spd) / 720));
        const boostAccel = (bestSlick.speedBoost ?? 285) * headroom * bestSlickInfluence;
        puck.vx += ux * boostAccel * subDt;
        puck.vy += uy * boostAccel * subDt;
        clampMaxSpeed(puck);
        if (bestSlickInfluence > 0.6 && boostCooldownRef.value <= 0) {
          boostCooldownRef.value = 0.36;
          events.push({
            kind: 'slick',
            x: puck.x,
            y: puck.y,
            nx: ux,
            ny: uy,
            impactSpeed: Math.hypot(puck.vx, puck.vy),
            obstacleIndex: bestSlickIndex,
          });
        }
      }
    }

    if (puck.scored) {
      const netDamp = Math.pow(0.84, subDt * 60);
      puck.vx *= netDamp;
      puck.vy *= netDamp;
    } else {
      const globalFScale = level.globalFrictionScale ?? 1;
      const targetFScale = bestSlick ? (bestSlick.frictionScale ?? 0.11) : 1;
      const effectiveFScale = (1 - bestSlickInfluence * (1 - targetFScale)) * globalFScale;
      const dampBase = 1 - (1 - NORMAL_ICE_EXP_DAMP) * effectiveFScale;
      const expDamp = Math.pow(dampBase, subDt * 60);
      puck.vx *= expDamp;
      puck.vy *= expDamp;
      const spd = Math.hypot(puck.vx, puck.vy);
      if (spd > 0) {
        const newSpd = Math.max(0, spd - NORMAL_ICE_LINEAR_DRAG * effectiveFScale * subDt);
        const scale = newSpd / spd;
        puck.vx *= scale;
        puck.vy *= scale;
      }
    }

    const finalSpd = Math.hypot(puck.vx, puck.vy);
    if (finalSpd < STOP_SPEED) {
      puck.vx = 0;
      puck.vy = 0;
    }
  }

  return events;
}

/**
 * Exact 1:1 trajectory preview showing initial aim segment and first wall/obstacle bounce.
 */
export function computeAimPreview(
  startX: number,
  startY: number,
  dirX: number,
  dirY: number,
  power01: number,
  puckRadius: number,
  level: LevelDef,
  rink: RinkConfig,
): AimPreview {
  const dirLen = Math.hypot(dirX, dirY);
  if (dirLen < 0.001 || power01 <= 0.02) {
    return { segments: [{ x: startX, y: startY }], bouncePoint: null, bounceNormal: null };
  }

  const speed = MIN_FLICK_SPEED + (MAX_FLICK_SPEED - MIN_FLICK_SPEED) * power01;
  const ghost: PuckBody = {
    x: startX,
    y: startY,
    vx: (dirX / dirLen) * speed,
    vy: (dirY / dirLen) * speed,
    radius: puckRadius,
    scored: false,
  };

  const segments: Vec2[] = [{ x: startX, y: startY }];
  let bouncePoint: Vec2 | null = null;
  let bounceNormal: Vec2 | null = null;
  let teleportEntry: Vec2 | null = null;
  let teleportExit: Vec2 | null = null;
  let teleportColorHex: number | undefined;
  let postTeleportSegments: Vec2[] | undefined;
  let bounced = false;
  let teleported = false;
  let postBounceDist = 0;
  let postTeleportDist = 0;
  let totalDist = 0;

  const maxPreDist = 170 + power01 * 480;
  const maxPostDist = 85 + power01 * 155;
  const maxPostTeleportDist = 140 + power01 * 240;
  const stepDist = 6;
  const maxSteps = 250;

  for (let s = 0; s < maxSteps; s++) {
    const spd = Math.hypot(ghost.vx, ghost.vy);
    if (spd < 1) break;
    const dt = stepDist / spd;
    const prevX = ghost.x;
    const prevY = ghost.y;

    ghost.x += ghost.vx * dt;
    ghost.y += ghost.vy * dt;

    // Check paired teleporters (first warp only in aim preview)
    if (!teleported && level.teleporters && level.teleporters.length > 0) {
      let warped = false;
      for (const pair of level.teleporters) {
        const dA = Math.hypot(ghost.x - pair.a.x, ghost.y - pair.a.y);
        const dB = Math.hypot(ghost.x - pair.b.x, ghost.y - pair.b.y);
        let entry = null as typeof pair.a | null;
        let exit = null as typeof pair.b | null;
        if (dA <= pair.a.radius + ghost.radius * 0.3) {
          entry = pair.a;
          exit = pair.b;
        } else if (dB <= pair.b.radius + ghost.radius * 0.3) {
          entry = pair.b;
          exit = pair.a;
        }
        if (entry && exit) {
          teleported = true;
          warped = true;
          teleportEntry = { x: entry.x, y: entry.y };
          teleportExit = { x: exit.x, y: exit.y };
          teleportColorHex = pair.colorHex;
          segments.push({ x: entry.x, y: entry.y });

          const curSpd = Math.hypot(ghost.vx, ghost.vy) * (exit.speedScale ?? 1.05);
          let dx = ghost.vx / (spd || 1);
          let dy = ghost.vy / (spd || 1);
          if (exit.exitAngleDeg !== undefined) {
            const rad = (exit.exitAngleDeg * Math.PI) / 180;
            dx = Math.cos(rad);
            dy = Math.sin(rad);
          }
          ghost.vx = dx * curSpd;
          ghost.vy = dy * curSpd;
          ghost.x = exit.x + dx * (exit.radius * 0.45);
          ghost.y = exit.y + dy * (exit.radius * 0.45);
          postTeleportSegments = [{ x: exit.x, y: exit.y }];
          break;
        }
      }
      if (warped) continue;
    }

    // Check collisions with static geometry (boards, walls, bumpers, goal posts/net)
    let hitNormal: Vec2 | null = null;

    const boardRes = resolveCircleVsRink(ghost, rink, 0.9);
    if (boardRes.hit) {
      hitNormal = { x: boardRes.nx, y: boardRes.ny };
    }

    if (!hitNormal) {
      for (const w of level.walls) {
        const res = resolveCircleVsOBB(
          ghost,
          w.x,
          w.y,
          w.width,
          w.height,
          (w.angleDeg * Math.PI) / 180,
          w.restitution ?? 0.9,
        );
        if (res.hit) {
          hitNormal = { x: res.nx, y: res.ny };
          break;
        }
      }
    }

    if (!hitNormal) {
      for (const bp of level.bumpers) {
        const res = resolveCircleVsCircle(ghost, bp.x, bp.y, bp.radius, bp.restitution ?? 1.18);
        if (res.hit) {
          hitNormal = { x: res.nx, y: res.ny };
          break;
        }
      }
    }

    // Stop preview cleanly if it enters either goal mouth
    const halfH = level.goal.openingHeight * 0.5;
    const inRightGoal =
      ghost.x >= level.goal.x + 8 &&
      ghost.x <= level.goal.x + level.goal.depth &&
      Math.abs(ghost.y - level.goal.y) < halfH - 4;
    const inLeftGoal =
      level.leftGoal !== undefined &&
      ghost.x <= level.leftGoal.x - 8 &&
      ghost.x >= level.leftGoal.x - level.leftGoal.depth &&
      Math.abs(ghost.y - level.leftGoal.y) < level.leftGoal.openingHeight * 0.5 - 4;
    if (inRightGoal || inLeftGoal) {
      if (teleported && postTeleportSegments) {
        postTeleportSegments.push({ x: ghost.x, y: ghost.y });
      } else {
        segments.push({ x: ghost.x, y: ghost.y });
      }
      break;
    }

    const moved = Math.hypot(ghost.x - prevX, ghost.y - prevY);
    totalDist += moved;

    if (teleported && postTeleportSegments) {
      postTeleportDist += moved;
      if (hitNormal || postTeleportDist >= maxPostTeleportDist) {
        postTeleportSegments.push({ x: ghost.x, y: ghost.y });
        break;
      }
    } else if (hitNormal) {
      if (!bounced) {
        bounced = true;
        bouncePoint = { x: ghost.x, y: ghost.y };
        bounceNormal = hitNormal;
        segments.push({ x: ghost.x, y: ghost.y });
      } else {
        segments.push({ x: ghost.x, y: ghost.y });
        break;
      }
    } else if (bounced) {
      postBounceDist += moved;
      if (postBounceDist >= maxPostDist) {
        segments.push({ x: ghost.x, y: ghost.y });
        break;
      }
    } else if (totalDist >= maxPreDist) {
      segments.push({ x: ghost.x, y: ghost.y });
      break;
    }
  }

  if (segments.length === 1) {
    segments.push({ x: ghost.x, y: ghost.y });
  }
  if (teleported && postTeleportSegments && postTeleportSegments.length === 1) {
    postTeleportSegments.push({ x: ghost.x, y: ghost.y });
  }

  return {
    segments,
    bouncePoint,
    bounceNormal,
    teleportEntry,
    teleportExit,
    teleportColorHex,
    postTeleportSegments,
  };
}
