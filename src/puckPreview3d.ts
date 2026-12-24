import * as THREE from 'three';
import {
  createPuckDecalCanvas,
  createPuckSkinCanvas,
  DEFAULT_CUSTOM_PUCK,
  resolvePuckSkinVisual,
  TrailColorDef,
} from './customization';
import {
  CustomPuckColors,
  PuckDecalId,
  PuckSkinId,
  TrailEffectId,
} from './types';

interface PreviewParticle {
  mesh: THREE.Mesh;
  angle: number;
  radius: number;
  height: number;
  speed: number;
  phase: number;
}

interface PreviewPlasmaRing {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  phase: number;
}

export class PuckLabPreview3D {
  private canvas: HTMLCanvasElement;
  private renderer: THREE.WebGLRenderer | null = null;
  private scene!: THREE.Scene;
  private camera!: THREE.PerspectiveCamera;
  private puckTemplate: THREE.Group | null = null;

  private puckRoot = new THREE.Group();
  private puckModel: THREE.Group | null = null;
  private bodyMat!: THREE.MeshStandardMaterial;
  private rimMat!: THREE.MeshStandardMaterial;
  private capMat!: THREE.MeshStandardMaterial;
  private decalMesh!: THREE.Mesh;
  private decalMat!: THREE.MeshBasicMaterial;
  private puckGlowLight!: THREE.PointLight;
  private pedestalRingMat!: THREE.MeshBasicMaterial;

  // Live 3D Trail FX Showcase objects
  private ribbonMesh!: THREE.Mesh;
  private ribbonMat!: THREE.MeshBasicMaterial;
  private sparkGroup = new THREE.Group();
  private sparkParticles: PreviewParticle[] = [];
  private sparkMat!: THREE.MeshBasicMaterial;
  private plasmaGroup = new THREE.Group();
  private plasmaRings: PreviewPlasmaRing[] = [];
  private frostGroup = new THREE.Group();
  private frostParticles: PreviewParticle[] = [];
  private frostMat!: THREE.MeshBasicMaterial;

  private capTexture: THREE.CanvasTexture | null = null;
  private decalTexture: THREE.CanvasTexture | null = null;

  private currentTrailStyle: TrailEffectId = 'neon_ribbon';
  private currentTrailColor = 0x38bdf8;
  private currentTrailCore = 0xe0f2fe;

  private rafId = 0;
  private running = false;
  private lastNow = 0;
  private animTime = 0;
  private spinBoost = 0;
  private flashPulse = 0;

