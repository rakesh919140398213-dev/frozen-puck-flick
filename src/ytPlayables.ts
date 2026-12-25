/**
 * YouTube Playables SDK (v1) integration bridge for Frozen Puck Flick 3D.
 * Safely wraps all required and recommended ytgame APIs without ever
 * assigning to or overriding the global window.ytgame namespace.
 */

const MAX_SAVE_BYTES = 3 * 1024 * 1024; // 3 MiB hard limit for ytgame.game.saveData

/**
 * Unique, static, readable reward IDs with zero user data.
 * Each distinct reward type must keep its own ID and reuse it every time.
 */
export const REWARD_IDS = {
  EXTRA_SHOTS: 'frozen-puck-extra-shots-v1',
  ENDLESS_REVIVE: 'frozen-puck-endless-revive-v1',
  ARCADE_EXTRA_TIME: 'frozen-puck-arcade-time-v1',
} as const;

export type RewardId = (typeof REWARD_IDS)[keyof typeof REWARD_IDS];

/**
 * Optional creator-supplied YouTube video/playable ID for openYTContent.
 * Leave `id` empty until a real published YouTube ID is configured so no
 * dead/broken link button is ever shown in certification builds.
 */
export const YT_FEATURED_CONTENT: { id: string; contentType: 'VIDEO' | 'PLAYABLE'; label: string } = {
  id: '',
  contentType: 'VIDEO',
  label: 'WATCH TRAILER',
};

type WellFormedString = string & {
  isWellFormed?: () => boolean;
  toWellFormed?: () => string;
};

/**
 * Ensures a serialized string is well-formed UTF-16 per ytgame.game.saveData requirements.
 */
export function ensureWellFormedUtf16(input: string): string {
  const s = input as WellFormedString;
  if (typeof s.isWellFormed === 'function') {
    if (s.isWellFormed()) return input;
    if (typeof s.toWellFormed === 'function') {
      return s.toWellFormed();
    }
  }
  let out = '';
  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = i + 1 < input.length ? input.charCodeAt(i + 1) : 0;
      if (next >= 0xdc00 && next <= 0xdfff) {
        out += input[i] + input[i + 1];
        i++;
      } else {
        out += '\uFFFD';
      }
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      out += '\uFFFD';
    } else {
      out += input[i];
    }
  }
  return out;
}

export function getUtf8ByteLength(str: string): number {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(str).byteLength;
  }
  return str.length * 2;
}

export function isSaveWithinSizeLimit(str: string): boolean {
  return getUtf8ByteLength(str) <= MAX_SAVE_BYTES && str.length * 2 <= MAX_SAVE_BYTES;
}

class YouTubePlayablesBridge {
  private firstFrameSent = false;
  private gameReadySent = false;
  private healthHooksInstalled = false;
  private errorReportCount = 0;
  private lastErrorReportMs = 0;
  private warningReportCount = 0;
  private lastWarningReportMs = 0;
  private activeLanguage = 'en';
  private hostAudioEventSeen = false;

  public isSdkPresent(): boolean {
    return typeof ytgame !== 'undefined';
  }

  public isInPlayablesEnv(): boolean {
    return typeof ytgame !== 'undefined' && Boolean(ytgame.IN_PLAYABLES_ENV);
  }

  private isStandaloneHostedPreview(): boolean {
    if (typeof window === 'undefined' || !window.location) return false;
    const host = window.location.hostname.toLowerCase();
    if (!host.endsWith('.github.io')) return false;
    // Stay strictly in Playables mode when hosted inside the official Test Suite or YouTube
    const ref = typeof document !== 'undefined' ? (document.referrer || '').toLowerCase() : '';
    const ancestors = window.location.ancestorOrigins
      ? Array.from(window.location.ancestorOrigins).join(' ').toLowerCase()
      : '';
    const parentCtx = `${ref} ${ancestors}`;
    if (
      parentCtx.includes('developers.google.com') ||
      parentCtx.includes('youtube.com') ||
      parentCtx.includes('googleusercontent.com')
    ) {
      return false;
    }
    return true;
  }

  public getSdkVersion(): string {
    return typeof ytgame !== 'undefined' && typeof ytgame.SDK_VERSION === 'string'
      ? ytgame.SDK_VERSION
      : 'local-noop';
  }

  public getActiveLanguage(): string {
    return this.activeLanguage;
  }

  /**
   * Formats a number using the active YouTube BCP-47 language tag (never navigator.language).
   */
  public formatNumber(value: number): string {
    const safe = Number.isFinite(value) ? value : 0;
    try {
      return safe.toLocaleString(this.activeLanguage);
    } catch {
      return safe.toLocaleString('en');
    }
  }

