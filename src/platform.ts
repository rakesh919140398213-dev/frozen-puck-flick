import {
  DEFAULT_CUSTOM_PUCK,
  VALID_DECAL_IDS,
  VALID_SKIN_IDS,
  VALID_TRAIL_EFFECT_IDS,
  VALID_TRAIL_IDS,
} from './customization';
import { sanitizeCustomLevelDef } from './editor';
import {
  AiDifficulty,
  CustomLevelEntry,
  CustomPuckColors,
  DailyModifierId,
  DailyRecord,
  GraphicsQuality,
  LevelRecord,
  PuckDecalId,
  PuckSkinId,
  SaveData,
  TrailColorId,
  TrailEffectId,
} from './types';
import { ytPlayables } from './ytPlayables';

const STORAGE_KEY = 'frozen_puck_flick_save_v1';
const DAILY_LOCAL_PREFIX = 'frozen_puck_flick_daily_';
const memoryFallback = new Map<string, string>();
const SAVE_DEBOUNCE_MS = 280;

let saveDebounceTimer: ReturnType<typeof setTimeout> | null = null;
let saveInFlight = false;
let pendingSerializedSave: string | null = null;
let hasDirtySave = false;

const VALID_MODIFIERS = new Set<DailyModifierId>([
  'bank_only',
  'double_slick',
  'bumper_2x',
  'one_shot_par',
  'tiny_goal',
]);

export const DEFAULT_SAVE: SaveData = {
  schemaVersion: 1,
  unlockedLevel: 1,
  records: {},
  trickshotRecords: {},
  customLevels: [],
  frozenCupWins: 0,
  muted: false,
  aiDifficulty: 'medium',
  arcadeBestScore: 0,
  dailyRecords: {},
  equippedSkin: 'classic_black',
  equippedTrail: 'ice_cyan',
  equippedTrailStyle: 'neon_ribbon',
  equippedDecal: 'none',
  customPuck: { ...DEFAULT_CUSTOM_PUCK },
  endlessBestWave: 0,
  graphicsQuality: 'ultra',
};

function sanitizeGraphicsQuality(raw: unknown): GraphicsQuality {
  if (raw === 'high' || raw === 'ultra') {
    return raw;
  }
  return 'ultra';
}

function sanitizeDifficulty(raw: unknown): AiDifficulty {
  if (raw === 'easy' || raw === 'medium' || raw === 'hard') {
    return raw;
  }
  return 'medium';
}

function sanitizeSkin(raw: unknown): PuckSkinId {
  if (typeof raw === 'string' && VALID_SKIN_IDS.has(raw as PuckSkinId)) {
    return raw as PuckSkinId;
  }
  return 'classic_black';
}

function sanitizeTrail(raw: unknown): TrailColorId {
  if (typeof raw === 'string' && VALID_TRAIL_IDS.has(raw as TrailColorId)) {
    return raw as TrailColorId;
  }
  return 'ice_cyan';
}

function sanitizeTrailStyle(raw: unknown): TrailEffectId {
  if (typeof raw === 'string' && VALID_TRAIL_EFFECT_IDS.has(raw as TrailEffectId)) {
    return raw as TrailEffectId;
  }
  return 'neon_ribbon';
}

function sanitizeDecal(raw: unknown): PuckDecalId {
  if (typeof raw === 'string' && VALID_DECAL_IDS.has(raw as PuckDecalId)) {
    return raw as PuckDecalId;
  }
  return 'none';
}

function sanitizeHex(raw: unknown, fallback: string): string {
  if (typeof raw === 'string' && /^#[0-9a-fA-F]{6}$/.test(raw.trim())) {
    return raw.trim().toLowerCase();
  }
  return fallback;
}

