class RinkAudioEngine {
  private ctx: AudioContext | null = null;
  private bgm: HTMLAudioElement | null = null;
  private userMuted = false;
  private systemAudioEnabled = true;
  private systemPaused = false;
  private unlocked = false;
  private noiseBuffer: AudioBuffer | null = null;
  private crowdNoiseBuffer: AudioBuffer | null = null;

  // Master mixing buses & dynamics compression
  private masterBus: GainNode | null = null;
  private masterCompressor: DynamicsCompressorNode | null = null;
  private ambianceBus: GainNode | null = null;
  private scrapeBus: GainNode | null = null;
  private crowdBus: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private bgmRestoreTimer: number | null = null;
  private readonly baseBgmVolume = 0.2;

  // Continuous arena ambiance graph
  private ambianceRequested = false;
  private ambianceRunning = false;
  private ambianceMasterGain: GainNode | null = null;
  private ambianceSources: AudioScheduledSourceNode[] = [];

  // Continuous speed-modulated ice-scrape graph
  private scrapeRunning = false;
  private scrapeSource: AudioBufferSourceNode | null = null;
  private scrapeBandpass: BiquadFilterNode | null = null;
  private scrapeHighpass: BiquadFilterNode | null = null;
  private scrapeGain: GainNode | null = null;

  private get muted(): boolean {
    return this.userMuted || !this.systemAudioEnabled || this.systemPaused;
  }

  public isMuted(): boolean {
    return this.userMuted;
  }

  public isEffectivelyMuted(): boolean {
    return this.muted;
  }

  public isSystemAudioEnabled(): boolean {
    return this.systemAudioEnabled;
  }

  public isArenaAmbianceActive(): boolean {
    return this.ambianceRequested && !this.muted;
  }

  private applyAudioState(): void {
    const effectiveMuted = this.muted;
    if (this.bgm) {
      this.bgm.muted = effectiveMuted;
      if (effectiveMuted) {
        if (!this.bgm.paused) {
          this.bgm.pause();
        }
      } else if (this.unlocked && this.bgm.paused) {
        this.bgm.volume = this.baseBgmVolume;
        this.bgm.play().catch(() => {});
      }
    }
    if (this.ctx) {
      if (effectiveMuted) {
        if (this.masterBus) {
          this.masterBus.gain.cancelScheduledValues(this.ctx.currentTime);
          this.masterBus.gain.setValueAtTime(0.0001, this.ctx.currentTime);
        }
        this.silenceIceScrape();
        if (this.ctx.state === 'running') {
          this.ctx.suspend().catch(() => {});
        }
      } else {
        if (this.masterBus) {
          this.masterBus.gain.cancelScheduledValues(this.ctx.currentTime);
          this.masterBus.gain.setValueAtTime(0.92, this.ctx.currentTime);
        }
        if (this.unlocked && this.ctx.state === 'suspended') {
          this.ctx.resume().catch(() => {});
        }
        if (this.ambianceRequested) {
          this.ensureAmbianceNodes();
        }
      }
    }
    this.syncAmbianceGain();
    if (effectiveMuted && this.bgmRestoreTimer !== null) {
      window.clearTimeout(this.bgmRestoreTimer);
      this.bgmRestoreTimer = null;
    }
  }

  public setMuted(muted: boolean): void {
    this.userMuted = muted;
    this.applyAudioState();
  }

  /**
   * Controlled exclusively by YouTube Playables SDK (isAudioEnabled / onAudioEnabledChange).
   * Must never be overridden by user mute preference or persisted to cloud save.
   */
  public setSystemAudioEnabled(enabled: boolean): void {
    this.systemAudioEnabled = enabled;
    this.applyAudioState();
  }

  /**
   * Controlled by YouTube Playables onPause / onResume, visibilitychange, and ads.
   */
  public setSystemPaused(paused: boolean): void {
    this.systemPaused = paused;
    this.applyAudioState();
  }

  public toggleMute(): boolean {
    this.setMuted(!this.userMuted);
    if (!this.muted) {
      this.playUiClick();
    }
    return this.userMuted;
  }

  public unlock(): void {
    if (this.unlocked) {
      this.applyAudioState();
      return;
    }

    this.unlocked = true;
    const AudioCtx =
      window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (AudioCtx) {
      try {
        this.ctx = new AudioCtx();
        this.setupMixBuses();
        this.createNoiseBuffer();
      } catch {
        this.ctx = null;
      }
    }

    try {
      this.bgm = new Audio('assets/audio/bgm_rink.mp3');
      this.bgm.loop = true;
      this.bgm.volume = this.baseBgmVolume;
      this.bgm.muted = this.muted;
    } catch {
      this.bgm = null;
    }

    this.applyAudioState();
  }

  public dispose(): void {
    if (this.bgmRestoreTimer !== null) {
      window.clearTimeout(this.bgmRestoreTimer);
      this.bgmRestoreTimer = null;
    }
    this.stopArenaAmbiance();
    this.stopIceScrape();
    if (this.bgm) {
      this.bgm.pause();
      this.bgm = null;
    }
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }

  private setupMixBuses(): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    // Master bus -> gentle dynamics compressor/limiter -> destination
    // Prevents clipping when goal horn + crowd cheer + ice shred + ambiance stack
    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.setValueAtTime(-14, now);
    compressor.knee.setValueAtTime(18, now);
    compressor.ratio.setValueAtTime(4.2, now);
    compressor.attack.setValueAtTime(0.005, now);
    compressor.release.setValueAtTime(0.18, now);
    compressor.connect(ctx.destination);

    const master = ctx.createGain();
    master.gain.setValueAtTime(0.92, now);
    master.connect(compressor);

    // Ambiance bus with warm lowpass roll-off so distant crowd stays behind flicks & scrapes
    const ambLowpass = ctx.createBiquadFilter();
    ambLowpass.type = 'lowpass';
    ambLowpass.frequency.setValueAtTime(2400, now);
    ambLowpass.Q.setValueAtTime(0.65, now);
    const ambBus = ctx.createGain();
    ambBus.gain.setValueAtTime(1.0, now);
    ambBus.connect(ambLowpass);
    ambLowpass.connect(master);

    // Scrape bus with gentle high-shelf taming so skate blades sound icy, never harsh hiss
    const scrapeShelf = ctx.createBiquadFilter();
    scrapeShelf.type = 'highshelf';
    scrapeShelf.frequency.setValueAtTime(4200, now);
    scrapeShelf.gain.setValueAtTime(-3.5, now);
    const scrapeBus = ctx.createGain();
    scrapeBus.gain.setValueAtTime(1.0, now);
    scrapeBus.connect(scrapeShelf);
    scrapeShelf.connect(master);

    // Crowd cheer bus with subtle low-cut so cheers stay lush without muddying goal horn bass
    const crowdHp = ctx.createBiquadFilter();
    crowdHp.type = 'highpass';
    crowdHp.frequency.setValueAtTime(180, now);
    const crowdBus = ctx.createGain();
    crowdBus.gain.setValueAtTime(1.0, now);
    crowdBus.connect(crowdHp);
    crowdHp.connect(master);

    // Primary SFX bus (puck flicks, wall/bumper impacts, goal horn, boss swipes)
    const sfxBus = ctx.createGain();
    sfxBus.gain.setValueAtTime(1.0, now);
    sfxBus.connect(master);