  public installHealthHooks(): void {
    if (this.healthHooksInstalled || typeof window === 'undefined') return;
    this.healthHooksInstalled = true;

    window.addEventListener('error', () => {
      this.logError();
    });
    window.addEventListener('unhandledrejection', () => {
      this.logError();
    });
  }

  /**
   * Notifies YouTube that the first frame has rendered.
   * Must be called before gameReady().
   */
  public notifyFirstFrameReady(): void {
    if (this.firstFrameSent) return;
    this.firstFrameSent = true;
    try {
      if (typeof ytgame !== 'undefined' && typeof ytgame.game?.firstFrameReady === 'function') {
        ytgame.game.firstFrameReady();
      }
    } catch {
      this.logWarning();
    }
  }

  /**
   * Notifies YouTube that the game is fully interactable (loading screen hidden).
   */
  public notifyGameReady(): void {
    if (this.gameReadySent) return;
    if (!this.firstFrameSent) {
      this.notifyFirstFrameReady();
    }
    this.gameReadySent = true;
    try {
      if (typeof ytgame !== 'undefined' && typeof ytgame.game?.gameReady === 'function') {
        ytgame.game.gameReady();
      }
    } catch {
      this.logWarning();
    }
  }

  public isAudioEnabled(): boolean {
    if (!this.isInPlayablesEnv()) {
      return true;
    }
    // When GitHub Pages is embedded inside an unrelated iframe/webview,
    // ytgame.IN_PLAYABLES_ENV becomes true (window !== window.parent) while the SDK's
    // internal audio flag stays false with no YouTube host to send an audio event.
    if (this.isStandaloneHostedPreview() && !this.hostAudioEventSeen) {
      return true;
    }
    try {
      if (typeof ytgame !== 'undefined' && typeof ytgame.system?.isAudioEnabled === 'function') {
        return Boolean(ytgame.system.isAudioEnabled());
      }
    } catch {
      this.logWarning();
    }
    return true;
  }

  public onAudioEnabledChange(callback: (isAudioEnabled: boolean) => void): () => void {
    try {
      if (typeof ytgame !== 'undefined' && typeof ytgame.system?.onAudioEnabledChange === 'function') {
        return ytgame.system.onAudioEnabledChange((enabled) => {
          const isEnabled = Boolean(enabled);
          if (this.isStandaloneHostedPreview() && !this.hostAudioEventSeen && !isEnabled) {
            return;
          }
          this.hostAudioEventSeen = true;
          callback(isEnabled);
        });
      }
    } catch {
      this.logWarning();
    }
    return () => {};
  }

  public onPause(callback: () => void): () => void {
    try {
      if (typeof ytgame !== 'undefined' && typeof ytgame.system?.onPause === 'function') {
        return ytgame.system.onPause(() => {
          callback();
        });
      }
    } catch {
      this.logWarning();
    }
    return () => {};
  }

  public onResume(callback: () => void): () => void {
    try {
      if (typeof ytgame !== 'undefined' && typeof ytgame.system?.onResume === 'function') {
        return ytgame.system.onResume(() => {
          callback();
        });
      }
    } catch {
      this.logWarning();
    }
    return () => {};
  }