  // Interactive drag orbit/tilt
  private dragging = false;
  private lastPtrX = 0;
  private lastPtrY = 0;
  private userYaw = 0;
  private userPitch = 0.22;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.bindPointerOrbit();
  }

  public setPuckTemplate(template: THREE.Group | null): void {
    this.puckTemplate = template;
  }

  private ensureInitialized(): void {
    if (this.renderer) return;

    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      alpha: true,
      powerPreference: 'default',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.18;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(36, 1.5, 0.1, 30);
    this.camera.position.set(0, 1.55, 2.35);
    this.camera.lookAt(0, 0.16, 0);

    // Balanced studio lighting for crisp metallic & neon readability
    const hemi = new THREE.HemisphereLight(0xe0f2fe, 0x0b1932, 1.5);
    this.scene.add(hemi);

    const key = new THREE.DirectionalLight(0xffffff, 2.6);
    key.position.set(2.4, 4.2, 2.8);
    this.scene.add(key);

    const rim = new THREE.DirectionalLight(0x38bdf8, 1.4);
    rim.position.set(-2.8, 2.2, -2.5);
    this.scene.add(rim);

    this.puckGlowLight = new THREE.PointLight(0x00f5ff, 2.4, 5.0, 2.0);
    this.puckGlowLight.position.set(0, 0.6, 0.4);
    this.scene.add(this.puckGlowLight);

    // Glossy holographic ice pedestal beneath the rotating puck
    const pedGeo = new THREE.CylinderGeometry(0.95, 1.05, 0.08, 40);
    const pedMat = new THREE.MeshStandardMaterial({
      color: 0x0b1e3b,
      metalness: 0.45,
      roughness: 0.16,
      transparent: true,
      opacity: 0.92,
    });
    const ped = new THREE.Mesh(pedGeo, pedMat);
    ped.position.y = -0.14;
    this.scene.add(ped);

    this.pedestalRingMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const pedRing = new THREE.Mesh(new THREE.RingGeometry(0.92, 0.99, 48).rotateX(-Math.PI / 2), this.pedestalRingMat);
    pedRing.position.y = -0.095;
    this.scene.add(pedRing);

    // Build 3D Puck mesh
    this.bodyMat = new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      metalness: 0.45,
      roughness: 0.24,
    });
    this.rimMat = new THREE.MeshStandardMaterial({
      color: 0x00f5ff,
      emissive: new THREE.Color(0x00f5ff),
      emissiveIntensity: 1.5,
      metalness: 0.65,
      roughness: 0.16,
    });
    this.capMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      metalness: 0.3,
      roughness: 0.25,
      emissive: new THREE.Color(0x00f5ff),
      emissiveIntensity: 0.18,
    });

    const puckHolder = new THREE.Group();
    if (this.puckTemplate) {
      const clone = this.puckTemplate.clone(true);
      clone.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          if (obj.name.includes('RimRing')) obj.material = this.rimMat;
          else if (obj.name.includes('TopCap')) obj.material = this.capMat;
          else obj.material = this.bodyMat;
        }
      });
      // Scale up cleanly for hero close-up inspection
      clone.scale.setScalar(1.42);
      puckHolder.add(clone);
    } else {
      const cyl = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.56, 0.3, 40), this.bodyMat);
      cyl.position.y = 0.15;
      puckHolder.add(cyl);
      const torus = new THREE.Mesh(new THREE.TorusGeometry(0.555, 0.045, 14, 40), this.rimMat);
      torus.rotation.x = Math.PI / 2;
      torus.position.y = 0.27;
      puckHolder.add(torus);
      const cap = new THREE.Mesh(new THREE.CircleGeometry(0.52, 40), this.capMat);
      cap.rotation.x = -Math.PI / 2;
      cap.position.y = 0.304;
      puckHolder.add(cap);
    }

    // Top-surface holographic physics decal disc positioned cleanly above puck top surface
    const puckBox = new THREE.Box3().setFromObject(puckHolder);
    const decalY = (Number.isFinite(puckBox.max.y) ? puckBox.max.y : 0.31) + 0.012;
    const decalRadius = Math.max(0.42, ((puckBox.max.x - puckBox.min.x) * 0.5 || 0.56) * 0.82);

    this.decalMat = new THREE.MeshBasicMaterial({
      transparent: true,
      opacity: 0.96,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
    });
    const decalGeo = new THREE.CircleGeometry(decalRadius, 36);
    decalGeo.rotateX(-Math.PI / 2);
    this.decalMesh = new THREE.Mesh(decalGeo, this.decalMat);
    this.decalMesh.position.y = decalY;
    this.decalMesh.renderOrder = 3;
    this.decalMesh.visible = false;
    puckHolder.add(this.decalMesh);

    this.puckModel = puckHolder;
    this.puckRoot.add(puckHolder);
    this.scene.add(this.puckRoot);

    this.initTrailShowcase();
    this.resize();
  }

  private initTrailShowcase(): void {
    // 1. Neon Ribbon orbiting arc
    const ribbonGeo = new THREE.RingGeometry(0.68, 0.88, 36, 1, 0, Math.PI * 1.15);
    ribbonGeo.rotateX(-Math.PI / 2);
    this.ribbonMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.ribbonMesh = new THREE.Mesh(ribbonGeo, this.ribbonMat);
    this.ribbonMesh.position.y = 0.09;
    this.scene.add(this.ribbonMesh);

    // 2. Ice Sparks orbiting crystal shards
    this.sparkMat = new THREE.MeshBasicMaterial({
      color: 0xe0f2fe,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const sparkGeo = new THREE.OctahedronGeometry(0.055, 0);
    for (let i = 0; i < 16; i++) {
      const m = new THREE.Mesh(sparkGeo, this.sparkMat);
      this.sparkGroup.add(m);
      this.sparkParticles.push({
        mesh: m,
        angle: (i / 16) * Math.PI * 2,
        radius: 0.68 + (i % 4) * 0.09,
        height: 0.05 + (i % 3) * 0.14,
        speed: 2.1 + (i % 3) * 0.55,
        phase: i * 0.9,
      });
    }
    this.scene.add(this.sparkGroup);

    // 3. Plasma Rings pulsing holographic rings
    const pRingGeo = new THREE.TorusGeometry(0.56, 0.024, 10, 32);
    pRingGeo.rotateX(Math.PI / 2);
    for (let i = 0; i < 4; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.85,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(pRingGeo, mat);
      this.plasmaGroup.add(mesh);
      this.plasmaRings.push({ mesh, mat, phase: i / 4 });
    }
    this.scene.add(this.plasmaGroup);

    // 4. Frost Dust billowing cryo motes
    this.frostMat = new THREE.MeshBasicMaterial({
      color: 0xbae6fd,
      transparent: true,
      opacity: 0.68,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const frostGeo = new THREE.SphereGeometry(0.065, 8, 8);
    for (let i = 0; i < 20; i++) {
      const m = new THREE.Mesh(frostGeo, this.frostMat);
      this.frostGroup.add(m);
      this.frostParticles.push({
        mesh: m,
        angle: (i / 20) * Math.PI * 2,
        radius: 0.55 + (i % 5) * 0.11,
        height: 0.02 + (i % 4) * 0.11,
        speed: 1.15 + (i % 4) * 0.25,
        phase: i * 0.65,
      });
    }
    this.scene.add(this.frostGroup);
  }

  public updateVisuals(
    skinId: PuckSkinId,
    customPuck: CustomPuckColors,
    decalId: PuckDecalId,
    trailColor: TrailColorDef,
    trailStyle: TrailEffectId,
  ): void {
    this.ensureInitialized();

    const skin = resolvePuckSkinVisual(skinId, customPuck);
    this.bodyMat.color.setHex(skin.bodyColor);
    this.bodyMat.metalness = skin.metalness;
    this.bodyMat.roughness = skin.roughness;

    this.rimMat.color.setHex(skin.rimColor);
    this.rimMat.emissive.setHex(skin.rimColor);
    this.rimMat.emissiveIntensity = skin.emissiveIntensity;

    const skinCanvas = createPuckSkinCanvas(skinId, 256, customPuck);
    if (this.capTexture) this.capTexture.dispose();
    this.capTexture = new THREE.CanvasTexture(skinCanvas);
    this.capTexture.colorSpace = THREE.SRGBColorSpace;
    this.capTexture.needsUpdate = true;
    this.capMat.map = this.capTexture;
    this.capMat.metalness = skin.metalness * 0.6;
    this.capMat.roughness = skin.roughness * 0.85;
    this.capMat.emissive.setHex(skin.accentColor);
    this.capMat.emissiveIntensity = skinId === 'custom_neon' ? Math.min(0.45, skin.emissiveIntensity * 0.22) : 0.14;
    this.capMat.needsUpdate = true;

    this.puckGlowLight.color.setHex(skin.accentColor);
    this.pedestalRingMat.color.setHex(trailColor.primary);

    // Update top-face holographic physics decal
    if (decalId === 'none') {
      this.decalMesh.visible = false;
    } else {
      const decalHex = skinId === 'custom_neon' ? (customPuck.glowHex || DEFAULT_CUSTOM_PUCK.glowHex) : skin.accentHex;
      const decalCanvas = createPuckDecalCanvas(decalId, decalHex, 256);
      if (this.decalTexture) this.decalTexture.dispose();
      this.decalTexture = new THREE.CanvasTexture(decalCanvas);
      this.decalTexture.colorSpace = THREE.SRGBColorSpace;
      this.decalTexture.needsUpdate = true;
      this.decalMat.map = this.decalTexture;
      this.decalMat.needsUpdate = true;
      this.decalMesh.visible = true;
    }

    // Update Trail FX preview
    this.currentTrailStyle = trailStyle;
    this.currentTrailColor = trailColor.primary;
    this.currentTrailCore = trailColor.core;
    this.ribbonMat.color.setHex(trailColor.primary);
    this.sparkMat.color.setHex(trailColor.core);
    this.frostMat.color.setHex(trailColor.secondary);
    for (const pr of this.plasmaRings) {
      pr.mat.color.setHex(trailColor.primary);
    }

    this.ribbonMesh.visible = trailStyle === 'neon_ribbon' || trailStyle === 'frost_dust';
    this.sparkGroup.visible = trailStyle === 'ice_sparks';
    this.plasmaGroup.visible = trailStyle === 'plasma_rings';
    this.frostGroup.visible = trailStyle === 'frost_dust';
  }

  public triggerSpinPulse(): void {
    this.spinBoost = 9.5;
    this.flashPulse = 1.0;
  }

  public start(): void {
    this.ensureInitialized();
    this.resize();
    if (this.running) return;
    this.running = true;
    this.lastNow = performance.now();
    this.rafId = requestAnimationFrame((now) => this.tick(now));
  }

  public stop(): void {
    this.running = false;
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
  }

  public resize(): void {
    if (!this.renderer || !this.camera) return;
    const rect = this.canvas.getBoundingClientRect();
    const w = Math.max(120, Math.floor(rect.width || 280));
    const h = Math.max(100, Math.floor(rect.height || 170));
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
  }

  private tick(now: number): void {
    if (!this.running || !this.renderer) return;
    this.rafId = requestAnimationFrame((t) => this.tick(t));
    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastNow) / 1000));
    this.lastNow = now;
    this.animTime += dt;

    if (this.spinBoost > 0.05) {
      this.spinBoost *= Math.pow(0.14, dt);
    } else {
      this.spinBoost = 0;
    }
    if (this.flashPulse > 0.01) {
      this.flashPulse = Math.max(0, this.flashPulse - dt * 2.4);
    }

    // Auto-rotate puck + smooth interactive tilt
    if (!this.dragging) {
      this.userYaw += (0.85 + this.spinBoost * 0.45) * dt;
      this.userPitch = THREE.MathUtils.lerp(this.userPitch, 0.24, dt * 3.0);
    }

    if (this.puckModel) {
      this.puckRoot.rotation.x = this.userPitch;
      this.puckModel.rotation.y = this.userYaw;
      this.puckRoot.position.y = 0.05 + Math.sin(this.animTime * 2.4) * 0.04;
    }

    if (this.decalMesh.visible) {
      // Crisp counter/overdrive spin on the holographic decal
      this.decalMesh.rotation.z -= (1.1 + this.spinBoost * 1.4) * dt;
      this.decalMat.opacity = Math.min(1, 0.82 + this.flashPulse * 0.28 + Math.sin(this.animTime * 4.5) * 0.08);
    }

    // Animate active trail effect preview
    if (this.currentTrailStyle === 'neon_ribbon') {
      this.ribbonMesh.rotation.y = -this.animTime * 2.4;
      this.ribbonMat.opacity = 0.62 + Math.sin(this.animTime * 5) * 0.16 + this.flashPulse * 0.22;
    } else if (this.currentTrailStyle === 'ice_sparks') {
      for (const sp of this.sparkParticles) {
        const a = sp.angle - this.animTime * (sp.speed + this.spinBoost * 0.3);
        const r = sp.radius + Math.sin(this.animTime * 4 + sp.phase) * 0.07;
        sp.mesh.position.set(Math.cos(a) * r, sp.height + Math.sin(this.animTime * 6 + sp.phase) * 0.06, Math.sin(a) * r);
        sp.mesh.rotation.x += dt * 5;
        sp.mesh.rotation.y += dt * 6;
        const s = 0.7 + 0.5 * Math.abs(Math.sin(this.animTime * 5 + sp.phase));
        sp.mesh.scale.setScalar(s);
      }
    } else if (this.currentTrailStyle === 'plasma_rings') {
      for (const pr of this.plasmaRings) {
        const t = (pr.phase + this.animTime * 0.65) % 1;
        const sc = 0.72 + t * 1.15;
        pr.mesh.scale.setScalar(sc);
        pr.mesh.position.y = 0.06 + t * 0.32;
        pr.mat.opacity = (1 - t) * 0.85;
      }
    } else if (this.currentTrailStyle === 'frost_dust') {
      this.ribbonMesh.rotation.y = -this.animTime * 1.3;
      this.ribbonMat.opacity = 0.34 + Math.sin(this.animTime * 3) * 0.08;
      for (const fp of this.frostParticles) {
        const a = fp.angle - this.animTime * fp.speed;
        const lift = ((this.animTime * 0.45 + fp.phase) % 1);
        const r = fp.radius + lift * 0.28;
        fp.mesh.position.set(Math.cos(a) * r, 0.02 + lift * 0.42, Math.sin(a) * r);
        const sc = Math.sin(lift * Math.PI) * 1.15;
        fp.mesh.scale.setScalar(Math.max(0.05, sc));
      }
    }

    this.puckGlowLight.intensity = 2.2 + this.flashPulse * 2.2;
    this.renderer.render(this.scene, this.camera);
  }

  private bindPointerOrbit(): void {
    this.canvas.addEventListener('pointerdown', (e) => {
      this.dragging = true;
      this.lastPtrX = e.clientX;
      this.lastPtrY = e.clientY;
      try {
        this.canvas.setPointerCapture(e.pointerId);
      } catch {
        // ignore synthetic events
      }
    });
    this.canvas.addEventListener('pointermove', (e) => {
      if (!this.dragging) return;
      const dx = e.clientX - this.lastPtrX;
      const dy = e.clientY - this.lastPtrY;
      this.lastPtrX = e.clientX;
      this.lastPtrY = e.clientY;
      this.userYaw += dx * 0.015;
      this.userPitch = THREE.MathUtils.clamp(this.userPitch + dy * 0.01, -0.35, 0.82);
    });
    const endDrag = () => {
      this.dragging = false;
    };
    this.canvas.addEventListener('pointerup', endDrag);
    this.canvas.addEventListener('pointercancel', endDrag);
  }

  public dispose(): void {
    this.stop();
    this.capTexture?.dispose();
    this.decalTexture?.dispose();
    this.renderer?.dispose();
    this.renderer = null;
  }
}
