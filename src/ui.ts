import * as THREE from 'three';
import { AI_DIFFICULTY_CONFIGS } from './ai';
import {
  createPuckDecalCanvas,
  createPuckSkinCanvas,
  getCustomPuckColors,
  getEquippedDecal,
  getEquippedSkin,
  getEquippedTrail,
  getEquippedTrailStyle,
  getPuckDecalDef,
  getPuckSkinDef,
  getTrailEffectDef,
  isSkinUnlocked,
  isTrailUnlocked,
  NEON_PALETTE_PRESETS,
  PUCK_DECALS,
  PUCK_SKINS,
  resolvePuckSkinVisual,
  TRAIL_COLORS,
  TRAIL_EFFECTS,
} from './customization';
import {
  COMMUNITY_SAMPLE_LEVELS,
  EditorSelection,
  EditorTool,
  encodeLevelShareCode,
} from './editor';
import { getEndlessModifierDef } from './endless';
import {
  FINAL_BOSS_LEVEL_ID,
  getTierForLevel,
  LEVEL_TIERS,
  LEVELS,
} from './levels';
import { PuckLabPreview3D } from './puckPreview3d';
import { TOURNAMENT_ROUNDS } from './tournament';
import { TRICKSHOT_LEVELS } from './trickshots';
import { YT_FEATURED_CONTENT, ytPlayables } from './ytPlayables';
import {
  AiDifficulty,
  CustomLevelEntry,
  CustomPuckColors,
  EndlessModifierDef,
  EndlessModifierId,
  GameMode,
  GameStateSnapshot,
  GraphicsQuality,
  LevelDef,
  PuckDecalId,
  PuckSkinId,
  SaveData,
  TrailColorId,
  TrailEffectId,
} from './types';

export interface UiCallbacks {
  onStartMode: (mode: GameMode, levelId?: number) => void;
  onSelectDifficulty: (diff: AiDifficulty) => void;
  onCycleMode: () => void;
  onCycleDifficulty: () => void;
  onRetry: () => void;
  onToggleMute: () => void;
  onToggleGraphics: () => void;
  onEquipSkin: (skinId: PuckSkinId) => void;
  onEquipTrail: (trailId: TrailColorId) => void;
  onEquipTrailStyle: (styleId: TrailEffectId) => void;
  onEquipDecal: (decalId: PuckDecalId) => void;
  onUpdateCustomPuck: (custom: CustomPuckColors) => void;
  onSkipReplay: () => void;
  onBackToTitle: () => void;
  onPickEndlessModifier: (modifierId: EndlessModifierId) => void;
  onOpenEditor: () => void;
  onExitEditor: () => void;
  onBackToEditor: () => void;
  onEditorToolChange: (tool: EditorTool) => void;
  onEditorRuleChange: (patch: {
    name?: string;
    par?: number;
    maxShots?: number;
    minBounces?: number;
  }) => void;
  onEditorTestPlay: () => void;
  onEditorClearNew: () => void;
  onEditorMutateSelected: (action: string) => void;
  onEditorSaveCurrent: () => void;
  onEditorImportCode: (code: string, playNow: boolean) => boolean;
  onEditorLoadSaved: (entry: CustomLevelEntry, playNow: boolean) => void;
  onEditorDeleteSaved: (id: string) => void;
  onEditorGetCurrentLevel: () => LevelDef;
  onOpenFeaturedContent?: () => void;
}

export interface ResultModalConfig {
  title: string;
  subtitle: string;
  stars?: number;
  actions: Array<{ label: string; primary?: boolean; rewarded?: boolean; onClick: () => void }>;
}

export class GameUI {
  private loadingGate = document.getElementById('loading-gate')!;
  private titleOverlay = document.getElementById('title-overlay')!;
  private titleProgress = document.getElementById('title-progress')!;
  private hudTop = document.getElementById('hud-top')!;
  private hudSubbar = document.getElementById('hud-subbar')!;
  private hudBottom = document.getElementById('hud-bottom')!;
  private hudLevelTitle = document.getElementById('hud-level-title')!;
  private hudLevelSub = document.getElementById('hud-level-sub')!;
  private hudShotsPill = document.getElementById('hud-shots-pill')!;
  private hudShotsText = document.getElementById('hud-shots-text')!;
  private hudPips = document.getElementById('hud-pips')!;
  private hudBottomTip = document.getElementById('hud-bottom-tip')!;

  private btnHudBackEditor = document.getElementById('btn-hud-back-editor')!;
  private btnHudMode = document.getElementById('btn-hud-mode')!;
  private btnHudDiff = document.getElementById('btn-hud-diff')!;
  private btnHudGfx = document.getElementById('btn-hud-gfx')!;
  private btnHudMute = document.getElementById('btn-hud-mute')!;
  private btnTitleGfx = document.getElementById('btn-title-gfx')!;
  private btnTitleMute = document.getElementById('btn-title-mute')!;

  // Community Level Editor HUD & Share Modal
  private editorHud = document.getElementById('editor-hud')!;
  private editorNameInput = document.getElementById('editor-level-name') as HTMLInputElement;
  private edParVal = document.getElementById('ed-par-val')!;
  private edShotsVal = document.getElementById('ed-shots-val')!;
  private edBanksVal = document.getElementById('ed-banks-val')!;
  private editorInspector = document.getElementById('editor-inspector')!;
  private editorToolButtons: HTMLButtonElement[] = [];
  private editorShareModal = document.getElementById('editor-share-modal')!;
  private edShareCodeOut = document.getElementById('ed-share-code-out') as HTMLTextAreaElement;
  private edImportCodeIn = document.getElementById('ed-import-code-in') as HTMLTextAreaElement;
  private edSavedCountLabel = document.getElementById('ed-saved-count-label')!;
  private edCustomLevelsList = document.getElementById('ed-custom-levels-list')!;

  private bossHpWrap = document.getElementById('boss-hp-wrap')!;
  private bossNameLabel = document.getElementById('boss-name-label')!;
  private bossHpSegs = document.getElementById('boss-hp-segs')!;
  private arcadeStrip = document.getElementById('arcade-strip')!;
  private showdownStrip = document.getElementById('showdown-strip')!;
  private endlessModsBar = document.getElementById('endless-mods-bar')!;
  private powerupActiveBar = document.getElementById('powerup-active-bar')!;

  private toastBanner = document.getElementById('toast-banner')!;
  private toastTitle = document.getElementById('toast-title')!;
  private toastSub = document.getElementById('toast-sub')!;
  private toastTimer = 0;

  private hatTrickBanner = document.getElementById('hattrick-banner')!;
  private hatTrickTitle = document.getElementById('hattrick-title')!;
  private hatTrickSub = document.getElementById('hattrick-sub')!;
  private hatTrickTimer = 0;

  private replayHud = document.getElementById('replay-hud')!;
  private replayLabel = document.getElementById('replay-label')!;

  private resultModal = document.getElementById('result-modal')!;
  private resultTitle = document.getElementById('result-title')!;
  private resultStars = document.getElementById('result-stars')!;
  private resultSub = document.getElementById('result-sub')!;
  private resultActions = document.getElementById('result-actions')!;

  private modifierModal = document.getElementById('modifier-modal')!;
  private modifierTitle = document.getElementById('modifier-title')!;
  private modifierSub = document.getElementById('modifier-sub')!;
  private modifierCardsGrid = document.getElementById('modifier-cards-grid')!;

  private tournamentModal = document.getElementById('tournament-modal')!;
  private tournamentTitle = document.getElementById('tournament-title')!;
  private tournamentCupWins = document.getElementById('tournament-cup-wins')!;
  private tournamentSub = document.getElementById('tournament-sub')!;
  private tournamentLadder = document.getElementById('tournament-ladder')!;
  private tournamentActions = document.getElementById('tournament-actions')!;

  private levelsModal = document.getElementById('levels-modal')!;
  private levelsProgressBar = document.getElementById('levels-progress-bar')!;
  private tierTabsEl = document.getElementById('tier-tabs')!;
  private tierBannerTitle = document.getElementById('tier-banner-title')!;
  private tierBannerSub = document.getElementById('tier-banner-sub')!;
  private levelGrid = document.getElementById('level-grid')!;