  /**
   * Retrieves the user's BCP-47 language tag from YouTube settings (never navigator.language).
   * Must never be persisted to cloud save.
   */
  public async getLanguage(timeoutMs = 1500): Promise<string> {
    if (!this.isInPlayablesEnv()) {
      return this.activeLanguage;
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      if (typeof ytgame !== 'undefined' && typeof ytgame.system?.getLanguage === 'function') {
        const tag = await Promise.race([
          ytgame.system.getLanguage(),
          new Promise<string>((resolve) => {
            timer = setTimeout(() => resolve(this.activeLanguage), timeoutMs);
          }),
        ]);
        if (typeof tag === 'string' && tag.trim().length > 0) {
          this.activeLanguage = tag.trim();
          if (typeof document !== 'undefined' && document.documentElement) {
            document.documentElement.lang = this.activeLanguage;
          }
          return this.activeLanguage;
        }
      }
    } catch {
      this.logWarning();
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
    return this.activeLanguage;
  }

  public async loadData(timeoutMs = 2500): Promise<string | null> {
    if (!this.isInPlayablesEnv()) {
      return null;
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      if (typeof ytgame !== 'undefined' && typeof ytgame.game?.loadData === 'function') {
        const raw = await Promise.race([
          ytgame.game.loadData(),
          new Promise<null>((resolve) => {
            timer = setTimeout(() => resolve(null), timeoutMs);
          }),
        ]);
        if (typeof raw === 'string' && raw.trim().length > 0) {
          return raw;
        }
      }
    } catch {
      this.logWarning();
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
    return null;
  }

  public async saveData(serialized: string): Promise<boolean> {
    if (!this.isInPlayablesEnv()) {
      return false;
    }
    try {
      if (typeof ytgame !== 'undefined' && typeof ytgame.game?.saveData === 'function') {
        const wellFormed = ensureWellFormedUtf16(serialized);
        if (!isSaveWithinSizeLimit(wellFormed)) {
          this.logWarning();
          return false;
        }
        await ytgame.game.saveData(wellFormed);
        return true;
      }
    } catch {
      this.logWarning();
    }
    return false;
  }

  /**
   * Sends a single-dimension integer score (0..Number.MAX_SAFE_INTEGER) to YouTube.
   * Aligns strictly with the in-game Arcade Best Score metric.
   */
  public async sendScore(rawScore: number): Promise<boolean> {
    if (!this.isInPlayablesEnv()) {
      return false;
    }
    const safeInt = Number.isFinite(rawScore)
      ? Math.min(Number.MAX_SAFE_INTEGER, Math.max(0, Math.floor(rawScore)))
      : 0;
    try {
      if (typeof ytgame !== 'undefined' && typeof ytgame.engagement?.sendScore === 'function') {
        await ytgame.engagement.sendScore({ value: safeInt });
        return true;
      }
    } catch {
      this.logWarning();
    }
    return false;
  }

  public async openYTContent(
    id: string,
    contentType: 'VIDEO' | 'PLAYABLE' = 'VIDEO',
  ): Promise<boolean> {
    const trimmed = id.trim();
    if (!trimmed) return false;
    try {
      if (typeof ytgame !== 'undefined' && typeof ytgame.engagement?.openYTContent === 'function') {
        const resolvedType =
          contentType === 'PLAYABLE'
            ? (ytgame.engagement.ContentType?.PLAYABLE ?? ('PLAYABLE' as ytgame.engagement.ContentType))
            : (ytgame.engagement.ContentType?.VIDEO ?? ('VIDEO' as ytgame.engagement.ContentType));
        await ytgame.engagement.openYTContent({
          id: trimmed,
          contentType: resolvedType,
        });
        return true;
      }
    } catch {
      this.logWarning();
    }
    return false;
  }

  public async requestInterstitialAd(timeoutMs = 15000): Promise<boolean> {
    if (!this.isInPlayablesEnv()) {
      return false;
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      if (typeof ytgame !== 'undefined' && typeof ytgame.ads?.requestInterstitialAd === 'function') {
        await Promise.race([
          ytgame.ads.requestInterstitialAd(),
          new Promise<void>((resolve) => {
            timer = setTimeout(resolve, timeoutMs);
          }),
        ]);
        return true;
      }
    } catch {
      this.logWarning();
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
    return false;
  }

  public async requestRewardedAd(rewardId: string, timeoutMs = 60000): Promise<boolean> {
    if (!this.isInPlayablesEnv()) {
      return false;
    }
    const cleanId = rewardId.trim();
    if (!cleanId) return false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      if (typeof ytgame !== 'undefined' && typeof ytgame.ads?.requestRewardedAd === 'function') {
        const earned = await Promise.race([
          ytgame.ads.requestRewardedAd(cleanId),
          new Promise<boolean>((resolve) => {
            timer = setTimeout(() => resolve(false), timeoutMs);
          }),
        ]);
        return earned === true;
      }
    } catch {
      this.logWarning();
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
    return false;
  }

  public logError(): void {
    const now = Date.now();
    if (now - this.lastErrorReportMs < 2000 && this.errorReportCount >= 5) {
      return;
    }
    if (now - this.lastErrorReportMs >= 2000) {
      this.errorReportCount = 0;
      this.lastErrorReportMs = now;
    }
    this.errorReportCount++;
    try {
      if (typeof ytgame !== 'undefined' && typeof ytgame.health?.logError === 'function') {
        ytgame.health.logError();
      }
    } catch {
      // Best-effort health reporting
    }
  }

  public logWarning(): void {
    const now = Date.now();
    if (now - this.lastWarningReportMs < 2000 && this.warningReportCount >= 5) {
      return;
    }
    if (now - this.lastWarningReportMs >= 2000) {
      this.warningReportCount = 0;
      this.lastWarningReportMs = now;
    }
    this.warningReportCount++;
    try {
      if (typeof ytgame !== 'undefined' && typeof ytgame.health?.logWarning === 'function') {
        ytgame.health.logWarning();
      }
    } catch {
      // Best-effort health reporting
    }
  }
}

export const ytPlayables = new YouTubePlayablesBridge();
