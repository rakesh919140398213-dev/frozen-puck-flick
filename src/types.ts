export interface Vec2 {
  x: number;
  y: number;
}

export interface RinkConfig {
  width: number;
  height: number;
  left: number;
  right: number;
  top: number;
  bottom: number;
  cornerRadius: number;
}

export type GoalSide = 'left' | 'right';
export type GameMode =
  | 'vs_ai'
  | 'vs_2p'
  | 'puzzle'
  | 'arcade'
  | 'daily'
  | 'endless'
  | 'tournament'
  | 'trickshot'
  | 'editor'
  | 'custom';
export type TurnOwner = 'player' | 'ai' | 'p1' | 'p2';
export type AiDifficulty = 'easy' | 'medium' | 'hard';
export type GraphicsQuality = 'ultra' | 'high';
export type CrowdReactionKind = 'none' | 'close_shot' | 'goal_cheer' | 'streak_roar' | 'hat_trick';

export type EndlessModifierId =
  | 'slippery_ice'
  | 'giant_bumpers'
  | 'twin_pucks'
  | 'wide_net'
  | 'narrow_net'
  | 'turbo_flick'
  | 'extra_shot';

export interface EndlessModifierDef {
  id: EndlessModifierId;
  name: string;
  shortLabel: string;
  description: string;
  icon: string;
  accentHex: string;
}

export type PuckSkinId =
  | 'classic_black'
  | 'glacial_frost'
  | 'solar_flare'
  | 'neon_cyber'
  | 'golden_trophy'
  | 'void_prism'
  | 'custom_neon';

export type TrailColorId =
  | 'ice_cyan'
  | 'ember_orange'
  | 'electric_violet'
  | 'emerald_neon'
  | 'solar_gold'
  | 'crimson_blaze';

export type TrailEffectId =
  | 'neon_ribbon'
  | 'ice_sparks'
  | 'plasma_rings'
  | 'frost_dust';

export type PuckDecalId =
  | 'none'
  | 'starburst'
  | 'cyber_grid'
  | 'lightning_bolt'
  | 'target_crosshair'
  | 'vortex';

export interface CustomPuckColors {
  primaryHex: string;
  glowHex: string;
  intensity: number;
}

export type DailyModifierId =
  | 'bank_only'
  | 'double_slick'
  | 'bumper_2x'
  | 'one_shot_par'
  | 'tiny_goal';

export interface DailyModifier {
  id: DailyModifierId;
  name: string;
  shortLabel: string;
  description: string;
  accentColor: number;
  textColor: string;
}

export interface DailyRecord {
  dateSeed: string;
  completed: boolean;
  bestShots: number;
  stars: number;
  score: number;
  modifierId: DailyModifierId;
}

export interface GoalConfig {
  x: number;
  y: number;
  openingHeight: number;
  depth: number;
  postRadius: number;
  side?: GoalSide;
}

export interface WallObstacle {
  x: number;
  y: number;
  width: number;
  height: number;
  angleDeg: number;
  restitution?: number;
  style?: 'defender' | 'steel';
}

export interface BumperObstacle {
  x: number;
  y: number;
  radius: number;
  restitution?: number;
}

export interface MovingObstacle {
  x: number;
  y: number;
  width: number;
  height: number;
  axis: 'x' | 'y';
  range: number;
  speed: number;
  phase: number;
  kind: 'goalie' | 'blocker';
}

export interface BossGoalieConfig {
  name: string;
  title: string;
  hp: number;
  x: number;
  y: number;
  width: number;
  height: number;
  minY: number;
  maxY: number;
  baseSpeed: number;
  enragedSpeed: number;
  swipeReachX: number;
  swipeReachY: number;
  swipeCooldown: number;
}

export type BossSwipePhase = 'idle' | 'telegraph' | 'swipe' | 'recover';

export interface BossGoalieState {
  x: number;
  y: number;
  vx: number;
  vy: number;
  targetY: number;
  hp: number;
  maxHp: number;
  phase: BossSwipePhase;
  phaseTimer: number;
  swipeCooldown: number;
  swipeDirY: number;
  swipeProgress: number;
  hitFlashTimer: number;
  enraged: boolean;
}

export interface BoostPad {
  x: number;
  y: number;
  width: number;
  height: number;
  dirX: number;
  dirY: number;
  accel: number;
}

export interface SlickPatch {
  x: number;
  y: number;
  width: number;
  height: number;
  speedBoost?: number;
  frictionScale?: number;
}

export interface TeleporterPortal {
  x: number;
  y: number;
  radius: number;
  exitAngleDeg?: number;
  speedScale?: number;
}

export interface TeleporterPair {
  id: string;
  colorHex: number;
  accentHex: string;
  a: TeleporterPortal;
  b: TeleporterPortal;
}

export interface LevelTierInfo {
  id: number;
  code: string;
  name: string;
  subtitle: string;
  startId: number;
  endId: number;
  accentHex: string;
}

export interface LevelDef {
  id: number;
  name: string;
  subtitle: string;
  par: number;
  maxShots: number;
  puckStart: Vec2;
  goal: GoalConfig;
  leftGoal?: GoalConfig;
  walls: WallObstacle[];
  bumpers: BumperObstacle[];
  movers: MovingObstacle[];
  boosts: BoostPad[];
  slickPatches?: SlickPatch[];
  teleporters?: TeleporterPair[];
  hint: string;
  minBounces?: number;
  isBoss?: boolean;
  bossConfig?: BossGoalieConfig;
  dailyDateSeed?: string;
  dailyModifier?: DailyModifier;
  globalFrictionScale?: number;
}

export interface LevelRecord {
  bestShots: number;
  stars: number;
}

