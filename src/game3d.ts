import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { AI_DIFFICULTY_CONFIGS, AiShotPlan, nextAiDifficulty, planAiShot } from './ai';
import { Arena3D, rinkToWorldX, rinkToWorldZ, worldToRinkX, worldToRinkZ } from './arena3d';
import { audio } from './audio';
import {
  getCustomPuckColors,
  getEquippedDecal,
  getEquippedSkin,
  getEquippedTrail,
  getEquippedTrailStyle,
} from './customization';
import { computeDailyScore, generateDailyLevel, getTodayDateSeed } from './daily';
import {
  addEditorObject,
  cloneLevelDef,
  createBlankCustomLevel,
  decodeLevelShareCode,
  deleteEditorSelection,
  EditorSelection,
  EditorTool,
  getSelectionWorldPos,
  hitTestEditorObject,
  moveEditorSelection,
  sanitizeCustomLevelDef,
} from './editor';
import {
  drawEndlessModifierChoices,
  ENDLESS_STARTING_LIVES,
  generateEndlessWave,
  getEndlessModifierDef,
} from './endless';
import {
  ARCADE_DURATION,
  BOSS_LEVEL_ID,
  computeStars,
  createArcadeStage,
  LEVELS,
  PUCK_RADIUS,
  RINK,
  SHOWDOWN_2P_ARENA,
  VS_AI_ARENA,
  VS_AI_WIN_SCORE,
} from './levels';
import {
  CollisionEvent,
  computeAimPreview,
  createBossGoalieState,
  getMoverPose,
  MAX_FLICK_SPEED,
  MAX_PUCK_SPEED,
  MIN_FLICK_SPEED,
  PuckBody,
  stepBossGoalie,
  stepPuckPhysics,
} from './physics';
import {
  DEFAULT_SAVE,
  flushSaveData,
  isCoarsePointer,
  loadDailyRecordLocal,
  loadSaveData,
  persistDailyRecordLocal,
  persistSaveData,
  registerAutoSave,
} from './platform';
import {
  lerpNumber,
  REPLAY_SLOWMO_SPEED,
  ReplayFrame,
  ReplayImpact,
  ShotReplayRecorder,
} from './replay';
import { warmupShaders } from './shaderWarmup';
import { TOURNAMENT_ROUNDS } from './tournament';
import { TRICKSHOT_LEVELS } from './trickshots';
import {
  ActiveGoaliePowerup,
  AiDifficulty,
  ArcadePowerupKind,
  BossGoalieState,
  CrowdReactionKind,
  CustomLevelEntry,
  DailyRecord,
  EndlessModifierDef,
  EndlessModifierId,
  GameMode,
  GameStateSnapshot,
  GoaliePowerupKind,
  GraphicsQuality,
  LevelDef,
  PhysicsPowerupContext,
  PuckSkinId,
  ReplayCameraAngle,
  RinkPowerupItem,
  SaveData,
  ScreenMode,
  TrailColorId,
  TurnOwner,
  Vec2,
  WallObstacle,
} from './types';
import { GameUI } from './ui';
import { REWARD_IDS, YT_FEATURED_CONTENT, ytPlayables } from './ytPlayables';

interface ArcadePowerupItem {
  id: number;
  kind: ArcadePowerupKind;
  x: number;
  y: number;
  radius: number;
}

interface ExtraPuckState {
  body: PuckBody;
  bankCount: number;
  boostCd: { value: number };
}

const MAX_PULL_DIST = 195;
const MIN_PULL_DIST = 14;
const EXPLOSIVE_MULTIPLIER_DURATION = 10;
const GOALIE_PADS_DURATION = 14;
const MAGNETIC_PULL_DURATION = 12;
const GOALIE_POWERUP_RESPAWN_DELAY = 8.5;
const HAT_TRICK_DURATION = 4.2;
const POWERUP_RADIUS = 22;
const POWERUP_RESPAWN_DELAY = 7.5;
const MODE_CYCLE: GameMode[] = [
  'vs_ai',
  'tournament',
  'trickshot',
  'vs_2p',
  'puzzle',
  'arcade',
  'daily',
  'endless',
];

export class FrozenPuckGame3D {
  private canvas: HTMLCanvasElement;
  private renderer!: THREE.WebGLRenderer;
  private composer!: EffectComposer;
  private bloomPass!: UnrealBloomPass;
  private scene!: THREE.Scene;
  private camera!: THREE.PerspectiveCamera;
  private arena!: Arena3D;
  private ui!: GameUI;
  private timer = new THREE.Timer();

  private rafId = 0;
  private paused = false;
  private systemPaused = false;
  private visibilityPaused = false;
  private adPaused = false;
  private adBusy = false;
  private disposed = false;
  private lastSentBestScore = 0;
  private rewardedUsedThisStage = false;
  private pendingTransitionTimer = 0;
  private pendingTransitionFn: (() => void) | null = null;
  private unsubscribeYtAudio: (() => void) | null = null;
  private unsubscribeYtPause: (() => void) | null = null;
  private unsubscribeYtResume: (() => void) | null = null;

  // Raycaster for ice-plane drag aiming
  private raycaster = new THREE.Raycaster();
  private pointerNdc = new THREE.Vector2();
  private rayHit = new THREE.Vector3();

  // Save & mode state
  private saveData: SaveData = { ...DEFAULT_SAVE, records: {}, dailyRecords: {} };
  private screenMode: ScreenMode = 'title';
  private gameMode: GameMode = 'vs_ai';
  private aiDifficulty: AiDifficulty = 'medium';
  private graphicsQuality: GraphicsQuality = 'ultra';
  private level: LevelDef = VS_AI_ARENA;
  private levelIndex = 0;

  // VS AI & 2P Showdown state
  private turn: TurnOwner = 'player';
  private playerScore = 0;
  private aiScore = 0;
  private p1Score = 0;
  private p2Score = 0;
  private p1GoalStreak = 0;
  private p2GoalStreak = 0;
  private aiState: 'idle' | 'aiming' = 'idle';
  private aiAimTimer = 0;
  private aiAimDuration = 0.65;
  private aiPlan: AiShotPlan | null = null;
  private faceoffResetDelay = 0;
  private nextFaceoffTurn: TurnOwner = 'player';

  // Arcade state
  private arcadeScore = 0;
  private arcadeTimeLeft = ARCADE_DURATION;
  private arcadeStage = 1;
  private arcadeResetDelay = 0;
  private arcadeResetAdvancesStage = false;
  private arcadeLastTickSec = 6;
  private arcadeStreak = 0;
  private arcadeBestStreak = 0;
  private arcadeMultiplierTimer = 0;
  private arcadePowerups: ArcadePowerupItem[] = [];
  private arcadePowerupSpawnTimer = 0;
  private nextPowerupKind: ArcadePowerupKind = 'splitter';
  private nextPowerupId = 1;
  private extraPucks: ExtraPuckState[] = [];
  private arcadeShotScoredGoal = false;

  // Temporary Goalie Power-Ups (Endless Survival & 2P Showdown)
  private rinkPowerups: RinkPowerupItem[] = [];
  private goaliePowerupSpawnTimer = 0;
  private nextGoaliePowerupKind: GoaliePowerupKind = 'giant_pads';
  private activeGoaliePowerups: ActiveGoaliePowerup[] = [];
  private lastPowerupHudSec = -1;
  private readonly endlessTempPadWall: WallObstacle = {
    x: 108,
    y: 270,
    width: 28,
    height: 205,
    angleDeg: 0,
    restitution: 1.26,
    style: 'defender',
  };

  // Hat-Trick Celebration & Dynamic Crowd Audio state
  private endlessGoalStreak = 0;
  private currentGoalStreak = 0;
  private lastCrowdReaction: CrowdReactionKind = 'none';
  private crowdReactionCount = 0;
  private closeShotCount = 0;
  private shotNearMissTriggered = false;
  private shotPassedCloseToGoal = false;
  private hatTrickTimer = 0;
  private hatTrickAccentHex = 0xfacc15;
  private hatTrickBurstCooldown = 0;
  private hatTrickCount = 0;

  // Arcade Tournament ("Frozen Cup") state
  private tournamentRound = 0;
  private tournamentCompletedRounds = 0;
  private cupCelebrationTimer = 0;
  private cupFireworkCooldown = 0;
  private cupConfettiCooldown = 0;

  // Trickshot Challenge & Community Level Editor state
  private trickshotIndex = 0;
  private teleporterWarpCount = 0;
  private editorLevel: LevelDef = createBlankCustomLevel();
  private editorTool: EditorTool = 'select';
  private editorSelection: EditorSelection | null = null;
  private editorDragging = false;
  private editorPointerId: number | null = null;
  private activeCustomLevel: LevelDef | null = null;

  // Daily state
  private dailyDateSeed = getTodayDateSeed();
  private dailyResetDelay = 0;

  // Boss & Puzzle reset state
  private bossState: BossGoalieState | null = null;
  private bossResetDelay = 0;
  private puzzleResetDelay = 0;

  // Endless state
  private endlessWave = 1;
  private endlessLives = ENDLESS_STARTING_LIVES;
  private endlessRunSeed = 1;
  private endlessResetDelay = 0;
  private endlessResetAdvancesWave = false;
  private activeEndlessModifiers: EndlessModifierId[] = [];
  private endlessModifierChoices: EndlessModifierDef[] = [];
  private endlessModifierChoiceOpen = false;
  private endlessWaveCleared = false;
  private twinPuckSideSign = 1;

  // Puck & simulation state
  private puck: PuckBody = { x: 240, y: 270, vx: 420, vy: 280, radius: PUCK_RADIUS, scored: false };
  private puckTrail: Vec2[] = [];
  private shotsUsed = 0;
  private currentShotBankCount = 0;
  private lastGoalWasBankShot = false;
  private puckMoving = false;
  private simTime = 0;
  private leftGoalLampTimer = 0;
  private rightGoalLampTimer = 0;
  private goalCelebrateDelay = 0;
  private boostCd = { value: 0 };

  // Slow-Mo Instant Replay state
  private replayRecorder = new ShotReplayRecorder();
  private replayActive = false;
  private replayPendingDelay = 0;
  private replayPendingLabel = '';
  private replayPendingOpts: {
    cinematicAngles?: boolean;
    goalSide?: 'left' | 'right';
    goalX?: number;
    goalY?: number;
    celebrationBurstOnGoal?: boolean;
  } = {};
  private replayClip: ReplayFrame[] = [];
  private replayCursor = 0;
  private replayLastImpactFrame = -1;
  private replayOnComplete: (() => void) | null = null;
  private replayTrail: Vec2[] = [];
  private replayOrbitAngle = 0;
  private replayCinematicAngles = false;
  private replayCameraAngle: ReplayCameraAngle = 'standard';
  private replayGoalSide: 'left' | 'right' = 'right';
  private replayGoalWorld = new THREE.Vector3(8.8, 0.55, 0);
  private replayCelebrationOnGoal = false;
  private replayPostGoalHold = 0;
  private replayPostGoalElapsed = 0;
  private replayGoalImpactPlayed = false;
  private replayInterpPuck: Vec2 = { x: 480, y: 270 };

  // Pointer drag slingshot state
  private dragging = false;
  private activePointerId: number | null = null;
  private dragStartRink: Vec2 = { x: 0, y: 0 };
  private dragCurrentRink: Vec2 = { x: 0, y: 0 };

  // Keyboard & Gamepad aim state
  private kbAimActive = false;
  private kbAimAngle = 0;
  private kbAimPower = 0.68;
  private keysDown = new Set<string>();
  private prevGamepadFire = false;
  private prevGamepadRetry = false;

  // Smooth Camera, Swoops & Shake (dramatic 3/4 broadcast perspective)
  private camPos = new THREE.Vector3(0, 13.4, 20.2);
  private camTarget = new THREE.Vector3(0, 0.2, -0.5);
  private camShake = 0;
  private camIntroTimer = 0;
  private camGoalZoomTimer = 0;
  private camGoalFocus = new THREE.Vector3(8, 0.4, 0);

