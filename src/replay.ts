import { BossSwipePhase } from './types';

export interface ReplayImpact {
  kind: 'board' | 'wall' | 'bumper' | 'post' | 'goalie' | 'boss_swipe' | 'goal';
  x: number;
  y: number;
  nx: number;
  ny: number;
}

export interface ReplayBossSnapshot {
  x: number;
  y: number;
  phase: BossSwipePhase;
  swipeDirY: number;
  swipeProgress: number;
  enraged: boolean;
  hitFlashTimer: number;
}

export interface ReplayFrame {
  time: number;
  puckX: number;
  puckY: number;
  puckVx: number;
  puckVy: number;
  puckScored: boolean;
  movers: { x: number; y: number }[];
  boss: ReplayBossSnapshot | null;
  impacts: ReplayImpact[];
}

export const REPLAY_MAX_FRAMES = 240; // ~4 seconds at 60Hz
export const REPLAY_SLOWMO_SPEED = 0.35;

/**
 * Rolling shot frame recorder for Instant Replay highlights.
 */
export class ShotReplayRecorder {
  private frames: ReplayFrame[] = [];

  public reset(): void {
    this.frames = [];
  }

  public pushFrame(frame: ReplayFrame): void {
    this.frames.push(frame);
    if (this.frames.length > REPLAY_MAX_FRAMES) {
      this.frames.shift();
    }
  }

  public getFrameCount(): number {
    return this.frames.length;
  }

  /**
   * Returns a trimmed highlight clip focusing on the banking sequence and goal impact.
   * Caps at ~110 frames (~1.8s of game time -> ~5.1s max at 0.35x, typically ~2.5-3.8s).
   */
  public buildHighlightClip(): ReplayFrame[] {
    if (this.frames.length < 4) return [];
    const maxClipFrames = 105;
    const startIdx = Math.max(0, this.frames.length - maxClipFrames);
    return this.frames.slice(startIdx);
  }
}

export function lerpNumber(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}