export interface CustomLevelEntry {
  id: string;
  name: string;
  createdAt: number;
  level: LevelDef;
}

export interface SaveData {
  schemaVersion: number;
  unlockedLevel: number;
  records: Record<number, LevelRecord>;
  trickshotRecords: Record<number, LevelRecord>;
  customLevels: CustomLevelEntry[];
  frozenCupWins: number;
  muted: boolean;
  aiDifficulty: AiDifficulty;
  arcadeBestScore: number;
  dailyRecords: Record<string, DailyRecord>;
  equippedSkin: PuckSkinId;
  equippedTrail: TrailColorId;
  equippedTrailStyle: TrailEffectId;
  equippedDecal: PuckDecalId;
  customPuck: CustomPuckColors;
  endlessBestWave: number;
  graphicsQuality: GraphicsQuality;
}

export type ScreenMode = 'title' | 'playing' | 'level_clear' | 'out_of_shots' | 'all_clear' | 'gameover';

export type ArcadePowerupKind = 'splitter' | 'explosive';
export type GoaliePowerupKind = 'giant_pads' | 'magnetic_pull';
export type RinkPowerupKind = ArcadePowerupKind | GoaliePowerupKind;

export interface ActiveGoaliePowerup {
  kind: GoaliePowerupKind;
  owner: 'p1' | 'p2' | 'player';
  timeLeft: number;
  duration: number;
}

export interface RinkPowerupItem {
  id: number;
  kind: RinkPowerupKind;
  x: number;
  y: number;
  radius: number;
}

export interface PhysicsPowerupContext {
  moverHeightScales?: number[];
  tempPadWall?: WallObstacle | null;
  magneticTarget?: {
    x: number;
    y: number;
    strength: number;
    repelX?: number;
    repelY?: number;
  } | null;
}

export type ReplayCameraAngle = 'standard' | 'ice_chase' | 'crease_low' | 'net_orbit';

export interface GameStateSnapshot {
  screen: ScreenMode;
  mode: GameMode;
  aiDifficulty: AiDifficulty;
  turn: TurnOwner;
  playerScore: number;
  aiScore: number;
  winScore: number;
  aiThinking: boolean;
  level: number;
  levelName: string;
  score: number;
  shotsUsed: number;
  maxShots: number;
  par: number;
  lives: number;
  puckMoving: boolean;
  player: { x: number; y: number; vx: number; vy: number };
  totalStars: number;
  unlockedLevel: number;
  muted: boolean;
  graphicsQuality: GraphicsQuality;
  lastGoalWasBankShot: boolean;
  arcadeTimeLeft: number;
  arcadeBestScore: number;
  arcadeStage: number;
  arcadeStreak: number;
  arcadeMultiplier: number;
  arcadeMultiplierTimeLeft: number;
  activePowerupCount: number;
  extraPuckCount: number;
  neonDustCount: number;
  arenaAmbianceActive: boolean;
  dailyDateSeed: string;
  dailyModifier: DailyModifierId | null;
  dailyCompletedToday: boolean;
  isBossLevel: boolean;
  bossName: string;
  bossHp: number;
  bossMaxHp: number;
  bossSwipePhase: BossSwipePhase | null;
  minBounces: number;
  equippedSkin: PuckSkinId;
  equippedTrail: TrailColorId;
  equippedTrailStyle: TrailEffectId;
  equippedDecal: PuckDecalId;
  customPuck: CustomPuckColors;
  endlessWave: number;
  endlessBestWave: number;
  endlessLives: number;
  activeEndlessModifiers: EndlessModifierId[];
  endlessModifierChoiceOpen: boolean;
  p1Score: number;
  p2Score: number;
  p1GoalStreak: number;
  p2GoalStreak: number;
  endlessGoalStreak: number;
  hatTrickActive: boolean;
  hatTrickCount: number;
  rinkPowerupCount: number;
  activeGoaliePowerups: ActiveGoaliePowerup[];
  replayActive: boolean;
  replayCameraAngle: ReplayCameraAngle;
  // Dynamic Arena Crowd Audio state
  currentGoalStreak: number;
  lastCrowdReaction: CrowdReactionKind;
  crowdReactionCount: number;
  closeShotCount: number;
  // Arcade Tournament ("Frozen Cup") state
  tournamentRound: number;
  tournamentOpponent: string;
  tournamentCompletedRounds: number;
  frozenCupWins: number;
  cupCelebrationActive: boolean;
  // Trickshot Challenge & Community Level Editor state
  trickshotIndex: number;
  trickshotCount: number;
  teleporterWarpCount: number;
  editorActive: boolean;
  customLevelCount: number;
  confettiActiveCount: number;
  fireworkActiveCount: number;
}

export interface GameHandle {
  state: GameStateSnapshot;
  sim(seconds: number): void;
  pause(): void;
  resume(): void;
  loadLevel?(levelId: number): void;
  loadTrickshot?(trickshotId: number): void;
  setMode?(mode: GameMode): void;
  startTournamentMatch?(): void;
  triggerCupCelebration?(): void;
  openEditor?(): void;
  testCustomLevel?(): void;
  importLevelCode?(code: string): boolean;
  setAiDifficulty?(difficulty: AiDifficulty): void;
  setGraphicsQuality?(quality: GraphicsQuality): void;
  flick?(vx: number, vy: number): void;
  retry?(): void;
  openPuckLab?(): void;
  skipReplay?(): void;
  pickEndlessModifier?(index: number): void;
  openYouTubeContent?(id: string, contentType?: 'VIDEO' | 'PLAYABLE'): Promise<boolean>;
}

declare global {
  interface Window {
    game?: GameHandle;
  }
}