  private puckLabModal = document.getElementById('pucklab-modal')!;
  private labPreviewCanvas = document.getElementById('pucklab-preview-canvas') as HTMLCanvasElement;
  private labSummarySkin = document.getElementById('lab-summary-skin')!;
  private labSummaryTrail = document.getElementById('lab-summary-trail')!;
  private labSummaryDecal = document.getElementById('lab-summary-decal')!;
  private labPaneSkins = document.getElementById('lab-pane-skins')!;
  private labPaneTrails = document.getElementById('lab-pane-trails')!;
  private labPaneDecals = document.getElementById('lab-pane-decals')!;
  private labNeonPresets = document.getElementById('lab-neon-presets')!;
  private labColorPrimary = document.getElementById('lab-color-primary') as HTMLInputElement;
  private labColorGlow = document.getElementById('lab-color-glow') as HTMLInputElement;
  private labGlowIntensity = document.getElementById('lab-glow-intensity') as HTMLInputElement;
  private labGlowVal = document.getElementById('lab-glow-val')!;
  private labSkinsGrid = document.getElementById('lab-skins-grid')!;
  private labTrailStylesGrid = document.getElementById('lab-trail-styles-grid')!;
  private labTrailsGrid = document.getElementById('lab-trails-grid')!;
  private labDecalsGrid = document.getElementById('lab-decals-grid')!;
  private labTabButtons: HTMLButtonElement[] = [];
  private activeLabTab: 'skins' | 'trails' | 'decals' = 'skins';
  private puckPreview3d: PuckLabPreview3D | null = null;

  private diffButtons: HTMLButtonElement[] = [];
  private cb: UiCallbacks;
  private modalOpen = false;
  private activeTierId = 1;
  private lastSystemAudioEnabled = true;
  private systemPaused = false;

  constructor(callbacks: UiCallbacks) {
    this.cb = callbacks;
    if (this.labPreviewCanvas) {
      this.puckPreview3d = new PuckLabPreview3D(this.labPreviewCanvas);
    }
    this.bindEvents();
  }

  public setPuckTemplate(template: THREE.Group | null): void {
    this.puckPreview3d?.setPuckTemplate(template);
  }

  public isModalOpen(): boolean {
    return this.modalOpen;
  }

  public setGateReady(): void {
    this.loadingGate.setAttribute('data-gate', 'ready');
    this.loadingGate.classList.add('hidden');
  }

  private bindEvents(): void {
    document.getElementById('btn-play-vs-ai')?.addEventListener('click', () => {
      this.cb.onStartMode('vs_ai');
    });
    document.getElementById('btn-play-2p')?.addEventListener('click', () => {
      this.cb.onStartMode('vs_2p');
    });
    document.getElementById('btn-play-tournament')?.addEventListener('click', () => {
      this.cb.onStartMode('tournament');
    });
    document.getElementById('btn-play-trickshot')?.addEventListener('click', () => {
      this.cb.onStartMode('trickshot', 1);
    });
    document.getElementById('btn-play-puzzle')?.addEventListener('click', () => {
      this.cb.onStartMode('puzzle');
    });
    document.getElementById('btn-play-arcade')?.addEventListener('click', () => {
      this.cb.onStartMode('arcade');
    });
    document.getElementById('btn-play-daily')?.addEventListener('click', () => {
      this.cb.onStartMode('daily');
    });
    document.getElementById('btn-play-endless')?.addEventListener('click', () => {
      this.cb.onStartMode('endless');
    });

    this.diffButtons = Array.from(
      document.querySelectorAll<HTMLButtonElement>('[data-diff]'),
    );
    for (const btn of this.diffButtons) {
      btn.addEventListener('click', () => {
        const diff = btn.dataset.diff as AiDifficulty;
        this.setSelectedDifficulty(diff);
        this.cb.onSelectDifficulty(diff);
      });
    }

    document.getElementById('btn-play-editor')?.addEventListener('click', () => {
      this.cb.onOpenEditor();
    });
    this.btnHudBackEditor?.addEventListener('click', () => {
      this.cb.onBackToEditor();
    });

    // Level Editor top bar & tool dock bindings
    this.editorToolButtons = Array.from(
      document.querySelectorAll<HTMLButtonElement>('[data-ed-tool]'),
    );
    for (const btn of this.editorToolButtons) {
      btn.addEventListener('click', () => {
        const tool = (btn.dataset.edTool as EditorTool) || 'select';
        this.setEditorActiveTool(tool);
        this.cb.onEditorToolChange(tool);
      });
    }

    this.editorNameInput?.addEventListener('input', () => {
      this.cb.onEditorRuleChange({ name: this.editorNameInput.value });
    });
    document.getElementById('ed-par-dec')?.addEventListener('click', () => {
      const cur = parseInt(this.edParVal.textContent || '1', 10) || 1;
      this.cb.onEditorRuleChange({ par: Math.max(1, cur - 1) });
    });
    document.getElementById('ed-par-inc')?.addEventListener('click', () => {
      const cur = parseInt(this.edParVal.textContent || '1', 10) || 1;
      this.cb.onEditorRuleChange({ par: Math.min(6, cur + 1) });
    });
    document.getElementById('ed-shots-dec')?.addEventListener('click', () => {
      const cur = parseInt(this.edShotsVal.textContent || '6', 10) || 6;
      this.cb.onEditorRuleChange({ maxShots: Math.max(2, cur - 1) });
    });
    document.getElementById('ed-shots-inc')?.addEventListener('click', () => {
      const cur = parseInt(this.edShotsVal.textContent || '6', 10) || 6;
      this.cb.onEditorRuleChange({ maxShots: Math.min(12, cur + 1) });
    });
    document.getElementById('ed-banks-dec')?.addEventListener('click', () => {
      const cur = parseInt(this.edBanksVal.textContent || '0', 10) || 0;
      this.cb.onEditorRuleChange({ minBounces: Math.max(0, cur - 1) });
    });
    document.getElementById('ed-banks-inc')?.addEventListener('click', () => {
      const cur = parseInt(this.edBanksVal.textContent || '0', 10) || 0;
      this.cb.onEditorRuleChange({ minBounces: Math.min(5, cur + 1) });
    });

    document.getElementById('btn-ed-test')?.addEventListener('click', () => {
      this.cb.onEditorTestPlay();
    });
    document.getElementById('btn-ed-share')?.addEventListener('click', () => {
      this.openEditorShareModal();
    });
    document.getElementById('btn-ed-clear')?.addEventListener('click', () => {
      this.cb.onEditorClearNew();
    });
    document.getElementById('btn-ed-exit')?.addEventListener('click', () => {
      this.cb.onExitEditor();
    });
    document.getElementById('btn-close-ed-share')?.addEventListener('click', () => {
      this.editorShareModal.classList.add('hidden');
      this.refreshModalOpenFlag();
    });
    document.getElementById('btn-ed-save-slot')?.addEventListener('click', () => {
      this.cb.onEditorSaveCurrent();
      this.renderEditorShareModalList();
    });
    document.getElementById('btn-ed-copy-code')?.addEventListener('click', () => {
      const code = this.edShareCodeOut.value;
      if (!code) return;
      this.edShareCodeOut.focus();
      this.edShareCodeOut.select();
      if (navigator.clipboard?.writeText) {
        navigator.clipboard.writeText(code).catch(() => {});
      }
      this.showToast('SHARE CODE COPIED!', 'Send this code to friends to challenge them!', 1.6);
    });
    document.getElementById('btn-ed-import-play')?.addEventListener('click', () => {
      const ok = this.cb.onEditorImportCode(this.edImportCodeIn.value, true);
      if (ok) {
        this.editorShareModal.classList.add('hidden');
        this.refreshModalOpenFlag();
      } else {
        this.showToast('INVALID CODE', 'Check your FPF1-... share code or JSON and try again.', 1.8);
      }
    });
    document.getElementById('btn-ed-import-edit')?.addEventListener('click', () => {
      const ok = this.cb.onEditorImportCode(this.edImportCodeIn.value, false);
      if (ok) {
        this.editorShareModal.classList.add('hidden');
        this.refreshModalOpenFlag();
      } else {
        this.showToast('INVALID CODE', 'Check your FPF1-... share code or JSON and try again.', 1.8);
      }
    });

    document.getElementById('btn-title-levels')?.addEventListener('click', () => {
      this.openLevelsModal(this.lastSave);
    });
    document.getElementById('btn-title-pucks')?.addEventListener('click', () => {
      this.openPuckLabModal(this.lastSave);
    });
    this.btnTitleGfx.addEventListener('click', () => this.cb.onToggleGraphics());
    this.btnTitleMute.addEventListener('click', () => this.cb.onToggleMute());

    // Optional featured YouTube content button (only rendered when a real content ID is configured)
    if (this.cb.onOpenFeaturedContent && YT_FEATURED_CONTENT.id.trim()) {
      const footer = this.btnTitleMute.parentElement;
      if (footer) {
        const ytBtn = document.createElement('button');
        ytBtn.type = 'button';
        ytBtn.className = 'btn btn-cyan';
        ytBtn.id = 'btn-title-yt-content';
        ytBtn.textContent = YT_FEATURED_CONTENT.label;
        ytBtn.addEventListener('click', () => this.cb.onOpenFeaturedContent?.());
        footer.appendChild(ytBtn);
      }
    }

    this.btnHudMode.addEventListener('click', () => this.cb.onCycleMode());
    this.btnHudDiff.addEventListener('click', () => this.cb.onCycleDifficulty());
    document.getElementById('btn-hud-levels')?.addEventListener('click', () => {
      this.openLevelsModal(this.lastSave);
    });
    document.getElementById('btn-hud-pucks')?.addEventListener('click', () => {
      this.openPuckLabModal(this.lastSave);
    });
    document.getElementById('btn-hud-retry')?.addEventListener('click', () => {
      this.cb.onRetry();
    });
    this.btnHudGfx.addEventListener('click', () => this.cb.onToggleGraphics());
    this.btnHudMute.addEventListener('click', () => this.cb.onToggleMute());

    document.getElementById('btn-skip-replay')?.addEventListener('click', () => {
      this.cb.onSkipReplay();
    });
    document.getElementById('btn-close-levels')?.addEventListener('click', () => {
      this.closeAllModals();
    });
    document.getElementById('btn-close-pucklab')?.addEventListener('click', () => {
      this.closeAllModals();
    });

    // Puck Lab Customizer tabs, spin pulse button, and live color pickers
    this.labTabButtons = Array.from(
      document.querySelectorAll<HTMLButtonElement>('[data-lab-tab]'),
    );
    for (const btn of this.labTabButtons) {
      btn.addEventListener('click', () => {
        const tab = (btn.dataset.labTab as 'skins' | 'trails' | 'decals') || 'skins';
        this.setLabTab(tab);
      });
    }

    document.getElementById('btn-lab-spin-pulse')?.addEventListener('click', () => {
      this.puckPreview3d?.triggerSpinPulse();
    });

    const onCustomColorInput = () => {
      if (!this.lastSave) return;
      const custom: CustomPuckColors = {
        primaryHex: this.labColorPrimary.value,
        glowHex: this.labColorGlow.value,
        intensity: parseFloat(this.labGlowIntensity.value) || 1.55,
      };
      this.labGlowVal.textContent = `${custom.intensity.toFixed(1)}×`;
      this.cb.onUpdateCustomPuck(custom);
      this.syncPuckLabPreviewAndSummary();
      this.renderLabSkinsGrid();
      this.renderLabDecalsGrid();
    };
    this.labColorPrimary?.addEventListener('input', onCustomColorInput);
    this.labColorGlow?.addEventListener('input', onCustomColorInput);
    this.labGlowIntensity?.addEventListener('input', onCustomColorInput);
  }