function sanitizeCustomPuck(raw: unknown): CustomPuckColors {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_CUSTOM_PUCK };
  const obj = raw as Record<string, unknown>;
  const intensityRaw = Number(obj.intensity);
  return {
    primaryHex: sanitizeHex(obj.primaryHex, DEFAULT_CUSTOM_PUCK.primaryHex),
    glowHex: sanitizeHex(obj.glowHex, DEFAULT_CUSTOM_PUCK.glowHex),
    intensity: Number.isFinite(intensityRaw)
      ? Math.max(0.6, Math.min(2.4, intensityRaw))
      : DEFAULT_CUSTOM_PUCK.intensity,
  };
}

function sanitizeDailyRecord(dateKey: string, raw: unknown): DailyRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const rec = raw as Record<string, unknown>;
  const bestShots = Number(rec.bestShots);
  const stars = Number(rec.stars);
  const score = Number(rec.score);
  const mod = rec.modifierId as DailyModifierId;
  if (!Number.isFinite(bestShots) || bestShots < 1) return null;
  return {
    dateSeed: typeof rec.dateSeed === 'string' && rec.dateSeed ? rec.dateSeed : dateKey,
    completed: Boolean(rec.completed),
    bestShots: Math.floor(bestShots),
    stars: Number.isFinite(stars) ? Math.max(1, Math.min(3, Math.floor(stars))) : 1,
    score: Number.isFinite(score) && score >= 0 ? Math.floor(score) : 1000,
    modifierId: VALID_MODIFIERS.has(mod) ? mod : 'bank_only',
  };
}