  private unregisterAutoSave: (() => void) | null = null;
  private boundResize = () => this.handleResize();
  private boundVisibility = () => this.handleVisibility();
  private boundKeyDown = (e: KeyboardEvent) => this.handleKeyDown(e);
  private boundKeyUp = (e: KeyboardEvent) => this.keysDown.delete(e.code);

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
  }

  public async boot(): Promise<void> {
    ytPlayables.installHealthHooks();

    // Register YouTube Playables system listeners immediately (never navigator.language)
    this.unsubscribeYtAudio = ytPlayables.onAudioEnabledChange((enabled) => {
      audio.setSystemAudioEnabled(enabled);
      this.ui?.updateMuteLabel(audio.isMuted(), audio.isSystemAudioEnabled());
      this.syncWindowState();
    });
    this.unsubscribeYtPause = ytPlayables.onPause(() => {
      this.systemPaused = true;
      this.syncSystemPauseState();
      void flushSaveData(this.saveData);
    });
    this.unsubscribeYtResume = ytPlayables.onResume(() => {
      this.systemPaused = false;
      this.syncSystemPauseState();
    });

    // Fetch cloud save and BCP-47 language in parallel with WebGL & 3D asset initialization
    const savePromise = loadSaveData(LEVELS.length);
    const langPromise = ytPlayables.getLanguage().then(() => {
      if (this.ui) {
        this.ui.syncSave(this.saveData, audio.isSystemAudioEnabled());
        this.syncHud();
      }
    });

    // Renderer configured for ultra-crisp 8K-grade HiDPI 3D (ACESFilmic + high-res PCF shadows)
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    const dpr = this.computeTargetDpr();
    this.renderer.setPixelRatio(dpr);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.04;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(40, window.innerWidth / Math.max(1, window.innerHeight), 0.2, 140);
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camTarget);

    // EffectComposer with selective UnrealBloomPass (half-res for silky 60fps) + OutputPass
    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);
    this.renderer.setSize(w, h, false);
    this.composer = new EffectComposer(this.renderer);
    this.composer.setPixelRatio(dpr);
    this.composer.setSize(w, h);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(Math.floor(w * 0.5), Math.floor(h * 0.5)),
      0.28, // crisp selective neon glow strength
      0.36, // tight radius
      1.18, // HDR threshold > 1.0 so reflective ice stays razor-sharp while neon/lamps bloom cleanly
    );
    this.bloomPass.enabled = this.graphicsQuality === 'ultra';
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(new OutputPass());

    // Build 3D Arena & load GLB models in parallel with cloud save loading
    this.arena = new Arena3D(this.scene);
    const [loadedSave] = await Promise.all([
      savePromise,
      this.arena.init(this.renderer),
    ]);
    void langPromise;

    this.saveData = loadedSave;
    this.lastSentBestScore = Math.max(0, Math.floor(this.saveData.arcadeBestScore || 0));
    this.aiDifficulty = this.saveData.aiDifficulty ?? 'medium';
    this.graphicsQuality = this.saveData.graphicsQuality ?? 'ultra';
    audio.setMuted(Boolean(this.saveData.muted));
    audio.setSystemAudioEnabled(ytPlayables.isAudioEnabled());
    if (this.bloomPass) {
      this.bloomPass.enabled = this.graphicsQuality === 'ultra';
    }

    this.arena.setFireworkBurstCallback((isGrand) => {
      audio.playFireworkBurst(isGrand);
    });
    this.arena.setGraphicsQuality(this.graphicsQuality);
    this.arena.applyPuckSkin(
      getEquippedSkin(this.saveData),
      getCustomPuckColors(this.saveData),
      getEquippedDecal(this.saveData),
    );

    // Setup Title demo rink
    this.setupTitleShowcase();

    // UI controller
    this.ui = new GameUI({
      onStartMode: (mode, levelId) => {
        audio.unlock();
        audio.playUiClick();
        this.startMode(mode, levelId);
      },
      onSelectDifficulty: (diff) => {
        audio.unlock();
        audio.playUiClick();
        this.setAiDifficulty(diff);
      },
      onCycleMode: () => {
        audio.unlock();
        audio.playUiClick();
        const idx = MODE_CYCLE.indexOf(this.gameMode);
        this.startMode(MODE_CYCLE[(idx + 1) % MODE_CYCLE.length], undefined, true);
      },
      onCycleDifficulty: () => {
        audio.unlock();
        audio.playUiClick();
        this.setAiDifficulty(nextAiDifficulty(this.aiDifficulty));
      },
      onRetry: () => {
        audio.unlock();
        audio.playUiClick();
        this.retryCurrent();
      },
      onToggleMute: () => {
        audio.unlock();
        const m = audio.toggleMute();
        this.saveData.muted = m;
        this.ui.updateMuteLabel(m, audio.isSystemAudioEnabled());
        persistSaveData(this.saveData);
      },
      onToggleGraphics: () => {
        audio.unlock();
        audio.playUiClick();
        const next: GraphicsQuality = this.graphicsQuality === 'ultra' ? 'high' : 'ultra';
        this.setGraphicsQuality(next);
      },
      onEquipSkin: (skinId) => {
        audio.unlock();
        audio.playUiClick();
        this.saveData.equippedSkin = skinId;
        this.arena.applyPuckSkin(
          skinId,
          getCustomPuckColors(this.saveData),
          getEquippedDecal(this.saveData),
        );
        persistSaveData(this.saveData);
        this.syncWindowState();
      },
      onEquipTrail: (trailId) => {
        audio.unlock();
        audio.playUiClick();
        this.saveData.equippedTrail = trailId;
        persistSaveData(this.saveData);
        this.syncWindowState();
      },
      onEquipTrailStyle: (styleId) => {
        audio.unlock();
        audio.playUiClick();
        this.saveData.equippedTrailStyle = styleId;
        persistSaveData(this.saveData);
        this.syncWindowState();
      },
      onEquipDecal: (decalId) => {
        audio.unlock();
        audio.playUiClick();
        this.saveData.equippedDecal = decalId;
        this.arena.applyPuckSkin(
          getEquippedSkin(this.saveData),
          getCustomPuckColors(this.saveData),
          decalId,
        );
        persistSaveData(this.saveData);
        this.syncWindowState();
      },
      onUpdateCustomPuck: (custom) => {
        audio.unlock();
        this.saveData.customPuck = { ...custom };
        this.saveData.equippedSkin = 'custom_neon';
        this.arena.applyPuckSkin(
          'custom_neon',
          this.saveData.customPuck,
          getEquippedDecal(this.saveData),
        );
        persistSaveData(this.saveData);
        this.syncWindowState();
      },
      onSkipReplay: () => {
        audio.playUiClick();
        this.skipReplay();
      },
      onBackToTitle: () => {
        audio.playUiClick();
        this.enterTitleScreen();
      },
      onPickEndlessModifier: (modifierId) => {
        audio.unlock();
        this.applyEndlessModifierChoice(modifierId);
      },
      onOpenEditor: () => {
        audio.unlock();
        audio.playUiClick();
        this.openLevelEditor();
      },
      onExitEditor: () => {
        audio.playUiClick();
        this.enterTitleScreen();
      },
      onBackToEditor: () => {
        audio.playUiClick();
        this.openLevelEditor(this.activeCustomLevel ?? this.editorLevel);
      },
      onEditorToolChange: (tool) => {
        audio.playUiClick();
        this.editorTool = tool;
      },
      onEditorRuleChange: (patch) => {
        if (patch.name !== undefined) {
          this.editorLevel.name = patch.name.slice(0, 32) || 'My Trickshot';
        }
        if (patch.par !== undefined) {
          this.editorLevel.par = Math.max(1, Math.min(6, patch.par));
          if (this.editorLevel.maxShots < this.editorLevel.par) {
            this.editorLevel.maxShots = this.editorLevel.par;
          }
        }
        if (patch.maxShots !== undefined) {
          this.editorLevel.maxShots = Math.max(this.editorLevel.par, Math.min(12, patch.maxShots));
        }
        if (patch.minBounces !== undefined) {
          this.editorLevel.minBounces = Math.max(0, Math.min(5, patch.minBounces));
        }
        this.ui.syncEditorHud(this.editorLevel, this.editorSelection);
      },
      onEditorTestPlay: () => {
        audio.unlock();
        audio.playUiClick();
        this.testPlayCustomLevel();
      },
      onEditorClearNew: () => {
        audio.playUiClick();
        this.editorLevel = createBlankCustomLevel('My Trickshot');
        this.editorSelection = null;
        this.rebuildEditorArena();
        this.ui.showToast('NEW BLANK RINK', 'Select a tool below to place obstacles!', 1.4);
      },
      onEditorMutateSelected: (action) => {
        audio.playUiClick();
        this.mutateEditorSelected(action);
      },
      onEditorSaveCurrent: () => {
        audio.playUiClick();
        this.saveCurrentEditorLevel();
      },
      onEditorImportCode: (code, playNow) => {
        audio.unlock();
        audio.playUiClick();
        return this.importEditorCode(code, playNow);
      },
      onEditorLoadSaved: (entry, playNow) => {
        audio.unlock();
        audio.playUiClick();
        this.loadSavedCustomLevel(entry, playNow);
      },
      onEditorDeleteSaved: (id) => {
        audio.playUiClick();
        this.deleteSavedCustomLevel(id);
      },
      onEditorGetCurrentLevel: () => cloneLevelDef(this.editorLevel),
      onOpenFeaturedContent: YT_FEATURED_CONTENT.id.trim()
        ? () => {
            void ytPlayables.openYTContent(
              YT_FEATURED_CONTENT.id,
              YT_FEATURED_CONTENT.contentType,
            );
          }
        : undefined,
    });
    this.ui.setPuckTemplate(this.arena.getPuckTemplate());
    this.ui.syncSave(this.saveData, audio.isSystemAudioEnabled());

    // Async WebGL2 shader warm-up behind loading gate
    try {
      await warmupShaders({
        renderer: this.renderer,
        scene: this.scene,
        camera: this.camera,
        composer: this.composer,
      });
    } catch {
      ytPlayables.logWarning();
    }

    // Listeners & auto-save
    this.bindInputListeners();
    window.addEventListener('resize', this.boundResize);
    document.addEventListener('visibilitychange', this.boundVisibility);
    window.addEventListener('keydown', this.boundKeyDown);
    window.addEventListener('keyup', this.boundKeyUp);
    this.canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      ytPlayables.logWarning();
    });
    this.unregisterAutoSave = registerAutoSave(() => this.saveData);

    this.handleResize();
    this.registerWindowHandle();

    // Render initial frame and notify YouTube firstFrameReady() BEFORE gameReady()
    try {
      this.composer.render();
    } catch {
      ytPlayables.logWarning();
    }
    ytPlayables.notifyFirstFrameReady();

    // Open Title Screen & lift loading gate so game is visibly interactable before gameReady()
    this.ui.showTitle(true);
    this.ui.setGateReady();

    // Sync initial visibility state
    this.visibilityPaused = Boolean(document.hidden);
    if (this.visibilityPaused) {
      this.syncSystemPauseState();
    }

    // Start render loop and fire gameReady() on next painted frame
    this.timer.reset();
    this.rafId = requestAnimationFrame((now) => {
      this.loop(now);
      if (!this.disposed) {
        ytPlayables.notifyGameReady();
      }
    });
  }

  private isEffectivelyPaused(): boolean {
    return this.paused || this.systemPaused || this.visibilityPaused || this.adPaused;
  }

  private syncSystemPauseState(): void {
    const sysPaused = this.systemPaused || this.visibilityPaused || this.adPaused;
    audio.setSystemPaused(sysPaused);
    this.ui?.setSystemPaused(sysPaused);
    if (sysPaused) {
      this.dragging = false;
      this.activePointerId = null;
      this.editorDragging = false;
      this.editorPointerId = null;
      this.keysDown.clear();
      this.arena?.updateAimPreview(null, this.puck.x, this.puck.y, 1, 0, 0);
    } else {
      this.timer.reset();
    }
  }

  private scheduleTransition(delaySec: number, fn: () => void): void {
    this.pendingTransitionTimer = Math.max(0.01, delaySec);
    this.pendingTransitionFn = fn;
  }

  private clearPendingTransition(): void {
    this.pendingTransitionTimer = 0;
    this.pendingTransitionFn = null;
  }

  private submitBestScoreIfImproved(force = false): void {
    const best = Math.max(0, Math.floor(this.saveData.arcadeBestScore || 0));
    if (best > 0 && (force || best > this.lastSentBestScore)) {
      this.lastSentBestScore = best;
      void ytPlayables.sendScore(best);
    }
  }

  private async runWithInterstitial(after: () => void): Promise<void> {
    if (ytPlayables.isInPlayablesEnv() && !this.adBusy) {
      this.adBusy = true;
      this.adPaused = true;
      this.syncSystemPauseState();
      try {
        await ytPlayables.requestInterstitialAd();
      } finally {
        this.adPaused = false;
        this.adBusy = false;
        this.syncSystemPauseState();
      }
    }
    if (!this.disposed) {
      after();
    }
  }

  private async runRewardedAd(rewardId: string, onEarned: () => void): Promise<void> {
    if (!ytPlayables.isInPlayablesEnv() || this.adBusy) {
      return;
    }
    this.adBusy = true;
    this.adPaused = true;
    this.syncSystemPauseState();
    let earned = false;
    try {
      earned = await ytPlayables.requestRewardedAd(rewardId);
    } finally {
      this.adPaused = false;
      this.adBusy = false;
      this.syncSystemPauseState();
    }
    if (this.disposed) return;
    if (earned) {
      onEarned();
    } else {
      this.ui.setResultActionsDisabled(false);
      this.ui.showToast('AD UNAVAILABLE', 'No reward earned — try again later.', 1.8);
    }
  }

  private setupTitleShowcase(): void {
    this.screenMode = 'title';
    this.level = LEVELS[0];
    this.arena.buildLevel(this.level);
    this.puck = { x: 250, y: 230, vx: 440, vy: 295, radius: PUCK_RADIUS, scored: false };
    this.puckTrail = [];
    this.arena.syncPowerups([]);
    this.arena.syncExtraPucks([], getEquippedSkin(this.saveData));
  }

  private enterTitleScreen(): void {
    this.clearPendingTransition();
    this.cancelReplay();
    this.ui.closeAllModals();
    this.ui.hideHatTrickBanner();
    this.endlessModifierChoiceOpen = false;
    this.endlessModifierChoices = [];
    this.endlessWaveCleared = false;
    this.rewardedUsedThisStage = false;
    this.faceoffResetDelay = 0;
    this.arcadeResetDelay = 0;
    this.dailyResetDelay = 0;
    this.bossResetDelay = 0;
    this.puzzleResetDelay = 0;
    this.endlessResetDelay = 0;
    this.goalCelebrateDelay = 0;
    this.p1GoalStreak = 0;
    this.p2GoalStreak = 0;
    this.endlessGoalStreak = 0;
    this.currentGoalStreak = 0;
    this.hatTrickTimer = 0;
    this.hatTrickBurstCooldown = 0;
    this.cupCelebrationTimer = 0;
    this.arena.setCupTrophyVisible(false);
    this.arena.setEditorMode(false);
    this.editorDragging = false;
    this.editorPointerId = null;
    this.ui.showEditorHud(false);
    this.rinkPowerups = [];
    this.activeGoaliePowerups = [];
    this.arena.syncActiveGoaliePowerups({});
    audio.stopIceScrape();
    this.arena.clearParticles();
    this.setupTitleShowcase();
    this.ui.syncSave(this.saveData, audio.isSystemAudioEnabled());
    this.ui.showTitle(true);
    this.syncWindowState();
  }

  public startMode(mode: GameMode, levelId?: number, skipLadder = false): void {
    if (mode === 'editor') {
      this.openLevelEditor();
      return;
    }
    this.clearPendingTransition();
    this.cancelReplay();
    this.ui.closeAllModals();
    this.ui.hideHatTrickBanner();
    this.ui.showEditorHud(false);
    this.arena.setEditorMode(false);
    this.editorDragging = false;
    this.editorPointerId = null;
    this.ui.showTitle(false);
    this.gameMode = mode;
    this.screenMode = 'playing';
    this.rewardedUsedThisStage = false;

    // Cleanly reset all cross-mode timers & transient state
    this.faceoffResetDelay = 0;
    this.arcadeResetDelay = 0;
    this.dailyResetDelay = 0;
    this.bossResetDelay = 0;
    this.puzzleResetDelay = 0;
    this.endlessResetDelay = 0;
    this.goalCelebrateDelay = 0;
    this.aiState = 'idle';
    this.aiPlan = null;
    this.endlessModifierChoiceOpen = false;
    this.endlessModifierChoices = [];
    this.endlessWaveCleared = false;
    this.p1GoalStreak = 0;
    this.p2GoalStreak = 0;
    this.endlessGoalStreak = 0;
    this.currentGoalStreak = 0;
    this.hatTrickTimer = 0;
    this.hatTrickBurstCooldown = 0;
    this.cupCelebrationTimer = 0;
    this.arena.setCupTrophyVisible(false);
    this.rinkPowerups = [];
    this.activeGoaliePowerups = [];
    this.lastPowerupHudSec = -1;
    this.nextGoaliePowerupKind = 'giant_pads';
    this.arena.syncActiveGoaliePowerups({});
    audio.stopIceScrape();
    audio.startArenaAmbiance();

    if (mode === 'vs_ai') {
      this.playerScore = 0;
      this.aiScore = 0;
      this.turn = 'player';
      this.kbAimAngle = 0;
      this.loadLevelDef(VS_AI_ARENA);
    } else if (mode === 'tournament') {
      this.tournamentRound = 0;
      this.tournamentCompletedRounds = 0;
      this.playerScore = 0;
      this.aiScore = 0;
      this.turn = 'player';
      this.kbAimAngle = 0;
      this.loadLevelDef(TOURNAMENT_ROUNDS[0].arena);
      if (skipLadder) {
        const round = TOURNAMENT_ROUNDS[0];
        this.ui.showToast(
          `${round.badgeIcon} ${round.roundTitle}`,
          `vs ${round.opponentName} · First to ${round.winScore} goals!`,
          1.8,
        );
      } else {
        this.showTournamentLadderModal(false);
      }
    } else if (mode === 'trickshot') {
      const targetId = levelId ?? 1;
      const idx = Math.max(0, TRICKSHOT_LEVELS.findIndex((l) => l.id === targetId));
      this.trickshotIndex = idx;
      const lvl = TRICKSHOT_LEVELS[idx];
      this.loadLevelDef(lvl);
      const tags: string[] = [];
      if (lvl.teleporters && lvl.teleporters.length > 0) tags.push('Ice Teleporters');
      if (lvl.minBounces) tags.push(`${lvl.minBounces}+ Bank Shot`);
      this.ui.showToast(
        `TRICKSHOT ${lvl.id}/${TRICKSHOT_LEVELS.length}: ${lvl.name.toUpperCase()}`,
        tags.length > 0 ? tags.join(' · ') : lvl.subtitle,
        1.9,
      );
    } else if (mode === 'vs_2p') {
      this.p1Score = 0;
      this.p2Score = 0;
      this.turn = 'p1';
      this.nextFaceoffTurn = 'p1';
      this.kbAimAngle = 0;
      this.loadLevelDef(SHOWDOWN_2P_ARENA);
      this.spawnGoaliePowerup();
      this.goaliePowerupSpawnTimer = 6.5;
      this.ui.showToast('2P SHOWDOWN', 'Player 1 (Blue) goes first · Collect glowing goalie power-ups!', 1.8);
    } else if (mode === 'arcade') {
      this.arcadeScore = 0;
      this.arcadeTimeLeft = ARCADE_DURATION;
      this.arcadeStage = 1;
      this.arcadeStreak = 0;
      this.arcadeBestStreak = 0;
      this.arcadeMultiplierTimer = 0;
      this.arcadeLastTickSec = 6;
      this.arcadePowerups = [];
      this.extraPucks = [];
      this.arcadePowerupSpawnTimer = 1.6;
      this.loadLevelDef(createArcadeStage(1));
      this.ui.showToast('60s BANK-SHOT ARCADE', 'Bounce off boards, walls, or bumpers to score!', 1.8);
    } else if (mode === 'daily') {
      this.dailyDateSeed = getTodayDateSeed();
      const dailyLvl = generateDailyLevel(this.dailyDateSeed);
      this.loadLevelDef(dailyLvl);
      if (dailyLvl.dailyModifier) {
        this.ui.showToast(
          `DAILY: ${dailyLvl.dailyModifier.shortLabel}`,
          dailyLvl.dailyModifier.description,
          2.0,
        );
      }
    } else if (mode === 'endless') {
      this.endlessWave = 1;
      this.endlessLives = ENDLESS_STARTING_LIVES;
      this.endlessRunSeed = Math.floor(Date.now() % 100000);
      this.activeEndlessModifiers = [];
      this.loadLevelDef(generateEndlessWave(1, this.endlessRunSeed, this.activeEndlessModifiers));
      this.spawnGoaliePowerup();
      this.goaliePowerupSpawnTimer = GOALIE_POWERUP_RESPAWN_DELAY;
      this.ui.showToast('ENDLESS SURVIVAL', 'Clear waves, pick modifier cards & grab rink power-ups!', 1.8);
    } else if (mode === 'custom') {
      const target = sanitizeCustomLevelDef(this.activeCustomLevel ?? this.editorLevel) ?? createBlankCustomLevel();
      this.activeCustomLevel = cloneLevelDef(target);
      this.loadLevelDef(this.activeCustomLevel);
      this.ui.showToast(
        `🛠️ ${target.name.toUpperCase()}`,
        target.minBounces ? `Requires ${target.minBounces}+ bank bounce(s) · Par ${target.par}` : `Custom Trickshot · Par ${target.par}`,
        1.7,
      );
    } else {
      const targetId = levelId ?? Math.min(this.saveData.unlockedLevel, LEVELS.length);
      const idx = Math.max(0, LEVELS.findIndex((l) => l.id === targetId));
      this.levelIndex = idx;
      this.loadLevelDef(LEVELS[idx]);
      if (LEVELS[idx].isBoss && LEVELS[idx].bossConfig) {
        const bc = LEVELS[idx].bossConfig;
        this.ui.showToast(
          `BOSS STAGE: ${bc.name}`,
          `Score ${bc.hp} goals to defeat the ${bc.title}!`,
          2.2,
        );
      } else if (LEVELS[idx].minBounces) {
        this.ui.showToast(
          `STAGE ${LEVELS[idx].id}: ${LEVELS[idx].name.toUpperCase()}`,
          `Requires at least ${LEVELS[idx].minBounces} bank bounce(s) to score!`,
          1.9,
        );
      }
    }

    this.syncHud();
    this.syncWindowState();
  }

  private showTournamentLadderModal(afterWin: boolean): void {
    const round = TOURNAMENT_ROUNDS[this.tournamentRound] ?? TOURNAMENT_ROUNDS[0];
    this.ui.showTournamentLadderModal({
      title: afterWin ? `ROUND ${this.tournamentRound} CLEARED!` : '🏆 FROZEN CUP TOURNAMENT',
      subtitle: afterWin
        ? `Next up: ${round.roundTitle} vs ${round.opponentName} (${round.rinkModifier})`
        : 'Defeat 4 escalating AI rivals to hoist the Frozen Cup trophy!',
      currentRound: this.tournamentRound,
      completedRounds: this.tournamentCompletedRounds,
      cupWins: this.saveData.frozenCupWins ?? 0,
      primaryLabel: afterWin ? `PLAY ${round.roundTitle}` : `START ${round.roundTitle}`,
      onPrimary: () => {
        if (afterWin) {
          void this.runWithInterstitial(() => this.startCurrentTournamentMatch());
        } else {
          this.startCurrentTournamentMatch();
        }
      },
      onMenu: () => this.enterTitleScreen(),
    });
  }

  public startCurrentTournamentMatch(): void {
    this.ui.hideTournamentModal();
    this.cupCelebrationTimer = 0;
    this.arena.setCupTrophyVisible(false);
    this.screenMode = 'playing';
    this.playerScore = 0;
    this.aiScore = 0;
    this.currentGoalStreak = 0;
    this.turn = 'player';
    this.aiState = 'idle';
    this.aiPlan = null;
    this.kbAimAngle = 0;
    const round = TOURNAMENT_ROUNDS[this.tournamentRound] ?? TOURNAMENT_ROUNDS[0];
    this.loadLevelDef(round.arena);
    this.ui.showToast(
      `${round.badgeIcon} ${round.roundTitle}`,
      `vs ${round.opponentName} · First to ${round.winScore} goals!`,
      1.8,
    );
    this.syncHud();
    this.syncWindowState();
  }

  private loadLevelDef(lvl: LevelDef): void {
    this.level = lvl;
    this.shotsUsed = 0;
    this.currentShotBankCount = 0;
    this.lastGoalWasBankShot = false;
    this.puckMoving = false;
    this.goalCelebrateDelay = 0;
    this.leftGoalLampTimer = 0;
    this.rightGoalLampTimer = 0;
    this.dragging = false;
    this.kbAimActive = false;
    this.puckTrail = [];
    this.extraPucks = [];
    this.arcadePowerups = [];
    this.rinkPowerups = [];
    this.bossResetDelay = 0;
    this.puzzleResetDelay = 0;
    this.endlessWaveCleared = false;
    this.rewardedUsedThisStage = false;
    this.camGoalZoomTimer = 0;
    if (this.screenMode === 'playing') {
      this.camIntroTimer = 0.85;
    }

    if (lvl.isBoss && lvl.bossConfig) {
      this.bossState = createBossGoalieState(lvl.bossConfig);
    } else {
      this.bossState = null;
    }

    this.puck = {
      x: lvl.puckStart.x,
      y: lvl.puckStart.y,
      vx: 0,
      vy: 0,
      radius: PUCK_RADIUS,
      scored: false,
      teleportCooldown: 0,
    };

    this.arena.clearParticles();
    this.arena.buildLevel(lvl);
    this.arena.syncPowerups([]);
    this.arena.syncActiveGoaliePowerups(this.buildPhysicsPowerupContext());
    this.arena.syncExtraPucks([], getEquippedSkin(this.saveData));
    this.arena.updateAimPreview(null, this.puck.x, this.puck.y, 1, 0, 0);
    this.ui.setBottomTip(lvl.hint);
  }

  public setAiDifficulty(diff: AiDifficulty): void {
    this.aiDifficulty = diff;
    this.saveData.aiDifficulty = diff;
    this.ui.setSelectedDifficulty(diff);
    persistSaveData(this.saveData);
    this.syncHud();
    this.syncWindowState();
  }

  public retryCurrent(): void {
    this.clearPendingTransition();
    this.cancelReplay();
    this.ui.hideResultModal();
    this.ui.hideModifierModal();
    this.ui.hideTournamentModal();
    if (this.gameMode === 'vs_ai') {
      this.startMode('vs_ai');
    } else if (this.gameMode === 'tournament') {
      this.startCurrentTournamentMatch();
    } else if (this.gameMode === 'trickshot') {
      this.screenMode = 'playing';
      this.loadLevelDef(TRICKSHOT_LEVELS[this.trickshotIndex]);
      this.syncHud();
      this.syncWindowState();
    } else if (this.gameMode === 'custom') {
      this.screenMode = 'playing';
      const target = sanitizeCustomLevelDef(this.activeCustomLevel ?? this.editorLevel) ?? createBlankCustomLevel();
      this.activeCustomLevel = cloneLevelDef(target);
      this.loadLevelDef(this.activeCustomLevel);
      this.syncHud();
      this.syncWindowState();
    } else if (this.gameMode === 'vs_2p') {
      this.startMode('vs_2p');
    } else if (this.gameMode === 'arcade') {
      this.startMode('arcade');
    } else if (this.gameMode === 'daily') {
      this.startMode('daily');
    } else if (this.gameMode === 'endless') {
      this.startMode('endless');
    } else {
      this.screenMode = 'playing';
      this.loadLevelDef(LEVELS[this.levelIndex]);
      this.syncHud();
      this.syncWindowState();
    }
  }

  // --- Community Trickshot 3D Level Editor ---
  public openLevelEditor(initialLevel?: LevelDef): void {
    this.clearPendingTransition();
    this.cancelReplay();
    this.ui.closeAllModals();
    this.ui.hideHatTrickBanner();
    this.cupCelebrationTimer = 0;
    this.arena.setCupTrophyVisible(false);
    this.gameMode = 'editor';
    this.screenMode = 'playing';
    this.dragging = false;
    this.editorDragging = false;
    this.editorPointerId = null;
    this.puckMoving = false;
    audio.stopIceScrape();
    audio.startArenaAmbiance();

    if (initialLevel) {
      this.editorLevel = cloneLevelDef(initialLevel);
    }
    this.editorTool = 'select';
    this.editorSelection = null;
    this.ui.setEditorActiveTool('select');
    this.ui.showEditorHud(true);
    this.arena.setEditorMode(true);
    this.rebuildEditorArena();
    this.ui.showToast('🛠️ 3D LEVEL EDITOR', 'Tap a tool below to place objects or drag them on the ice!', 1.8);
    this.syncWindowState();
  }

  private rebuildEditorArena(): void {
    this.level = this.editorLevel;
    this.puck = {
      x: this.editorLevel.puckStart.x,
      y: this.editorLevel.puckStart.y,
      vx: 0,
      vy: 0,
      radius: PUCK_RADIUS,
      scored: false,
      teleportCooldown: 0,
    };
    this.puckTrail = [];
    this.arena.buildLevel(this.editorLevel);
    this.arena.syncPowerups([]);
    this.arena.syncExtraPucks([], getEquippedSkin(this.saveData));
    this.arena.updateAimPreview(null, this.puck.x, this.puck.y, 1, 0, 0);
    this.syncEditorVisualOverlay();
    this.ui.syncEditorHud(this.editorLevel, this.editorSelection);
  }

  private syncEditorVisualOverlay(): void {
    const selPos = getSelectionWorldPos(this.editorLevel, this.editorSelection);
    let patrol: { x: number; y: number; axis: 'x' | 'y'; range: number } | null = null;
    if (this.editorSelection?.kind === 'mover') {
      const m = this.editorLevel.movers[this.editorSelection.index];
      if (m) {
        patrol = { x: m.x, y: m.y, axis: m.axis, range: m.range };
      }
    }
    this.arena.updateEditorOverlay(selPos, patrol);
  }

  private mutateEditorSelected(action: string): void {
    const sel = this.editorSelection;
    if (!sel) return;
    if (action === 'delete') {
      if (deleteEditorSelection(this.editorLevel, sel)) {
        this.editorSelection = null;
        this.rebuildEditorArena();
      }
      return;
    }

    if (sel.kind === 'goal') {
      if (action === 'goal_narrow') {
        this.editorLevel.goal.openingHeight = Math.max(82, this.editorLevel.goal.openingHeight - 10);
      } else if (action === 'goal_wide') {
        this.editorLevel.goal.openingHeight = Math.min(150, this.editorLevel.goal.openingHeight + 10);
      }
    } else if (sel.kind === 'bumper') {
      const b = this.editorLevel.bumpers[sel.index];
      if (b) {
        if (action === 'bumper_small') b.radius = Math.max(16, b.radius - 4);
        if (action === 'bumper_big') b.radius = Math.min(40, b.radius + 4);
      }
    } else if (sel.kind === 'wall') {
      const w = this.editorLevel.walls[sel.index];
      if (w) {
        if (action === 'wall_rot_ccw') w.angleDeg = (w.angleDeg - 15 + 360) % 360;
        if (action === 'wall_rot_cw') w.angleDeg = (w.angleDeg + 15) % 360;
        if (action === 'wall_short') w.width = Math.max(50, w.width - 20);
        if (action === 'wall_long') w.width = Math.min(340, w.width + 20);
        if (action === 'wall_style') {
          w.style = w.style === 'steel' ? 'defender' : 'steel';
          w.restitution = w.style === 'steel' ? 0.96 : 0.92;
        }
      }
    } else if (sel.kind === 'teleporter_a' || sel.kind === 'teleporter_b') {
      const tp = this.editorLevel.teleporters?.[sel.index];
      if (tp) {
        const cur = tp.b.exitAngleDeg ?? 0;
        if (action === 'tp_rot_ccw') tp.b.exitAngleDeg = (cur - 15 + 360) % 360;
        if (action === 'tp_rot_cw') tp.b.exitAngleDeg = (cur + 15) % 360;
      }
    } else if (sel.kind === 'mover') {
      const m = this.editorLevel.movers[sel.index];
      if (m) {
        if (action === 'mover_axis') {
          m.axis = m.axis === 'y' ? 'x' : 'y';
          const tmp = m.width;
          m.width = m.height;
          m.height = tmp;
        }
        if (action === 'mover_range_dec') m.range = Math.max(25, m.range - 15);
        if (action === 'mover_range_inc') m.range = Math.min(155, m.range + 15);
        if (action === 'mover_spd_dec') m.speed = Math.max(0.6, Math.round((m.speed - 0.3) * 10) / 10);
        if (action === 'mover_spd_inc') m.speed = Math.min(4.2, Math.round((m.speed + 0.3) * 10) / 10);
        if (action === 'mover_kind') m.kind = m.kind === 'goalie' ? 'blocker' : 'goalie';
      }
    } else if (sel.kind === 'slick') {
      const s = this.editorLevel.slickPatches?.[sel.index];
      if (s) {
        if (action === 'slick_wide') s.width = s.width >= 300 ? 120 : s.width + 40;
        if (action === 'slick_tall') s.height = s.height >= 140 ? 48 : s.height + 24;
      }
    }
    this.rebuildEditorArena();
  }

  public testPlayCustomLevel(): void {
    const clean = sanitizeCustomLevelDef(this.editorLevel) ?? createBlankCustomLevel();
    this.activeCustomLevel = cloneLevelDef(clean);
    this.startMode('custom');
  }

  private saveCurrentEditorLevel(): void {
    const clean = sanitizeCustomLevelDef(this.editorLevel) ?? createBlankCustomLevel();
    if (!this.saveData.customLevels) this.saveData.customLevels = [];
    const existingIdx = this.saveData.customLevels.findIndex(
      (e) => e.name.toLowerCase() === clean.name.toLowerCase(),
    );
    const entry: CustomLevelEntry = {
      id: existingIdx >= 0 ? this.saveData.customLevels[existingIdx].id : `custom_${Date.now().toString(36)}`,
      name: clean.name,
      createdAt: Date.now(),
      level: cloneLevelDef(clean),
    };
    if (existingIdx >= 0) {
      this.saveData.customLevels[existingIdx] = entry;
    } else {
      this.saveData.customLevels.unshift(entry);
      if (this.saveData.customLevels.length > 24) {
        this.saveData.customLevels.length = 24;
      }
    }
    persistSaveData(this.saveData);
    this.ui.syncSave(this.saveData);
    this.ui.showToast('PUZZLE SAVED!', `"${entry.name}" saved to My Custom Levels`, 1.6);
    this.syncWindowState();
  }

  public importEditorCode(code: string, playNow = false): boolean {
    const decoded = decodeLevelShareCode(code);
    if (!decoded) return false;
    this.editorLevel = cloneLevelDef(decoded);
    this.editorSelection = null;
    if (playNow) {
      this.activeCustomLevel = cloneLevelDef(decoded);
      this.startMode('custom');
    } else {
      this.openLevelEditor(this.editorLevel);
      this.ui.showToast('PUZZLE IMPORTED!', `"${decoded.name}" loaded in the 3D Editor`, 1.6);
    }
    return true;
  }

  private loadSavedCustomLevel(entry: CustomLevelEntry, playNow: boolean): void {
    const cloned = cloneLevelDef(entry.level);
    this.editorLevel = cloned;
    this.editorSelection = null;
    if (playNow) {
      this.activeCustomLevel = cloneLevelDef(cloned);
      this.startMode('custom');
    } else {
      this.openLevelEditor(cloned);
      this.ui.showToast('LOADED IN EDITOR', `Editing "${entry.name}"`, 1.4);
    }
  }

  private deleteSavedCustomLevel(id: string): void {
    if (!this.saveData.customLevels) return;
    this.saveData.customLevels = this.saveData.customLevels.filter((e) => e.id !== id);
    persistSaveData(this.saveData);
    this.ui.syncSave(this.saveData);
    this.syncWindowState();
  }

  private bindInputListeners(): void {
    this.canvas.addEventListener('pointerdown', (e) => {
      audio.unlock();
      if (this.screenMode !== 'playing' || this.ui.isModalOpen()) return;

      // Community 3D Level Editor pointer interactions
      if (this.gameMode === 'editor') {
        const hit = this.raycastIce(e.clientX, e.clientY);
        if (!hit) return;

        if (this.editorTool === 'delete') {
          const target = hitTestEditorObject(this.editorLevel, hit.x, hit.y);
          if (target && deleteEditorSelection(this.editorLevel, target)) {
            audio.playUiClick();
            this.editorSelection = null;
            this.rebuildEditorArena();
          }
          return;
        }

        if (this.editorTool === 'select') {
          const target = hitTestEditorObject(this.editorLevel, hit.x, hit.y);
          this.editorSelection = target;
          this.syncEditorVisualOverlay();
          this.ui.syncEditorHud(this.editorLevel, this.editorSelection);
          if (target) {
            audio.playUiClick();
            this.editorDragging = true;
            this.editorPointerId = e.pointerId;
            try {
              this.canvas.setPointerCapture(e.pointerId);
            } catch {
              // Ignore synthetic events
            }
          }
          return;
        }

        // Placement tool: add new object at clicked ice point and allow immediate dragging
        const created = addEditorObject(this.editorLevel, this.editorTool, hit.x, hit.y);
        if (created) {
          audio.playUiClick();
          this.editorSelection = created;
          this.rebuildEditorArena();
          this.editorDragging = true;
          this.editorPointerId = e.pointerId;
          try {
            this.canvas.setPointerCapture(e.pointerId);
          } catch {
            // Ignore synthetic events
          }
        }
        return;
      }

      if (this.replayActive) {
        this.skipReplay();
        return;
      }
      if (!this.canPlayerAim()) return;

      const hit = this.raycastIce(e.clientX, e.clientY);
      if (!hit) return;
      this.dragging = true;
      this.activePointerId = e.pointerId;
      this.dragStartRink = { x: hit.x, y: hit.y };
      this.dragCurrentRink = { x: hit.x, y: hit.y };
      this.kbAimActive = false;
      try {
        this.canvas.setPointerCapture(e.pointerId);
      } catch {
        // Ignore synthetic events without active pointerId
      }
    });

    this.canvas.addEventListener('pointermove', (e) => {
      if (this.gameMode === 'editor') {
        if (!this.editorDragging || !this.editorSelection) return;
        if (this.editorPointerId !== null && e.pointerId !== this.editorPointerId) return;
        const hit = this.raycastIce(e.clientX, e.clientY);
        if (!hit) return;
        moveEditorSelection(this.editorLevel, this.editorSelection, hit.x, hit.y);
        this.rebuildEditorArena();
        return;
      }

      if (!this.dragging || (this.activePointerId !== null && e.pointerId !== this.activePointerId)) {
        return;
      }
      const hit = this.raycastIce(e.clientX, e.clientY);
      if (!hit) return;
      this.dragCurrentRink = { x: hit.x, y: hit.y };
    });

    const releaseDrag = (e: PointerEvent) => {
      if (this.gameMode === 'editor') {
        if (this.editorPointerId === null || e.pointerId === this.editorPointerId) {
          this.editorDragging = false;
          this.editorPointerId = null;
        }
        return;
      }

      if (!this.dragging || (this.activePointerId !== null && e.pointerId !== this.activePointerId)) {
        return;
      }
      this.dragging = false;
      this.activePointerId = null;
      this.arena.updateAimPreview(null, this.puck.x, this.puck.y, 1, 0, 0);

      const dx = this.dragStartRink.x - this.dragCurrentRink.x;
      const dy = this.dragStartRink.y - this.dragCurrentRink.y;
      const pull = Math.hypot(dx, dy);
      if (pull >= MIN_PULL_DIST && this.canPlayerAim()) {
        const power01 = Math.min(1, (pull - MIN_PULL_DIST) / (MAX_PULL_DIST - MIN_PULL_DIST));
        const speed = MIN_FLICK_SPEED + (MAX_FLICK_SPEED - MIN_FLICK_SPEED) * power01;
        this.firePuck((dx / pull) * speed, (dy / pull) * speed, power01);
      }
    };

    this.canvas.addEventListener('pointerup', releaseDrag);
    this.canvas.addEventListener('pointercancel', releaseDrag);
  }

  private raycastIce(clientX: number, clientY: number): Vec2 | null {
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    this.pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointerNdc, this.camera);
    if (this.raycaster.ray.intersectPlane(this.arena.icePlane, this.rayHit)) {
      return {
        x: worldToRinkX(this.rayHit.x),
        y: worldToRinkZ(this.rayHit.z),
      };
    }
    return null;
  }

  private handleKeyDown(e: KeyboardEvent): void {
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;

    this.keysDown.add(e.code);
    if (this.screenMode === 'title' && (e.code === 'Space' || e.code === 'Enter')) {
      e.preventDefault();
      audio.unlock();
      this.startMode('vs_ai');
      return;
    }
    if (this.replayActive && (e.code === 'Space' || e.code === 'Escape' || e.code === 'Enter')) {
      e.preventDefault();
      this.skipReplay();
      return;
    }
    if (this.screenMode !== 'playing' || this.ui.isModalOpen()) return;

    if (this.gameMode === 'editor') {
      if ((e.code === 'Delete' || e.code === 'Backspace') && this.editorSelection) {
        e.preventDefault();
        this.mutateEditorSelected('delete');
      }
      return;
    }

    if (e.code === 'KeyR') {
      this.retryCurrent();
      return;
    }
    if (e.code === 'KeyM') {
      const m = audio.toggleMute();
      this.saveData.muted = m;
      this.ui.updateMuteLabel(m, audio.isSystemAudioEnabled());
      persistSaveData(this.saveData);
      return;
    }
    if ((e.code === 'Space' || e.code === 'Enter') && this.canPlayerAim()) {
      e.preventDefault();
      audio.unlock();
      const speed = MIN_FLICK_SPEED + (MAX_FLICK_SPEED - MIN_FLICK_SPEED) * this.kbAimPower;
      this.firePuck(Math.cos(this.kbAimAngle) * speed, Math.sin(this.kbAimAngle) * speed, this.kbAimPower);
    }
  }

  private canPlayerAim(): boolean {
    if (this.screenMode !== 'playing') return false;
    if (this.endlessModifierChoiceOpen || this.cupCelebrationTimer > 0) return false;
    if (this.puckMoving || this.puck.scored) return false;
    if (this.replayActive || this.replayPendingDelay > 0) return false;
    if (this.goalCelebrateDelay > 0 || this.faceoffResetDelay > 0 || this.arcadeResetDelay > 0 || this.dailyResetDelay > 0 || this.bossResetDelay > 0 || this.puzzleResetDelay > 0 || this.endlessResetDelay > 0) {
      return false;
    }
    if ((this.gameMode === 'vs_ai' || this.gameMode === 'tournament') && this.turn !== 'player') return false;
    return true;
  }

  public firePuck(vx: number, vy: number, power01?: number): void {
    const turboActive =
      this.gameMode === 'endless' && this.activeEndlessModifiers.includes('turbo_flick');
    const rawSpd = Math.hypot(vx, vy) * (turboActive ? 1.25 : 1);
    const clampedSpd = Math.min(MAX_PUCK_SPEED, Math.max(MIN_FLICK_SPEED, rawSpd));
    const origSpd = Math.hypot(vx, vy);
    const scale = origSpd > 0.01 ? clampedSpd / origSpd : 1;
    this.puck.vx = vx * scale;
    this.puck.vy = vy * scale;
    this.puck.scored = false;
    this.puck.hitBackNet = false;
    this.puck.teleportCooldown = 0;
    this.puckMoving = true;
    this.currentShotBankCount = 0;
    this.shotNearMissTriggered = false;
    this.shotPassedCloseToGoal = false;
    this.arcadeShotScoredGoal = false;
    this.puckTrail = [{ x: this.puck.x, y: this.puck.y }];
    this.replayRecorder.reset();

    if (
      this.gameMode !== 'vs_ai' &&
      this.gameMode !== 'tournament' &&
      this.gameMode !== 'vs_2p' &&
      this.gameMode !== 'arcade'
    ) {
      this.shotsUsed += 1;
    }

    // Endless Twin Pucks modifier: launch a bonus second puck at a sharp angle
    if (this.gameMode === 'endless' && this.activeEndlessModifiers.includes('twin_pucks')) {
      const baseAng = Math.atan2(this.puck.vy, this.puck.vx);
      const offset = 0.13 * this.twinPuckSideSign;
      this.twinPuckSideSign *= -1;
      const twinSpd = clampedSpd * 0.94;
      this.extraPucks.push({
        body: {
          x: this.puck.x,
          y: this.puck.y,
          vx: Math.cos(baseAng + offset) * twinSpd,
          vy: Math.sin(baseAng + offset) * twinSpd,
          radius: PUCK_RADIUS,
          scored: false,
        },
        bankCount: 0,
        boostCd: { value: 0 },
      });
      this.arena.syncExtraPucks(
        this.extraPucks.map((e) => ({ x: e.body.x, y: e.body.y })),
        getEquippedSkin(this.saveData),
      );
      audio.playPuckSplit();
    }

    const p01 = power01 ?? Math.min(1, (clampedSpd - MIN_FLICK_SPEED) / (MAX_FLICK_SPEED - MIN_FLICK_SPEED));
    audio.playFlick(p01);
    this.arena.triggerPuckFlick(this.puck.vx, this.puck.vy, p01);
    if (p01 > 0.55) {
      this.arena.spawnShockwave(this.puck.x, this.puck.y, turboActive ? 0xfb923c : 0x38bdf8, 1.55 + p01 * 0.85, 0.28);
    }
    this.arena.spawnIceSpray(
      this.puck.x,
      this.puck.y,
      -this.puck.vx / clampedSpd,
      -this.puck.vy / clampedSpd,
      turboActive ? 24 : 16,
      turboActive ? 0xfb923c : 0xe0f2fe,
      0.75 + p01 * 0.65,
    );
    this.arena.updateAimPreview(null, this.puck.x, this.puck.y, 1, 0, 0);
    this.syncHud();
  }

  private loop(now: number): void {
    if (this.disposed) return;
    this.rafId = requestAnimationFrame((t) => this.loop(t));
    this.timer.update(now);
    const dt = Math.min(0.05, this.timer.getDelta());

    if (!this.isEffectivelyPaused()) {
      this.stepSimulation(dt);
      this.updateCamera(dt);
      this.ui.tickToast(dt);
      this.composer.render();
    }
  }

  public stepSimulation(dt: number): void {
    this.simTime += dt;
    if (this.pendingTransitionTimer > 0) {
      this.pendingTransitionTimer -= dt;
      if (this.pendingTransitionTimer <= 0 && this.pendingTransitionFn) {
        const fn = this.pendingTransitionFn;
        this.pendingTransitionFn = null;
        fn();
      }
    }
    if (this.leftGoalLampTimer > 0) this.leftGoalLampTimer = Math.max(0, this.leftGoalLampTimer - dt);
    if (this.rightGoalLampTimer > 0) this.rightGoalLampTimer = Math.max(0, this.rightGoalLampTimer - dt);
    if (this.camShake > 0) this.camShake = Math.max(0, this.camShake - dt * 3.5);
    if (this.camIntroTimer > 0) this.camIntroTimer = Math.max(0, this.camIntroTimer - dt);
    if (this.camGoalZoomTimer > 0) this.camGoalZoomTimer = Math.max(0, this.camGoalZoomTimer - dt);
    if (this.cupCelebrationTimer > 0) {
      this.cupCelebrationTimer = Math.max(0, this.cupCelebrationTimer - dt);
      if (this.bloomPass) {
        this.bloomPass.strength = THREE.MathUtils.lerp(this.bloomPass.strength, 0.34, Math.min(1, dt * 6));
      }
      if (this.cupFireworkCooldown > 0) {
        this.cupFireworkCooldown -= dt;
      } else {
        this.cupFireworkCooldown = 0.46 + Math.random() * 0.24;
        const isGrand = Math.random() < 0.45;
        this.arena.launchStadiumFirework(isGrand);
        audio.playFireworkLaunch();
        // Occasional ice-level golden spark fountain around the rising trophy
        if (Math.random() < 0.55) {
          const bx = 320 + Math.random() * 320;
          const by = 150 + Math.random() * 240;
          this.arena.spawnShockwave(bx, by, 0xfacc15, 4.4, 0.58);
        }
      }
      if (this.cupConfettiCooldown > 0) {
        this.cupConfettiCooldown -= dt;
      } else {
        this.cupConfettiCooldown = 2.6;
        this.arena.fireConfettiCannons(32);
        audio.playConfettiCannonBlast();
      }
    }
    if (this.hatTrickTimer > 0) {
      this.hatTrickTimer = Math.max(0, this.hatTrickTimer - dt);
      if (this.bloomPass && this.cupCelebrationTimer <= 0) {
        this.bloomPass.strength = THREE.MathUtils.lerp(this.bloomPass.strength, 0.42, Math.min(1, dt * 6));
      }
      if (this.hatTrickBurstCooldown > 0) {
        this.hatTrickBurstCooldown -= dt;
      } else if (this.hatTrickTimer > 1.0 && this.cupCelebrationTimer <= 0) {
        this.hatTrickBurstCooldown = 0.65;
        const bx = 240 + Math.random() * 480;
        const by = 130 + Math.random() * 280;
        this.arena.spawnIceSpray(bx, by, 0, -1, 24, 0xfacc15, 1.35);
        this.arena.spawnIceSpray(bx, by, 0, 1, 18, this.hatTrickAccentHex, 1.25);
      }
    } else if (
      this.cupCelebrationTimer <= 0 &&
      this.bloomPass &&
      Math.abs(this.bloomPass.strength - 0.28) > 0.004
    ) {
      this.bloomPass.strength = THREE.MathUtils.lerp(this.bloomPass.strength, 0.28, Math.min(1, dt * 4));
    }

    // 1. Live 3D Title Showcase
    if (this.screenMode === 'title') {
      const events = stepPuckPhysics(this.puck, this.level, RINK, dt, this.simTime, this.boostCd);
      const spd = Math.hypot(this.puck.vx, this.puck.vy);
      if (spd < 240 || this.puck.scored) {
        this.puck.scored = false;
        this.puck.x = 240;
        this.puck.y = 180 + Math.sin(this.simTime) * 120;
        this.puck.vx = 480;
        this.puck.vy = (Math.cos(this.simTime * 1.3) >= 0 ? 1 : -1) * 320;
        this.puckTrail = [];
      }
      for (const ev of events) {
        if (ev.kind === 'board' || ev.kind === 'post') {
          this.arena.spawnIceSpray(ev.x, ev.y, ev.nx, ev.ny, 10, 0xe0f2fe, 0.8);
        }
      }
      this.pushTrailPoint(this.puck.x, this.puck.y);
      this.arena.updateTrail(
        this.puckTrail,
        getEquippedTrail(this.saveData),
        false,
        getEquippedTrailStyle(this.saveData),
        dt,
      );
      this.arena.updateFrame(
        dt,
        this.simTime,
        this.puck.x,
        this.puck.y,
        this.puck.vx,
        this.puck.vy,
        this.level,
        null,
        0,
        0,
      );
      return;
    }

    // 1b. Live 3D Community Level Editor preview
    if (this.gameMode === 'editor') {
      this.arena.updateTrail([], getEquippedTrail(this.saveData), false, getEquippedTrailStyle(this.saveData), dt);
      this.arena.updateFrame(
        dt,
        this.simTime,
        this.editorLevel.puckStart.x,
        this.editorLevel.puckStart.y,
        0,
        0,
        this.editorLevel,
        null,
        0,
        0,
      );
      this.syncWindowState();
      return;
    }

    // 2. Slow-Mo Instant Replay playback
    if (this.replayActive) {
      this.stepReplayPlayback(dt);
      return;
    }

    if (this.replayPendingDelay > 0) {
      this.replayPendingDelay -= dt;
      if (this.replayPendingDelay <= 0) {
        this.beginReplayPlayback();
        return;
      }
    }

    // 3. Keyboard / Gamepad Aiming
    this.pollKeyboardAndGamepad(dt);

    // 4. Mode Timers & Pending Resets
    if (this.gameMode === 'arcade' && this.screenMode === 'playing') {
      this.stepArcadeTimers(dt);
    }
    if (
      (this.gameMode === 'vs_2p' || this.gameMode === 'endless') &&
      this.screenMode === 'playing' &&
      !this.endlessModifierChoiceOpen
    ) {
      this.stepGoaliePowerups(dt);
    }
    if (this.faceoffResetDelay > 0) {
      this.faceoffResetDelay -= dt;
      if (this.faceoffResetDelay <= 0) {
        this.resetVsAiFaceoff();
      }
    }
    if (this.arcadeResetDelay > 0) {
      this.arcadeResetDelay -= dt;
      if (this.arcadeResetDelay <= 0 && this.screenMode === 'playing') {
        if (this.arcadeResetAdvancesStage) {
          this.arcadeStage += 1;
          this.loadLevelDef(createArcadeStage(this.arcadeStage));
          this.arcadePowerupSpawnTimer = 1.4;
        } else {
          this.resetPuckToStart();
        }
        this.syncHud();
      }
    }
    if (this.dailyResetDelay > 0) {
      this.dailyResetDelay -= dt;
      if (this.dailyResetDelay <= 0 && this.screenMode === 'playing') {
        this.resetPuckToStart();
      }
    }
    if (this.bossResetDelay > 0) {
      this.bossResetDelay -= dt;
      if (this.bossResetDelay <= 0 && this.screenMode === 'playing') {
        this.resetPuckToStart();
      }
    }
    if (this.puzzleResetDelay > 0) {
      this.puzzleResetDelay -= dt;
      if (this.puzzleResetDelay <= 0 && this.screenMode === 'playing') {
        this.resetPuckToStart();
      }
    }
    if (this.endlessResetDelay > 0) {
      this.endlessResetDelay -= dt;
      if (this.endlessResetDelay <= 0 && this.screenMode === 'playing') {
        if (this.endlessResetAdvancesWave) {
          this.openEndlessModifierPicker();
        } else {
          this.resetPuckToStart();
        }
        this.syncHud();
      }
    }
    if (this.goalCelebrateDelay > 0) {
      this.goalCelebrateDelay -= dt;
      if (this.goalCelebrateDelay <= 0) {
        if (this.gameMode === 'trickshot') {
          this.finishTrickshotGoal();
        } else if (this.gameMode === 'custom') {
          this.finishCustomGoal();
        } else {
          this.finishPuzzleGoal();
        }
      }
    }

    // 5. VS AI & Tournament AI Turn Brain
    if (
      (this.gameMode === 'vs_ai' || this.gameMode === 'tournament') &&
      this.screenMode === 'playing' &&
      this.turn === 'ai' &&
      !this.puckMoving &&
      this.faceoffResetDelay <= 0 &&
      this.cupCelebrationTimer <= 0 &&
      !this.ui.isModalOpen()
    ) {
      this.stepAiTurn(dt);
    }

    // 6. Boss Goalie AI Step
    if (this.bossState && this.level.bossConfig && this.bossState.hp > 0) {
      const bRes = stepBossGoalie(
        this.bossState,
        this.level.bossConfig,
        this.puck,
        RINK,
        dt,
        this.simTime,
      );
      if (bRes.startedWindup) audio.playBossSwipeWindup();
    }

    // Build active goalie power-up physics context (Giant Blocking Pads & Magnetic Puck Pull)
    const powerupCtx = this.buildPhysicsPowerupContext();

    // 7. Main Puck Physics & Collisions
    const frameImpacts: ReplayImpact[] = [];
    if (this.puckMoving) {
      const events = stepPuckPhysics(
        this.puck,
        this.level,
        RINK,
        dt,
        this.simTime,
        this.boostCd,
        this.bossState,
        powerupCtx,
      );
      this.handleCollisionEvents(events, this.puck, false, frameImpacts);

      // Arcade or Goalie powerup pickups
      if (this.gameMode === 'arcade' && !this.puck.scored) {
        this.checkPowerupPickups(this.puck);
      } else if ((this.gameMode === 'vs_2p' || this.gameMode === 'endless') && !this.puck.scored) {
        this.checkGoaliePowerupPickups(this.puck);
      }

      const spd = Math.hypot(this.puck.vx, this.puck.vy);
      // Dynamic Crowd Close-Shot / Near-Miss detection near the goalmouth
      if (!this.puck.scored && !this.shotNearMissTriggered) {
        const targetGoal =
          (this.gameMode === 'vs_ai' || this.gameMode === 'tournament') && this.turn === 'ai' && this.level.leftGoal
            ? this.level.leftGoal
            : this.gameMode === 'vs_2p' && this.turn === 'p2' && this.level.leftGoal
              ? this.level.leftGoal
              : this.level.goal;
        const dxGoal = Math.abs(this.puck.x - targetGoal.x);
        const dyGoal = Math.abs(this.puck.y - targetGoal.y);
        const mouthHalf = targetGoal.openingHeight * 0.5;
        const inDangerZone = dxGoal < 72 && dyGoal < mouthHalf + 54;
        if (inDangerZone && spd > 160) {
          this.shotPassedCloseToGoal = true;
        } else if (this.shotPassedCloseToGoal && (!inDangerZone || spd < 120)) {
          this.triggerCloseShotReaction(Math.min(1, Math.max(0.58, spd / 720)));
        }
      }

      audio.updateIceScrape(spd / MAX_FLICK_SPEED, false);
      this.pushTrailPoint(this.puck.x, this.puck.y);

      // Record frame for Slow-Mo Instant Replay
      this.replayRecorder.pushFrame({
        time: this.simTime,
        puckX: this.puck.x,
        puckY: this.puck.y,
        puckVx: this.puck.vx,
        puckVy: this.puck.vy,
        puckScored: this.puck.scored,
        movers: this.level.movers.map((m) => {
          const p = getMoverPose(m, this.simTime);
          return { x: p.x, y: p.y };
        }),
        boss: this.bossState
          ? {
              x: this.bossState.x,
              y: this.bossState.y,
              phase: this.bossState.phase,
              swipeDirY: this.bossState.swipeDirY,
              swipeProgress: this.bossState.swipeProgress,
              enraged: this.bossState.enraged,
              hitFlashTimer: this.bossState.hitFlashTimer,
            }
          : null,
        impacts: frameImpacts,
      });

      if (spd < 10 && !this.puck.scored) {
        this.puckMoving = false;
        audio.updateIceScrape(0, false);
        this.onPuckStopped();
      }
    } else {
      audio.updateIceScrape(0, false);
    }

    // 8. Extra Splitter / Twin Pucks
    if (this.extraPucks.length > 0) {
      for (let i = this.extraPucks.length - 1; i >= 0; i--) {
        const ep = this.extraPucks[i];
        const evs = stepPuckPhysics(ep.body, this.level, RINK, dt, this.simTime, ep.boostCd, null, powerupCtx);
        this.handleCollisionEvents(evs, ep.body, true, []);
        if (this.gameMode === 'endless' && !ep.body.scored) {
          this.checkGoaliePowerupPickups(ep.body);
        }
        if (Math.hypot(ep.body.vx, ep.body.vy) < 12 || ep.body.scored) {
          this.extraPucks.splice(i, 1);
        }
      }
      this.arena.syncExtraPucks(
        this.extraPucks.map((e) => ({ x: e.body.x, y: e.body.y })),
        getEquippedSkin(this.saveData),
      );
      if (
        this.extraPucks.length === 0 &&
        this.gameMode === 'endless' &&
        !this.puckMoving &&
        !this.puck.scored &&
        !this.endlessWaveCleared
      ) {
        this.checkEndlessOutOfShots();
      }
    }

    // 9. Update 3D Aim Preview
    const isRedAim = this.gameMode === 'vs_2p' && this.turn === 'p2';
    if (this.dragging && this.canPlayerAim()) {
      const dx = this.dragStartRink.x - this.dragCurrentRink.x;
      const dy = this.dragStartRink.y - this.dragCurrentRink.y;
      const pull = Math.hypot(dx, dy);
      if (pull >= MIN_PULL_DIST) {
        const power01 = Math.min(1, (pull - MIN_PULL_DIST) / (MAX_PULL_DIST - MIN_PULL_DIST));
        const ux = dx / pull;
        const uy = dy / pull;
        const preview = computeAimPreview(
          this.puck.x,
          this.puck.y,
          ux,
          uy,
          power01,
          PUCK_RADIUS,
          this.level,
          RINK,
        );
        this.arena.updateAimPreview(preview, this.puck.x, this.puck.y, ux, uy, power01, isRedAim);
      } else {
        this.arena.updateAimPreview(null, this.puck.x, this.puck.y, 1, 0, 0);
      }
    } else if (this.kbAimActive && this.canPlayerAim()) {
      const ux = Math.cos(this.kbAimAngle);
      const uy = Math.sin(this.kbAimAngle);
      const preview = computeAimPreview(
        this.puck.x,
        this.puck.y,
        ux,
        uy,
        this.kbAimPower,
        PUCK_RADIUS,
        this.level,
        RINK,
      );
      this.arena.updateAimPreview(preview, this.puck.x, this.puck.y, ux, uy, this.kbAimPower, isRedAim);
    }

    // 10. Sync 3D Arena Visuals
    const hotStreak =
      (this.gameMode === 'arcade' && (this.arcadeStreak >= 2 || this.arcadeMultiplierTimer > 0)) ||
      this.hatTrickTimer > 0;
    this.arena.syncActiveGoaliePowerups(powerupCtx);
    this.arena.updateTrail(
      this.puckTrail,
      getEquippedTrail(this.saveData),
      hotStreak,
      getEquippedTrailStyle(this.saveData),
      dt,
    );
    this.arena.updateFrame(
      dt,
      this.simTime,
      this.puck.x,
      this.puck.y,
      this.puck.vx,
      this.puck.vy,
      this.level,
      this.bossState,
      this.leftGoalLampTimer,
      this.rightGoalLampTimer,
      undefined,
      this.hatTrickTimer,
      this.hatTrickAccentHex,
    );
    this.syncWindowState();
  }

  private handleCollisionEvents(
    events: CollisionEvent[],
    body: PuckBody,
    isExtra: boolean,
    frameImpacts: ReplayImpact[],
  ): void {
    for (const ev of events) {
      const spd01 = Math.min(1, ev.impactSpeed / 900);
      if (ev.kind === 'board' || ev.kind === 'wall') {
        if (!isExtra) {
          this.currentShotBankCount += 1;
          this.arena.triggerPuckImpact(spd01, ev.nx, ev.ny);
        }
        audio.playWallHit(spd01);
        const isStaticWall = ev.kind === 'wall' && !ev.isMover && ev.obstacleIndex !== undefined;
        if (isStaticWall && ev.obstacleIndex !== undefined) {
          this.arena.triggerWallHit(ev.obstacleIndex);
          const isSteel = this.level.walls[ev.obstacleIndex]?.style === 'steel';
          this.arena.spawnIceSpray(
            ev.x,
            ev.y,
            ev.nx,
            ev.ny,
            isSteel ? 18 : 14,
            isSteel ? 0x7dd3fc : 0xe0f2fe,
            0.85 + spd01 * 0.7,
          );
          if (spd01 > 0.18) {
            this.arena.spawnShockwave(
              ev.x,
              ev.y,
              isSteel ? 0x38bdf8 : 0xbae6fd,
              2.2 + spd01 * 1.15,
              0.36,
              ev.nx,
              ev.ny,
            );
          }
        } else {
          this.arena.triggerBoardImpact(spd01);
          this.arena.spawnIceSpray(ev.x, ev.y, ev.nx, ev.ny, 14, 0xe0f2fe, 0.8 + spd01 * 0.6);
          if (spd01 > 0.2) {
            this.arena.spawnShockwave(
              ev.x,
              ev.y,
              0x7dd3fc,
              2.1 + spd01 * 1.1,
              0.34,
              ev.nx,
              ev.ny,
            );
          }
          if (spd01 > 0.65) {
            this.camShake = Math.max(this.camShake, 0.16 * spd01);
          }
        }
        frameImpacts.push({ kind: ev.kind, x: ev.x, y: ev.y, nx: ev.nx, ny: ev.ny });
      } else if (ev.kind === 'bumper') {
        if (!isExtra) {
          this.currentShotBankCount += 1;
          this.arena.triggerPuckImpact(Math.min(1, spd01 + 0.35), ev.nx, ev.ny);
        }
        if (ev.obstacleIndex !== undefined) this.arena.triggerBumperPop(ev.obstacleIndex);
        if (this.arcadeMultiplierTimer > 0) {
          audio.playExplosiveBumper();
          this.camShake = Math.max(this.camShake, 0.35);
          this.arena.spawnIceSpray(ev.x, ev.y, ev.nx, ev.ny, 24, 0xf97316, 1.4);
          this.arena.spawnShockwave(ev.x, ev.y, 0xf97316, 3.3, 0.44);
        } else {
          audio.playBumperHit(spd01);
          this.arena.spawnIceSpray(ev.x, ev.y, ev.nx, ev.ny, 18, 0xfde047, 1.1);
          this.arena.spawnShockwave(ev.x, ev.y, 0xfde047, 2.9, 0.4);
        }
        frameImpacts.push({ kind: 'bumper', x: ev.x, y: ev.y, nx: ev.nx, ny: ev.ny });
      } else if (ev.kind === 'post') {
        if (!isExtra) {
          this.arena.triggerPuckImpact(Math.min(1, spd01 + 0.25), ev.nx, ev.ny);
          if (!body.scored) {
            this.triggerCloseShotReaction(Math.max(0.72, spd01));
          }
        }
        audio.playPostPing(spd01);
        this.arena.spawnIceSpray(ev.x, ev.y, ev.nx, ev.ny, 16, 0xfef08a, 1.1);
        this.arena.spawnShockwave(ev.x, ev.y, 0xfef08a, 2.4, 0.34);
        frameImpacts.push({ kind: 'post', x: ev.x, y: ev.y, nx: ev.nx, ny: ev.ny });
      } else if (ev.kind === 'teleport') {
        const col = ev.colorHex ?? 0x22d3ee;
        audio.playTeleporterWarp();
        if (ev.portalId) this.arena.triggerTeleporterPulse(ev.portalId);
        this.arena.spawnIceSpray(ev.x, ev.y, -ev.nx, -ev.ny, 22, col, 1.25);
        this.arena.spawnShockwave(ev.x, ev.y, col, 3.0, 0.42);
        if (ev.exitX !== undefined && ev.exitY !== undefined) {
          this.arena.spawnIceSpray(ev.exitX, ev.exitY, ev.nx, ev.ny, 24, col, 1.35);
          this.arena.spawnShockwave(ev.exitX, ev.exitY, col, 3.4, 0.46);
        }
        if (!isExtra) {
          this.teleporterWarpCount += 1;
          this.puckTrail = [{ x: body.x, y: body.y }];
          this.arena.triggerPuckImpact(0.65, ev.nx, ev.ny);
        }
      } else if (ev.kind === 'goalie') {
        if (!isExtra) this.arena.triggerPuckImpact(spd01, ev.nx, ev.ny);
        audio.playGoalieHit(spd01);
        this.arena.spawnIceSpray(ev.x, ev.y, ev.nx, ev.ny, 14, 0xbae6fd, 0.95);
        frameImpacts.push({ kind: 'goalie', x: ev.x, y: ev.y, nx: ev.nx, ny: ev.ny });
      } else if (ev.kind === 'boss_swipe') {
        if (!isExtra) this.arena.triggerPuckImpact(1.0, ev.nx, ev.ny);
        audio.playBossSwipeDeflect();
        this.camShake = Math.max(this.camShake, 0.48);
        this.arena.spawnIceSpray(ev.x, ev.y, ev.nx, ev.ny, 26, 0xf43f5e, 1.45);
        this.arena.spawnShockwave(ev.x, ev.y, 0xf43f5e, 3.6, 0.45);
        frameImpacts.push({ kind: 'boss_swipe', x: ev.x, y: ev.y, nx: ev.nx, ny: ev.ny });
      } else if (ev.kind === 'boost') {
        audio.playBoost();
        this.arena.spawnIceSpray(ev.x, ev.y, ev.nx, ev.ny, 12, 0x22d3ee, 1.15);
        this.arena.spawnShockwave(ev.x, ev.y, 0x22d3ee, 2.2, 0.32);
      } else if (ev.kind === 'slick') {
        audio.playSlickGlide();
      } else if (ev.kind === 'goal') {
        frameImpacts.push({ kind: 'goal', x: ev.x, y: ev.y, nx: ev.nx, ny: ev.ny });
        this.onGoalScored(ev.goalSide ?? 'right', isExtra);
      }
    }
  }

  private triggerCloseShotReaction(intensity01: number): void {
    if (this.shotNearMissTriggered) return;
    this.shotNearMissTriggered = true;
    this.closeShotCount += 1;
    this.crowdReactionCount += 1;
    this.lastCrowdReaction = 'close_shot';
    audio.playCrowdCloseShot(intensity01);
    this.arena.triggerCrowdPulse(0.62);
  }

  private triggerGoalCrowdReaction(
    streakCount: number,
    isBank: boolean,
    gx: number,
    gy: number,
    side: 'left' | 'right',
    hatTrickSub: string,
    accentHex: number,
  ): boolean {
    const isHatTrick = streakCount > 0 && streakCount % 3 === 0;
    this.crowdReactionCount += 1;
    if (isHatTrick) {
      this.lastCrowdReaction = 'hat_trick';
      this.triggerHatTrickCelebration(gx, gy, side, hatTrickSub, accentHex);
      return true;
    }
    this.lastCrowdReaction = streakCount >= 2 ? 'streak_roar' : 'goal_cheer';
    audio.playGoalHorn();
    audio.playDynamicGoalCheer(streakCount, isBank);
    if (isBank) audio.playBankGoalCrowdCheer();
    return false;
  }

  private celebrateFrozenCupVictory(gx: number, gy: number, side: 'left' | 'right'): void {
    this.saveData.frozenCupWins = (this.saveData.frozenCupWins ?? 0) + 1;
    persistSaveData(this.saveData);
    this.ui.syncSave(this.saveData);

    this.cupCelebrationTimer = 14.0;
    this.cupFireworkCooldown = 0.42;
    this.cupConfettiCooldown = 2.4;
    this.hatTrickTimer = Math.max(this.hatTrickTimer, 7.0);
    this.hatTrickAccentHex = 0xfacc15;
    this.leftGoalLampTimer = 7.0;
    this.rightGoalLampTimer = 7.0;
    this.camShake = 0.78;

    this.arena.setCupTrophyVisible(true);
    this.arena.spawnHatTrickBurst(gx, gy, side, 0xfacc15);

    // Grand 4-corner 3D confetti cannon blast + opening stadium firework volley!
    this.arena.fireConfettiCannons(54);
    this.arena.launchStadiumFirework(true);
    this.arena.launchStadiumFirework(true);
    this.arena.launchStadiumFirework(false);

    audio.playTournamentVictoryFanfare();
    audio.playConfettiCannonBlast();
    audio.playFireworkLaunch();

    this.ui.showHatTrickBanner(
      '🏆 FROZEN CUP CHAMPION!',
      `ALL 4 RIVALS DEFEATED · TOTAL CUPS WON: ${this.saveData.frozenCupWins}`,
      4.8,
    );

    this.scheduleTransition(3.2, () => {
      if (this.gameMode !== 'tournament') return;
      this.screenMode = 'all_clear';
      this.ui.showResultModal({
        title: '🏆 FROZEN CUP CHAMPION!',
        subtitle: `You conquered the 4-round Frozen Cup ladder! Total Frozen Cups Won: ${ytPlayables.formatNumber(this.saveData.frozenCupWins)}`,
        stars: 3,
        actions: [
          {
            label: 'DEFEND THE CUP',
            primary: true,
            onClick: () => void this.runWithInterstitial(() => this.startMode('tournament')),
          },
          {
            label: 'MAIN MENU',
            onClick: () => this.enterTitleScreen(),
          },
        ],
      });
      this.syncWindowState();
    });
  }

  private onGoalScored(side: 'left' | 'right', isExtra: boolean): void {
    const isBank = this.currentShotBankCount > 0;
    this.lastGoalWasBankShot = isBank;

    if (side === 'left') this.leftGoalLampTimer = 2.4;
    else this.rightGoalLampTimer = 2.4;

    const gx = side === 'left' ? (this.level.leftGoal?.x ?? 128) : this.level.goal.x;
    const gy = side === 'left' ? (this.level.leftGoal?.y ?? 270) : this.level.goal.y;

    // 3D Goal Net Cloth Ripple + Shockwave + Celebratory Spark Burst + Dynamic Goal Zoom
    this.arena.triggerGoalNetRipple(side);
    this.arena.spawnShockwave(gx, gy, isBank ? 0xfacc15 : 0x38bdf8, 4.4, 0.55);
    this.camGoalFocus.set(rinkToWorldX(gx), 0.45, rinkToWorldZ(gy));
    this.camGoalZoomTimer = 0.85;
    this.camShake = 0.46;

    this.arena.spawnIceSpray(
      gx,
      gy,
      side === 'left' ? 1 : -1,
      0,
      36,
      isBank ? 0xfacc15 : 0x38bdf8,
      1.45,
    );

    if (this.gameMode === 'vs_ai') {
      if (side === 'right') {
        this.playerScore += 1;
        this.currentGoalStreak += 1;
        this.nextFaceoffTurn = 'ai';
        const isHT = this.triggerGoalCrowdReaction(
          this.currentGoalStreak,
          isBank,
          gx,
          gy,
          side,
          '3 CONSECUTIVE GOALS VS AI!',
          0x38bdf8,
        );
        if (!isHT) {
          this.ui.showToast(
            isBank ? 'BANK SHOT GOAL!' : 'YOU SCORED!',
            `Score: ${this.playerScore} - ${this.aiScore}${this.currentGoalStreak >= 2 ? ` · 🔥 ${this.currentGoalStreak} STREAK` : ''}`,
            1.7,
          );
        }
      } else {
        this.aiScore += 1;
        this.currentGoalStreak = 0;
        this.nextFaceoffTurn = 'player';
        audio.playGoalHorn();
        audio.playDynamicGoalCheer(1, isBank);
        this.ui.showToast('AI SCORED!', `Score: ${this.playerScore} - ${this.aiScore}`, 1.7);
      }
      this.puckMoving = false;
      this.syncHud();

      if (this.playerScore >= VS_AI_WIN_SCORE || this.aiScore >= VS_AI_WIN_SCORE) {
        const won = this.playerScore >= VS_AI_WIN_SCORE;
        const finishMatch = () => {
          this.screenMode = 'gameover';
          this.ui.showResultModal({
            title: won ? 'VICTORY!' : 'DEFEAT',
            subtitle: `Final Score: YOU ${this.playerScore} - ${this.aiScore} AI (${AI_DIFFICULTY_CONFIGS[this.aiDifficulty].label})`,
            actions: [
              { label: 'REMATCH', primary: true, onClick: () => void this.runWithInterstitial(() => this.startMode('vs_ai')) },
              { label: 'MAIN MENU', onClick: () => this.enterTitleScreen() },
            ],
          });
        };
        if (won && isBank && this.replayRecorder.getFrameCount() >= 10) {
          this.queueInstantReplay('WINNING BANK SHOT · 0.35×', finishMatch);
        } else {
          this.scheduleTransition(0.9, finishMatch);
        }
      } else {
        this.faceoffResetDelay = 1.4;
      }
      return;
    }

    if (this.gameMode === 'tournament') {
      const round = TOURNAMENT_ROUNDS[this.tournamentRound] ?? TOURNAMENT_ROUNDS[0];
      if (side === 'right') {
        this.playerScore += 1;
        this.currentGoalStreak += 1;
        this.nextFaceoffTurn = 'ai';
        const isHT = this.triggerGoalCrowdReaction(
          this.currentGoalStreak,
          isBank,
          gx,
          gy,
          side,
          `TOURNAMENT HAT-TRICK VS ${round.opponentName}!`,
          0xfacc15,
        );
        if (!isHT) {
          this.ui.showToast(
            isBank ? 'BANK SHOT GOAL!' : 'YOU SCORED!',
            `YOU ${this.playerScore} - ${this.aiScore} ${round.opponentName.split(' ')[0]}${this.currentGoalStreak >= 2 ? ` · 🔥 ${this.currentGoalStreak} STREAK` : ''}`,
            1.7,
          );
        }
      } else {
        this.aiScore += 1;
        this.currentGoalStreak = 0;
        this.nextFaceoffTurn = 'player';
        audio.playGoalHorn();
        audio.playDynamicGoalCheer(1, isBank);
        this.ui.showToast(
          `${round.opponentName} SCORED!`,
          `YOU ${this.playerScore} - ${this.aiScore} ${round.opponentName.split(' ')[0]}`,
          1.7,
        );
      }
      this.puckMoving = false;
      this.syncHud();

      if (this.playerScore >= round.winScore || this.aiScore >= round.winScore) {
        const won = this.playerScore >= round.winScore;
        if (won) {
          this.tournamentCompletedRounds = Math.max(this.tournamentCompletedRounds, this.tournamentRound + 1);
          if (this.tournamentRound >= TOURNAMENT_ROUNDS.length - 1) {
            this.celebrateFrozenCupVictory(gx, gy, side);
          } else {
            this.tournamentRound += 1;
            this.scheduleTransition(1.05, () => {
              if (this.gameMode === 'tournament') {
                this.showTournamentLadderModal(true);
              }
            });
          }
        } else {
          this.scheduleTransition(0.95, () => {
            if (this.gameMode !== 'tournament') return;
            this.screenMode = 'gameover';
            this.ui.showResultModal({
              title: `ELIMINATED IN ${round.roundTitle}`,
              subtitle: `${round.opponentName} won ${this.aiScore} - ${this.playerScore}. Regroup and battle back!`,
              actions: [
                {
                  label: 'RETRY ROUND',
                  primary: true,
                  onClick: () => void this.runWithInterstitial(() => this.startCurrentTournamentMatch()),
                },
                {
                  label: 'NEW TOURNAMENT',
                  onClick: () => void this.runWithInterstitial(() => this.startMode('tournament')),
                },
                { label: 'MAIN MENU', onClick: () => this.enterTitleScreen() },
              ],
            });
            this.syncWindowState();
          });
        }
      } else {
        this.faceoffResetDelay = 1.4;
      }
      return;
    }

    if (this.gameMode === 'vs_2p') {
      const scorerIsP1 = side === 'right';
      if (scorerIsP1) {
        this.p1Score += 1;
        this.p1GoalStreak += 1;
        this.p2GoalStreak = 0;
        this.nextFaceoffTurn = 'p2';
        this.arena.spawnIceSpray(gx, gy, -1, 0, 40, 0x38bdf8, 1.55);
        this.arena.spawnShockwave(gx, gy, 0x38bdf8, 4.6, 0.58);
      } else {
        this.p2Score += 1;
        this.p2GoalStreak += 1;
        this.p1GoalStreak = 0;
        this.nextFaceoffTurn = 'p1';
        this.arena.spawnIceSpray(gx, gy, 1, 0, 40, 0xf43f5e, 1.55);
        this.arena.spawnShockwave(gx, gy, 0xf43f5e, 4.6, 0.58);
      }

      const isHatTrick = scorerIsP1 ? this.p1GoalStreak >= 3 : this.p2GoalStreak >= 3;
      if (isHatTrick) {
        this.triggerHatTrickCelebration(
          gx,
          gy,
          side,
          scorerIsP1 ? 'PLAYER 1 · 3 CONSECUTIVE GOALS!' : 'PLAYER 2 · 3 CONSECUTIVE GOALS!',
          scorerIsP1 ? 0x38bdf8 : 0xf43f5e,
        );
      } else {
        audio.playGoalHorn();
        if (isBank) audio.playBankGoalCrowdCheer();
        this.ui.showToast(
          scorerIsP1
            ? isBank
              ? 'PLAYER 1 BANK GOAL!'
              : 'PLAYER 1 SCORES!'
            : isBank
              ? 'PLAYER 2 BANK GOAL!'
              : 'PLAYER 2 SCORES!',
          `P1 ${this.p1Score} - ${this.p2Score} P2`,
          1.7,
        );
      }

      this.puckMoving = false;
      this.syncHud();

      if (this.p1Score >= VS_AI_WIN_SCORE || this.p2Score >= VS_AI_WIN_SCORE) {
        const p1Won = this.p1Score >= VS_AI_WIN_SCORE;
        if (!isHatTrick) {
          this.arena.spawnGoalCelebrationBurst(gx, gy, side);
        }
        const finishShowdown = () => {
          this.screenMode = 'gameover';
          this.ui.showResultModal({
            title: isHatTrick
              ? p1Won
                ? '🎩 P1 HAT-TRICK VICTORY!'
                : '🎩 P2 HAT-TRICK VICTORY!'
              : p1Won
                ? 'PLAYER 1 WINS!'
                : 'PLAYER 2 WINS!',
            subtitle: `Final Score: P1 ${this.p1Score} - ${this.p2Score} P2 · 2P Showdown`,
            actions: [
              { label: 'REMATCH', primary: true, onClick: () => void this.runWithInterstitial(() => this.startMode('vs_2p')) },
              { label: 'MAIN MENU', onClick: () => this.enterTitleScreen() },
            ],
          });
          this.syncWindowState();
        };
        if (this.replayRecorder.getFrameCount() >= 4) {
          const replayTitle = isHatTrick
            ? p1Won
              ? 'P1 HAT-TRICK SWEEP · 0.35×'
              : 'P2 HAT-TRICK SWEEP · 0.35×'
            : p1Won
              ? isBank
                ? 'P1 WINNING BANK · 0.35×'
                : 'P1 MATCH WINNER · 0.35×'
              : isBank
                ? 'P2 WINNING BANK · 0.35×'
                : 'P2 MATCH WINNER · 0.35×';
          this.queueInstantReplay(replayTitle, finishShowdown, {
            cinematicAngles: true,
            goalSide: side,
            goalX: gx,
            goalY: gy,
            celebrationBurstOnGoal: true,
          });
        } else {
          this.scheduleTransition(isHatTrick ? 1.55 : 0.95, finishShowdown);
        }
      } else {
        this.faceoffResetDelay = 1.4;
      }
      return;
    }

    if (this.gameMode === 'arcade') {
      if (!isBank && !isExtra) {
        audio.playBankRequiredBuzz();
        this.ui.showToast('BANK REQUIRED!', 'Bounce off a board, wall, or bumper first!', 1.2);
        this.arcadeResetDelay = 0.75;
        this.arcadeResetAdvancesStage = false;
        this.puckMoving = false;
        return;
      }
      this.arcadeShotScoredGoal = true;
      this.arcadeStreak += 1;
      this.currentGoalStreak = this.arcadeStreak;
      this.arcadeBestStreak = Math.max(this.arcadeBestStreak, this.arcadeStreak);
      const mult = this.arcadeMultiplierTimer > 0 ? 2 : 1;
      const pts = mult;
      this.arcadeScore += pts;
      if (this.arcadeScore > this.saveData.arcadeBestScore) {
        this.saveData.arcadeBestScore = this.arcadeScore;
        persistSaveData(this.saveData);
        this.submitBestScoreIfImproved();
      }
      const isArcadeHT = this.triggerGoalCrowdReaction(
        this.arcadeStreak,
        true,
        gx,
        gy,
        side,
        `ARCADE HAT-TRICK · ${this.arcadeStreak} BANK GOALS IN A ROW!`,
        0xf59e0b,
      );
      if (!isArcadeHT) {
        this.ui.showToast(
          mult > 1 ? `+${pts} EXPLOSIVE BANK!` : 'BANK SHOT GOAL!',
          `Streak: ${this.arcadeStreak} · Score: ${this.arcadeScore}`,
          1.2,
        );
      }
      this.puckMoving = false;
      this.arcadeResetDelay = 0.72;
      this.arcadeResetAdvancesStage = true;
      this.syncHud();
      return;
    }

    if (this.gameMode === 'daily') {
      if (this.level.dailyModifier?.id === 'bank_only' && !isBank) {
        audio.playBankRequiredBuzz();
        this.ui.showToast('BANK-SHOT ONLY!', 'Modifier requires at least 1 bank bounce!', 1.4);
        this.puckMoving = false;
        this.dailyResetDelay = 0.85;
        return;
      }
      this.currentGoalStreak += 1;
      this.triggerGoalCrowdReaction(
        this.currentGoalStreak,
        isBank,
        gx,
        gy,
        side,
        'DAILY HAT-TRICK!',
        0xa855f7,
      );
      this.puckMoving = false;
      const stars = computeStars(this.shotsUsed, this.level.par);
      const score = computeDailyScore(this.shotsUsed, this.level.par, isBank);
      const rec: DailyRecord = {
        dateSeed: this.dailyDateSeed,
        completed: true,
        bestShots: this.shotsUsed,
        stars,
        score,
        modifierId: this.level.dailyModifier?.id ?? 'bank_only',
      };
      this.saveData.dailyRecords[this.dailyDateSeed] = rec;
      persistDailyRecordLocal(rec);
      persistSaveData(this.saveData);
      this.ui.syncSave(this.saveData);

      const showDailyDone = () => {
        this.screenMode = 'level_clear';
        this.ui.showResultModal({
          title: 'DAILY COMPLETE!',
          subtitle: `${this.level.name} cleared in ${this.shotsUsed} shot(s) · Score: ${ytPlayables.formatNumber(score)}`,
          stars,
          actions: [
            { label: 'REPLAY DAILY', primary: true, onClick: () => void this.runWithInterstitial(() => this.startMode('daily')) },
            { label: 'PUCK LAB', onClick: () => this.ui.openPuckLabModal(this.saveData) },
            { label: 'MAIN MENU', onClick: () => this.enterTitleScreen() },
          ],
        });
      };
      if (isBank && this.replayRecorder.getFrameCount() >= 10) {
        this.queueInstantReplay('DAILY BANK SHOT · 0.35×', showDailyDone);
      } else {
        this.scheduleTransition(0.85, showDailyDone);
      }
      return;
    }

    if (this.gameMode === 'endless') {
      if (this.endlessWaveCleared) return;
      this.endlessWaveCleared = true;
      this.puckMoving = false;
      this.extraPucks = [];
      this.arena.syncExtraPucks([], getEquippedSkin(this.saveData));

      this.endlessGoalStreak += 1;
      this.currentGoalStreak = this.endlessGoalStreak;
      const isHatTrick = this.endlessGoalStreak > 0 && this.endlessGoalStreak % 3 === 0;

      if (this.endlessWave > this.saveData.endlessBestWave) {
        this.saveData.endlessBestWave = this.endlessWave;
        persistSaveData(this.saveData);
        this.ui.syncSave(this.saveData);
      }

      if (isHatTrick) {
        this.crowdReactionCount += 1;
        this.lastCrowdReaction = 'hat_trick';
        this.triggerHatTrickCelebration(
          gx,
          gy,
          side,
          this.shotsUsed <= 1
            ? `1-SHOT HAT-TRICK! ${this.endlessGoalStreak} WAVES IN A ROW!`
            : `${this.endlessGoalStreak} CONSECUTIVE WAVE GOALS!`,
          0x34d399,
        );
        this.endlessResetDelay = 1.95;
      } else {
        this.crowdReactionCount += 1;
        this.lastCrowdReaction = this.endlessGoalStreak >= 2 ? 'streak_roar' : 'goal_cheer';
        // Custom 3D goal celebration confetti/ice-crystal fountain & double shockwave + arena horn
        this.arena.spawnGoalCelebrationBurst(gx, gy, side);
        audio.playEndlessGoalHorn(this.endlessWave);
        audio.playDynamicGoalCheer(this.endlessGoalStreak, isBank);
        this.ui.showToast(
          `WAVE ${this.endlessWave} CLEARED!`,
          isBank ? 'Bank-shot horn! Pick a modifier next!' : 'Goal horn! Pick a modifier next!',
          1.25,
        );
        this.endlessResetDelay = 1.15;
      }
      this.endlessResetAdvancesWave = true;
      this.syncHud();
      return;
    }

    // Trickshot Challenge & Puzzle Mode (both support minBounces requirements)
    if (this.level.minBounces && this.currentShotBankCount < this.level.minBounces) {
      audio.playBankRequiredBuzz();
      this.ui.showToast(
        `${this.level.minBounces}+ BOUNCE${this.level.minBounces > 1 ? 'S' : ''} REQUIRED!`,
        `Got ${this.currentShotBankCount} — bank off boards or steel mirrors first!`,
        1.5,
      );
      this.puckMoving = false;
      this.puzzleResetDelay = 0.85;
      return;
    }

    if (this.gameMode === 'trickshot') {
      this.currentGoalStreak += 1;
      const isHT = this.triggerGoalCrowdReaction(
        this.currentGoalStreak,
        isBank,
        gx,
        gy,
        side,
        'TRICKSHOT HAT-TRICK! 3 IN A ROW!',
        0x22d3ee,
      );
      this.puckMoving = false;
      if (!isHT) {
        this.ui.showToast(
          isBank ? '🌀 TRICKSHOT BANK GOAL!' : '🌀 TRICKSHOT COMPLETE!',
          `Cleared in ${this.shotsUsed} shot(s)`,
          1.5,
        );
      }
      if (isBank && this.replayRecorder.getFrameCount() >= 10) {
        this.queueInstantReplay('TRICKSHOT REPLAY · 0.35×', () => this.finishTrickshotGoal());
      } else {
        this.goalCelebrateDelay = 0.95;
      }
      return;
    }

    if (this.level.isBoss && this.bossState) {
      const bName = this.level.bossConfig?.name ?? 'BOSS';
      this.bossState.hp = Math.max(0, this.bossState.hp - 1);
      this.bossState.hitFlashTimer = 0.55;
      this.currentGoalStreak += 1;
      this.triggerGoalCrowdReaction(
        this.currentGoalStreak,
        true,
        gx,
        gy,
        side,
        `BOSS HAT-TRICK VS ${bName}!`,
        0xf43f5e,
      );
      this.puckMoving = false;
      this.syncHud();

      if (this.bossState.hp > 0) {
        this.ui.showToast(
          `BOSS HIT! (${this.bossState.hp} HP LEFT)`,
          this.bossState.hp === 1 ? `${bName} IS ENRAGED!` : 'Keep banking past his swipe!',
          1.6,
        );
        this.bossResetDelay = 1.15;
      } else {
        this.ui.showToast(`${bName} DEFEATED!`, 'Championship Boss Victory!', 2.1);
        if (this.replayRecorder.getFrameCount() >= 10) {
          this.queueInstantReplay('BOSS FINISHER · 0.35×', () => this.finishPuzzleGoal());
        } else {
          this.goalCelebrateDelay = 1.0;
        }
      }
      return;
    }

    // Standard Puzzle Goal
    this.currentGoalStreak += 1;
    const isPuzzleHT = this.triggerGoalCrowdReaction(
      this.currentGoalStreak,
      isBank,
      gx,
      gy,
      side,
      'PUZZLE HAT-TRICK! 3 GOALS IN A ROW!',
      0x38bdf8,
    );
    this.puckMoving = false;
    if (!isPuzzleHT) {
      this.ui.showToast(isBank ? 'BANK SHOT GOAL!' : 'GOAL!', `Cleared in ${this.shotsUsed} shot(s)`, 1.5);
    }

    if (isBank && this.replayRecorder.getFrameCount() >= 10) {
      this.queueInstantReplay('BANK SHOT REPLAY · 0.35×', () =>
        this.gameMode === 'custom' ? this.finishCustomGoal() : this.finishPuzzleGoal(),
      );
    } else {
      this.goalCelebrateDelay = 0.95;
    }
  }

  private finishCustomGoal(): void {
    const stars = computeStars(this.shotsUsed, this.level.par);
    this.screenMode = 'level_clear';
    this.ui.showResultModal({
      title: '🛠️ CUSTOM TRICKSHOT CLEAR!',
      subtitle: `${this.level.name} · ${this.shotsUsed} shot(s) (Par ${this.level.par})`,
      stars,
      actions: [
        {
          label: '🛠️ BACK TO EDITOR',
          primary: true,
          onClick: () => this.openLevelEditor(this.activeCustomLevel ?? this.editorLevel),
        },
        {
          label: 'REPLAY',
          onClick: () => this.retryCurrent(),
        },
        {
          label: '💾 SHARE CODE',
          onClick: () => {
            this.openLevelEditor(this.activeCustomLevel ?? this.editorLevel);
            this.ui.openEditorShareModal();
          },
        },
      ],
    });
    this.syncWindowState();
  }

  private finishTrickshotGoal(): void {
    const stars = computeStars(this.shotsUsed, this.level.par);
    if (!this.saveData.trickshotRecords) this.saveData.trickshotRecords = {};
    const prev = this.saveData.trickshotRecords[this.level.id];
    if (!prev || stars > prev.stars || this.shotsUsed < prev.bestShots) {
      this.saveData.trickshotRecords[this.level.id] = {
        bestShots: prev ? Math.min(prev.bestShots, this.shotsUsed) : this.shotsUsed,
        stars: prev ? Math.max(prev.stars, stars) : stars,
      };
    }
    persistSaveData(this.saveData);
    this.ui.syncSave(this.saveData);

    const hasNext = this.trickshotIndex < TRICKSHOT_LEVELS.length - 1;
    this.screenMode = hasNext ? 'level_clear' : 'all_clear';

    const actions: Array<{ label: string; primary?: boolean; onClick: () => void }> = [];
    if (hasNext) {
      actions.push({
        label: 'NEXT TRICKSHOT',
        primary: true,
        onClick: () => void this.runWithInterstitial(() => this.startMode('trickshot', TRICKSHOT_LEVELS[this.trickshotIndex + 1].id)),
      });
    }
    actions.push({
      label: 'REPLAY',
      primary: !hasNext,
      onClick: () => void this.runWithInterstitial(() => this.retryCurrent()),
    });
    actions.push({
      label: 'TRICKSHOT LIST',
      onClick: () => this.ui.openLevelsModal(this.saveData, 99),
    });

    this.ui.showResultModal({
      title: hasNext ? `🌀 TRICKSHOT ${this.level.id} CLEAR!` : '🌀 TRICKSHOT MASTER!',
      subtitle: `${this.level.name} · ${this.shotsUsed} shot(s) (Par ${this.level.par})`,
      stars,
      actions,
    });
    this.syncWindowState();
  }

  private finishPuzzleGoal(): void {
    const stars = computeStars(this.shotsUsed, this.level.par);
    const prev = this.saveData.records[this.level.id];
    if (!prev || stars > prev.stars || this.shotsUsed < prev.bestShots) {
      this.saveData.records[this.level.id] = {
        bestShots: prev ? Math.min(prev.bestShots, this.shotsUsed) : this.shotsUsed,
        stars: prev ? Math.max(prev.stars, stars) : stars,
      };
    }
    if (this.level.id >= this.saveData.unlockedLevel && this.level.id < LEVELS.length) {
      this.saveData.unlockedLevel = this.level.id + 1;
    }
    persistSaveData(this.saveData);
    this.ui.syncSave(this.saveData);

    const hasNext = this.levelIndex < LEVELS.length - 1;
    this.screenMode = hasNext ? 'level_clear' : 'all_clear';

    const actions: Array<{ label: string; primary?: boolean; onClick: () => void }> = [];
    if (hasNext) {
      actions.push({
        label: 'NEXT STAGE',
        primary: true,
        onClick: () => void this.runWithInterstitial(() => this.startMode('puzzle', LEVELS[this.levelIndex + 1].id)),
      });
    }
    actions.push({
      label: 'REPLAY',
      primary: !hasNext,
      onClick: () => void this.runWithInterstitial(() => this.retryCurrent()),
    });
    actions.push({ label: 'LEVELS', onClick: () => this.ui.openLevelsModal(this.saveData) });

    this.ui.showResultModal({
      title: hasNext ? `STAGE ${this.level.id} CLEAR!` : 'CHAMPION OF THE RINK!',
      subtitle: `${this.level.name} · ${this.shotsUsed} shot(s) (Par ${this.level.par})`,
      stars,
      actions,
    });
    this.syncWindowState();
  }

  private openEndlessModifierPicker(): void {
    const choices = drawEndlessModifierChoices(
      this.activeEndlessModifiers,
      3,
      this.endlessRunSeed + this.endlessWave * 97,
    );
    this.endlessModifierChoices = choices;
    this.endlessModifierChoiceOpen = true;
    this.ui.showModifierModal(this.endlessWave, choices);
    this.syncWindowState();
  }

  public applyEndlessModifierChoice(modifierId: EndlessModifierId): void {
    if (this.gameMode !== 'endless') return;
    audio.playModifierSelect();
    if (!this.activeEndlessModifiers.includes(modifierId)) {
      this.activeEndlessModifiers.push(modifierId);
    }
    if (modifierId === 'narrow_net') {
      this.endlessLives = Math.min(ENDLESS_STARTING_LIVES, this.endlessLives + 1);
    }
    this.endlessModifierChoiceOpen = false;
    this.endlessModifierChoices = [];
    this.endlessWave += 1;
    const def = getEndlessModifierDef(modifierId);
    this.loadLevelDef(generateEndlessWave(this.endlessWave, this.endlessRunSeed, this.activeEndlessModifiers));
    this.spawnGoaliePowerup();
    this.goaliePowerupSpawnTimer = GOALIE_POWERUP_RESPAWN_DELAY;
    this.ui.showToast(`WAVE ${this.endlessWave}`, `${def.icon} ${def.name} Active!`, 1.5);
    this.syncHud();
    this.syncWindowState();
  }

  private checkEndlessOutOfShots(): void {
    if (this.shotsUsed >= this.level.maxShots) {
      this.endlessLives -= 1;
      this.endlessGoalStreak = 0;
      audio.playOutOfShots();
      if (this.endlessLives <= 0) {
        this.screenMode = 'gameover';
        const actions: Array<{ label: string; primary?: boolean; rewarded?: boolean; onClick: () => void }> = [];
        if (ytPlayables.isInPlayablesEnv() && !this.rewardedUsedThisStage) {
          actions.push({
            label: '🎬 REVIVE (+1 LIFE)',
            rewarded: true,
            onClick: () => {
              void this.runRewardedAd(REWARD_IDS.ENDLESS_REVIVE, () => {
                this.rewardedUsedThisStage = true;
                this.ui.hideResultModal();
                this.screenMode = 'playing';
                this.endlessLives = 1;
                this.shotsUsed = 0;
                this.resetPuckToStart();
                this.ui.showToast('REVIVED! +1 LIFE', `Continue Wave ${this.endlessWave}!`, 1.5);
                this.syncHud();
                this.syncWindowState();
              });
            },
          });
        }
        actions.push({
          label: 'PLAY AGAIN',
          primary: true,
          onClick: () => void this.runWithInterstitial(() => this.startMode('endless')),
        });
        actions.push({ label: 'MAIN MENU', onClick: () => this.enterTitleScreen() });
        this.ui.showResultModal({
          title: 'ENDLESS RUN OVER',
          subtitle: `Reached Wave ${ytPlayables.formatNumber(this.endlessWave)} · Personal Best: Wave ${ytPlayables.formatNumber(this.saveData.endlessBestWave)}`,
          actions,
        });
      } else {
        this.ui.showToast('LIFE LOST!', `${this.endlessLives} lives remaining — retry Wave ${this.endlessWave}`, 1.4);
        this.shotsUsed = 0;
        this.resetPuckToStart();
      }
      this.syncHud();
    }
  }

  private onPuckStopped(): void {
    if (this.gameMode === 'vs_ai' || this.gameMode === 'tournament') {
      this.turn = this.turn === 'player' ? 'ai' : 'player';
      this.aiState = 'idle';
      this.syncHud();
      return;
    }

    if (this.gameMode === 'vs_2p') {
      this.turn = this.turn === 'p1' ? 'p2' : 'p1';
      this.kbAimAngle = this.turn === 'p1' ? 0 : Math.PI;
      this.syncHud();
      return;
    }

    if (this.gameMode === 'arcade') {
      if (!this.arcadeShotScoredGoal) {
        this.arcadeStreak = 0;
        this.currentGoalStreak = 0;
        this.resetPuckToStart();
      }
      this.syncHud();
      return;
    }

    if (this.gameMode === 'endless') {
      if (this.extraPucks.length === 0 && !this.endlessWaveCleared) {
        this.checkEndlessOutOfShots();
      }
      this.syncHud();
      return;
    }

    // Puzzle, Trickshot, or Daily out-of-shots check
    if (this.shotsUsed >= this.level.maxShots) {
      this.currentGoalStreak = 0;
      audio.playOutOfShots();
      this.screenMode = 'out_of_shots';
      const actions: Array<{ label: string; primary?: boolean; rewarded?: boolean; onClick: () => void }> = [];
      if (ytPlayables.isInPlayablesEnv() && !this.rewardedUsedThisStage) {
        actions.push({
          label: '🎬 +2 SHOTS',
          rewarded: true,
          onClick: () => {
            void this.runRewardedAd(REWARD_IDS.EXTRA_SHOTS, () => {
              this.rewardedUsedThisStage = true;
              this.ui.hideResultModal();
              this.screenMode = 'playing';
              this.level = { ...this.level, maxShots: this.level.maxShots + 2 };
              this.resetPuckToStart();
              this.ui.showToast('+2 BONUS SHOTS!', `Finish ${this.level.name}!`, 1.5);
              this.syncHud();
              this.syncWindowState();
            });
          },
        });
      }
      actions.push({
        label: 'RETRY STAGE',
        primary: true,
        onClick: () => void this.runWithInterstitial(() => this.retryCurrent()),
      });
      actions.push({ label: 'MAIN MENU', onClick: () => this.enterTitleScreen() });
      this.ui.showResultModal({
        title: 'OUT OF SHOTS',
        subtitle: `Try banking off the boards or portals to beat ${this.level.name}.`,
        actions,
      });
    }
    this.syncHud();
  }

  private resetPuckToStart(): void {
    this.puck.x = this.level.puckStart.x;
    this.puck.y = this.level.puckStart.y;
    this.puck.vx = 0;
    this.puck.vy = 0;
    this.puck.scored = false;
    this.puck.hitBackNet = false;
    this.puck.teleportCooldown = 0;
    this.puckMoving = false;
    this.puckTrail = [];
    this.syncHud();
  }

  private resetVsAiFaceoff(): void {
    this.turn = this.nextFaceoffTurn;
    this.aiState = 'idle';
    this.aiPlan = null;
    if (this.gameMode === 'vs_2p') {
      this.kbAimAngle = this.turn === 'p1' ? 0 : Math.PI;
    }
    this.resetPuckToStart();
    this.syncHud();
  }

  private stepAiTurn(dt: number): void {
    const customCfg =
      this.gameMode === 'tournament'
        ? (TOURNAMENT_ROUNDS[this.tournamentRound] ?? TOURNAMENT_ROUNDS[0]).aiConfig
        : undefined;
    const cfg = customCfg ?? AI_DIFFICULTY_CONFIGS[this.aiDifficulty];
    if (this.aiState === 'idle') {
      this.aiState = 'aiming';
      this.aiAimDuration = cfg.aimDuration;
      this.aiAimTimer = 0;
      this.aiPlan = planAiShot(
        this.puck,
        this.level,
        RINK,
        this.simTime + this.aiAimDuration,
        cfg.id,
        customCfg,
      );
      return;
    }

    this.aiAimTimer += dt;
    if (this.aiPlan) {
      const t01 = Math.min(1, this.aiAimTimer / Math.max(0.01, this.aiAimDuration));
      const preview = computeAimPreview(
        this.puck.x,
        this.puck.y,
        this.aiPlan.dirX,
        this.aiPlan.dirY,
        this.aiPlan.power01 * t01,
        PUCK_RADIUS,
        this.level,
        RINK,
      );
      this.arena.updateAimPreview(
        preview,
        this.puck.x,
        this.puck.y,
        this.aiPlan.dirX,
        this.aiPlan.dirY,
        this.aiPlan.power01 * t01,
        true,
      );
    }

    if (this.aiAimTimer >= this.aiAimDuration && this.aiPlan) {
      const speed = MIN_FLICK_SPEED + (MAX_FLICK_SPEED - MIN_FLICK_SPEED) * this.aiPlan.power01;
      const vx = this.aiPlan.dirX * speed;
      const vy = this.aiPlan.dirY * speed;
      this.aiState = 'idle';
      this.aiPlan = null;
      this.firePuck(vx, vy, this.aiPlan ? 0.8 : 0.7);
    }
  }

  private stepArcadeTimers(dt: number): void {
    this.arcadeTimeLeft = Math.max(0, this.arcadeTimeLeft - dt);
    if (this.arcadeMultiplierTimer > 0) {
      this.arcadeMultiplierTimer = Math.max(0, this.arcadeMultiplierTimer - dt);
    }

    const wholeSec = Math.ceil(this.arcadeTimeLeft);
    if (wholeSec <= 5 && wholeSec > 0 && wholeSec < this.arcadeLastTickSec) {
      this.arcadeLastTickSec = wholeSec;
      audio.playCountdownTick(wholeSec <= 3);
    }

    // Power-up spawning
    if (this.arcadePowerups.length < 2) {
      this.arcadePowerupSpawnTimer -= dt;
      if (this.arcadePowerupSpawnTimer <= 0) {
        this.spawnArcadePowerup();
        this.arcadePowerupSpawnTimer = POWERUP_RESPAWN_DELAY;
      }
    }

    this.syncHud();

    if (this.arcadeTimeLeft <= 0) {
      this.puckMoving = false;
      this.screenMode = 'gameover';
      audio.playOutOfShots();
      this.submitBestScoreIfImproved();
      void flushSaveData(this.saveData);
      const actions: Array<{ label: string; primary?: boolean; rewarded?: boolean; onClick: () => void }> = [];
      if (ytPlayables.isInPlayablesEnv() && !this.rewardedUsedThisStage) {
        actions.push({
          label: '🎬 +15s BONUS',
          rewarded: true,
          onClick: () => {
            void this.runRewardedAd(REWARD_IDS.ARCADE_EXTRA_TIME, () => {
              this.rewardedUsedThisStage = true;
              this.ui.hideResultModal();
              this.screenMode = 'playing';
              this.arcadeTimeLeft = 15;
              this.arcadeLastTickSec = 6;
              this.resetPuckToStart();
              this.ui.showToast('+15s BONUS TIME!', 'Keep racking up bank-shot goals!', 1.5);
              this.syncHud();
              this.syncWindowState();
            });
          },
        });
      }
      actions.push({
        label: 'PLAY AGAIN',
        primary: true,
        onClick: () => void this.runWithInterstitial(() => this.startMode('arcade')),
      });
      actions.push({ label: 'MAIN MENU', onClick: () => this.enterTitleScreen() });
      this.ui.showResultModal({
        title: "TIME'S UP!",
        subtitle: `Arcade Score: ${ytPlayables.formatNumber(this.arcadeScore)} · Best: ${ytPlayables.formatNumber(this.saveData.arcadeBestScore)} · Top Streak: ${ytPlayables.formatNumber(this.arcadeBestStreak)}`,
        actions,
      });
    }
  }

  private spawnArcadePowerup(): void {
    const kind = this.nextPowerupKind;
    this.nextPowerupKind = kind === 'splitter' ? 'explosive' : 'splitter';
    const x = 320 + Math.random() * 340;
    const y = 120 + Math.random() * 300;
    this.arcadePowerups.push({
      id: this.nextPowerupId++,
      kind,
      x,
      y,
      radius: POWERUP_RADIUS,
    });
    this.arena.syncPowerups(this.arcadePowerups);
  }

  private checkPowerupPickups(body: PuckBody): void {
    for (let i = this.arcadePowerups.length - 1; i >= 0; i--) {
      const pu = this.arcadePowerups[i];
      if (Math.hypot(body.x - pu.x, body.y - pu.y) <= body.radius + pu.radius) {
        this.arcadePowerups.splice(i, 1);
        this.arena.syncPowerups(this.arcadePowerups);
        audio.playPowerupCollect(pu.kind);

        if (pu.kind === 'splitter') {
          audio.playPuckSplit();
          this.ui.showToast('SPLITTER PUCK!', 'Twin bank pucks launched!', 1.2);
          const ang = Math.atan2(body.vy, body.vx);
          const spd = Math.hypot(body.vx, body.vy);
          for (const off of [-0.26, 0.26]) {
            this.extraPucks.push({
              body: {
                x: body.x,
                y: body.y,
                vx: Math.cos(ang + off) * spd,
                vy: Math.sin(ang + off) * spd,
                radius: PUCK_RADIUS,
                scored: false,
              },
              bankCount: this.currentShotBankCount + 1,
              boostCd: { value: 0 },
            });
          }
          this.arena.syncExtraPucks(
            this.extraPucks.map((e) => ({ x: e.body.x, y: e.body.y })),
            getEquippedSkin(this.saveData),
          );
          this.arena.spawnIceSpray(pu.x, pu.y, 0, -1, 18, 0x22d3ee, 1.2);
        } else {
          this.arcadeMultiplierTimer = EXPLOSIVE_MULTIPLIER_DURATION;
          this.ui.showToast('2× EXPLOSIVE BOOST!', 'Double points for 10 seconds!', 1.3);
          this.arena.spawnIceSpray(pu.x, pu.y, 0, -1, 18, 0xf97316, 1.25);
        }
      }
    }
  }

  // --- Temporary Goalie Power-Ups (Endless Survival & 2P Showdown) ---
  private stepGoaliePowerups(dt: number): void {
    let hudDirty = false;
    for (let i = this.activeGoaliePowerups.length - 1; i >= 0; i--) {
      const pu = this.activeGoaliePowerups[i];
      pu.timeLeft -= dt;
      if (pu.timeLeft <= 0) {
        this.activeGoaliePowerups.splice(i, 1);
        hudDirty = true;
      }
    }

    if (this.activeGoaliePowerups.length > 0) {
      const topSec = Math.ceil(this.activeGoaliePowerups[0].timeLeft);
      if (topSec !== this.lastPowerupHudSec) {
        this.lastPowerupHudSec = topSec;
        hudDirty = true;
      }
    } else if (this.lastPowerupHudSec !== -1) {
      this.lastPowerupHudSec = -1;
      hudDirty = true;
    }

    if (this.rinkPowerups.length < 2) {
      this.goaliePowerupSpawnTimer -= dt;
      if (this.goaliePowerupSpawnTimer <= 0) {
        this.spawnGoaliePowerup();
        this.goaliePowerupSpawnTimer = GOALIE_POWERUP_RESPAWN_DELAY;
      }
    }

    if (hudDirty) {
      this.syncHud();
    }
  }

  private spawnGoaliePowerup(): void {
    const kind = this.nextGoaliePowerupKind;
    this.nextGoaliePowerupKind = kind === 'giant_pads' ? 'magnetic_pull' : 'giant_pads';

    let chosenX = 480;
    let chosenY = 270;
    for (let attempt = 0; attempt < 18; attempt++) {
      const x =
        this.gameMode === 'vs_2p'
          ? 315 + Math.random() * 330
          : 295 + Math.random() * 355;
      const y = 125 + Math.random() * 290;
      const tooClosePuck = Math.hypot(x - this.puck.x, y - this.puck.y) < 75;
      const tooCloseWall = this.level.walls.some((w) => Math.hypot(x - w.x, y - w.y) < 76);
      const tooCloseBumper = this.level.bumpers.some((b) => Math.hypot(x - b.x, y - b.y) < b.radius + 42);
      const tooCloseOther = this.rinkPowerups.some((p) => Math.hypot(x - p.x, y - p.y) < 90);
      if (!tooClosePuck && !tooCloseWall && !tooCloseBumper && !tooCloseOther) {
        chosenX = Math.round(x);
        chosenY = Math.round(y);
        break;
      }
    }

    this.rinkPowerups.push({
      id: this.nextPowerupId++,
      kind,
      x: chosenX,
      y: chosenY,
      radius: POWERUP_RADIUS,
    });
    this.arena.syncPowerups(this.rinkPowerups);
  }

  private checkGoaliePowerupPickups(body: PuckBody): void {
    for (let i = this.rinkPowerups.length - 1; i >= 0; i--) {
      const pu = this.rinkPowerups[i];
      if (Math.hypot(body.x - pu.x, body.y - pu.y) <= body.radius + pu.radius) {
        this.rinkPowerups.splice(i, 1);
        this.arena.syncPowerups(this.rinkPowerups);
        audio.playPowerupCollect(pu.kind);

        const owner: 'p1' | 'p2' | 'player' =
          this.gameMode === 'vs_2p' ? (this.turn === 'p2' ? 'p2' : 'p1') : 'player';
        const kind = pu.kind as GoaliePowerupKind;
        const duration = kind === 'giant_pads' ? GOALIE_PADS_DURATION : MAGNETIC_PULL_DURATION;

        // Refresh existing power-up of same kind & owner, or add new active entry
        const existing = this.activeGoaliePowerups.find((a) => a.kind === kind && a.owner === owner);
        if (existing) {
          existing.timeLeft = duration;
        } else {
          // For magnetic_pull in 2P, replace any opponent magnetic_pull so pull direction stays unambiguous
          if (kind === 'magnetic_pull') {
            this.activeGoaliePowerups = this.activeGoaliePowerups.filter((a) => a.kind !== 'magnetic_pull');
          }
          this.activeGoaliePowerups.push({ kind, owner, timeLeft: duration, duration });
        }

        if (kind === 'giant_pads') {
          if (this.gameMode === 'vs_2p') {
            const pLabel = owner === 'p1' ? 'PLAYER 1' : 'PLAYER 2';
            this.ui.showToast('🛡️ GIANT BLOCKING PADS!', `${pLabel}'s goalie pads enlarged for ${duration}s!`, 1.6);
          } else {
            // Endless Survival: deploy glowing protective backstop pad + grant +1 bonus shot on this wave!
            this.level.maxShots += 1;
            this.ui.showToast('🛡️ GIANT BLOCKING PAD!', `Backstop barrier active (${duration}s) + 1 Bonus Shot!`, 1.6);
          }
          this.arena.spawnIceSpray(pu.x, pu.y, 0, -1, 22, 0x34d399, 1.25);
          this.arena.spawnShockwave(pu.x, pu.y, 0x34d399, 3.2, 0.44);
        } else {
          const targetDesc =
            this.gameMode === 'vs_2p'
              ? owner === 'p1'
                ? 'Pulling puck toward Red Net!'
                : 'Pulling puck toward Blue Net!'
              : 'Curving shots into the goal mouth!';
          this.ui.showToast('🧲 MAGNETIC PUCK PULL!', `${targetDesc} (${duration}s)`, 1.6);
          this.arena.spawnIceSpray(pu.x, pu.y, 0, -1, 22, 0xe879f9, 1.25);
          this.arena.spawnShockwave(pu.x, pu.y, 0xe879f9, 3.2, 0.44);
        }

        this.syncHud();
        this.syncWindowState();
      }
    }
  }

  private buildPhysicsPowerupContext(): PhysicsPowerupContext {
    if (this.gameMode !== 'vs_2p' && this.gameMode !== 'endless') {
      return {};
    }
    const ctx: PhysicsPowerupContext = {};

    if (this.gameMode === 'vs_2p') {
      const p1Pads = this.activeGoaliePowerups.some((a) => a.kind === 'giant_pads' && a.owner === 'p1');
      const p2Pads = this.activeGoaliePowerups.some((a) => a.kind === 'giant_pads' && a.owner === 'p2');
      if (p1Pads || p2Pads) {
        ctx.moverHeightScales = [p1Pads ? 1.75 : 1, p2Pads ? 1.75 : 1];
      }
      const mag = this.activeGoaliePowerups.find((a) => a.kind === 'magnetic_pull');
      if (mag) {
        const targetGoal = mag.owner === 'p1' ? this.level.goal : this.level.leftGoal ?? this.level.goal;
        const ownGoal = mag.owner === 'p1' ? this.level.leftGoal : this.level.goal;
        ctx.magneticTarget = {
          x: targetGoal.x,
          y: targetGoal.y,
          strength: 460,
          repelX: ownGoal?.x,
          repelY: ownGoal?.y,
        };
      }
    } else if (this.gameMode === 'endless') {
      const hasPads = this.activeGoaliePowerups.some((a) => a.kind === 'giant_pads');
      if (hasPads) {
        ctx.tempPadWall = this.endlessTempPadWall;
      }
      const hasMag = this.activeGoaliePowerups.some((a) => a.kind === 'magnetic_pull');
      if (hasMag) {
        ctx.magneticTarget = {
          x: this.level.goal.x,
          y: this.level.goal.y,
          strength: 480,
        };
      }
    }

    return ctx;
  }

  private triggerHatTrickCelebration(
    gx: number,
    gy: number,
    side: 'left' | 'right',
    subtitle: string,
    accentHex: number,
  ): void {
    this.hatTrickCount += 1;
    this.hatTrickTimer = HAT_TRICK_DURATION;
    this.hatTrickAccentHex = accentHex;
    this.hatTrickBurstCooldown = 0.6;
    this.leftGoalLampTimer = Math.max(this.leftGoalLampTimer, HAT_TRICK_DURATION);
    this.rightGoalLampTimer = Math.max(this.rightGoalLampTimer, HAT_TRICK_DURATION);
    this.camShake = 0.65;

    audio.playHatTrickCelebration();
    this.arena.spawnHatTrickBurst(gx, gy, side, accentHex);
    this.ui.showHatTrickBanner('🎩 HAT-TRICK!', subtitle, HAT_TRICK_DURATION);
  }

  // --- Slow-Mo Instant Replay ---
  private queueInstantReplay(
    label: string,
    onComplete: () => void,
    opts: {
      cinematicAngles?: boolean;
      goalSide?: 'left' | 'right';
      goalX?: number;
      goalY?: number;
      celebrationBurstOnGoal?: boolean;
    } = {},
  ): void {
    if (this.replayRecorder.getFrameCount() < 4) {
      onComplete();
      return;
    }
    this.replayPendingLabel = label;
    this.replayPendingOpts = opts;
    this.replayOnComplete = onComplete;
    this.replayPendingDelay = 0.55;
  }

  private getReplayAngleTag(angle: ReplayCameraAngle): string {
    if (angle === 'ice_chase') return 'ICE CHASE CAM';
    if (angle === 'crease_low') return 'CREASE CAM';
    if (angle === 'net_orbit') return 'NET ORBIT CAM';
    return '';
  }

  private beginReplayPlayback(): void {
    this.replayClip = this.replayRecorder.buildHighlightClip();
    if (this.replayClip.length < 4) {
      this.skipReplay();
      return;
    }
    const opts = this.replayPendingOpts;
    this.replayActive = true;
    this.replayCursor = 0;
    this.replayLastImpactFrame = -1;
    this.replayTrail = [];
    this.replayOrbitAngle = 0.45;
    this.replayCinematicAngles = Boolean(opts.cinematicAngles);
    this.replayGoalSide = opts.goalSide ?? 'right';
    const gx = opts.goalX ?? this.level.goal.x;
    const gy = opts.goalY ?? this.level.goal.y;
    this.replayGoalWorld.set(rinkToWorldX(gx), 0.55, rinkToWorldZ(gy));
    this.replayCelebrationOnGoal = Boolean(opts.celebrationBurstOnGoal);
    this.replayPostGoalHold = this.replayCinematicAngles ? 0.85 : 0.2;
    this.replayPostGoalElapsed = 0;
    this.replayGoalImpactPlayed = false;
    this.replayCameraAngle = this.replayCinematicAngles ? 'ice_chase' : 'standard';
    this.replayInterpPuck = { x: this.replayClip[0].puckX, y: this.replayClip[0].puckY };

    const angleTag = this.getReplayAngleTag(this.replayCameraAngle);
    const hudLabel = angleTag ? `${this.replayPendingLabel} · ${angleTag}` : this.replayPendingLabel;
    this.ui.setReplayVisible(true, hudLabel);
    this.syncWindowState();
  }

  private stepReplayPlayback(dt: number): void {
    if (this.replayClip.length < 2) {
      this.skipReplay();
      return;
    }

    const lastIdx = this.replayClip.length - 1;
    if (this.replayCursor < lastIdx) {
      this.replayCursor = Math.min(lastIdx, this.replayCursor + dt * 60 * REPLAY_SLOWMO_SPEED);
    } else {
      this.replayPostGoalElapsed += dt;
      if (this.replayPostGoalElapsed >= this.replayPostGoalHold) {
        this.skipReplay();
        return;
      }
    }
    this.replayOrbitAngle += dt * 0.65;

    const i0 = Math.min(lastIdx, Math.floor(this.replayCursor));
    const i1 = Math.min(lastIdx, i0 + 1);
    const frac = this.replayCursor - i0;
    const f0 = this.replayClip[i0];
    const f1 = this.replayClip[i1];

    const px = lerpNumber(f0.puckX, f1.puckX, frac);
    const py = lerpNumber(f0.puckY, f1.puckY, frac);
    const vx = lerpNumber(f0.puckVx, f1.puckVx, frac);
    const vy = lerpNumber(f0.puckVy, f1.puckVy, frac);
    this.replayInterpPuck.x = px;
    this.replayInterpPuck.y = py;

    if (i0 > this.replayLastImpactFrame) {
      for (let k = this.replayLastImpactFrame + 1; k <= i0; k++) {
        for (const imp of this.replayClip[k].impacts) {
          if (imp.kind === 'goal') {
            this.replayGoalImpactPlayed = true;
            this.arena.triggerGoalNetRipple(this.replayGoalSide);
            if (this.replayGoalSide === 'left') this.leftGoalLampTimer = 2.4;
            else this.rightGoalLampTimer = 2.4;
            if (this.replayCelebrationOnGoal) {
              this.arena.spawnGoalCelebrationBurst(imp.x, imp.y, this.replayGoalSide);
            } else {
              this.arena.spawnIceSpray(imp.x, imp.y, imp.nx, imp.ny, 24, 0xfacc15, 1.15);
            }
          } else {
            this.arena.spawnIceSpray(
              imp.x,
              imp.y,
              imp.nx,
              imp.ny,
              12,
              imp.kind === 'bumper' ? 0xfde047 : 0xe0f2fe,
              1.1,
            );
          }
        }
      }
      this.replayLastImpactFrame = i0;
    }

    // Ensure goal celebration ripple/burst fires on final frame even if goal impact wasn't tagged
    if (this.replayCursor >= lastIdx && !this.replayGoalImpactPlayed && this.replayCinematicAngles) {
      this.replayGoalImpactPlayed = true;
      this.arena.triggerGoalNetRipple(this.replayGoalSide);
      if (this.replayGoalSide === 'left') this.leftGoalLampTimer = 2.4;
      else this.rightGoalLampTimer = 2.4;
      if (this.replayCelebrationOnGoal) {
        this.arena.spawnGoalCelebrationBurst(px, py, this.replayGoalSide);
      }
    }

    // Dynamic camera angle switching during cinematic 2P Showdown match-winning replays
    if (this.replayCinematicAngles) {
      const clipProgress = Math.min(1, this.replayCursor / Math.max(1, lastIdx));
      const nextAngle: ReplayCameraAngle =
        clipProgress < 0.42 ? 'ice_chase' : clipProgress < 0.76 ? 'crease_low' : 'net_orbit';
      if (nextAngle !== this.replayCameraAngle) {
        this.replayCameraAngle = nextAngle;
        const tag = this.getReplayAngleTag(nextAngle);
        this.ui.setReplayVisible(true, tag ? `${this.replayPendingLabel} · ${tag}` : this.replayPendingLabel);
        this.syncWindowState();
      }
    }

    if (this.replayCursor < lastIdx) {
      this.replayTrail.push({ x: px, y: py });
      if (this.replayTrail.length > 34) this.replayTrail.shift();
    }

    const interpMovers = f0.movers.map((m0, idx) => {
      const m1 = f1.movers[idx] ?? m0;
      return {
        x: lerpNumber(m0.x, m1.x, frac),
        y: lerpNumber(m0.y, m1.y, frac),
      };
    });

    const bossSnap = f0.boss
      ? {
          x: lerpNumber(f0.boss.x, f1.boss?.x ?? f0.boss.x, frac),
          y: lerpNumber(f0.boss.y, f1.boss?.y ?? f0.boss.y, frac),
          vx: 0,
          vy: 0,
          targetY: f0.boss.y,
          hp: this.bossState?.hp ?? 1,
          maxHp: this.bossState?.maxHp ?? 3,
          phase: f0.boss.phase,
          phaseTimer: 0,
          swipeCooldown: 0,
          swipeDirY: f0.boss.swipeDirY,
          swipeProgress: lerpNumber(f0.boss.swipeProgress, f1.boss?.swipeProgress ?? f0.boss.swipeProgress, frac),
          hitFlashTimer: f0.boss.hitFlashTimer,
          enraged: f0.boss.enraged,
        }
      : null;

    this.arena.updateTrail(
      this.replayTrail,
      getEquippedTrail(this.saveData),
      true,
      getEquippedTrailStyle(this.saveData),
      dt * REPLAY_SLOWMO_SPEED,
    );
    this.arena.updateFrame(
      dt * REPLAY_SLOWMO_SPEED,
      f0.time,
      px,
      py,
      vx,
      vy,
      this.level,
      bossSnap,
      this.leftGoalLampTimer,
      this.rightGoalLampTimer,
      interpMovers,
      this.hatTrickTimer,
      this.hatTrickAccentHex,
    );
  }

  public skipReplay(): void {
    const cb = this.replayOnComplete;
    this.cancelReplay();
    if (cb) cb();
  }

  private cancelReplay(): void {
    this.replayActive = false;
    this.replayPendingDelay = 0;
    this.replayPendingOpts = {};
    this.replayCinematicAngles = false;
    this.replayCameraAngle = 'standard';
    this.replayPostGoalHold = 0;
    this.replayPostGoalElapsed = 0;
    this.replayGoalImpactPlayed = false;
    this.replayClip = [];
    this.replayOnComplete = null;
    this.ui?.setReplayVisible(false);
    this.syncWindowState();
  }

  private pushTrailPoint(x: number, y: number): void {
    const last = this.puckTrail[this.puckTrail.length - 1];
    if (!last || Math.hypot(x - last.x, y - last.y) >= 4) {
      this.puckTrail.push({ x, y });
      if (this.puckTrail.length > 34) this.puckTrail.shift();
    }
  }

  private pollKeyboardAndGamepad(dt: number): void {
    if (!this.canPlayerAim()) return;
    let changed = false;
    if (this.keysDown.has('ArrowLeft') || this.keysDown.has('KeyA')) {
      this.kbAimAngle -= dt * 1.9;
      changed = true;
    }
    if (this.keysDown.has('ArrowRight') || this.keysDown.has('KeyD')) {
      this.kbAimAngle += dt * 1.9;
      changed = true;
    }
    if (this.keysDown.has('ArrowUp') || this.keysDown.has('KeyW')) {
      this.kbAimPower = Math.min(1, this.kbAimPower + dt * 0.85);
      changed = true;
    }
    if (this.keysDown.has('ArrowDown') || this.keysDown.has('KeyS')) {
      this.kbAimPower = Math.max(0.15, this.kbAimPower - dt * 0.85);
      changed = true;
    }
    if (changed) this.kbAimActive = true;

    // Hardware Gamepad support
    const pads = navigator.getGamepads?.();
    const gp = pads ? pads[0] : null;
    if (gp) {
      const ax = gp.axes[0] ?? 0;
      const ay = gp.axes[1] ?? 0;
      if (Math.hypot(ax, ay) > 0.25) {
        this.kbAimAngle = Math.atan2(ay, ax);
        this.kbAimPower = Math.min(1, Math.max(0.25, Math.hypot(ax, ay)));
        this.kbAimActive = true;
      }
      const fire = Boolean(gp.buttons[0]?.pressed || gp.buttons[7]?.pressed);
      if (fire && !this.prevGamepadFire) {
        audio.unlock();
        const speed = MIN_FLICK_SPEED + (MAX_FLICK_SPEED - MIN_FLICK_SPEED) * this.kbAimPower;
        this.firePuck(Math.cos(this.kbAimAngle) * speed, Math.sin(this.kbAimAngle) * speed, this.kbAimPower);
      }
      this.prevGamepadFire = fire;

      const retryBtn = Boolean(gp.buttons[3]?.pressed);
      if (retryBtn && !this.prevGamepadRetry) this.retryCurrent();
      this.prevGamepadRetry = retryBtn;
    }
  }

  private updateCamera(dt: number): void {
    const aspect = this.camera.aspect;
    const portraitZoom = aspect < 1.55 ? Math.min(2.38, 1.62 / Math.max(0.45, aspect)) : 1.0;

    let desiredPos: THREE.Vector3;
    let desiredTarget: THREE.Vector3;

    if (this.replayActive && this.replayClip.length > 0) {
      const px = rinkToWorldX(this.replayInterpPuck.x);
      const pz = rinkToWorldZ(this.replayInterpPuck.y);
      const replayZoom = Math.min(1.38, portraitZoom);

      if (this.replayCinematicAngles) {
        const goalPos = this.replayGoalWorld;
        const goalDirX = this.replayGoalSide === 'right' ? 1 : -1;
        const lastIdx = Math.max(1, this.replayClip.length - 1);
        const clipProgress = Math.min(1, this.replayCursor / lastIdx);

        if (this.replayCameraAngle === 'ice_chase') {
          // Angle 1: Low ice-skimming chase camera tracking behind the puck toward the net
          desiredPos = new THREE.Vector3(
            THREE.MathUtils.clamp(px - goalDirX * 5.2 * replayZoom, -10.8, 10.8),
            2.35 * replayZoom,
            THREE.MathUtils.clamp(pz + 4.4 * replayZoom, -3.6, 9.8),
          );
          desiredTarget = new THREE.Vector3(
            THREE.MathUtils.lerp(px, goalPos.x, 0.28),
            0.32,
            THREE.MathUtils.lerp(pz, goalPos.z, 0.25),
          );
        } else if (this.replayCameraAngle === 'crease_low') {
          // Angle 2: Dramatic low-angle goal-crease camera framing both the incoming puck and net
          desiredPos = new THREE.Vector3(
            goalPos.x - goalDirX * 4.8 * replayZoom,
            1.95 * replayZoom,
            goalPos.z + 5.1 * replayZoom,
          );
          desiredTarget = new THREE.Vector3(
            THREE.MathUtils.lerp(px, goalPos.x, 0.58),
            0.42,
            THREE.MathUtils.lerp(pz, goalPos.z, 0.55),
          );
        } else {
          // Angle 3: Hero low-angle orbiting camera sweeping around the winning goal net & celebration
          const orbitFrac = Math.min(
            1,
            Math.max(0, (clipProgress - 0.76) / 0.24) * 0.45 +
              (this.replayPostGoalHold > 0 ? this.replayPostGoalElapsed / this.replayPostGoalHold : 0) * 0.55,
          );
          const sweep = orbitFrac * 0.92;
          desiredPos = new THREE.Vector3(
            goalPos.x - goalDirX * (Math.cos(sweep) * 5.6 + 0.6) * replayZoom,
            (2.35 + orbitFrac * 1.1) * replayZoom,
            goalPos.z + (Math.sin(sweep + 0.62) * 5.6 + 1.1) * replayZoom,
          );
          desiredTarget = new THREE.Vector3(
            THREE.MathUtils.lerp(px, goalPos.x, 0.78),
            0.55,
            THREE.MathUtils.lerp(pz, goalPos.z, 0.78),
          );
        }
      } else {
        // Standard low-angle orbiting broadcast camera tracking the puck during Slow-Mo Replay
        const radius = 8.4 * replayZoom;
        desiredPos = new THREE.Vector3(
          px - Math.cos(this.replayOrbitAngle) * radius,
          3.9 * replayZoom,
          pz + Math.sin(this.replayOrbitAngle) * radius * 0.72 + 2.8,
        );
        desiredTarget = new THREE.Vector3(px, 0.28, pz);
      }
    } else if (this.cupCelebrationTimer > 0) {
      // Heroic orbiting camera showcasing both the 3D Frozen Cup trophy, confetti cannons, and stadium fireworks overhead
      const ang = this.simTime * 0.58;
      desiredPos = new THREE.Vector3(
        Math.sin(ang) * 11.2 * portraitZoom,
        5.2 * portraitZoom,
        Math.cos(ang) * 11.2 * portraitZoom,
      );
      desiredTarget = new THREE.Vector3(0, 2.55, -1.0);
    } else if (this.gameMode === 'editor') {
      // Crisp elevated tactical framing for accurate 3D rink placement & dragging
      desiredPos = new THREE.Vector3(0, 17.8 * portraitZoom, 14.8 * portraitZoom);
      desiredTarget = new THREE.Vector3(0, 0.1, 0.1);
    } else if (this.screenMode === 'title') {
      // Sweeping low-angle 3D broadcast showcase behind the title card
      desiredPos = new THREE.Vector3(
        Math.sin(this.simTime * 0.24) * 5.2,
        9.4 * portraitZoom,
        18.2 * portraitZoom,
      );
      desiredTarget = new THREE.Vector3(0, 0.45, -0.6);
    } else if (this.camGoalZoomTimer > 0) {
      // Dynamic goal impact zoom-in punch toward the scoring net
      const z01 = Math.sin((this.camGoalZoomTimer / 0.85) * Math.PI);
      const basePos = new THREE.Vector3(0, 13.4 * portraitZoom, 20.2 * portraitZoom);
      const zoomPos = new THREE.Vector3(
        this.camGoalFocus.x * 0.48,
        (9.6 * portraitZoom),
        (14.8 * portraitZoom),
      );
      desiredPos = basePos.lerp(zoomPos, z01 * 0.72);
      desiredTarget = new THREE.Vector3(
        this.camGoalFocus.x * 0.35 * z01,
        0.25 + 0.15 * z01,
        -0.5 + this.camGoalFocus.z * 0.25 * z01,
      );
    } else {
      // Dramatic 3/4 broadcast hockey perspective + smooth level-start broadcast swoop-in
      const intro01 = this.camIntroTimer > 0 ? Math.pow(this.camIntroTimer / 0.85, 2) : 0;
      const puckParallaxX = rinkToWorldX(this.puck.x) * 0.065;
      desiredPos = new THREE.Vector3(
        puckParallaxX - intro01 * 4.5,
        (13.4 + intro01 * 4.6) * portraitZoom,
        (20.2 + intro01 * 4.2) * portraitZoom,
      );
      desiredTarget = new THREE.Vector3(puckParallaxX * 0.35, 0.2 + intro01 * 0.4, -0.5);
    }

    const lerpRate = Math.min(1, dt * (this.replayActive ? (this.replayCinematicAngles ? 7.8 : 6.5) : 5.2));
    this.camPos.lerp(desiredPos, lerpRate);
    this.camTarget.lerp(desiredTarget, lerpRate);

    this.camera.position.copy(this.camPos);
    if (this.camShake > 0.01) {
      this.camera.position.x += (Math.random() - 0.5) * this.camShake * 0.45;
      this.camera.position.y += (Math.random() - 0.5) * this.camShake * 0.35;
    }
    this.camera.lookAt(this.camTarget);
  }

  private computeTargetDpr(): number {
    const mobile = isCoarsePointer();
    const dprCap =
      this.graphicsQuality === 'ultra'
        ? mobile
          ? 2.0
          : 3.0
        : mobile
          ? 1.25
          : 1.75;
    return Math.min(window.devicePixelRatio || 1, dprCap);
  }

  public setGraphicsQuality(quality: GraphicsQuality): void {
    this.graphicsQuality = quality;
    this.saveData.graphicsQuality = quality;
    if (this.bloomPass) {
      this.bloomPass.enabled = quality === 'ultra';
    }
    this.arena?.setGraphicsQuality(quality);
    this.ui?.updateGraphicsLabel(quality);
    this.handleResize();
    persistSaveData(this.saveData);
    this.syncWindowState();
    if (this.screenMode === 'playing') {
      this.ui?.showToast(
        quality === 'ultra' ? 'GRAPHICS: ULTRA 8K' : 'GRAPHICS: HIGH',
        quality === 'ultra'
          ? 'Max HiDPI sharpness, selective bloom & full ice reflections'
          : 'Performance mode — bloom off for lighter GPU load',
        1.4,
      );
    }
  }

  private handleResize(): void {
    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);
    const dpr = this.computeTargetDpr();
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h, false);
    this.composer.setPixelRatio(dpr);
    this.composer.setSize(w, h);
    this.bloomPass.setSize(Math.floor(w * 0.5), Math.floor(h * 0.5));
  }

  private handleVisibility(): void {
    const hidden = Boolean(document.hidden);
    this.visibilityPaused = hidden;
    if (hidden) {
      audio.stopIceScrape();
      void flushSaveData(this.saveData);
    }
    this.syncSystemPauseState();
  }

  private syncHud(): void {
    this.ui.updateHud(this.buildStateSnapshot(), this.level.dailyModifier?.shortLabel);
  }

  private buildStateSnapshot(): GameStateSnapshot {
    const totalStars = Object.values(this.saveData.records).reduce((s, r) => s + r.stars, 0);
    const todayRec = this.saveData.dailyRecords[this.dailyDateSeed] ?? loadDailyRecordLocal(this.dailyDateSeed);
    return {
      screen: this.screenMode,
      mode: this.gameMode,
      aiDifficulty: this.aiDifficulty,
      turn: this.turn,
      playerScore: this.playerScore,
      aiScore: this.aiScore,
      winScore: VS_AI_WIN_SCORE,
      aiThinking: this.aiState === 'aiming',
      level: this.level.id,
      levelName: this.level.name,
      score:
        this.gameMode === 'arcade'
          ? this.arcadeScore
          : this.gameMode === 'vs_ai'
            ? this.playerScore
            : this.gameMode === 'vs_2p'
              ? this.p1Score
              : this.gameMode === 'endless'
                ? this.endlessWave
                : totalStars,
      shotsUsed: this.shotsUsed,
      maxShots: this.level.maxShots,
      par: this.level.par,
      lives: this.gameMode === 'endless' ? this.endlessLives : Math.max(0, this.level.maxShots - this.shotsUsed),
      puckMoving: this.puckMoving,
      player: { x: this.puck.x, y: this.puck.y, vx: this.puck.vx, vy: this.puck.vy },
      totalStars,
      unlockedLevel: this.saveData.unlockedLevel,
      muted: audio.isEffectivelyMuted(),
      graphicsQuality: this.graphicsQuality,
      lastGoalWasBankShot: this.lastGoalWasBankShot,
      arcadeTimeLeft: this.arcadeTimeLeft,
      arcadeBestScore: this.saveData.arcadeBestScore,
      arcadeStage: this.arcadeStage,
      arcadeStreak: this.arcadeStreak,
      arcadeMultiplier: this.arcadeMultiplierTimer > 0 ? 2 : 1,
      arcadeMultiplierTimeLeft: this.arcadeMultiplierTimer,
      activePowerupCount: this.arcadePowerups.length,
      extraPuckCount: this.extraPucks.length,
      neonDustCount: 0,
      arenaAmbianceActive: audio.isArenaAmbianceActive(),
      dailyDateSeed: this.dailyDateSeed,
      dailyModifier: this.level.dailyModifier?.id ?? null,
      dailyCompletedToday: Boolean(todayRec?.completed),
      isBossLevel: Boolean(this.level.isBoss),
      bossName: this.level.bossConfig?.name ?? '',
      bossHp: this.bossState?.hp ?? 0,
      bossMaxHp: this.bossState?.maxHp ?? 0,
      bossSwipePhase: this.bossState?.phase ?? null,
      minBounces: this.level.minBounces ?? 0,
      equippedSkin: getEquippedSkin(this.saveData),
      equippedTrail: getEquippedTrail(this.saveData).id,
      equippedTrailStyle: getEquippedTrailStyle(this.saveData),
      equippedDecal: getEquippedDecal(this.saveData),
      customPuck: getCustomPuckColors(this.saveData),
      endlessWave: this.endlessWave,
      endlessBestWave: this.saveData.endlessBestWave,
      endlessLives: this.endlessLives,
      activeEndlessModifiers: [...this.activeEndlessModifiers],
      endlessModifierChoiceOpen: this.endlessModifierChoiceOpen,
      p1Score: this.p1Score,
      p2Score: this.p2Score,
      p1GoalStreak: this.p1GoalStreak,
      p2GoalStreak: this.p2GoalStreak,
      endlessGoalStreak: this.endlessGoalStreak,
      hatTrickActive: this.hatTrickTimer > 0,
      hatTrickCount: this.hatTrickCount,
      rinkPowerupCount: this.rinkPowerups.length,
      activeGoaliePowerups: this.activeGoaliePowerups.map((a) => ({ ...a })),
      replayActive: this.replayActive,
      replayCameraAngle: this.replayCameraAngle,
      currentGoalStreak: this.currentGoalStreak,
      lastCrowdReaction: this.lastCrowdReaction,
      crowdReactionCount: this.crowdReactionCount,
      closeShotCount: this.closeShotCount,
      tournamentRound: this.tournamentRound,
      tournamentOpponent: (TOURNAMENT_ROUNDS[this.tournamentRound] ?? TOURNAMENT_ROUNDS[0]).opponentName,
      tournamentCompletedRounds: this.tournamentCompletedRounds,
      frozenCupWins: this.saveData.frozenCupWins ?? 0,
      cupCelebrationActive: this.cupCelebrationTimer > 0,
      trickshotIndex: this.trickshotIndex,
      trickshotCount: TRICKSHOT_LEVELS.length,
      teleporterWarpCount: this.teleporterWarpCount,
      editorActive: this.gameMode === 'editor',
      customLevelCount: this.saveData.customLevels?.length ?? 0,
      confettiActiveCount: this.arena ? this.arena.getActiveConfettiCount() : 0,
      fireworkActiveCount: this.arena ? this.arena.getActiveFireworkCount() : 0,
    };
  }

  private syncWindowState(): void {
    if (window.game) {
      window.game.state = this.buildStateSnapshot();
    }
  }

  private registerWindowHandle(): void {
    window.game = {
      state: this.buildStateSnapshot(),
      sim: (seconds: number) => {
        const steps = Math.max(1, Math.round(seconds * 60));
        const stepDt = seconds / steps;
        for (let i = 0; i < steps; i++) {
          this.stepSimulation(stepDt);
          if (this.replayActive) {
            this.updateCamera(stepDt);
          }
        }
        this.updateCamera(stepDt);
        this.syncWindowState();
      },
      pause: () => {
        this.paused = true;
      },
      resume: () => {
        this.paused = false;
      },
      loadLevel: (levelId: number) => {
        this.startMode('puzzle', levelId);
      },
      loadTrickshot: (trickshotId: number) => {
        this.startMode('trickshot', trickshotId);
      },
      setMode: (mode: GameMode) => {
        this.startMode(mode);
      },
      startTournamentMatch: () => {
        this.startCurrentTournamentMatch();
      },
      triggerCupCelebration: () => {
        if (this.gameMode !== 'tournament') {
          this.startMode('tournament', undefined, true);
        }
        this.celebrateFrozenCupVictory(832, 270, 'right');
      },
      openEditor: () => {
        this.openLevelEditor();
      },
      testCustomLevel: () => {
        this.testPlayCustomLevel();
      },
      importLevelCode: (code: string) => {
        return this.importEditorCode(code, false);
      },
      setAiDifficulty: (diff: AiDifficulty) => {
        this.setAiDifficulty(diff);
      },
      setGraphicsQuality: (quality: GraphicsQuality) => {
        this.setGraphicsQuality(quality);
      },
      flick: (vx: number, vy: number) => {
        if (this.screenMode === 'title') this.startMode('puzzle', 1);
        this.firePuck(vx, vy);
      },
      retry: () => {
        this.retryCurrent();
      },
      openPuckLab: () => {
        this.ui.openPuckLabModal(this.saveData);
      },
      skipReplay: () => {
        this.skipReplay();
      },
      pickEndlessModifier: (index: number) => {
        const choice = this.endlessModifierChoices[index];
        if (choice) {
          this.ui.hideModifierModal();
          this.applyEndlessModifierChoice(choice.id);
        }
      },
      openYouTubeContent: (id: string, contentType: 'VIDEO' | 'PLAYABLE' = 'VIDEO') =>
        ytPlayables.openYTContent(id, contentType),
    };
  }

  public dispose(): void {
    this.disposed = true;
    this.clearPendingTransition();
    cancelAnimationFrame(this.rafId);
    window.removeEventListener('resize', this.boundResize);
    document.removeEventListener('visibilitychange', this.boundVisibility);
    window.removeEventListener('keydown', this.boundKeyDown);
    window.removeEventListener('keyup', this.boundKeyUp);
    this.unsubscribeYtAudio?.();
    this.unsubscribeYtAudio = null;
    this.unsubscribeYtPause?.();
    this.unsubscribeYtPause = null;
    this.unsubscribeYtResume?.();
    this.unsubscribeYtResume = null;
    this.unregisterAutoSave?.();
    this.ui?.setSystemPaused(true);
    audio.dispose();
    this.renderer?.dispose();
  }
}