  public setEditorActiveTool(tool: EditorTool): void {
    for (const btn of this.editorToolButtons) {
      btn.classList.toggle('active', btn.dataset.edTool === tool);
    }
  }

  public showEditorHud(show: boolean): void {
    this.editorHud.classList.toggle('hidden', !show);
    if (show) {
      this.titleOverlay.classList.add('hidden');
      this.hudTop.classList.add('hidden');
      this.hudSubbar.classList.add('hidden');
      this.hudBottom.classList.add('hidden');
      this.hideResultModal();
      this.hideTournamentModal();
      this.hideHatTrickBanner();
      this.setReplayVisible(false);
    }
  }

  public syncEditorHud(level: LevelDef, sel: EditorSelection | null): void {
    if (document.activeElement !== this.editorNameInput) {
      this.editorNameInput.value = level.name;
    }
    this.edParVal.textContent = String(level.par);
    this.edShotsVal.textContent = String(level.maxShots);
    this.edBanksVal.textContent = String(level.minBounces ?? 0);

    // Contextual Selected-Object Inspector
    if (!sel) {
      this.editorInspector.classList.add('hidden');
      this.editorInspector.innerHTML = '';
      return;
    }

    const buttons: Array<{ label: string; action: string; danger?: boolean }> = [];
    let title = '';
    if (sel.kind === 'puck') {
      title = '⚫ PUCK SPAWN (Drag to move)';
    } else if (sel.kind === 'goal') {
      title = `🥅 GOAL NET (Width ${level.goal.openingHeight})`;
      buttons.push({ label: 'NARROWER', action: 'goal_narrow' });
      buttons.push({ label: 'WIDER', action: 'goal_wide' });
    } else if (sel.kind === 'bumper') {
      const b = level.bumpers[sel.index];
      title = `🟡 BUMPER #${sel.index + 1} (R:${b?.radius ?? 24})`;
      buttons.push({ label: 'SIZE −', action: 'bumper_small' });
      buttons.push({ label: 'SIZE +', action: 'bumper_big' });
      buttons.push({ label: '🗑️ DELETE', action: 'delete', danger: true });
    } else if (sel.kind === 'wall') {
      const w = level.walls[sel.index];
      title = `${w?.style === 'steel' ? '📐 ANGLED WALL' : '🧱 BLOCKER'} (${w?.angleDeg ?? 0}°)`;
      buttons.push({ label: '⟲ −15°', action: 'wall_rot_ccw' });
      buttons.push({ label: '⟳ +15°', action: 'wall_rot_cw' });
      buttons.push({ label: 'LEN −', action: 'wall_short' });
      buttons.push({ label: 'LEN +', action: 'wall_long' });
      buttons.push({ label: 'STYLE', action: 'wall_style' });
      buttons.push({ label: '🗑️ DELETE', action: 'delete', danger: true });
    } else if (sel.kind === 'teleporter_a' || sel.kind === 'teleporter_b') {
      const tp = level.teleporters?.[sel.index];
      const sideLabel = sel.kind === 'teleporter_a' ? 'ENTRY A' : 'EXIT B';
      title = `🌀 PORTAL #${sel.index + 1} (${sideLabel} · Exit ${tp?.b.exitAngleDeg ?? 0}°)`;
      buttons.push({ label: 'EXIT ⟲ −15°', action: 'tp_rot_ccw' });
      buttons.push({ label: 'EXIT ⟳ +15°', action: 'tp_rot_cw' });
      buttons.push({ label: '🗑️ DELETE PAIR', action: 'delete', danger: true });
    } else if (sel.kind === 'mover') {
      const m = level.movers[sel.index];
      title = `🤖 MOVER (${m?.kind === 'goalie' ? 'GOALIE' : 'BLOCKER'} · ${m?.axis.toUpperCase()} · Spd ${m?.speed.toFixed(1)})`;
      buttons.push({ label: 'AXIS X/Y', action: 'mover_axis' });
      buttons.push({ label: 'RANGE −', action: 'mover_range_dec' });
      buttons.push({ label: 'RANGE +', action: 'mover_range_inc' });
      buttons.push({ label: 'SPD −', action: 'mover_spd_dec' });
      buttons.push({ label: 'SPD +', action: 'mover_spd_inc' });
      buttons.push({ label: 'GOALIE/BLOCK', action: 'mover_kind' });
      buttons.push({ label: '🗑️ DELETE', action: 'delete', danger: true });
    } else if (sel.kind === 'slick') {
      const s = level.slickPatches?.[sel.index];
      title = `❄️ SLICK ICE (${s?.width ?? 170}×${s?.height ?? 60})`;
      buttons.push({ label: 'WIDER', action: 'slick_wide' });
      buttons.push({ label: 'TALLER', action: 'slick_tall' });
      buttons.push({ label: '🗑️ DELETE', action: 'delete', danger: true });
    }

    this.editorInspector.innerHTML = '';
    const titleSpan = document.createElement('span');
    titleSpan.className = 'editor-inspector-title';
    titleSpan.textContent = title;
    this.editorInspector.appendChild(titleSpan);

    for (const b of buttons) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = b.danger ? 'btn hud-btn btn-rose' : 'btn hud-btn';
      btn.style.minHeight = '32px';
      btn.style.fontSize = '11.5px';
      btn.style.padding = '3px 9px';
      btn.textContent = b.label;
      btn.addEventListener('click', () => this.cb.onEditorMutateSelected(b.action));
      this.editorInspector.appendChild(btn);
    }
    this.editorInspector.classList.remove('hidden');
  }

  public openEditorShareModal(): void {
    const lvl = this.cb.onEditorGetCurrentLevel();
    this.edShareCodeOut.value = encodeLevelShareCode(lvl);
    this.edImportCodeIn.value = '';
    this.renderEditorShareModalList();
    this.modalOpen = true;
    this.editorShareModal.classList.remove('hidden');
  }

  private renderEditorShareModalList(): void {
    const saved = this.lastSave?.customLevels ?? [];
    this.edSavedCountLabel.textContent = `MY CUSTOM LEVELS (${saved.length}) & COMMUNITY TEMPLATES`;
    this.edCustomLevelsList.innerHTML = '';

    const renderRow = (entry: CustomLevelEntry, isSample: boolean) => {
      const row = document.createElement('div');
      row.className = 'custom-level-row';
      const metaParts = [
        isSample ? 'Community Template' : 'Saved Puzzle',
        `Par ${entry.level.par}`,
        entry.level.minBounces ? `≥${entry.level.minBounces} Banks` : null,
        entry.level.teleporters?.length ? `🌀×${entry.level.teleporters.length}` : null,
        entry.level.movers.length ? `🤖×${entry.level.movers.length}` : null,
      ].filter(Boolean);

      row.innerHTML = `
        <div class="custom-level-info">
          <span class="custom-level-name">${entry.name}</span>
          <span class="custom-level-meta">${metaParts.join(' · ')}</span>
        </div>
        <div class="custom-level-btns"></div>
      `;
      const btns = row.querySelector('.custom-level-btns')!;

      const playBtn = document.createElement('button');
      playBtn.type = 'button';
      playBtn.className = 'btn btn-emerald';
      playBtn.textContent = '▶ PLAY';
      playBtn.addEventListener('click', () => {
        this.editorShareModal.classList.add('hidden');
        this.refreshModalOpenFlag();
        this.cb.onEditorLoadSaved(entry, true);
      });
      btns.appendChild(playBtn);

      const editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.className = 'btn btn-cyan';
      editBtn.textContent = isSample ? 'REMIX' : 'EDIT';
      editBtn.addEventListener('click', () => {
        this.editorShareModal.classList.add('hidden');
        this.refreshModalOpenFlag();
        this.cb.onEditorLoadSaved(entry, false);
      });
      btns.appendChild(editBtn);

      if (!isSample) {
        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'btn btn-rose';
        delBtn.textContent = '🗑️';
        delBtn.addEventListener('click', () => {
          this.cb.onEditorDeleteSaved(entry.id);
          this.renderEditorShareModalList();
        });
        btns.appendChild(delBtn);
      }

      this.edCustomLevelsList.appendChild(row);
    };

    for (const entry of saved) renderRow(entry, false);
    for (const sample of COMMUNITY_SAMPLE_LEVELS) renderRow(sample, true);
  }

  private setLabTab(tab: 'skins' | 'trails' | 'decals'): void {
    this.activeLabTab = tab;
    for (const btn of this.labTabButtons) {
      btn.classList.toggle('active', btn.dataset.labTab === tab);
    }
    this.labPaneSkins.classList.toggle('hidden', tab !== 'skins');
    this.labPaneTrails.classList.toggle('hidden', tab !== 'trails');
    this.labPaneDecals.classList.toggle('hidden', tab !== 'decals');
  }

  private lastSave!: SaveData;

  public syncSave(save: SaveData, systemAudioEnabled = this.lastSystemAudioEnabled): void {
    this.lastSave = save;
    this.lastSystemAudioEnabled = systemAudioEnabled;
    this.setSelectedDifficulty(save.aiDifficulty ?? 'medium');
    this.updateMuteLabel(save.muted, systemAudioEnabled);
    this.updateGraphicsLabel(save.graphicsQuality ?? 'ultra');

    const totalStars = Object.values(save.records).reduce((sum, r) => sum + r.stars, 0);
    const cleared = Object.keys(save.records).length;
    const puzzlePart =
      cleared > 0
        ? `Campaign: ${ytPlayables.formatNumber(cleared)}/${ytPlayables.formatNumber(LEVELS.length)} (★${ytPlayables.formatNumber(totalStars)})`
        : `${ytPlayables.formatNumber(LEVELS.length)} Stages`;
    const cupPart = `🏆 Cups: ${ytPlayables.formatNumber(save.frozenCupWins ?? 0)}`;
    const trickCleared = Object.keys(save.trickshotRecords ?? {}).length;
    const trickPart = `🌀 Tricks: ${ytPlayables.formatNumber(trickCleared)}/${ytPlayables.formatNumber(TRICKSHOT_LEVELS.length)}`;
    const bestPart = `Best: ${ytPlayables.formatNumber(save.arcadeBestScore ?? 0)}`;
    this.titleProgress.textContent = `${puzzlePart}  ·  ${cupPart}  ·  ${trickPart}  ·  ${bestPart}`;
  }

  public setSelectedDifficulty(diff: AiDifficulty): void {
    for (const btn of this.diffButtons) {
      btn.classList.toggle('active', btn.dataset.diff === diff);
    }
  }

  public updateMuteLabel(userMuted: boolean, systemAudioEnabled = this.lastSystemAudioEnabled): void {
    this.lastSystemAudioEnabled = systemAudioEnabled;
    const effMuted = userMuted || !systemAudioEnabled;
    this.btnHudMute.textContent = effMuted ? 'SFX OFF' : 'SFX ON';
    this.btnTitleMute.textContent = effMuted ? 'SFX: OFF' : 'SFX: ON';
  }

  public setSystemPaused(paused: boolean): void {
    this.systemPaused = paused;
    if (paused) {
      this.puckPreview3d?.stop();
    } else if (!this.puckLabModal.classList.contains('hidden')) {
      this.puckPreview3d?.start();
    }
  }

  public updateGraphicsLabel(quality: GraphicsQuality): void {
    const isUltra = quality === 'ultra';
    this.btnHudGfx.textContent = isUltra ? 'GFX: ULTRA' : 'GFX: HIGH';
    this.btnTitleGfx.textContent = isUltra ? 'GFX: ULTRA' : 'GFX: HIGH';
  }

  public showTitle(show: boolean): void {
    this.titleOverlay.classList.toggle('hidden', !show);
    this.hudTop.classList.toggle('hidden', show);
    this.hudSubbar.classList.toggle('hidden', show);
    this.hudBottom.classList.toggle('hidden', show);
    if (show) {
      this.editorHud.classList.add('hidden');
      this.hideResultModal();
      this.hideTournamentModal();
      this.hideHatTrickBanner();
      this.hideToast();
      this.setReplayVisible(false);
    }
  }

  public setBottomTip(text: string): void {
    this.hudBottomTip.textContent = text;
  }

  public showToast(title: string, sub = '', duration = 1.6): void {
    this.toastTitle.textContent = title;
    this.toastSub.textContent = sub;
    this.toastSub.classList.toggle('hidden', !sub);
    this.toastBanner.classList.add('show');
    this.toastTimer = duration;
  }

  public showHatTrickBanner(title: string, sub: string, duration = 3.6): void {
    this.hatTrickTitle.textContent = title;
    this.hatTrickSub.textContent = sub;
    this.hatTrickBanner.classList.add('show');
    this.hatTrickTimer = duration;
    // Clear standard toast so it never competes with the Hat-Trick banner
    this.toastBanner.classList.remove('show');
    this.toastTimer = 0;
  }

  public hideHatTrickBanner(): void {
    this.hatTrickBanner.classList.remove('show');
    this.hatTrickTimer = 0;
  }

  public hideToast(): void {
    this.toastBanner.classList.remove('show');
    this.toastTimer = 0;
  }

  public tickToast(dt: number): void {
    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) {
        this.toastBanner.classList.remove('show');
      }
    }
    if (this.hatTrickTimer > 0) {
      this.hatTrickTimer -= dt;
      if (this.hatTrickTimer <= 0) {
        this.hatTrickBanner.classList.remove('show');
      }
    }
  }

  public setReplayVisible(visible: boolean, label = 'INSTANT REPLAY · 0.35×'): void {
    this.replayHud.classList.toggle('hidden', !visible);
    if (visible) {
      this.replayLabel.textContent = label;
      this.toastBanner.classList.remove('show');
      this.toastTimer = 0;
      this.hudSubbar.classList.add('hidden');
    } else if (this.titleOverlay.classList.contains('hidden')) {
      this.hudSubbar.classList.remove('hidden');
    }
  }

  public updateHud(state: GameStateSnapshot, dailyModLabel?: string): void {
    if (state.screen === 'title' || state.mode === 'editor') return;

    this.btnHudDiff.classList.toggle('hidden', state.mode !== 'vs_ai');
    this.btnHudBackEditor.classList.toggle('hidden', state.mode !== 'custom');
    this.hudShotsPill.classList.remove('p1-turn', 'p2-turn');

    if (state.mode === 'vs_ai') {
      const cfg = AI_DIFFICULTY_CONFIGS[state.aiDifficulty];
      this.btnHudDiff.textContent = cfg.shortLabel;
      this.btnHudMode.textContent = 'MODE: AI';
      this.hudLevelTitle.textContent = `YOU ${state.playerScore} - ${state.aiScore} AI`;
      this.hudLevelSub.textContent = `First to ${state.winScore}`;
      this.hudShotsText.textContent = state.turn === 'player' ? 'YOUR TURN' : 'AI AIMING…';
      this.hudPips.innerHTML = '';
    } else if (state.mode === 'tournament') {
      const roundObj = TOURNAMENT_ROUNDS[state.tournamentRound] ?? TOURNAMENT_ROUNDS[0];
      this.btnHudMode.textContent = 'MODE: CUP';
      this.hudLevelTitle.textContent = `YOU ${state.playerScore} - ${state.aiScore} ${roundObj.opponentName.split(' ')[0]}`;
      this.hudLevelSub.textContent = `🏆 ${roundObj.roundTitle} · First to ${roundObj.winScore}`;
      this.hudShotsText.textContent = state.turn === 'player' ? 'YOUR TURN' : 'RIVAL AIMING…';
      this.hudPips.innerHTML = '';
    } else if (state.mode === 'trickshot') {
      this.btnHudMode.textContent = 'MODE: TRICK';
      this.hudLevelTitle.textContent = `TRICK ${state.trickshotIndex + 1}/${state.trickshotCount}: ${state.levelName}`;
      this.hudLevelSub.textContent = `Par ${state.par}${state.minBounces > 0 ? ` · ≥${state.minBounces} Bank` : ''}`;
      this.hudShotsText.textContent = `SHOTS ${state.shotsUsed}/${state.maxShots}`;
      this.renderPips(state.maxShots, state.maxShots - state.shotsUsed, false);
    } else if (state.mode === 'custom') {
      this.btnHudMode.textContent = 'MODE: CUSTOM';
      this.hudLevelTitle.textContent = `CUSTOM: ${state.levelName}`;
      this.hudLevelSub.textContent = `Par ${state.par}${state.minBounces > 0 ? ` · ≥${state.minBounces} Bank` : ''}`;
      this.hudShotsText.textContent = `SHOTS ${state.shotsUsed}/${state.maxShots}`;
      this.renderPips(state.maxShots, state.maxShots - state.shotsUsed, false);
    } else if (state.mode === 'vs_2p') {
      const isP1 = state.turn === 'p1';
      this.btnHudMode.textContent = 'MODE: 2P';
      this.hudLevelTitle.textContent = `P1 ${state.p1Score} - ${state.p2Score} P2`;
      this.hudLevelSub.textContent = `First to ${state.winScore}`;
      this.hudShotsText.textContent = isP1 ? 'PLAYER 1 TURN' : 'PLAYER 2 TURN';
      this.hudShotsPill.classList.add(isP1 ? 'p1-turn' : 'p2-turn');
      this.hudPips.innerHTML = '';
    } else if (state.mode === 'arcade') {
      this.btnHudMode.textContent = 'MODE: ARCADE';
      this.hudLevelTitle.textContent = `SCORE ${ytPlayables.formatNumber(state.score)}`;
      this.hudLevelSub.textContent = `Stage ${ytPlayables.formatNumber(state.arcadeStage)} · Best ${ytPlayables.formatNumber(state.arcadeBestScore)}`;
      this.hudShotsText.textContent = `${state.arcadeTimeLeft.toFixed(1)}s`;
      this.hudPips.innerHTML = '';
    } else if (state.mode === 'daily') {
      this.btnHudMode.textContent = 'MODE: DAILY';
      this.hudLevelTitle.textContent = `DAILY ${state.dailyDateSeed}`;
      this.hudLevelSub.textContent = `Par ${state.par}`;
      this.hudShotsText.textContent = `SHOTS ${state.shotsUsed}/${state.maxShots}`;
      this.renderPips(state.maxShots, state.maxShots - state.shotsUsed, false);
    } else if (state.mode === 'endless') {
      this.btnHudMode.textContent = 'MODE: ENDLESS';
      this.hudLevelTitle.textContent = `WAVE ${state.endlessWave}`;
      const streakStr =
        state.endlessGoalStreak > 0 ? ` · 🔥 ${state.endlessGoalStreak % 3 === 0 ? '3/3' : `${state.endlessGoalStreak % 3}/3`}` : '';
      this.hudLevelSub.textContent = `Best W${state.endlessBestWave}${streakStr}`;
      this.hudShotsText.textContent = `SHOTS ${state.shotsUsed}/${state.maxShots}`;
      this.renderPips(3, state.endlessLives, true);
    } else {
      const tier = getTierForLevel(state.level);
      this.btnHudMode.textContent = 'MODE: PUZZLE';
      this.hudLevelTitle.textContent = `LVL ${state.level}/${LEVELS.length}: ${state.levelName}`;
      this.hudLevelSub.textContent = `${tier.code} · Par ${state.par}`;
      this.hudShotsText.textContent = `SHOTS ${state.shotsUsed}/${state.maxShots}`;
      this.renderPips(state.maxShots, state.maxShots - state.shotsUsed, false);
    }

    // Subbar: Boss HP / 2P Turn Banner / Endless Active Modifiers / Active Goalie Power-Ups / Arcade Streak
    const showBoss = state.isBossLevel && state.bossMaxHp > 0;
    this.bossHpWrap.classList.toggle('hidden', !showBoss);
    if (showBoss) {
      const bName = state.bossName || 'BOSS';
      this.bossNameLabel.textContent = state.bossHp <= 1 ? `${bName} (ENRAGED)` : bName;
      let segs = '';
      for (let i = 0; i < state.bossMaxHp; i++) {
        segs += `<div class="boss-seg ${i < state.bossHp ? '' : 'empty'}"></div>`;
      }
      this.bossHpSegs.innerHTML = segs;
    }

    const show2p = state.mode === 'vs_2p';
    this.showdownStrip.classList.toggle('hidden', !show2p);
    if (show2p) {
      const isP1 = state.turn === 'p1';
      const streakTag =
        state.p1GoalStreak === 2
          ? ' · 🔥 P1 ON HAT-TRICK WATCH (2/3)'
          : state.p2GoalStreak === 2
            ? ' · 🔥 P2 ON HAT-TRICK WATCH (2/3)'
            : '';
      this.showdownStrip.className = `showdown-strip ${isP1 ? 'p1' : 'p2'}`;
      this.showdownStrip.textContent = isP1
        ? `● PLAYER 1 TURN (BLUE) — SHOOT RIGHT${streakTag}`
        : `● PLAYER 2 TURN (RED) — SHOOT LEFT${streakTag}`;
    }

    const showEndlessMods =
      state.mode === 'endless' && state.activeEndlessModifiers.length > 0;
    this.endlessModsBar.classList.toggle('hidden', !showEndlessMods);
    if (showEndlessMods) {
      this.endlessModsBar.innerHTML = state.activeEndlessModifiers
        .map((id) => {
          const def = getEndlessModifierDef(id);
          return `<span class="endless-mod-chip" style="border-color:${def.accentHex}"><span>${def.icon}</span><span>${def.shortLabel}</span></span>`;
        })
        .join('');
    }

    // Active temporary goalie power-up indicators (2P Showdown & Endless Survival)
    const activePUs = state.activeGoaliePowerups;
    const showPUs = activePUs.length > 0 && (state.mode === 'vs_2p' || state.mode === 'endless');
    this.powerupActiveBar.classList.toggle('hidden', !showPUs);
    if (showPUs) {
      this.powerupActiveBar.innerHTML = activePUs
        .map((pu) => {
          const cls = pu.kind === 'giant_pads' ? 'giant-pads' : 'magnetic-pull';
          const icon = pu.kind === 'giant_pads' ? '🛡️' : '🧲';
          const ownerTag =
            state.mode === 'vs_2p' ? (pu.owner === 'p1' ? 'P1 ' : 'P2 ') : '';
          const label = pu.kind === 'giant_pads' ? 'GIANT PADS' : 'MAGNET PULL';
          const secs = Math.max(1, Math.ceil(pu.timeLeft));
          return `<span class="powerup-pill ${cls}"><span>${icon} ${ownerTag}${label}</span><span class="powerup-pill-timer">${secs}s</span></span>`;
        })
        .join('');
    }

    let stripText = '';
    if (state.mode === 'arcade') {
      const mult =
        state.arcadeMultiplier > 1
          ? ` · ${state.arcadeMultiplier}× BOOST (${Math.ceil(state.arcadeMultiplierTimeLeft)}s)`
          : '';
      const streak = state.arcadeStreak >= 2 ? `🔥 ${state.arcadeStreak} STREAK` : 'BANK SHOTS ONLY';
      stripText = `${streak}${mult}`;
    } else if (state.mode === 'tournament') {
      const roundObj = TOURNAMENT_ROUNDS[state.tournamentRound] ?? TOURNAMENT_ROUNDS[0];
      const streakTag = state.currentGoalStreak >= 2 ? ` · 🔥 ${state.currentGoalStreak} GOAL STREAK` : '';
      stripText = `🏆 ${roundObj.roundCode}: ${roundObj.opponentName} · ${roundObj.rinkModifier}${streakTag}`;
    } else if (state.mode === 'trickshot') {
      const bankReq = state.minBounces > 0 ? `≥${state.minBounces} BANK${state.minBounces > 1 ? 'S' : ''} REQUIRED` : 'TRICKSHOT CHALLENGE';
      stripText = `🌀 ${bankReq} · PAR ${state.par}`;
    } else if (state.mode === 'daily' && dailyModLabel) {
      stripText = `MODIFIER: ${dailyModLabel}`;
    } else if (state.mode === 'puzzle' && state.minBounces > 0) {
      stripText = `BANK CHALLENGE · ≥${state.minBounces} BOUNCE${state.minBounces > 1 ? 'S' : ''} REQUIRED`;
    }
    this.arcadeStrip.classList.toggle('hidden', !stripText || showBoss || show2p || showEndlessMods);
    if (stripText && !showBoss && !show2p && !showEndlessMods) {
      this.arcadeStrip.textContent = stripText;
    }
  }

  public showModifierModal(waveCleared: number, choices: EndlessModifierDef[]): void {
    this.modalOpen = true;
    this.modifierTitle.textContent = `WAVE ${waveCleared} CLEARED!`;
    this.modifierSub.textContent = `Choose 1 modifier card for Wave ${waveCleared + 1}`;
    this.modifierCardsGrid.innerHTML = '';

    for (const mod of choices) {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'modifier-card';
      card.style.borderColor = mod.accentHex;
      card.style.boxShadow = `0 6px 24px ${mod.accentHex}33`;
      card.innerHTML = `
        <div class="modifier-icon" style="border-color:${mod.accentHex}">${mod.icon}</div>
        <div class="modifier-card-body">
          <div class="modifier-title">${mod.name}</div>
          <div class="modifier-desc">${mod.description}</div>
        </div>
        <div class="modifier-pick-tag" style="color:${mod.accentHex}">SELECT</div>
      `;
      card.addEventListener('click', () => {
        this.hideModifierModal();
        this.cb.onPickEndlessModifier(mod.id);
      });
      this.modifierCardsGrid.appendChild(card);
    }

    this.modifierModal.classList.remove('hidden');
  }

  public hideModifierModal(): void {
    this.modifierModal.classList.add('hidden');
    this.refreshModalOpenFlag();
  }

  public showTournamentLadderModal(opts: {
    title: string;
    subtitle: string;
    currentRound: number;
    completedRounds: number;
    cupWins: number;
    primaryLabel: string;
    onPrimary: () => void;
    onMenu: () => void;
  }): void {
    this.modalOpen = true;
    this.tournamentTitle.textContent = opts.title;
    this.tournamentCupWins.textContent = `🏆 FROZEN CUPS WON: ${opts.cupWins}`;
    this.tournamentSub.textContent = opts.subtitle;

    this.tournamentLadder.innerHTML = '';
    for (const r of TOURNAMENT_ROUNDS) {
      const isCleared = r.roundIndex < opts.completedRounds;
      const isCurrent = r.roundIndex === opts.currentRound && opts.completedRounds < TOURNAMENT_ROUNDS.length;
      const stateCls = isCleared ? 'cleared' : isCurrent ? 'current' : 'locked';
      const statusText = isCleared ? 'DEFEATED ✓' : isCurrent ? 'NEXT MATCH ▸' : 'LOCKED 🔒';

      const rung = document.createElement('div');
      rung.className = `tournament-rung ${stateCls}`;
      rung.innerHTML = `
        <div class="tournament-badge" style="border-color:${r.accentHex}">${r.badgeIcon}</div>
        <div class="tournament-info">
          <div class="tournament-round-label" style="color:${r.accentHex}">${r.roundCode} · ${r.roundTitle}</div>
          <div class="tournament-opp-name">${r.opponentName}</div>
          <div class="tournament-meta">${r.rinkModifier} · Speed ${r.speedRating} · Acc ${r.accuracyRating}</div>
        </div>
        <div class="tournament-status ${stateCls}">${statusText}</div>
      `;
      this.tournamentLadder.appendChild(rung);
    }

    this.tournamentActions.innerHTML = '';
    const playBtn = document.createElement('button');
    playBtn.type = 'button';
    playBtn.className = 'btn btn-primary';
    playBtn.style.minHeight = '44px';
    playBtn.style.fontSize = '15px';
    playBtn.textContent = opts.primaryLabel;
    playBtn.addEventListener('click', () => {
      this.hideTournamentModal();
      opts.onPrimary();
    });
    this.tournamentActions.appendChild(playBtn);

    const menuBtn = document.createElement('button');
    menuBtn.type = 'button';
    menuBtn.className = 'btn';
    menuBtn.textContent = 'MAIN MENU';
    menuBtn.addEventListener('click', () => {
      this.hideTournamentModal();
      opts.onMenu();
    });
    this.tournamentActions.appendChild(menuBtn);

    this.hudTop.classList.add('hidden');
    this.hudSubbar.classList.add('hidden');
    this.hudBottom.classList.add('hidden');
    this.tournamentModal.classList.remove('hidden');
  }

  public hideTournamentModal(): void {
    this.tournamentModal.classList.add('hidden');
    if (this.titleOverlay.classList.contains('hidden')) {
      this.hudTop.classList.remove('hidden');
      this.hudSubbar.classList.remove('hidden');
      this.hudBottom.classList.remove('hidden');
    }
    this.refreshModalOpenFlag();
  }

  private renderPips(total: number, filled: number, isLives: boolean): void {
    const cap = Math.min(total, 11);
    let html = '';
    for (let i = 0; i < cap; i++) {
      const cls = isLives
        ? i < filled
          ? 'hud-pip life'
          : 'hud-pip used'
        : i < filled
          ? 'hud-pip'
          : 'hud-pip used';
      html += `<span class="${cls}"></span>`;
    }
    this.hudPips.innerHTML = html;
  }

  public showResultModal(cfg: ResultModalConfig): void {
    this.modalOpen = true;
    this.resultTitle.textContent = cfg.title;
    this.resultSub.textContent = cfg.subtitle;
    if (cfg.stars !== undefined) {
      this.resultStars.classList.remove('hidden');
      this.resultStars.textContent = '★'.repeat(cfg.stars) + '☆'.repeat(Math.max(0, 3 - cfg.stars));
    } else {
      this.resultStars.classList.add('hidden');
    }
    this.resultActions.innerHTML = '';
    const buttons: HTMLButtonElement[] = [];
    for (const act of cfg.actions) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = act.rewarded
        ? 'btn btn-rewarded'
        : act.primary
          ? 'btn btn-primary'
          : 'btn';
      if (act.primary || act.rewarded) {
        btn.style.minHeight = '44px';
        btn.style.fontSize = '15px';
      }
      btn.textContent = act.label;
      btn.addEventListener('click', () => {
        if (act.rewarded) {
          for (const b of buttons) b.disabled = true;
          act.onClick();
          return;
        }
        this.hideResultModal();
        act.onClick();
      });
      buttons.push(btn);
      this.resultActions.appendChild(btn);
    }
    this.resultModal.classList.remove('hidden');
  }

  public setResultActionsDisabled(disabled: boolean): void {
    const btns = this.resultActions.querySelectorAll<HTMLButtonElement>('button');
    for (const b of btns) {
      b.disabled = disabled;
    }
  }

  public hideResultModal(): void {
    this.resultModal.classList.add('hidden');
    this.refreshModalOpenFlag();
  }

  public openLevelsModal(save: SaveData, tierId?: number): void {
    this.lastSave = save;
    this.modalOpen = true;
    const focusLvl = Math.min(LEVELS.length, Math.max(1, save.unlockedLevel || 1));
    this.activeTierId = tierId ?? getTierForLevel(focusLvl).id;
    this.renderLevelsModal();
    this.levelsModal.classList.remove('hidden');
  }

  private renderLevelsModal(): void {
    const save = this.lastSave;
    const totalStars = Object.values(save.records).reduce((sum, r) => sum + r.stars, 0);
    const cleared = Object.keys(save.records).length;
    const trickCleared = Object.keys(save.trickshotRecords ?? {}).length;
    this.levelsProgressBar.textContent = `CAMPAIGN ${cleared}/${LEVELS.length} (★${totalStars})  ·  🌀 TRICKSHOTS ${trickCleared}/${TRICKSHOT_LEVELS.length}`;

    // Render 5 Campaign Tier Tabs + Trickshot Pack Tab
    this.tierTabsEl.innerHTML = '';
    for (const tier of LEVEL_TIERS) {
      const tierLevels = LEVELS.filter((l) => l.id >= tier.startId && l.id <= tier.endId);
      const tierStars = tierLevels.reduce((sum, l) => sum + (save.records[l.id]?.stars ?? 0), 0);
      const tierMaxStars = tierLevels.length * 3;
      const tab = document.createElement('button');
      tab.type = 'button';
      tab.className = `tier-tab ${tier.id === this.activeTierId ? 'active' : ''}`;
      tab.innerHTML = `
        <span class="tier-tab-code">${tier.code}</span>
        <span class="tier-tab-range">${tier.startId}–${tier.endId}</span>
        <span class="tier-tab-stars">★${tierStars}/${tierMaxStars}</span>
      `;
      tab.addEventListener('click', () => {
        this.activeTierId = tier.id;
        this.renderLevelsModal();
      });
      this.tierTabsEl.appendChild(tab);
    }

    // Trickshot Challenge Pack Tab (id = 99)
    const trickStars = TRICKSHOT_LEVELS.reduce((sum, l) => sum + (save.trickshotRecords?.[l.id]?.stars ?? 0), 0);
    const trickTab = document.createElement('button');
    trickTab.type = 'button';
    trickTab.className = `tier-tab ${this.activeTierId === 99 ? 'active' : ''}`;
    trickTab.innerHTML = `
      <span class="tier-tab-code">🌀 TRICK</span>
      <span class="tier-tab-range">1–${TRICKSHOT_LEVELS.length}</span>
      <span class="tier-tab-stars">★${trickStars}/${TRICKSHOT_LEVELS.length * 3}</span>
    `;
    trickTab.addEventListener('click', () => {
      this.activeTierId = 99;
      this.renderLevelsModal();
    });
    this.tierTabsEl.appendChild(trickTab);

    if (this.activeTierId === 99) {
      this.tierBannerTitle.textContent = 'TRICKSHOT CHALLENGE PACK';
      this.tierBannerSub.textContent = 'Teleporters, moving obstacles & multi-wall bank shots — all stages unlocked!';
      const bannerEl = this.tierBannerTitle.parentElement;
      if (bannerEl) bannerEl.style.borderLeftColor = '#22d3ee';

      this.levelGrid.innerHTML = '';
      for (const lvl of TRICKSHOT_LEVELS) {
        const rec = save.trickshotRecords?.[lvl.id];
        const tile = document.createElement('button');
        tile.type = 'button';
        tile.className = 'level-tile';
        tile.style.setProperty('--tier-accent', '#22d3ee');
        const starsStr = rec ? '★'.repeat(rec.stars) + '☆'.repeat(3 - rec.stars) : '☆☆☆';
        const tags: string[] = [`Par ${lvl.par}`];
        if (lvl.teleporters && lvl.teleporters.length > 0) tags.push('🌀 Portal');
        if (lvl.minBounces) tags.push(`≥${lvl.minBounces} Bank`);
        tile.innerHTML = `
          <span class="level-num">TRICK ${lvl.id}</span>
          <span class="level-name">${lvl.name}</span>
          <span class="level-meta">${tags.join(' · ')}</span>
          <span class="level-stars">${starsStr}</span>
        `;
        tile.addEventListener('click', () => {
          this.closeAllModals();
          this.cb.onStartMode('trickshot', lvl.id);
        });
        this.levelGrid.appendChild(tile);
      }
      return;
    }

    const activeTier = LEVEL_TIERS.find((t) => t.id === this.activeTierId) ?? LEVEL_TIERS[0];
    this.tierBannerTitle.textContent = `${activeTier.code}: ${activeTier.name}`;
    this.tierBannerSub.textContent = activeTier.subtitle;
    const bannerEl = this.tierBannerTitle.parentElement;
    if (bannerEl) {
      bannerEl.style.borderLeftColor = activeTier.accentHex;
    }

    // Render levels in active tier
    this.levelGrid.innerHTML = '';
    const tierLevels = LEVELS.filter((l) => l.id >= activeTier.startId && l.id <= activeTier.endId);
    for (const lvl of tierLevels) {
      const unlocked = lvl.id <= save.unlockedLevel || lvl.id === 1;
      const rec = save.records[lvl.id];
      const tile = document.createElement('button');
      tile.type = 'button';
      const bossCls = lvl.id === FINAL_BOSS_LEVEL_ID ? 'final-boss' : lvl.isBoss ? 'boss' : '';
      tile.className = `level-tile ${bossCls} ${unlocked ? '' : 'locked'}`;
      tile.style.setProperty('--tier-accent', activeTier.accentHex);
      const starsStr = rec ? '★'.repeat(rec.stars) + '☆'.repeat(3 - rec.stars) : unlocked ? '☆☆☆' : '🔒';
      const labelNum = lvl.isBoss ? `BOSS ${lvl.id}` : `LVL ${lvl.id}`;
      const metaStr = lvl.isBoss
        ? `${lvl.bossConfig?.hp ?? 3} HP Boss`
        : lvl.minBounces
          ? `Par ${lvl.par} · ≥${lvl.minBounces} Bank`
          : `Par ${lvl.par}`;
      tile.innerHTML = `
        <span class="level-num">${labelNum}</span>
        <span class="level-name">${lvl.name}</span>
        <span class="level-meta">${metaStr}</span>
        <span class="level-stars">${starsStr}</span>
      `;
      if (unlocked) {
        tile.addEventListener('click', () => {
          this.closeAllModals();
          this.cb.onStartMode('puzzle', lvl.id);
        });
      }
      this.levelGrid.appendChild(tile);
    }
  }

  public openPuckLabModal(save: SaveData): void {
    this.lastSave = save;
    this.modalOpen = true;
    const custom = getCustomPuckColors(save);

    this.labColorPrimary.value = custom.primaryHex;
    this.labColorGlow.value = custom.glowHex;
    this.labGlowIntensity.value = String(custom.intensity);
    this.labGlowVal.textContent = `${custom.intensity.toFixed(1)}×`;

    this.renderLabNeonPresets();
    this.renderLabSkinsGrid();
    this.renderLabTrailStylesGrid();
    this.renderLabTrailsGrid();
    this.renderLabDecalsGrid();
    this.setLabTab(this.activeLabTab);

    this.puckLabModal.classList.remove('hidden');
    this.syncPuckLabPreviewAndSummary();
    if (!this.systemPaused) {
      this.puckPreview3d?.start();
    }
  }

  private syncPuckLabPreviewAndSummary(): void {
    const save = this.lastSave;
    if (!save) return;
    const skinId = getEquippedSkin(save);
    const custom = getCustomPuckColors(save);
    const trailColor = getEquippedTrail(save);
    const trailStyle = getEquippedTrailStyle(save);
    const decalId = getEquippedDecal(save);

    this.labSummarySkin.textContent = getPuckSkinDef(skinId).name;
    this.labSummaryTrail.textContent = `${getTrailEffectDef(trailStyle).name} · ${trailColor.name}`;
    this.labSummaryDecal.textContent = getPuckDecalDef(decalId).name;

    this.puckPreview3d?.updateVisuals(skinId, custom, decalId, trailColor, trailStyle);
  }

  private renderLabNeonPresets(): void {
    this.labNeonPresets.innerHTML = '';
    for (const preset of NEON_PALETTE_PRESETS) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'neon-preset-chip';
      chip.innerHTML = `<span class="neon-preset-dot" style="background:${preset.glowHex};box-shadow:0 0 8px ${preset.glowHex};"></span><span>${preset.name}</span>`;
      chip.addEventListener('click', () => {
        const custom: CustomPuckColors = {
          primaryHex: preset.primaryHex,
          glowHex: preset.glowHex,
          intensity: preset.intensity,
        };
        this.labColorPrimary.value = custom.primaryHex;
        this.labColorGlow.value = custom.glowHex;
        this.labGlowIntensity.value = String(custom.intensity);
        this.labGlowVal.textContent = `${custom.intensity.toFixed(1)}×`;
        this.cb.onUpdateCustomPuck(custom);
        this.puckPreview3d?.triggerSpinPulse();
        this.syncPuckLabPreviewAndSummary();
        this.renderLabSkinsGrid();
        this.renderLabDecalsGrid();
      });
      this.labNeonPresets.appendChild(chip);
    }
  }

  private renderLabSkinsGrid(): void {
    const save = this.lastSave;
    const equippedSkin = getEquippedSkin(save);
    const custom = getCustomPuckColors(save);

    this.labSkinsGrid.innerHTML = '';
    for (const skin of PUCK_SKINS) {
      const unlocked = isSkinUnlocked(skin.id, save);
      const card = document.createElement('button');
      card.type = 'button';
      card.className = `lab-card ${skin.id === equippedSkin ? 'equipped' : ''} ${unlocked ? '' : 'locked'}`;

      const swatch = document.createElement('canvas');
      swatch.className = 'lab-swatch';
      swatch.width = 96;
      swatch.height = 96;
      const sctx = swatch.getContext('2d');
      if (sctx) {
        sctx.drawImage(createPuckSkinCanvas(skin.id, 128, custom), 0, 0, 96, 96);
      }
      card.appendChild(swatch);

      const nameEl = document.createElement('div');
      nameEl.className = 'lab-name';
      nameEl.textContent = skin.name;
      card.appendChild(nameEl);

      const hintEl = document.createElement('div');
      hintEl.className = 'lab-hint';
      hintEl.textContent = unlocked
        ? skin.id === equippedSkin
          ? 'EQUIPPED'
          : skin.tagline
        : `🔒 ${skin.unlockHint}`;
      card.appendChild(hintEl);

      if (unlocked) {
        card.addEventListener('click', () => {
          this.cb.onEquipSkin(skin.id);
          this.puckPreview3d?.triggerSpinPulse();
          this.syncPuckLabPreviewAndSummary();
          this.renderLabSkinsGrid();
          this.renderLabDecalsGrid();
        });
      }
      this.labSkinsGrid.appendChild(card);
    }
  }

  private renderLabTrailStylesGrid(): void {
    const save = this.lastSave;
    const equippedStyle = getEquippedTrailStyle(save);
    const trailColor = getEquippedTrail(save);

    this.labTrailStylesGrid.innerHTML = '';
    for (const style of TRAIL_EFFECTS) {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = `lab-card ${style.id === equippedStyle ? 'equipped' : ''}`;

      const iconEl = document.createElement('div');
      iconEl.className = 'lab-effect-icon';
      iconEl.style.borderColor = trailColor.hex;
      iconEl.style.boxShadow = `0 0 12px ${trailColor.hex}55`;
      iconEl.textContent = style.icon;
      card.appendChild(iconEl);

      const nameEl = document.createElement('div');
      nameEl.className = 'lab-name';
      nameEl.textContent = style.name;
      card.appendChild(nameEl);

      const hintEl = document.createElement('div');
      hintEl.className = 'lab-hint';
      hintEl.textContent = style.id === equippedStyle ? 'EQUIPPED' : style.tagline;
      card.appendChild(hintEl);

      card.addEventListener('click', () => {
        this.cb.onEquipTrailStyle(style.id);
        this.puckPreview3d?.triggerSpinPulse();
        this.syncPuckLabPreviewAndSummary();
        this.renderLabTrailStylesGrid();
      });
      this.labTrailStylesGrid.appendChild(card);
    }
  }

  private renderLabTrailsGrid(): void {
    const save = this.lastSave;
    const equippedTrail = getEquippedTrail(save).id;

    this.labTrailsGrid.innerHTML = '';
    for (const trail of TRAIL_COLORS) {
      const unlocked = isTrailUnlocked(trail.id, save);
      const card = document.createElement('button');
      card.type = 'button';
      card.className = `lab-card ${trail.id === equippedTrail ? 'equipped' : ''} ${unlocked ? '' : 'locked'}`;

      const swatch = document.createElement('div');
      swatch.className = 'lab-trail-swatch';
      swatch.style.background = `linear-gradient(90deg, ${trail.hex}, #ffffff)`;
      swatch.style.boxShadow = `0 0 12px ${trail.hex}`;
      card.appendChild(swatch);

      const nameEl = document.createElement('div');
      nameEl.className = 'lab-name';
      nameEl.textContent = trail.name;
      card.appendChild(nameEl);

      const hintEl = document.createElement('div');
      hintEl.className = 'lab-hint';
      hintEl.textContent = unlocked
        ? trail.id === equippedTrail
          ? 'EQUIPPED'
          : 'Tap to equip'
        : `🔒 ${trail.unlockHint}`;
      card.appendChild(hintEl);

      if (unlocked) {
        card.addEventListener('click', () => {
          this.cb.onEquipTrail(trail.id);
          this.puckPreview3d?.triggerSpinPulse();
          this.syncPuckLabPreviewAndSummary();
          this.renderLabTrailStylesGrid();
          this.renderLabTrailsGrid();
        });
      }
      this.labTrailsGrid.appendChild(card);
    }
  }

  private renderLabDecalsGrid(): void {
    const save = this.lastSave;
    const equippedDecal = getEquippedDecal(save);
    const skinId = getEquippedSkin(save);
    const custom = getCustomPuckColors(save);
    const skinVis = resolvePuckSkinVisual(skinId, custom);
    const decalHex = skinId === 'custom_neon' ? custom.glowHex : skinVis.accentHex;

    this.labDecalsGrid.innerHTML = '';
    for (const decal of PUCK_DECALS) {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = `lab-card ${decal.id === equippedDecal ? 'equipped' : ''}`;

      const swatch = document.createElement('canvas');
      swatch.className = 'lab-decal-swatch';
      swatch.width = 96;
      swatch.height = 96;
      const dctx = swatch.getContext('2d');
      if (dctx) {
        if (decal.id === 'none') {
          dctx.strokeStyle = 'rgba(148, 163, 184, 0.55)';
          dctx.lineWidth = 3;
          dctx.beginPath();
          dctx.arc(48, 48, 24, 0, Math.PI * 2);
          dctx.stroke();
        } else {
          dctx.drawImage(createPuckDecalCanvas(decal.id, decalHex, 128), 0, 0, 96, 96);
        }
      }
      card.appendChild(swatch);

      const nameEl = document.createElement('div');
      nameEl.className = 'lab-name';
      nameEl.textContent = decal.name;
      card.appendChild(nameEl);

      const hintEl = document.createElement('div');
      hintEl.className = 'lab-hint';
      hintEl.textContent = decal.id === equippedDecal ? `EQUIPPED · ${decal.flair}` : decal.tagline;
      card.appendChild(hintEl);

      card.addEventListener('click', () => {
        this.cb.onEquipDecal(decal.id);
        this.puckPreview3d?.triggerSpinPulse();
        this.syncPuckLabPreviewAndSummary();
        this.renderLabDecalsGrid();
      });
      this.labDecalsGrid.appendChild(card);
    }
  }

  public closeAllModals(): void {
    this.levelsModal.classList.add('hidden');
    this.puckLabModal.classList.add('hidden');
    this.resultModal.classList.add('hidden');
    this.modifierModal.classList.add('hidden');
    this.tournamentModal.classList.add('hidden');
    this.editorShareModal.classList.add('hidden');
    this.puckPreview3d?.stop();
    this.modalOpen = false;
  }

  private refreshModalOpenFlag(): void {
    this.modalOpen =
      !this.levelsModal.classList.contains('hidden') ||
      !this.puckLabModal.classList.contains('hidden') ||
      !this.resultModal.classList.contains('hidden') ||
      !this.modifierModal.classList.contains('hidden') ||
      !this.tournamentModal.classList.contains('hidden') ||
      !this.editorShareModal.classList.contains('hidden');
  }
}