function sanitizeSave(raw: unknown, totalLevels: number): SaveData {
  if (!raw || typeof raw !== 'object') {
    return {
      ...DEFAULT_SAVE,
      records: {},
      trickshotRecords: {},
      customLevels: [],
      dailyRecords: {},
      customPuck: { ...DEFAULT_CUSTOM_PUCK },
    };
  }
  const obj = raw as Record<string, unknown>;
  const unlockedRaw = Number(obj.unlockedLevel);
  const unlockedLevel = Number.isFinite(unlockedRaw)
    ? Math.max(1, Math.min(totalLevels, Math.floor(unlockedRaw)))
    : 1;

  const records: Record<number, LevelRecord> = {};
  if (obj.records && typeof obj.records === 'object') {
    for (const [k, v] of Object.entries(obj.records as Record<string, unknown>)) {
      const id = Number(k);
      if (!Number.isInteger(id) || id < 1 || id > totalLevels) continue;
      if (!v || typeof v !== 'object') continue;
      const rec = v as Record<string, unknown>;
      const bestShots = Number(rec.bestShots);
      const stars = Number(rec.stars);
      if (Number.isFinite(bestShots) && bestShots >= 1 && Number.isFinite(stars)) {
        records[id] = {
          bestShots: Math.floor(bestShots),
          stars: Math.max(1, Math.min(3, Math.floor(stars))),
        };
      }
    }
  }

  const trickshotRecords: Record<number, LevelRecord> = {};
  if (obj.trickshotRecords && typeof obj.trickshotRecords === 'object') {
    for (const [k, v] of Object.entries(obj.trickshotRecords as Record<string, unknown>)) {
      const id = Number(k);
      if (!Number.isInteger(id) || id < 1 || id > 30) continue;
      if (!v || typeof v !== 'object') continue;
      const rec = v as Record<string, unknown>;
      const bestShots = Number(rec.bestShots);
      const stars = Number(rec.stars);
      if (Number.isFinite(bestShots) && bestShots >= 1 && Number.isFinite(stars)) {
        trickshotRecords[id] = {
          bestShots: Math.floor(bestShots),
          stars: Math.max(1, Math.min(3, Math.floor(stars))),
        };
      }
    }
  }

  const customLevels: CustomLevelEntry[] = [];
  if (Array.isArray(obj.customLevels)) {
    for (const entryRaw of obj.customLevels.slice(0, 24)) {
      if (!entryRaw || typeof entryRaw !== 'object') continue;
      const e = entryRaw as Record<string, unknown>;
      const cleanLvl = sanitizeCustomLevelDef(e.level);
      if (!cleanLvl) continue;
      const id =
        typeof e.id === 'string' && e.id.trim()
          ? e.id.trim().slice(0, 48)
          : `custom_${customLevels.length}_${Date.now().toString(36)}`;
      const name =
        typeof e.name === 'string' && e.name.trim()
          ? e.name.trim().slice(0, 32)
          : cleanLvl.name;
      cleanLvl.name = name;
      customLevels.push({
        id,
        name,
        createdAt: Number.isFinite(Number(e.createdAt)) ? Number(e.createdAt) : Date.now(),
        level: cleanLvl,
      });
    }
  }

  const dailyRecords: Record<string, DailyRecord> = {};
  if (obj.dailyRecords && typeof obj.dailyRecords === 'object') {
    for (const [dateKey, v] of Object.entries(obj.dailyRecords as Record<string, unknown>)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) continue;
      const clean = sanitizeDailyRecord(dateKey, v);
      if (clean) {
        dailyRecords[dateKey] = clean;
      }
    }
  }

  const arcadeBestRaw = Number(obj.arcadeBestScore);
  const arcadeBestScore = Number.isFinite(arcadeBestRaw) && arcadeBestRaw >= 0 ? Math.floor(arcadeBestRaw) : 0;

  const endlessBestRaw = Number(obj.endlessBestWave);
  const endlessBestWave = Number.isFinite(endlessBestRaw) && endlessBestRaw >= 0 ? Math.floor(endlessBestRaw) : 0;

  const cupWinsRaw = Number(obj.frozenCupWins);
  const frozenCupWins = Number.isFinite(cupWinsRaw) && cupWinsRaw >= 0 ? Math.floor(cupWinsRaw) : 0;

  return {
    schemaVersion: 1,
    unlockedLevel,
    records,
    trickshotRecords,
    customLevels,
    frozenCupWins,
    muted: Boolean(obj.muted),
    aiDifficulty: sanitizeDifficulty(obj.aiDifficulty),
    arcadeBestScore,
    dailyRecords,
    equippedSkin: sanitizeSkin(obj.equippedSkin),
    equippedTrail: sanitizeTrail(obj.equippedTrail),
    equippedTrailStyle: sanitizeTrailStyle(obj.equippedTrailStyle),
    equippedDecal: sanitizeDecal(obj.equippedDecal),
    customPuck: sanitizeCustomPuck(obj.customPuck),
    endlessBestWave,
    graphicsQuality: sanitizeGraphicsQuality(obj.graphicsQuality),
  };
}

function readLocalFallback(): unknown {
  if (!ytPlayables.isInPlayablesEnv()) {
    try {
      const raw = window.localStorage?.getItem(STORAGE_KEY);
      if (raw) return JSON.parse(raw);
    } catch {
      // Sandboxed iframe — use in-memory fallback
    }
  }
  const mem = memoryFallback.get(STORAGE_KEY);
  if (!mem) return null;
  try {
    return JSON.parse(mem);
  } catch {
    return null;
  }
}

function writeLocalFallback(serialized: string): void {
  memoryFallback.set(STORAGE_KEY, serialized);
  if (ytPlayables.isInPlayablesEnv()) {
    return;
  }
  try {
    window.localStorage?.setItem(STORAGE_KEY, serialized);
  } catch {
    // Sandboxed iframe — ignore
  }
}

export function loadDailyRecordLocal(dateSeed: string): DailyRecord | null {
  const key = `${DAILY_LOCAL_PREFIX}${dateSeed}`;
  if (!ytPlayables.isInPlayablesEnv()) {
    try {
      const raw = window.localStorage?.getItem(key);
      if (raw) {
        return sanitizeDailyRecord(dateSeed, JSON.parse(raw));
      }
    } catch {
      // Ignore
    }
  }
  const mem = memoryFallback.get(key);
  if (mem) {
    try {
      return sanitizeDailyRecord(dateSeed, JSON.parse(mem));
    } catch {
      return null;
    }
  }
  return null;
}