    this.masterCompressor = compressor;
    this.masterBus = master;
    this.ambianceBus = ambBus;
    this.scrapeBus = scrapeBus;
    this.crowdBus = crowdBus;
    this.sfxBus = sfxBus;
  }

  private getSfxDest(): AudioNode {
    return this.sfxBus ?? this.masterBus ?? this.ctx!.destination;
  }

  private getCrowdDest(): AudioNode {
    return this.crowdBus ?? this.masterBus ?? this.ctx!.destination;
  }

  private getScrapeDest(): AudioNode {
    return this.scrapeBus ?? this.masterBus ?? this.ctx!.destination;
  }

  private getAmbianceDest(): AudioNode {
    return this.ambianceBus ?? this.masterBus ?? this.ctx!.destination;
  }

  private duckMix(
    ambianceLevel: number,
    scrapeLevel: number,
    holdSec: number,
    releaseSec: number,
    duckBgm = false,
  ): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;

    if (this.ambianceBus) {
      const g = this.ambianceBus.gain;
      g.cancelScheduledValues(now);
      g.setTargetAtTime(ambianceLevel, now, 0.025);
      g.setTargetAtTime(1.0, now + holdSec, releaseSec);
    }

    if (this.scrapeBus) {
      const g = this.scrapeBus.gain;
      g.cancelScheduledValues(now);
      g.setTargetAtTime(scrapeLevel, now, 0.02);
      g.setTargetAtTime(1.0, now + holdSec, releaseSec);
    }

    if (duckBgm && this.bgm && !this.muted) {
      this.bgm.volume = this.baseBgmVolume * 0.52;
      if (this.bgmRestoreTimer !== null) {
        window.clearTimeout(this.bgmRestoreTimer);
      }
      this.bgmRestoreTimer = window.setTimeout(() => {
        if (this.bgm) {
          this.bgm.volume = this.baseBgmVolume;
        }
        this.bgmRestoreTimer = null;
      }, Math.round((holdSec + releaseSec * 1.4) * 1000));
    }
  }

  private createNoiseBuffer(): void {
    if (!this.ctx) return;
    const length = Math.floor(this.ctx.sampleRate * 0.5);
    const buffer = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buffer;

    // 2.6-second warm pink-ish noise buffer for realistic crowd roar swells & ambient murmur
    const crowdLen = Math.floor(this.ctx.sampleRate * 2.6);
    const crowdBuf = this.ctx.createBuffer(1, crowdLen, this.ctx.sampleRate);
    const cData = crowdBuf.getChannelData(0);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < crowdLen; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + white * 0.029;
      b1 = 0.985 * b1 + white * 0.032;
      b2 = 0.95 * b2 + white * 0.048;
      cData[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + white * 0.18) * 1.45));
    }
    this.crowdNoiseBuffer = crowdBuf;
  }

  private ensureReady(): AudioContext | null {
    if (this.muted) return null;
    if (!this.ctx) return null;
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  public startArenaAmbiance(): void {
    this.ambianceRequested = true;
    if (!this.muted && this.ctx) {
      this.ensureAmbianceNodes();
    }
    this.syncAmbianceGain();
  }

  public stopArenaAmbiance(): void {
    this.ambianceRequested = false;
    this.teardownAmbianceNodes();
  }

  private ensureAmbianceNodes(): void {
    if (this.ambianceRunning || !this.ctx || !this.crowdNoiseBuffer) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    const master = ctx.createGain();
    master.gain.setValueAtTime(0.0001, now);
    master.connect(this.getAmbianceDest());
    this.ambianceMasterGain = master;

    const sources: AudioScheduledSourceNode[] = [];

    // Layer 1: Warm distant crowd murmur (low-mid formant band — gently recessed bed)
    const murmurSrc = ctx.createBufferSource();
    murmurSrc.buffer = this.crowdNoiseBuffer;
    murmurSrc.loop = true;
    const murmurBp = ctx.createBiquadFilter();
    murmurBp.type = 'bandpass';
    murmurBp.frequency.setValueAtTime(410, now);
    murmurBp.Q.setValueAtTime(1.05, now);
    const murmurGain = ctx.createGain();
    murmurGain.gain.setValueAtTime(0.028, now);
    murmurSrc.connect(murmurBp);
    murmurBp.connect(murmurGain);
    murmurGain.connect(master);
    murmurSrc.start(now);
    sources.push(murmurSrc);

    // Slow LFO swaying the crowd murmur tone & swell
    const murmurLfo = ctx.createOscillator();
    murmurLfo.type = 'sine';
    murmurLfo.frequency.setValueAtTime(0.22, now);
    const murmurLfoGain = ctx.createGain();
    murmurLfoGain.gain.setValueAtTime(75, now);
    murmurLfo.connect(murmurLfoGain);
    murmurLfoGain.connect(murmurBp.frequency);
    murmurLfo.start(now);
    sources.push(murmurLfo);

    // Layer 2: Distant hockey chatter formant (upper-mid vocal range with gentle cadence)
    const chatterSrc = ctx.createBufferSource();
    chatterSrc.buffer = this.crowdNoiseBuffer;
    chatterSrc.loop = true;
    const chatterBp = ctx.createBiquadFilter();
    chatterBp.type = 'bandpass';
    chatterBp.frequency.setValueAtTime(1120, now);
    chatterBp.Q.setValueAtTime(1.9, now);
    const chatterGain = ctx.createGain();
    chatterGain.gain.setValueAtTime(0.012, now);
    chatterSrc.connect(chatterBp);
    chatterBp.connect(chatterGain);
    chatterGain.connect(master);
    chatterSrc.start(now, 0.7);
    sources.push(chatterSrc);

    const chatterLfo = ctx.createOscillator();
    chatterLfo.type = 'sine';
    chatterLfo.frequency.setValueAtTime(0.63, now);
    const chatterLfoGain = ctx.createGain();
    chatterLfoGain.gain.setValueAtTime(0.005, now);
    chatterLfo.connect(chatterLfoGain);
    chatterLfoGain.connect(chatterGain.gain);
    chatterLfo.start(now);
    sources.push(chatterLfo);

    // Layer 3: Soft arena acoustic hum (stadium air & rink refrigeration)
    const humOsc = ctx.createOscillator();
    humOsc.type = 'sine';
    humOsc.frequency.setValueAtTime(68, now);
    const humGain = ctx.createGain();
    humGain.gain.setValueAtTime(0.009, now);
    humOsc.connect(humGain);
    humGain.connect(master);
    humOsc.start(now);
    sources.push(humOsc);

    this.ambianceSources = sources;
    this.ambianceRunning = true;
    this.syncAmbianceGain();
  }

  private syncAmbianceGain(): void {
    if (!this.ctx || !this.ambianceMasterGain) return;
    const now = this.ctx.currentTime;
    const target = this.ambianceRequested && !this.muted ? 1.0 : 0.0001;
    this.ambianceMasterGain.gain.cancelScheduledValues(now);
    this.ambianceMasterGain.gain.setTargetAtTime(target, now, 0.14);
  }

  private teardownAmbianceNodes(): void {
    for (const src of this.ambianceSources) {
      try {
        src.stop();
        src.disconnect();
      } catch {
        // Ignore already stopped nodes
      }
    }
    this.ambianceSources = [];
    if (this.ambianceMasterGain) {
      try {
        this.ambianceMasterGain.disconnect();
      } catch {
        // Ignore
      }
      this.ambianceMasterGain = null;
    }
    this.ambianceRunning = false;
  }

  private ensureIceScrapeNodes(): boolean {
    if (this.scrapeRunning && this.scrapeGain && this.scrapeBandpass && this.scrapeHighpass) {
      return true;
    }
    const ctx = this.ensureReady();
    if (!ctx || !this.noiseBuffer) return false;
    const now = ctx.currentTime;

    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;

    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(1450, now);

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(2200, now);
    bp.Q.setValueAtTime(2.1, now);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);

    src.connect(hp);
    hp.connect(bp);
    bp.connect(gain);
    gain.connect(this.getScrapeDest());
    src.start(now);

    this.scrapeSource = src;
    this.scrapeHighpass = hp;
    this.scrapeBandpass = bp;
    this.scrapeGain = gain;
    this.scrapeRunning = true;
    return true;
  }

  public updateIceScrape(speed01: number, onSlickIce: boolean): void {
    if (this.muted || !this.ctx) {
      this.silenceIceScrape();
      return;
    }
    const clamped = Math.max(0, Math.min(1, speed01));
    if (clamped < 0.04) {
      this.silenceIceScrape();
      return;
    }
    if (!this.ensureIceScrapeNodes()) return;
    if (!this.scrapeGain || !this.scrapeBandpass || !this.scrapeHighpass) return;

    const now = this.ctx.currentTime;
    // Fine-tuned blade scrape gain: audible tactile glide without masking flicks or impacts
    const baseGain = onSlickIce ? 0.038 : 0.026;
    const targetGain = baseGain * Math.pow(clamped, 1.2);
    const centerFreq = (onSlickIce ? 2800 : 1950) + clamped * (onSlickIce ? 2000 : 1850);
    const targetQ = onSlickIce ? 3.0 : 1.95;

    this.scrapeGain.gain.setTargetAtTime(targetGain, now, 0.045);
    this.scrapeBandpass.frequency.setTargetAtTime(centerFreq, now, 0.05);
    this.scrapeBandpass.Q.setTargetAtTime(targetQ, now, 0.06);
    this.scrapeHighpass.frequency.setTargetAtTime(onSlickIce ? 1950 : 1350, now, 0.06);
  }

  private silenceIceScrape(): void {
    if (!this.ctx || !this.scrapeGain) return;
    const now = this.ctx.currentTime;
    this.scrapeGain.gain.setTargetAtTime(0.0001, now, 0.05);
  }

  public stopIceScrape(): void {
    if (this.scrapeSource) {
      try {
        this.scrapeSource.stop();
        this.scrapeSource.disconnect();
      } catch {
        // Ignore
      }
      this.scrapeSource = null;
    }
    if (this.scrapeHighpass) {
      try {
        this.scrapeHighpass.disconnect();
      } catch {
        // Ignore
      }
      this.scrapeHighpass = null;
    }
    if (this.scrapeBandpass) {
      try {
        this.scrapeBandpass.disconnect();
      } catch {
        // Ignore
      }
      this.scrapeBandpass = null;
    }
    if (this.scrapeGain) {
      try {
        this.scrapeGain.disconnect();
      } catch {
        // Ignore
      }
      this.scrapeGain = null;
    }
    this.scrapeRunning = false;
  }

  public playSkateCarve(intensity01: number): void {
    const ctx = this.ensureReady();
    if (!ctx || !this.noiseBuffer) return;
    const now = ctx.currentTime;
    const v = Math.max(0.2, Math.min(1, intensity01));

    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(2400 + v * 1100, now);
    bp.frequency.exponentialRampToValueAtTime(4200, now + 0.065);
    bp.frequency.exponentialRampToValueAtTime(1850, now + 0.15);
    bp.Q.setValueAtTime(2.5, now);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.062 * v, now + 0.018);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.16);

    src.connect(bp);
    bp.connect(g);
    g.connect(this.getScrapeDest());
    src.start(now);
    src.stop(now + 0.17);
  }

  public playFlick(power01: number): void {
    const ctx = this.ensureReady();
    if (!ctx) return;
    const now = ctx.currentTime;
    const p = Math.max(0.2, Math.min(1, power01));
    const dest = this.getSfxDest();

    // Gently dip ambiance on stick snap so puck flick transient pops cleanly
    this.duckMix(0.72, 0.85, 0.12, 0.18, false);

    // Crisp hockey stick clack transient (composite blade snap)
    const clackOsc = ctx.createOscillator();
    clackOsc.type = 'square';
    clackOsc.frequency.setValueAtTime(1850 + p * 650, now);
    clackOsc.frequency.exponentialRampToValueAtTime(620, now + 0.024);
    const clackBp = ctx.createBiquadFilter();
    clackBp.type = 'bandpass';
    clackBp.frequency.setValueAtTime(2200, now);
    clackBp.Q.setValueAtTime(2.4, now);
    const clackGain = ctx.createGain();
    clackGain.gain.setValueAtTime(0.145 * p, now);
    clackGain.gain.exponentialRampToValueAtTime(0.001, now + 0.028);
    clackOsc.connect(clackBp);
    clackBp.connect(clackGain);
    clackGain.connect(dest);
    clackOsc.start(now);
    clackOsc.stop(now + 0.032);

    // Crisp hockey stick slap transient (bandpass noise)
    if (this.noiseBuffer) {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(1400 + p * 900, now);
      filter.Q.setValueAtTime(1.6, now);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.25 * p, now + 0.006);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.085);
      src.connect(filter);
      filter.connect(gain);
      gain.connect(dest);
      src.start(now);
      src.stop(now + 0.09);
    }

    // Rubber puck thump
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(190 + p * 120, now);
    osc.frequency.exponentialRampToValueAtTime(68, now + 0.09);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.28 * p, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    osc.connect(g);
    g.connect(dest);
    osc.start(now);
    osc.stop(now + 0.11);

    // Subtle ice scrape whoosh
    if (this.noiseBuffer) {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.setValueAtTime(3200, now);
      const g2 = ctx.createGain();
      g2.gain.setValueAtTime(0.048 * p, now + 0.02);
      g2.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
      src.connect(hp);
      hp.connect(g2);
      g2.connect(this.getScrapeDest());
      src.start(now + 0.015);
      src.stop(now + 0.23);
    }
  }

  public playWallHit(speed01: number): void {
    const ctx = this.ensureReady();
    if (!ctx) return;
    const now = ctx.currentTime;
    const v = Math.max(0.12, Math.min(1, speed01));
    const dest = this.getSfxDest();

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    const baseFreq = 260 + Math.random() * 55 + v * 110;
    osc.frequency.setValueAtTime(baseFreq, now);
    osc.frequency.exponentialRampToValueAtTime(95, now + 0.055);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.22 * v, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
    osc.connect(gain);
    gain.connect(dest);
    osc.start(now);
    osc.stop(now + 0.065);

    if (this.noiseBuffer) {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1950 + v * 600, now);
      bp.Q.setValueAtTime(2.4, now);
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.15 * v, now);
      ng.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
      src.connect(bp);
      bp.connect(ng);
      ng.connect(dest);
      src.start(now);
      src.stop(now + 0.05);
    }
  }

  public playPostPing(speed01: number): void {
    const ctx = this.ensureReady();
    if (!ctx) return;
    const now = ctx.currentTime;
    const v = Math.max(0.2, Math.min(1, speed01));
    const dest = this.getSfxDest();

    const freqs = [1180, 1790, 2640];
    freqs.forEach((f, idx) => {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, now);
      const g = ctx.createGain();
      g.gain.setValueAtTime((0.17 / (idx + 1)) * v, now);
      g.gain.exponentialRampToValueAtTime(0.0008, now + 0.34 - idx * 0.06);
      osc.connect(g);
      g.connect(dest);
      osc.start(now);
      osc.stop(now + 0.36);
    });
  }

  public playBumperHit(speed01: number): void {
    const ctx = this.ensureReady();
    if (!ctx) return;
    const now = ctx.currentTime;
    const v = Math.max(0.25, Math.min(1, speed01));
    const dest = this.getSfxDest();

    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(340, now);
    osc.frequency.exponentialRampToValueAtTime(680, now + 0.045);
    osc.frequency.exponentialRampToValueAtTime(280, now + 0.14);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.25 * v, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
    osc.connect(gain);
    gain.connect(dest);
    osc.start(now);
    osc.stop(now + 0.16);
  }

  public playGoalieHit(speed01: number): void {
    const ctx = this.ensureReady();
    if (!ctx) return;
    const now = ctx.currentTime;
    const v = Math.max(0.2, Math.min(1, speed01));
    const dest = this.getSfxDest();

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(145, now);
    osc.frequency.exponentialRampToValueAtTime(52, now + 0.11);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.3 * v, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    osc.connect(gain);
    gain.connect(dest);
    osc.start(now);
    osc.stop(now + 0.13);
  }

  public playBossSwipeWindup(): void {
    const ctx = this.ensureReady();
    if (!ctx) return;
    const now = ctx.currentTime;
    const dest = this.getSfxDest();

    // Sharp metallic stick-cock warning tone
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(320, now);
    osc.frequency.exponentialRampToValueAtTime(760, now + 0.13);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(1600, now);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.1, now + 0.02);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
    osc.connect(lp);
    lp.connect(g);
    g.connect(dest);
    osc.start(now);
    osc.stop(now + 0.16);

    // Quick skate-edge stop scrape
    this.playSkateCarve(0.65);
  }

  public playBossSwipeDeflect(): void {
    const ctx = this.ensureReady();
    if (!ctx) return;
    const now = ctx.currentTime;
    const dest = this.getSfxDest();

    // Heavy armored stick slap + metallic clang
    const sub = ctx.createOscillator();
    sub.type = 'triangle';
    sub.frequency.setValueAtTime(220, now);
    sub.frequency.exponentialRampToValueAtTime(58, now + 0.15);
    const subG = ctx.createGain();
    subG.gain.setValueAtTime(0.34, now);
    subG.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    sub.connect(subG);
    subG.connect(dest);
    sub.start(now);
    sub.stop(now + 0.17);

    const clang = ctx.createOscillator();
    clang.type = 'square';
    clang.frequency.setValueAtTime(920, now);
    clang.frequency.exponentialRampToValueAtTime(380, now + 0.1);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1400, now);
    bp.Q.setValueAtTime(2.0, now);
    const clangG = ctx.createGain();
    clangG.gain.setValueAtTime(0.15, now);
    clangG.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    clang.connect(bp);
    bp.connect(clangG);
    clangG.connect(dest);
    clang.start(now);
    clang.stop(now + 0.13);

    if (this.noiseBuffer) {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const nbp = ctx.createBiquadFilter();
      nbp.type = 'bandpass';
      nbp.frequency.setValueAtTime(1850, now);
      nbp.Q.setValueAtTime(1.4, now);
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.24, now);
      ng.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
      src.connect(nbp);
      nbp.connect(ng);
      ng.connect(dest);
      src.start(now);
      src.stop(now + 0.1);
    }
  }

  public playBoost(): void {
    const ctx = this.ensureReady();
    if (!ctx) return;
    const now = ctx.currentTime;
    const dest = this.getSfxDest();

    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(420, now);
    osc.frequency.exponentialRampToValueAtTime(1180, now + 0.18);
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(2400, now);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.11, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
    osc.connect(filter);
    filter.connect(gain);
    gain.connect(dest);
    osc.start(now);
    osc.stop(now + 0.21);
  }

  public playSlickGlide(): void {
    const ctx = this.ensureReady();
    if (!ctx) return;
    const now = ctx.currentTime;
    const dest = this.getSfxDest();

    // Crystalline ice shimmer
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(980, now);
    osc.frequency.exponentialRampToValueAtTime(1720, now + 0.16);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.075, now + 0.025);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
    osc.connect(g);
    g.connect(dest);
    osc.start(now);
    osc.stop(now + 0.21);

    // Crisp frosted slide whoosh
    if (this.noiseBuffer) {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const hp = ctx.createBiquadFilter();
      hp.type = 'bandpass';
      hp.frequency.setValueAtTime(3200, now);
      hp.frequency.exponentialRampToValueAtTime(4800, now + 0.18);
      hp.Q.setValueAtTime(2.2, now);
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.001, now);
      ng.gain.linearRampToValueAtTime(0.052, now + 0.03);
      ng.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
      src.connect(hp);
      hp.connect(ng);
      ng.connect(this.getScrapeDest());
      src.start(now);
      src.stop(now + 0.24);
    }
  }

  public playGoalHorn(): void {
    const ctx = this.ensureReady();
    if (!ctx) return;
    const now = ctx.currentTime;
    const dest = this.getSfxDest();

    // Duck ambient murmur, skate scrapes, and BGM so the goal horn & chimes shine
    this.duckMix(0.32, 0.22, 1.3, 0.55, true);

    // Deep arena brass goal horn chord
    const hornFreqs = [130.81, 164.81, 196.0]; // C3, E3, G3
    hornFreqs.forEach((f) => {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(f, now);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(660, now);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.095, now + 0.04);
      g.gain.setValueAtTime(0.095, now + 0.42);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.72);
      osc.connect(lp);
      lp.connect(g);
      g.connect(dest);
      osc.start(now);
      osc.stop(now + 0.75);
    });

    // Cheerful icy victory chime arpeggio
    const chimeNotes = [523.25, 659.25, 783.99, 1046.5];
    chimeNotes.forEach((freq, i) => {
      const t = now + 0.08 + i * 0.075;
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.13, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.32);
      osc.connect(g);
      g.connect(dest);
      osc.start(t);
      osc.stop(t + 0.35);
    });
  }

  public playEndlessGoalHorn(waveNumber = 1): void {
    const ctx = this.ensureReady();
    if (!ctx) return;
    const now = ctx.currentTime;
    const sfxDest = this.getSfxDest();
    const crowdDest = this.getCrowdDest();

    // Duck ambiance, scrapes, and BGM so the stadium horn blasts with impact
    this.duckMix(0.24, 0.16, 1.8, 0.65, true);

    // Authentic hockey stadium dual-blast brass air horn (detuned F#2 / A#2 / C#3 + sub bass)
    const blasts: Array<{ start: number; dur: number; gain: number }> = [
      { start: 0.0, dur: 0.44, gain: 0.11 },
      { start: 0.52, dur: 0.78, gain: 0.125 },
    ];
    const baseFreqs = [92.5, 116.54, 138.59, 185.0]; // F#2, A#2, C#3, F#3

    for (const blast of blasts) {
      const t0 = now + blast.start;
      const tEnd = t0 + blast.dur;
      baseFreqs.forEach((f, idx) => {
        // Pair slightly detuned oscillators for rich brass horn chorus
        for (const detuneCents of [-7, 7]) {
          const osc = ctx.createOscillator();
          osc.type = idx === 0 ? 'sawtooth' : 'sawtooth';
          osc.frequency.setValueAtTime(f, t0);
          osc.detune.setValueAtTime(detuneCents, t0);

          const lp = ctx.createBiquadFilter();
          lp.type = 'lowpass';
          lp.frequency.setValueAtTime(780 + idx * 140, t0);
          lp.Q.setValueAtTime(2.1, t0);

          const g = ctx.createGain();
          const voiceGain = (blast.gain / (idx === 0 ? 1.5 : 2.2));
          g.gain.setValueAtTime(0.001, t0);
          g.gain.linearRampToValueAtTime(voiceGain, t0 + 0.035);
          g.gain.setValueAtTime(voiceGain * 0.94, tEnd - 0.14);
          g.gain.exponentialRampToValueAtTime(0.001, tEnd);

          osc.connect(lp);
          lp.connect(g);
          g.connect(sfxDest);
          osc.start(t0);
          osc.stop(tEnd + 0.04);
        }
      });
    }

    // Celebratory icy fanfare arpeggio pitched slightly brighter on higher waves
    const pitchBoost = Math.min(1.18, 1 + (Math.max(1, waveNumber) - 1) * 0.02);
    const fanfare = [587.33, 739.99, 880.0, 1174.66, 1479.98];
    fanfare.forEach((freq, i) => {
      const t = now + 0.14 + i * 0.075;
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq * pitchBoost, t);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.115, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.34);
      osc.connect(g);
      g.connect(sfxDest);
      osc.start(t);
      osc.stop(t + 0.36);
    });

    // Stadium crowd cheer swell behind the horn
    const buf = this.crowdNoiseBuffer ?? this.noiseBuffer;
    if (buf) {
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(480, now);
      bp.frequency.exponentialRampToValueAtTime(1150, now + 0.45);
      bp.frequency.exponentialRampToValueAtTime(620, now + 1.85);
      bp.Q.setValueAtTime(0.95, now);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.16, now + 0.18);
      g.gain.setValueAtTime(0.14, now + 1.05);
      g.gain.exponentialRampToValueAtTime(0.001, now + 2.0);

      src.connect(bp);
      bp.connect(g);
      g.connect(crowdDest);
      src.start(now);
      src.stop(now + 2.05);
    }
  }

  public playModifierSelect(): void {
    const ctx = this.ensureReady();
    if (!ctx) return;
    const now = ctx.currentTime;
    const dest = this.getSfxDest();

    const notes = [523.25, 659.25, 987.77];
    notes.forEach((freq, i) => {
      const t = now + i * 0.055;
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.12, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
      osc.connect(g);
      g.connect(dest);
      osc.start(t);
      osc.stop(t + 0.24);
    });
  }

  public playBankGoalCrowdCheer(): void {
    const ctx = this.ensureReady();
    if (!ctx) return;
    const now = ctx.currentTime;
    const buf = this.crowdNoiseBuffer ?? this.noiseBuffer;
    const crowdDest = this.getCrowdDest();
    const sfxDest = this.getSfxDest();

    // Duck background ambiance & scrapes while the stadium erupts
    this.duckMix(0.28, 0.2, 1.85, 0.65, true);

    if (buf) {
      // Layer 1: Warm low-mid arena crowd roar swell
      const roarSrc = ctx.createBufferSource();
      roarSrc.buffer = buf;
      const roarFilter = ctx.createBiquadFilter();
      roarFilter.type = 'bandpass';
      roarFilter.frequency.setValueAtTime(340, now);
      roarFilter.frequency.exponentialRampToValueAtTime(740, now + 0.28);
      roarFilter.frequency.exponentialRampToValueAtTime(450, now + 1.9);
      roarFilter.Q.setValueAtTime(0.9, now);

      const roarGain = ctx.createGain();
      roarGain.gain.setValueAtTime(0.001, now);
      roarGain.gain.linearRampToValueAtTime(0.19, now + 0.16);
      roarGain.gain.setValueAtTime(0.175, now + 0.85);
      roarGain.gain.exponentialRampToValueAtTime(0.001, now + 2.25);

      roarSrc.connect(roarFilter);
      roarFilter.connect(roarGain);
      roarGain.connect(crowdDest);
      roarSrc.start(now);
      roarSrc.stop(now + 2.35);

      // Layer 2: Upper-mid excited cheering & applause swell with subtle LFO shimmer
      const cheerSrc = ctx.createBufferSource();
      cheerSrc.buffer = buf;
      const cheerFilter = ctx.createBiquadFilter();
      cheerFilter.type = 'bandpass';
      cheerFilter.frequency.setValueAtTime(1020, now + 0.05);
      cheerFilter.frequency.exponentialRampToValueAtTime(2050, now + 0.42);
      cheerFilter.frequency.exponentialRampToValueAtTime(1280, now + 2.1);
      cheerFilter.Q.setValueAtTime(1.2, now + 0.05);

      const cheerGain = ctx.createGain();
      cheerGain.gain.setValueAtTime(0.001, now + 0.04);
      cheerGain.gain.linearRampToValueAtTime(0.125, now + 0.24);
      cheerGain.gain.setValueAtTime(0.11, now + 0.95);
      cheerGain.gain.exponentialRampToValueAtTime(0.001, now + 2.35);

      // Subtle flutter modulation to evoke cheering voices & hand claps
      const lfo = ctx.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.setValueAtTime(7.5, now);
      const lfoGain = ctx.createGain();
      lfoGain.gain.setValueAtTime(0.024, now);
      lfo.connect(lfoGain);
      lfoGain.connect(cheerGain.gain);
      lfo.start(now + 0.04);
      lfo.stop(now + 2.35);

      cheerSrc.connect(cheerFilter);
      cheerFilter.connect(cheerGain);
      cheerGain.connect(crowdDest);
      cheerSrc.start(now + 0.04);
      cheerSrc.stop(now + 2.4);

      // Layer 3: Crisp high-frequency stadium air / applause sparkle
      const airSrc = ctx.createBufferSource();
      airSrc.buffer = buf;
      const airFilter = ctx.createBiquadFilter();
      airFilter.type = 'highpass';
      airFilter.frequency.setValueAtTime(3000, now);
      const airGain = ctx.createGain();
      airGain.gain.setValueAtTime(0.001, now + 0.08);
      airGain.gain.linearRampToValueAtTime(0.042, now + 0.32);
      airGain.gain.exponentialRampToValueAtTime(0.001, now + 2.15);

      airSrc.connect(airFilter);
      airFilter.connect(airGain);
      airGain.connect(crowdDest);
      airSrc.start(now + 0.08);
      airSrc.stop(now + 2.2);
    }

    // Layer 4: Celebratory stadium horn stinger + triumphant bank-shot fanfare chime
    const stingerTime = now + 0.18;
    const brassFreqs = [261.63, 329.63, 392.0]; // C4, E4, G4
    brassFreqs.forEach((f) => {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(f, stingerTime);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(1400, stingerTime);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, stingerTime);
      g.gain.linearRampToValueAtTime(0.052, stingerTime + 0.04);
      g.gain.setValueAtTime(0.046, stingerTime + 0.32);
      g.gain.exponentialRampToValueAtTime(0.001, stingerTime + 0.68);
      osc.connect(lp);
      lp.connect(g);
      g.connect(sfxDest);
      osc.start(stingerTime);
      osc.stop(stingerTime + 0.72);
    });

    const fanfareNotes = [659.25, 783.99, 987.77, 1318.51]; // E5, G5, B5, E6
    fanfareNotes.forEach((freq, i) => {
      const t = now + 0.22 + i * 0.065;
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.105, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.38);
      osc.connect(g);
      g.connect(sfxDest);
      osc.start(t);
      osc.stop(t + 0.4);
    });
  }

  public playOutOfShots(): void {
    const ctx = this.ensureReady();
    if (!ctx) return;
    const now = ctx.currentTime;
    const dest = this.getSfxDest();

    [311.13, 277.18, 220.0].forEach((freq, i) => {
      const t = now + i * 0.11;
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.13, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
      osc.connect(g);
      g.connect(dest);
      osc.start(t);
      osc.stop(t + 0.2);
    });
  }

  public playIceShred(): void {
    const ctx = this.ensureReady();
    if (!ctx) return;
    const now = ctx.currentTime;
    const dest = this.getSfxDest();

    if (this.noiseBuffer) {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(4000, now);
      bp.frequency.exponentialRampToValueAtTime(1600, now + 0.24);
      bp.Q.setValueAtTime(1.5, now);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.19, now + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
      src.connect(bp);
      bp.connect(gain);
      gain.connect(dest);
      src.start(now);
      src.stop(now + 0.28);
    }

    // Crisp crystalline ice crackle pings
    [2400, 3150, 4100].forEach((freq, idx) => {
      const t = now + idx * 0.025;
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.65, t + 0.08);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.065, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
      osc.connect(g);
      g.connect(dest);
      osc.start(t);
      osc.stop(t + 0.1);
    });
  }

  public playBankRequiredBuzz(): void {
    const ctx = this.ensureReady();
    if (!ctx) return;
    const now = ctx.currentTime;
    const dest = this.getSfxDest();

    [210, 165].forEach((freq, idx) => {
      const t = now + idx * 0.095;
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq, t);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(620, t);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.13, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.11);
      osc.connect(lp);
      lp.connect(g);
      g.connect(dest);
      osc.start(t);
      osc.stop(t + 0.12);
    });
  }

  public playCountdownTick(urgent = false): void {
    const ctx = this.ensureReady();
    if (!ctx) return;
    const now = ctx.currentTime;
    const dest = this.getSfxDest();
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(urgent ? 980 : 720, now);
    const g = ctx.createGain();
    g.gain.setValueAtTime(urgent ? 0.11 : 0.07, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.065);
    osc.connect(g);
    g.connect(dest);
    osc.start(now);
    osc.stop(now + 0.07);
  }

  public playPowerupCollect(kind: 'splitter' | 'explosive' | 'giant_pads' | 'magnetic_pull'): void {
    const ctx = this.ensureReady();
    if (!ctx) return;
    const now = ctx.currentTime;
    const dest = this.getSfxDest();

    if (kind === 'giant_pads') {
      // Deep resonant barrier shield lock-in chord
      const notes = [261.63, 392.0, 523.25, 659.25];
      notes.forEach((freq, i) => {
        const t = now + i * 0.042;
        const osc = ctx.createOscillator();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, t);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.001, t);
        g.gain.linearRampToValueAtTime(0.14, t + 0.015);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
        osc.connect(g);
        g.connect(dest);
        osc.start(t);
        osc.stop(t + 0.3);
      });
      return;
    }

    if (kind === 'magnetic_pull') {
      // Swirling sci-fi magnetic pulse sweep
      const osc1 = ctx.createOscillator();
      osc1.type = 'sine';
      osc1.frequency.setValueAtTime(320, now);
      osc1.frequency.exponentialRampToValueAtTime(1120, now + 0.24);
      const g1 = ctx.createGain();
      g1.gain.setValueAtTime(0.001, now);
      g1.gain.linearRampToValueAtTime(0.14, now + 0.025);
      g1.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
      osc1.connect(g1);
      g1.connect(dest);
      osc1.start(now);
      osc1.stop(now + 0.3);

      const osc2 = ctx.createOscillator();
      osc2.type = 'triangle';
      osc2.frequency.setValueAtTime(480, now + 0.04);
      osc2.frequency.exponentialRampToValueAtTime(1480, now + 0.28);
      const g2 = ctx.createGain();
      g2.gain.setValueAtTime(0.09, now + 0.04);
      g2.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
      osc2.connect(g2);
      g2.connect(dest);
      osc2.start(now + 0.04);
      osc2.stop(now + 0.32);
      return;
    }

    const notes = kind === 'splitter' ? [587.33, 880, 1174.66] : [329.63, 493.88, 659.25, 987.77];
    notes.forEach((freq, i) => {
      const t = now + i * 0.048;
      const osc = ctx.createOscillator();
      osc.type = kind === 'splitter' ? 'triangle' : 'sawtooth';
      osc.frequency.setValueAtTime(freq, t);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(kind === 'splitter' ? 3600 : 2100, t);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(kind === 'splitter' ? 0.13 : 0.1, t + 0.012);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
      osc.connect(lp);
      lp.connect(g);
      g.connect(dest);
      osc.start(t);
      osc.stop(t + 0.22);
    });
  }

  public playHatTrickCelebration(): void {
    const ctx = this.ensureReady();
    if (!ctx) return;
    const now = ctx.currentTime;
    const sfxDest = this.getSfxDest();
    const crowdDest = this.getCrowdDest();

    // Heavy mix ducking so the triple horn & stadium eruption command the arena
    this.duckMix(0.18, 0.12, 2.8, 0.8, true);

    // 1. Triple-Blast Championship Air Horn (3 blasts for 3 consecutive goals!)
    const blasts: Array<{ start: number; dur: number; gain: number }> = [
      { start: 0.0, dur: 0.32, gain: 0.11 },
      { start: 0.38, dur: 0.32, gain: 0.115 },
      { start: 0.76, dur: 0.92, gain: 0.13 },
    ];
    const hornChord = [98.0, 123.47, 146.83, 196.0]; // G2, B2, D3, G3
    for (const blast of blasts) {
      const t0 = now + blast.start;
      const tEnd = t0 + blast.dur;
      hornChord.forEach((f, idx) => {
        for (const detune of [-8, 8]) {
          const osc = ctx.createOscillator();
          osc.type = 'sawtooth';
          osc.frequency.setValueAtTime(f, t0);
          osc.detune.setValueAtTime(detune, t0);
          const lp = ctx.createBiquadFilter();
          lp.type = 'lowpass';
          lp.frequency.setValueAtTime(920 + idx * 160, t0);
          lp.Q.setValueAtTime(2.2, t0);
          const g = ctx.createGain();
          const vg = blast.gain / (idx === 0 ? 1.5 : 2.3);
          g.gain.setValueAtTime(0.001, t0);
          g.gain.linearRampToValueAtTime(vg, t0 + 0.03);
          g.gain.setValueAtTime(vg * 0.92, tEnd - 0.1);
          g.gain.exponentialRampToValueAtTime(0.001, tEnd);
          osc.connect(lp);
          lp.connect(g);
          g.connect(sfxDest);
          osc.start(t0);
          osc.stop(tEnd + 0.04);
        }
      });
    }

    // 2. Classic Hockey Arena Organ Triumph Fanfare
    const organNotes: Array<{ freq: number; start: number; dur: number }> = [
      { freq: 392.0, start: 0.12, dur: 0.12 },
      { freq: 523.25, start: 0.24, dur: 0.12 },
      { freq: 659.25, start: 0.36, dur: 0.12 },
      { freq: 783.99, start: 0.48, dur: 0.24 },
      { freq: 659.25, start: 0.74, dur: 0.14 },
      { freq: 783.99, start: 0.90, dur: 0.55 },
      { freq: 1046.5, start: 0.90, dur: 0.65 },
    ];
    for (const n of organNotes) {
      const t = now + n.start;
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(n.freq, t);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.11, t + 0.018);
      g.gain.setValueAtTime(0.095, t + n.dur * 0.7);
      g.gain.exponentialRampToValueAtTime(0.001, t + n.dur + 0.12);
      osc.connect(g);
      g.connect(sfxDest);
      osc.start(t);
      osc.stop(t + n.dur + 0.15);
    }

    // 3. Massive Stadium Crowd Eruption + Sustained Roar
    const buf = this.crowdNoiseBuffer ?? this.noiseBuffer;
    if (buf) {
      const roar = ctx.createBufferSource();
      roar.buffer = buf;
      roar.loop = true;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(420, now);
      bp.frequency.exponentialRampToValueAtTime(1250, now + 0.55);
      bp.frequency.exponentialRampToValueAtTime(640, now + 2.8);
      bp.Q.setValueAtTime(0.85, now);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.24, now + 0.22);
      g.gain.setValueAtTime(0.21, now + 1.55);
      g.gain.exponentialRampToValueAtTime(0.001, now + 3.1);

      roar.connect(bp);
      bp.connect(g);
      g.connect(crowdDest);
      roar.start(now);
      roar.stop(now + 3.15);

      // Upper applause & cheering sparkle
      const cheer = ctx.createBufferSource();
      cheer.buffer = buf;
      cheer.loop = true;
      const hp = ctx.createBiquadFilter();
      hp.type = 'bandpass';
      hp.frequency.setValueAtTime(1750, now + 0.08);
      hp.Q.setValueAtTime(1.1, now + 0.08);
      const cg = ctx.createGain();
      cg.gain.setValueAtTime(0.001, now + 0.08);
      cg.gain.linearRampToValueAtTime(0.13, now + 0.35);
      cg.gain.exponentialRampToValueAtTime(0.001, now + 3.0);
      cheer.connect(hp);
      hp.connect(cg);
      cg.connect(crowdDest);
      cheer.start(now + 0.08, 0.4);
      cheer.stop(now + 3.05);
    }
  }

  public playPuckSplit(): void {
    const ctx = this.ensureReady();
    if (!ctx) return;
    const now = ctx.currentTime;
    const dest = this.getSfxDest();

    // Twin harmonic crystalline split shimmer
    [920, 1380].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + i * 0.025);
      osc.frequency.exponentialRampToValueAtTime(freq * 1.45, now + 0.16 + i * 0.025);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.11, now + i * 0.025);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.2 + i * 0.025);
      osc.connect(g);
      g.connect(dest);
      osc.start(now + i * 0.025);
      osc.stop(now + 0.22 + i * 0.025);
    });
  }

  public playExplosiveBumper(): void {
    const ctx = this.ensureReady();
    if (!ctx) return;
    const now = ctx.currentTime;
    const dest = this.getSfxDest();

    // Punchy sub-bass shockwave thump
    const sub = ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(165, now);
    sub.frequency.exponentialRampToValueAtTime(42, now + 0.22);
    const subGain = ctx.createGain();
    subGain.gain.setValueAtTime(0.3, now);
    subGain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    sub.connect(subGain);
    subGain.connect(dest);
    sub.start(now);
    sub.stop(now + 0.25);

    // Crackling plasma burst
    if (this.noiseBuffer) {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1200, now);
      bp.frequency.exponentialRampToValueAtTime(420, now + 0.2);
      bp.Q.setValueAtTime(1.2, now);
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.2, now);
      ng.gain.exponentialRampToValueAtTime(0.001, now + 0.21);
      src.connect(bp);
      bp.connect(ng);
      ng.connect(dest);
      src.start(now);
      src.stop(now + 0.23);
    }
  }

  private lastCloseShotTime = -10;

  /**
   * Sharp arena crowd "ooh!" / gasp swell for close shots, goal-post pings, and near misses.
   */
  public playCrowdCloseShot(intensity01 = 0.75): void {
    const ctx = this.ensureReady();
    if (!ctx) return;
    const now = ctx.currentTime;
    if (now - this.lastCloseShotTime < 0.65) return;
    this.lastCloseShotTime = now;

    const v = Math.max(0.35, Math.min(1, intensity01));
    const buf = this.crowdNoiseBuffer ?? this.noiseBuffer;
    const crowdDest = this.getCrowdDest();
    if (!buf) return;

    this.duckMix(0.68, 0.85, 0.42, 0.32, false);

    // Layer 1: Collective vocal "OOH!" formant sweep (540Hz -> 310Hz)
    const oohSrc = ctx.createBufferSource();
    oohSrc.buffer = buf;
    const oohBp = ctx.createBiquadFilter();
    oohBp.type = 'bandpass';
    oohBp.frequency.setValueAtTime(560, now);
    oohBp.frequency.exponentialRampToValueAtTime(340, now + 0.24);
    oohBp.frequency.exponentialRampToValueAtTime(260, now + 0.78);
    oohBp.Q.setValueAtTime(2.6, now);

    const oohGain = ctx.createGain();
    oohGain.gain.setValueAtTime(0.001, now);
    oohGain.gain.linearRampToValueAtTime(0.175 * v, now + 0.045);
    oohGain.gain.setValueAtTime(0.145 * v, now + 0.22);
    oohGain.gain.exponentialRampToValueAtTime(0.001, now + 0.84);

    oohSrc.connect(oohBp);
    oohBp.connect(oohGain);
    oohGain.connect(crowdDest);
    oohSrc.start(now, Math.random() * 0.8);
    oohSrc.stop(now + 0.88);

    // Layer 2: Upper breathy gasp transient
    const gaspSrc = ctx.createBufferSource();
    gaspSrc.buffer = buf;
    const gaspBp = ctx.createBiquadFilter();
    gaspBp.type = 'bandpass';
    gaspBp.frequency.setValueAtTime(1750, now);
    gaspBp.frequency.exponentialRampToValueAtTime(920, now + 0.35);
    gaspBp.Q.setValueAtTime(1.7, now);

    const gaspGain = ctx.createGain();
    gaspGain.gain.setValueAtTime(0.001, now);
    gaspGain.gain.linearRampToValueAtTime(0.09 * v, now + 0.03);
    gaspGain.gain.exponentialRampToValueAtTime(0.001, now + 0.58);

    gaspSrc.connect(gaspBp);
    gaspBp.connect(gaspGain);
    gaspGain.connect(crowdDest);
    gaspSrc.start(now, Math.random() * 0.8);
    gaspSrc.stop(now + 0.62);
  }

  /**
   * Dynamic goal cheer that scales crowd volume, duration, and excitement layers with goal streak count.
   */
  public playDynamicGoalCheer(streakCount = 1, isBankShot = false): void {
    const ctx = this.ensureReady();
    if (!ctx) return;
    const now = ctx.currentTime;
    const buf = this.crowdNoiseBuffer ?? this.noiseBuffer;
    if (!buf) return;

    const crowdDest = this.getCrowdDest();
    const s = Math.max(1, Math.min(5, streakCount));
    const volScale = Math.min(1.48, 0.88 + (s - 1) * 0.22 + (isBankShot ? 0.1 : 0));
    const durScale = Math.min(2.0, 1.0 + (s - 1) * 0.34 + (isBankShot ? 0.18 : 0));
    const totalDur = 1.55 * durScale;

    this.duckMix(0.32, 0.24, totalDur * 0.72, 0.55, s >= 2);

    // Layer 1: Warm low-mid arena crowd roar swell (always present, scales with streak)
    const roarSrc = ctx.createBufferSource();
    roarSrc.buffer = buf;
    roarSrc.loop = true;
    const roarBp = ctx.createBiquadFilter();
    roarBp.type = 'bandpass';
    roarBp.frequency.setValueAtTime(360, now);
    roarBp.frequency.exponentialRampToValueAtTime(720 + s * 140, now + 0.28);
    roarBp.frequency.exponentialRampToValueAtTime(480, now + totalDur * 0.9);
    roarBp.Q.setValueAtTime(0.92, now);

    const roarGain = ctx.createGain();
    roarGain.gain.setValueAtTime(0.001, now);
    roarGain.gain.linearRampToValueAtTime(0.145 * volScale, now + 0.14);
    roarGain.gain.setValueAtTime(0.13 * volScale, now + totalDur * 0.48);
    roarGain.gain.exponentialRampToValueAtTime(0.001, now + totalDur);

    roarSrc.connect(roarBp);
    roarBp.connect(roarGain);
    roarGain.connect(crowdDest);
    roarSrc.start(now, Math.random() * 0.5);
    roarSrc.stop(now + totalDur + 0.06);

    // Layer 2: Excited upper-mid vocal cheering & hand-clap shimmer (activates on streak >= 2 or bank shots)
    if (s >= 2 || isBankShot) {
      const cheerSrc = ctx.createBufferSource();
      cheerSrc.buffer = buf;
      cheerSrc.loop = true;
      const cheerBp = ctx.createBiquadFilter();
      cheerBp.type = 'bandpass';
      cheerBp.frequency.setValueAtTime(1180, now + 0.04);
      cheerBp.frequency.exponentialRampToValueAtTime(2150 + s * 160, now + 0.38);
      cheerBp.frequency.exponentialRampToValueAtTime(1320, now + totalDur * 0.92);
      cheerBp.Q.setValueAtTime(1.15, now + 0.04);

      const cheerGain = ctx.createGain();
      const cheerPeak = (s >= 2 ? 0.115 : 0.08) * volScale;
      cheerGain.gain.setValueAtTime(0.001, now + 0.04);
      cheerGain.gain.linearRampToValueAtTime(cheerPeak, now + 0.22);
      cheerGain.gain.setValueAtTime(cheerPeak * 0.86, now + totalDur * 0.54);
      cheerGain.gain.exponentialRampToValueAtTime(0.001, now + totalDur * 1.04);

      const lfo = ctx.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.setValueAtTime(6.8 + s * 0.9, now);
      const lfoGain = ctx.createGain();
      lfoGain.gain.setValueAtTime(0.02 * volScale, now);
      lfo.connect(lfoGain);
      lfoGain.connect(cheerGain.gain);
      lfo.start(now + 0.04);
      lfo.stop(now + totalDur * 1.04);

      cheerSrc.connect(cheerBp);
      cheerBp.connect(cheerGain);
      cheerGain.connect(crowdDest);
      cheerSrc.start(now + 0.04, 0.5);
      cheerSrc.stop(now + totalDur * 1.08);
    }

    // Layer 3: High-frequency stadium applause sparkle on hot streaks (3+)
    if (s >= 3) {
      const clapSrc = ctx.createBufferSource();
      clapSrc.buffer = buf;
      clapSrc.loop = true;
      const clapHp = ctx.createBiquadFilter();
      clapHp.type = 'highpass';
      clapHp.frequency.setValueAtTime(2800, now + 0.08);
      const clapGain = ctx.createGain();
      clapGain.gain.setValueAtTime(0.001, now + 0.08);
      clapGain.gain.linearRampToValueAtTime(0.055 * volScale, now + 0.3);
      clapGain.gain.exponentialRampToValueAtTime(0.001, now + totalDur * 1.08);

      clapSrc.connect(clapHp);
      clapHp.connect(clapGain);
      clapGain.connect(crowdDest);
      clapSrc.start(now + 0.08, 1.1);
      clapSrc.stop(now + totalDur * 1.12);
    }
  }

  /**
   * Teleporter ice portal warp sound effect (crystalline phase whoosh + harmonic chime).
   */
  public playTeleporterWarp(): void {
    const ctx = this.ensureReady();
    if (!ctx) return;
    const now = ctx.currentTime;
    const dest = this.getSfxDest();

    // Swirling sci-fi phase sweep
    const osc1 = ctx.createOscillator();
    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(340, now);
    osc1.frequency.exponentialRampToValueAtTime(1420, now + 0.14);
    osc1.frequency.exponentialRampToValueAtTime(680, now + 0.24);
    const g1 = ctx.createGain();
    g1.gain.setValueAtTime(0.001, now);
    g1.gain.linearRampToValueAtTime(0.16, now + 0.02);
    g1.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
    osc1.connect(g1);
    g1.connect(dest);
    osc1.start(now);
    osc1.stop(now + 0.28);

    // Harmonic shimmer chord
    [880, 1318.51].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + idx * 0.025);
      osc.frequency.exponentialRampToValueAtTime(freq * 1.35, now + 0.18 + idx * 0.025);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.085, now + idx * 0.025);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.22 + idx * 0.025);
      osc.connect(g);
      g.connect(dest);
      osc.start(now + idx * 0.025);
      osc.stop(now + 0.24 + idx * 0.025);
    });
  }

  /**
   * Frozen Cup Championship trophy presentation fanfare + stadium standing ovation.
   */
  public playTournamentVictoryFanfare(): void {
    const ctx = this.ensureReady();
    if (!ctx) return;
    const now = ctx.currentTime;
    const sfxDest = this.getSfxDest();
    const crowdDest = this.getCrowdDest();

    this.duckMix(0.15, 0.1, 3.6, 0.9, true);

    // Grand brass championship fanfare chord progression
    const notes: Array<{ freq: number; start: number; dur: number }> = [
      { freq: 261.63, start: 0.0, dur: 0.28 },
      { freq: 329.63, start: 0.16, dur: 0.28 },
      { freq: 392.0, start: 0.32, dur: 0.32 },
      { freq: 523.25, start: 0.52, dur: 0.72 },
      { freq: 659.25, start: 0.52, dur: 0.72 },
      { freq: 783.99, start: 0.78, dur: 0.95 },
      { freq: 1046.5, start: 0.78, dur: 1.05 },
    ];
    for (const n of notes) {
      const t = now + n.start;
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(n.freq, t);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(1900, t);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.085, t + 0.03);
      g.gain.setValueAtTime(0.072, t + n.dur * 0.68);
      g.gain.exponentialRampToValueAtTime(0.001, t + n.dur + 0.14);
      osc.connect(lp);
      lp.connect(g);
      g.connect(sfxDest);
      osc.start(t);
      osc.stop(t + n.dur + 0.16);
    }

    // Sustained championship standing ovation roar
    const buf = this.crowdNoiseBuffer ?? this.noiseBuffer;
    if (buf) {
      const roar = ctx.createBufferSource();
      roar.buffer = buf;
      roar.loop = true;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(460, now);
      bp.frequency.exponentialRampToValueAtTime(1380, now + 0.7);
      bp.frequency.exponentialRampToValueAtTime(720, now + 3.8);
      bp.Q.setValueAtTime(0.82, now);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.24, now + 0.25);
      g.gain.setValueAtTime(0.22, now + 2.2);
      g.gain.exponentialRampToValueAtTime(0.001, now + 4.1);

      roar.connect(bp);
      bp.connect(g);
      g.connect(crowdDest);
      roar.start(now);
      roar.stop(now + 4.15);
    }
  }

  /**
   * Pressurized CO2 confetti cannon blast ("THOOM-PSSH!") layered cleanly with crowd & horn.
   */
  public playConfettiCannonBlast(): void {
    const ctx = this.ensureReady();
    if (!ctx) return;
    const now = ctx.currentTime;
    const dest = this.getSfxDest();

    // 1. Punchy air-cannon bass thump
    const thump = ctx.createOscillator();
    thump.type = 'sine';
    thump.frequency.setValueAtTime(165 + Math.random() * 25, now);
    thump.frequency.exponentialRampToValueAtTime(42, now + 0.16);
    const thumpG = ctx.createGain();
    thumpG.gain.setValueAtTime(0.001, now);
    thumpG.gain.linearRampToValueAtTime(0.24, now + 0.008);
    thumpG.gain.exponentialRampToValueAtTime(0.001, now + 0.19);
    thump.connect(thumpG);
    thumpG.connect(dest);
    thump.start(now);
    thump.stop(now + 0.21);

    // 2. Pressurized papery flutter / CO2 hiss burst
    const buf = this.noiseBuffer ?? this.crowdNoiseBuffer;
    if (buf) {
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1900, now);
      bp.frequency.exponentialRampToValueAtTime(820, now + 0.34);
      bp.Q.setValueAtTime(0.85, now);

      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.001, now);
      ng.gain.linearRampToValueAtTime(0.18, now + 0.015);
      ng.gain.exponentialRampToValueAtTime(0.001, now + 0.36);

      src.connect(bp);
      bp.connect(ng);
      ng.connect(dest);
      src.start(now);
      src.stop(now + 0.38);
    }
  }

  /**
   * Rising stadium firework rocket whistle.
   */
  public playFireworkLaunch(): void {
    const ctx = this.ensureReady();
    if (!ctx) return;
    const now = ctx.currentTime;
    const dest = this.getSfxDest();

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    const startFreq = 460 + Math.random() * 140;
    osc.frequency.setValueAtTime(startFreq, now);
    osc.frequency.exponentialRampToValueAtTime(startFreq * 2.55, now + 0.32);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.045, now + 0.05);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.34);

    osc.connect(g);
    g.connect(dest);
    osc.start(now);
    osc.stop(now + 0.36);

    if (this.noiseBuffer) {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.setValueAtTime(2800, now);
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.001, now);
      ng.gain.linearRampToValueAtTime(0.032, now + 0.04);
      ng.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
      src.connect(hp);
      hp.connect(ng);
      ng.connect(dest);
      src.start(now);
      src.stop(now + 0.32);
    }
  }

  /**
   * High-altitude stadium firework explosion pop + glittering secondary crackle sparks.
   */
  public playFireworkBurst(isGrand = false): void {
    const ctx = this.ensureReady();
    if (!ctx) return;
    const now = ctx.currentTime;
    const dest = this.getSfxDest();
    const scale = isGrand ? 1.18 : 0.92;

    // 1. Deep pyrotechnic shell pop
    const boom = ctx.createOscillator();
    boom.type = 'triangle';
    boom.frequency.setValueAtTime(140 + Math.random() * 40, now);
    boom.frequency.exponentialRampToValueAtTime(34, now + 0.24);
    const boomG = ctx.createGain();
    boomG.gain.setValueAtTime(0.001, now);
    boomG.gain.linearRampToValueAtTime(0.2 * scale, now + 0.01);
    boomG.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
    boom.connect(boomG);
    boomG.connect(dest);
    boom.start(now);
    boom.stop(now + 0.3);

    // 2. Burst shock noise + sparkling secondary crackles
    const buf = this.noiseBuffer;
    if (buf) {
      const burst = ctx.createBufferSource();
      burst.buffer = buf;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(2400, now);
      lp.frequency.exponentialRampToValueAtTime(360, now + 0.32);
      const bg = ctx.createGain();
      bg.gain.setValueAtTime(0.001, now);
      bg.gain.linearRampToValueAtTime(0.16 * scale, now + 0.012);
      bg.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
      burst.connect(lp);
      lp.connect(bg);
      bg.connect(dest);
      burst.start(now);
      burst.stop(now + 0.36);

      // 4 crisp delayed crackle sparks
      const crackleCount = isGrand ? 5 : 3;
      for (let i = 0; i < crackleCount; i++) {
        const t = now + 0.14 + i * 0.065 + Math.random() * 0.04;
        const cSrc = ctx.createBufferSource();
        cSrc.buffer = buf;
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(3200 + Math.random() * 2400, t);
        bp.Q.setValueAtTime(3.2, t);
        const cg = ctx.createGain();
        cg.gain.setValueAtTime(0.001, t);
        cg.gain.linearRampToValueAtTime(0.075 * scale, t + 0.006);
        cg.gain.exponentialRampToValueAtTime(0.001, t + 0.055);
        cSrc.connect(bp);
        bp.connect(cg);
        cg.connect(dest);
        cSrc.start(t, Math.random() * 0.25);
        cSrc.stop(t + 0.06);
      }
    }
  }

  public playUiClick(): void {
    const ctx = this.ensureReady();
    if (!ctx) return;
    const now = ctx.currentTime;
    const dest = this.getSfxDest();
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(760, now);
    osc.frequency.exponentialRampToValueAtTime(1020, now + 0.04);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.095, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
    osc.connect(g);
    g.connect(dest);
    osc.start(now);
    osc.stop(now + 0.055);
  }
}

export const audio = new RinkAudioEngine();