export function persistDailyRecordLocal(record: DailyRecord): void {
  const key = `${DAILY_LOCAL_PREFIX}${record.dateSeed}`;
  const serialized = JSON.stringify(record);
  memoryFallback.set(key, serialized);
  if (ytPlayables.isInPlayablesEnv()) {
    return;
  }
  try {
    window.localStorage?.setItem(key, serialized);
  } catch {
    // Sandboxed iframe — ignore
  }
}

async function pumpCloudSaveQueue(): Promise<void> {
  if (saveInFlight || pendingSerializedSave === null) return;
  saveInFlight = true;
  try {
    while (pendingSerializedSave !== null) {
      const payload = pendingSerializedSave;
      pendingSerializedSave = null;
      await ytPlayables.saveData(payload);
    }
  } finally {
    saveInFlight = false;
  }
}

export async function loadSaveData(totalLevels: number): Promise<SaveData> {
  if (ytPlayables.isInPlayablesEnv()) {
    const cloudRaw = await ytPlayables.loadData();
    if (cloudRaw) {
      try {
        const parsed = JSON.parse(cloudRaw);
        return sanitizeSave(parsed, totalLevels);
      } catch {
        ytPlayables.logWarning();
      }
    }
    return sanitizeSave(null, totalLevels);
  }
  return sanitizeSave(readLocalFallback(), totalLevels);
}

/**
 * Queues a save write (coalesced/debounced for rapid UI changes like color sliders).
 * Forks cleanly between ytgame.game.saveData (Playables) and localStorage (local dev).
 */
export function persistSaveData(data: SaveData): void {
  const serialized = JSON.stringify(data);
  hasDirtySave = true;
  writeLocalFallback(serialized);

  if (!ytPlayables.isInPlayablesEnv()) {
    hasDirtySave = false;
    return;
  }

  pendingSerializedSave = serialized;
  if (saveDebounceTimer !== null) {
    clearTimeout(saveDebounceTimer);
  }
  saveDebounceTimer = setTimeout(() => {
    saveDebounceTimer = null;
    hasDirtySave = false;
    void pumpCloudSaveQueue();
  }, SAVE_DEBOUNCE_MS);
}

/**
 * Immediately flushes save data (e.g. on YouTube onPause, tab hide, or stage completion).
 */
export async function flushSaveData(data: SaveData, force = false): Promise<void> {
  if (saveDebounceTimer !== null) {
    clearTimeout(saveDebounceTimer);
    saveDebounceTimer = null;
  }
  if (!force && !hasDirtySave && pendingSerializedSave === null) {
    return;
  }
  const serialized = JSON.stringify(data);
  hasDirtySave = false;
  writeLocalFallback(serialized);

  if (!ytPlayables.isInPlayablesEnv()) {
    return;
  }
  pendingSerializedSave = serialized;
  await pumpCloudSaveQueue();
}

export function registerAutoSave(getSaveData: () => SaveData): () => void {
  const intervalId = window.setInterval(() => {
    if (hasDirtySave || pendingSerializedSave !== null) {
      void flushSaveData(getSaveData());
    }
  }, 10000);

  const onPageHide = () => {
    void flushSaveData(getSaveData());
  };

  window.addEventListener('pagehide', onPageHide);
  window.addEventListener('beforeunload', onPageHide);

  return () => {
    window.clearInterval(intervalId);
    window.removeEventListener('pagehide', onPageHide);
    window.removeEventListener('beforeunload', onPageHide);
    if (saveDebounceTimer !== null) {
      clearTimeout(saveDebounceTimer);
      saveDebounceTimer = null;
    }
  };
}

export function isCoarsePointer(): boolean {
  try {
    return Boolean(window.matchMedia?.('(pointer: coarse)').matches);
  } catch {
    return false;
  }
}
