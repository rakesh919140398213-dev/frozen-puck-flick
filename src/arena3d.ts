import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { ytPlayables } from './ytPlayables';
import {
  createPuckDecalCanvas,
  createPuckSkinCanvas,
  DEFAULT_CUSTOM_PUCK,
  resolvePuckSkinVisual,
  TrailColorDef,
} from './customization';
import { createIceTextures, IceTextureBundle } from './iceTextures';
import { PUCK_RADIUS, RINK } from './levels';
import { AimPreview, getMoverPose } from './physics';
import { isCoarsePointer } from './platform';
import {
  BossGoalieState,
  CustomPuckColors,
  GoalConfig,
  GraphicsQuality,
  LevelDef,
  PuckDecalId,
  PuckSkinId,
  RinkPowerupKind,
  TrailEffectId,
  Vec2,
  WallObstacle,
} from './types';

export const WORLD_SCALE = 0.025; // 960px -> 24.0m, 540px -> 13.5m

export function rinkToWorldX(rx: number): number {
  return (rx - RINK.width * 0.5) * WORLD_SCALE;
}

export function rinkToWorldZ(ry: number): number {
  return (ry - RINK.height * 0.5) * WORLD_SCALE;
}

export function worldToRinkX(wx: number): number {
  return wx / WORLD_SCALE + RINK.width * 0.5;
}

export function worldToRinkZ(wz: number): number {
  return wz / WORLD_SCALE + RINK.height * 0.5;
}

interface GoalVisual3D {
  group: THREE.Group;
  lampMat: THREE.MeshStandardMaterial;
  netMat: THREE.MeshStandardMaterial;
  netUniforms: {
    uRippleTime: { value: number };
    uRippleAmp: { value: number };
    uRippleDir: { value: number };
  };
  rippleAmp: number;
  rippleAge: number;
  side: 'left' | 'right';
}

interface WallVisual3D {
  group: THREE.Group;
  trimMat: THREE.MeshStandardMaterial;
  hitTimer: number;
  isSteel: boolean;
}

interface BumperVisual3D {
  group: THREE.Group;
  baseScale: number;
  popTimer: number;
  ringMats: THREE.MeshStandardMaterial[];
}

interface BoostPadVisual3D {
  padMat: THREE.MeshBasicMaterial;
  chevrons: THREE.Group[];
  width: number;
}

interface TeleporterPortalVisual3D {
  pairId: string;
  group: THREE.Group;
  outerRing: THREE.Mesh;
  innerRing: THREE.Mesh;
  haloRing: THREE.Mesh;
  vortexMat: THREE.MeshBasicMaterial;
  ringMat: THREE.MeshStandardMaterial;
  pulseTimer: number;
}

interface MoverVisual3D {
  group: THREE.Group;
  kind: 'goalie' | 'blocker';
  baseScaleY: number;
}

interface BossVisual3D {
  group: THREE.Group;
  stickPivot: THREE.Object3D | null;
  swipeArcMesh: THREE.Mesh;
  swipeArcMat: THREE.MeshBasicMaterial;
  auraMesh: THREE.Mesh;
  auraMat: THREE.MeshBasicMaterial;
  emissiveMats: THREE.MeshStandardMaterial[];
  isGrandmaster: boolean;
}

interface PowerupVisual3D {
  id: number;
  group: THREE.Group;
  orb: THREE.Object3D;
  ring: THREE.Mesh;
  kind: RinkPowerupKind;
}

interface ShockwaveRing {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  active: boolean;
  life: number;
  maxLife: number;
  maxScale: number;
}

interface IceParticle {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  rz: number;
  vrx: number;
  vry: number;
  life: number;
  maxLife: number;
  size: number;
  color: THREE.Color;
}

const MAX_PARTICLES = 340;
const MAX_CONFETTI = 420;
const MAX_FIREWORK_SPARKS = 540;
const MAX_SHOCKWAVES = 16;
const MAX_PLASMA_TRAIL_RINGS = 14;
const TRAIL_MAX_POINTS = 34;

interface ConfettiParticle {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  rz: number;
  vrx: number;
  vry: number;
  vrz: number;
  flutterPhase: number;
  flutterFreq: number;
  life: number;
  maxLife: number;
  scaleX: number;
  scaleY: number;
}

interface FireworkSpark {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  size: number;
  drag: number;
  gravity: number;
  twinkle: boolean;
  canCrackle: boolean;
  colorHex: number;
}

interface FireworkRocket {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  targetY: number;
  colorHex: number;
  secondaryHex: number;
  trailAccum: number;
  isGrand: boolean;
}

interface PlasmaTrailRing {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  active: boolean;
  life: number;
  maxLife: number;
}

export class Arena3D {
  public readonly scene: THREE.Scene;
  public readonly icePlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

  private textures!: IceTextureBundle;
  private puckTemplate: THREE.Group | null = null;
  private bumperTemplate: THREE.Group | null = null;
  private goalieTemplate: THREE.Group | null = null;
  private bossTemplate: THREE.Group | null = null;

  private puckSkinTextures = new Map<string, THREE.CanvasTexture>();
  private puckDecalTexture: THREE.CanvasTexture | null = null;
  private equippedDecalId: PuckDecalId = 'none';

  // Main puck & extra pucks
  public puckGroup = new THREE.Group();
  private puckModel: THREE.Group | null = null;
  private puckRimMat: THREE.MeshStandardMaterial | null = null;
  private puckCapMat: THREE.MeshStandardMaterial | null = null;
  private puckBodyMat: THREE.MeshStandardMaterial | null = null;
  private puckDecalMesh: THREE.Mesh | null = null;
  private puckDecalMat: THREE.MeshBasicMaterial | null = null;
  private puckContactShadow!: THREE.Mesh;
  private puckSpinAngle = 0;
  private puckSpinBoost = 0;
  private puckTiltX = 0;
  private puckTiltZ = 0;
  private puckTiltImpX = 0;
  private puckTiltImpZ = 0;
  private puckSquash = 0;
  private puckDecalSpinAngle = 0;
  private puckDecalSpinBoost = 0;
  private puckDecalFlash = 0;
  private puckWobbleAmp = 0;
  private puckWobblePhase = 0;
  private puckHopY = 0;
  private puckHopVel = 0;

  private extraPuckGroup = new THREE.Group();
  private extraPuckMeshes: THREE.Group[] = [];

  // Dynamic level containers
  private levelGroup = new THREE.Group();
  private goals: GoalVisual3D[] = [];
  private wallVisuals: WallVisual3D[] = [];
  private bumperVisuals: BumperVisual3D[] = [];
  private moverVisuals: MoverVisual3D[] = [];
  private bossVisual: BossVisual3D | null = null;
  private boostVisuals: BoostPadVisual3D[] = [];
  private teleporterVisuals: TeleporterPortalVisual3D[] = [];
  private slickMats: THREE.MeshPhysicalMaterial[] = [];
  private slickShimmerMat!: THREE.ShaderMaterial;
  private powerupGroup = new THREE.Group();
  private powerupVisuals = new Map<number, PowerupVisual3D>();

  // Frozen Cup Championship 3D Trophy & Crowd Reaction Pulse
  private cupTrophyGroup = new THREE.Group();
  private cupTrophyVisible = false;
  private cupTrophyRise = 0;
  private crowdPulse = 0;

  // Active Goalie Power-Up 3D World Visuals (pre-built for zero runtime recompiles)
  private tempPadBarrierGroup = new THREE.Group();
  private tempPadBarrierMat!: THREE.MeshStandardMaterial;
  private goalieShieldAuras: THREE.Mesh[] = [];
  private goalieShieldMats: THREE.MeshBasicMaterial[] = [];
  private magneticFieldGroup = new THREE.Group();
  private magneticRingOuter!: THREE.Mesh;
  private magneticRingInner!: THREE.Mesh;
  private magneticRingMat!: THREE.MeshBasicMaterial;
  private moverScaleTargets: number[] = [];

  // Volumetric spotlight, LED fascia, board rail, crowd, ice mist & dust motes
  private volConeMat!: THREE.ShaderMaterial;
  private volConeMatAlt!: THREE.ShaderMaterial;
  private spotCones: Array<{ pivot: THREE.Group; baseX: number; baseZ: number; idx: number }> = [];
  private ledRibbonMat!: THREE.MeshStandardMaterial;
  private boardRailMat!: THREE.MeshPhysicalMaterial;
  private iceMat!: THREE.MeshPhysicalMaterial;
  private iceMistMat!: THREE.ShaderMaterial;
  private boardImpactFlash = 0;
  private maxAnisotropy = 16;
  private graphicsQuality: GraphicsQuality = 'ultra';
  private crowdUniforms = {
    uTime: { value: 0 },
    uCheer: { value: 0 },
  };
  private crowdFlashMat!: THREE.ShaderMaterial;
  private rimLight!: THREE.DirectionalLight;
  private dustPointsMat!: THREE.ShaderMaterial;

  // Pooled 3D impact shockwave rings (flat ice rings + vertical wall-aligned impact rings)
  private shockwaves: ShockwaveRing[] = [];
  private wallShockwaves: ShockwaveRing[] = [];

  // Pooled dynamic lights (constant light count -> zero shader recompiles!)
  public puckGlowLight!: THREE.PointLight;
  public goalLampLight!: THREE.PointLight;

  // 3D Aim trajectory preview
  private aimGroup = new THREE.Group();
  private aimPrimaryLine!: THREE.Line;
  private aimBounceLine!: THREE.Line;
  private aimBounceRing!: THREE.Mesh;
  private aimTeleportLine!: THREE.Line;
  private aimTeleportRing!: THREE.Mesh;
  private aimPullLine!: THREE.Line;
  private aimPowerRing!: THREE.Mesh;
  private aimPrimaryGeo!: THREE.BufferGeometry;
  private aimBounceGeo!: THREE.BufferGeometry;
  private aimTeleportGeo!: THREE.BufferGeometry;
  private aimPullGeo!: THREE.BufferGeometry;

  // 3D Puck Ribbon & Special Effect Trails
  private trailMesh!: THREE.Mesh;
  private trailGeo!: THREE.BufferGeometry;
  private trailMat!: THREE.MeshBasicMaterial;
  private trailPositions!: Float32Array;
  private trailColors!: Float32Array;
  private plasmaTrailRings: PlasmaTrailRing[] = [];
  private trailFxAccum = 0;

  // 3D Ice-Shredding Particle System (InstancedMesh pool)
  private particleMesh!: THREE.InstancedMesh;
  private particles: IceParticle[] = [];
  private dummyObj = new THREE.Object3D();

  // 3D Confetti Cannons & Stadium Fireworks (InstancedMesh pools, zero runtime recompiles)
  private confettiMesh!: THREE.InstancedMesh;
  private confetti: ConfettiParticle[] = [];
  private fireworkMesh!: THREE.InstancedMesh;
  private fireworkSparks: FireworkSpark[] = [];
  private fireworkRockets: FireworkRocket[] = [];
  private fireworkBurstCallback: ((isGrand: boolean) => void) | null = null;
  private tmpColor = new THREE.Color();

  // Community Level Editor 3D Rink Grid, Selection Ring & Patrol Path Overlay
  private editorOverlayGroup = new THREE.Group();
  private editorGridLines!: THREE.LineSegments;
  private editorSelectRing!: THREE.Mesh;
  private editorSelectRingMat!: THREE.MeshBasicMaterial;
  private editorPatrolLine!: THREE.Line;
  private editorPatrolGeo!: THREE.BufferGeometry;

  // Shared materials for level geometry
  private matSteelWall!: THREE.MeshStandardMaterial;
  private matDefenderWall!: THREE.MeshStandardMaterial;
  private matWallTrim!: THREE.MeshStandardMaterial;
  private matGoalFrame!: THREE.MeshPhysicalMaterial;
  private matGoalFrameBlue!: THREE.MeshStandardMaterial;
  private matRailTrack!: THREE.MeshBasicMaterial;
  private contactShadowMat!: THREE.ShaderMaterial;

  private animTime = 0;

  constructor(scene: THREE.Scene) {
    this.scene = scene;
  }

  public async init(renderer: THREE.WebGLRenderer): Promise<void> {
    this.maxAnisotropy = Math.min(16, renderer.capabilities.getMaxAnisotropy());
    this.textures = createIceTextures(this.maxAnisotropy);

    // Load 2:1 equirectangular arena panorama for PMREM reflections
    await this.setupEnvironment(renderer);

    // Load sculpted Blender .glb models in parallel
    await this.loadModels();

    // Shared materials
    this.initSharedMaterials();

    // Static stadium & rink architecture
    this.buildLighting();
    this.buildIceAndBoards();
    this.buildStadiumSurround();

    // Dynamic layers
    this.scene.add(this.levelGroup);
    this.scene.add(this.powerupGroup);
    this.scene.add(this.extraPuckGroup);
    this.initMainPuck();
    this.initAimVisuals();
    this.initTrailMesh();
    this.initParticles();
    this.initConfettiAndFireworks();
    this.initShockwaves();
    this.initPowerupFieldVisuals();
    this.initCupTrophy();
    this.initEditorOverlay();
  }

  private initCupTrophy(): void {
    const goldMat = new THREE.MeshStandardMaterial({
      color: 0xfacc15,
      emissive: new THREE.Color(0xb45309),
      emissiveIntensity: 0.45,
      metalness: 0.92,
      roughness: 0.14,
    });
    const iceCrystalMat = new THREE.MeshStandardMaterial({
      color: 0xe0f2fe,
      emissive: new THREE.Color(0x38bdf8),
      emissiveIntensity: 1.3,
      metalness: 0.35,
      roughness: 0.1,
    });
    const baseMat = new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      metalness: 0.65,
      roughness: 0.24,
    });

    // Stepped championship pedestal base
    const base1 = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 1.32, 0.34, 24), baseMat);
    base1.position.y = 0.17;
    base1.castShadow = true;
    const baseRing = new THREE.Mesh(new THREE.TorusGeometry(1.18, 0.055, 10, 32), iceCrystalMat);
    baseRing.rotation.x = Math.PI / 2;
    baseRing.position.y = 0.34;

    const base2 = new THREE.Mesh(new THREE.CylinderGeometry(0.84, 1.02, 0.36, 24), baseMat);
    base2.position.y = 0.52;
    base2.castShadow = true;

    // Gold collar & sculpted chalice stem
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.72, 0.22, 24), goldMat);
    collar.position.y = 0.8;
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.44, 0.92, 20), goldMat);
    stem.position.y = 1.35;
    stem.castShadow = true;

    // Cup bowl (lathe-like stacked profile)
    const bowlLower = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 0.32, 0.85, 28), goldMat);
    bowlLower.position.y = 2.15;
    bowlLower.castShadow = true;
    const bowlLip = new THREE.Mesh(new THREE.TorusGeometry(0.96, 0.09, 12, 32), goldMat);
    bowlLip.rotation.x = Math.PI / 2;
    bowlLip.position.y = 2.58;

    // Glowing ice crystal crown inside the chalice
    const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.52, 0), iceCrystalMat);
    crystal.position.y = 2.95;
    crystal.scale.set(0.85, 1.25, 0.85);

    // Side championship handles
    for (const sgn of [-1, 1]) {
      const handle = new THREE.Mesh(new THREE.TorusGeometry(0.46, 0.075, 10, 24, Math.PI * 1.15), goldMat);
      handle.position.set(sgn * 0.92, 2.08, 0);
      handle.rotation.z = sgn > 0 ? -Math.PI * 0.55 : Math.PI * 0.55;
      this.cupTrophyGroup.add(handle);
    }

    // Glowing golden aura ring on the ice around pedestal
    const auraGeo = new THREE.RingGeometry(1.45, 1.85, 36);
    auraGeo.rotateX(-Math.PI / 2);
    const aura = new THREE.Mesh(
      auraGeo,
      new THREE.MeshBasicMaterial({
        color: 0xfacc15,
        transparent: true,
        opacity: 0.72,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    aura.position.y = 0.04;

    this.cupTrophyGroup.add(base1, baseRing, base2, collar, stem, bowlLower, bowlLip, crystal, aura);
    this.cupTrophyGroup.position.set(0, -3.5, 0);
    this.cupTrophyGroup.visible = false;
    this.scene.add(this.cupTrophyGroup);
  }

  public setCupTrophyVisible(visible: boolean): void {
    this.cupTrophyVisible = visible;
    if (visible) {
      this.cupTrophyGroup.visible = true;
      this.cupTrophyRise = 0;
      this.cupTrophyGroup.position.set(0, -3.2, 0);
    } else {
      this.cupTrophyGroup.visible = false;
      this.cupTrophyRise = 0;
    }
  }

  public triggerCrowdPulse(strength = 0.65): void {
    this.crowdPulse = Math.max(this.crowdPulse, Math.min(1, strength));
  }

  public triggerTeleporterPulse(pairId: string): void {
    for (const tv of this.teleporterVisuals) {
      if (tv.pairId === pairId) {
        tv.pulseTimer = 0.45;
      }
    }
  }

  public setGraphicsQuality(quality: GraphicsQuality): void {
    this.graphicsQuality = quality;
    const isUltra = quality === 'ultra';
    this.scene.environmentIntensity = isUltra ? 0.88 : 0.72;
    if (this.iceMat) {
      this.iceMat.normalScale.set(isUltra ? 0.68 : 0.46, isUltra ? 0.68 : 0.46);
      this.iceMat.clearcoatNormalScale.set(isUltra ? 0.24 : 0.12, isUltra ? 0.24 : 0.12);
      this.iceMat.envMapIntensity = isUltra ? 1.65 : 1.25;
    }
    if (this.iceMistMat) {
      this.iceMistMat.uniforms.uStrength.value = isUltra ? 1.0 : 0.4;
    }
    if (this.dustPointsMat) {
      this.dustPointsMat.uniforms.uStrength.value = isUltra ? 1.0 : 0.55;
    }
  }

  private async setupEnvironment(renderer: THREE.WebGLRenderer): Promise<void> {
    const loader = new THREE.TextureLoader();
    try {
      const envTex = await loader.loadAsync('assets/textures/arena_env.png');
      envTex.mapping = THREE.EquirectangularReflectionMapping;
      envTex.colorSpace = THREE.SRGBColorSpace;
      const pmrem = new THREE.PMREMGenerator(renderer);
      const envRT = pmrem.fromEquirectangular(envTex);
      this.scene.environment = envRT.texture;
      this.scene.environmentIntensity = 0.88;
      this.scene.background = new THREE.Color('#040a18');
      pmrem.dispose();
      envTex.dispose();
    } catch {
      ytPlayables.logWarning();
      this.scene.background = new THREE.Color('#050c1c');
    }
    this.scene.fog = new THREE.FogExp2('#050d1e', 0.0112);
  }

  private async loadModels(): Promise<void> {
    const loader = new GLTFLoader();
    const loadOne = async (url: string): Promise<THREE.Group | null> => {
      try {
        const gltf = await loader.loadAsync(url);
        gltf.scene.traverse((obj) => {
          if (obj instanceof THREE.Mesh) {
            obj.castShadow = true;
            obj.receiveShadow = true;
          }
        });
        return gltf.scene;
      } catch (err) {
        ytPlayables.logWarning();
        console.warn(`Failed to load ${url}:`, err);
        return null;
      }
    };

    const [puck, bumper, goalie, boss] = await Promise.all([
      loadOne('assets/models/puck.glb'),
      loadOne('assets/models/bumper.glb'),
      loadOne('assets/models/goalie.glb'),
      loadOne('assets/models/boss_goalie.glb'),
    ]);

    this.puckTemplate = puck;
    this.bumperTemplate = bumper;
    this.goalieTemplate = goalie;
    this.bossTemplate = boss;
  }

  private initSharedMaterials(): void {
    this.matSteelWall = new THREE.MeshStandardMaterial({
      color: 0xb8cce4,
      metalness: 0.90,
      roughness: 0.16,
      envMapIntensity: 1.55,
    });
    this.matDefenderWall = new THREE.MeshStandardMaterial({
      color: 0x163263,
      metalness: 0.42,
      roughness: 0.28,
      envMapIntensity: 1.25,
    });
    this.matWallTrim = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: new THREE.Color(0x0ea5e9),
      emissiveIntensity: 1.55,
      roughness: 0.18,
      metalness: 0.45,
    });
    this.matGoalFrame = new THREE.MeshPhysicalMaterial({
      color: 0xe11d2f,
      metalness: 0.64,
      roughness: 0.18,
      clearcoat: 0.85,
      clearcoatRoughness: 0.10,
      envMapIntensity: 1.65,
    });
    this.matGoalFrameBlue = new THREE.MeshStandardMaterial({
      color: 0x1d4ed8,
      emissive: new THREE.Color(0x1e3a8a),
      emissiveIntensity: 0.22,
      metalness: 0.38,
      roughness: 0.26,
      envMapIntensity: 1.25,
    });
    this.matRailTrack = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
    });

    this.contactShadowMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      uniforms: { uOpacity: { value: 0.52 } },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uOpacity;
        varying vec2 vUv;
        void main() {
          float d = length(vUv - 0.5) * 2.0;
          float alpha = (1.0 - smoothstep(0.16, 1.0, d)) * uOpacity;
          gl_FragColor = vec4(0.02, 0.05, 0.12, alpha);
        }
      `,
    });
    this.slickShimmerMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
      },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uTime;
        varying vec2 vUv;
        void main() {
          float diag = vUv.x * 1.45 + vUv.y * 0.75;
          float wave = fract(diag - uTime * 0.34);
          float band = smoothstep(0.0, 0.14, wave) * smoothstep(0.32, 0.14, wave);
          float edge = max(
            smoothstep(0.08, 0.0, min(vUv.x, 1.0 - vUv.x)),
            smoothstep(0.08, 0.0, min(vUv.y, 1.0 - vUv.y))
          );
          float sparkle = sin(vUv.x * 38.0 + uTime * 2.4) * sin(vUv.y * 24.0 - uTime * 1.9);
          float glint = smoothstep(0.75, 1.0, sparkle) * 0.25;
          float alpha = band * 0.34 + edge * 0.26 + glint;
          gl_FragColor = vec4(0.68, 0.93, 1.0, alpha);
        }
      `,
    });
  }

  private buildLighting(): void {
    // 1. Sky/ice hemisphere fill (crisp arena overhead white-blue + cool ice bounce)
    const hemi = new THREE.HemisphereLight(0xdcefff, 0x13284b, 1.18);
    this.scene.add(hemi);

    // 2. Primary shadow-casting arena overhead key directional light (sharp 2048x2048 shadows)
    const key = new THREE.DirectionalLight(0xffffff, 2.45);
    key.position.set(7, 21, 11);
    key.castShadow = true;
    const shadowRes = isCoarsePointer() ? 1024 : 2048;
    key.shadow.mapSize.set(shadowRes, shadowRes);
    key.shadow.camera.left = -15.5;
    key.shadow.camera.right = 15.5;
    key.shadow.camera.top = 11.5;
    key.shadow.camera.bottom = -11.5;
    key.shadow.camera.near = 4;
    key.shadow.camera.far = 44;
    key.shadow.bias = -0.00032;
    key.shadow.normalBias = 0.02;
    key.shadow.radius = 2.2;
    this.scene.add(key);

    // 3. Cool cyan stadium rim light from far side (carves 3D puck, goalie & goal cage silhouettes)
    const rim = new THREE.DirectionalLight(0x38bdf8, 1.32);
    rim.position.set(-11, 9, -15);
    rim.castShadow = false;
    this.rimLight = rim;
    this.scene.add(rim);

    // 4. Pooled dynamic PointLights (always visible=true, modulated via intensity)
    this.puckGlowLight = new THREE.PointLight(0x38bdf8, 2.0, 6.4, 2.0);
    this.puckGlowLight.position.set(0, 0.65, 0);
    this.scene.add(this.puckGlowLight);

    this.goalLampLight = new THREE.PointLight(0xef4444, 0, 11.5, 2.0);
    this.goalLampLight.position.set(rinkToWorldX(855), 1.8, 0);
    this.scene.add(this.goalLampLight);
  }

  private createRoundedRectShape(w: number, h: number, r: number): THREE.Shape {
    const hw = w * 0.5;
    const hh = h * 0.5;
    const s = new THREE.Shape();
    s.moveTo(-hw + r, -hh);
    s.lineTo(hw - r, -hh);
    s.absarc(hw - r, -hh + r, r, -Math.PI / 2, 0, false);
    s.lineTo(hw, hh - r);
    s.absarc(hw - r, hh - r, r, 0, Math.PI / 2, false);
    s.lineTo(-hw + r, hh);
    s.absarc(-hw + r, hh - r, r, Math.PI / 2, Math.PI, false);
    s.lineTo(-hw, -hh + r);
    s.absarc(-hw + r, -hh + r, r, Math.PI, Math.PI * 1.5, false);
    return s;
  }

  private buildIceAndBoards(): void {
    const rinkW = RINK.width * WORLD_SCALE; // 24.0
    const rinkH = RINK.height * WORLD_SCALE; // 13.5
    const playW = (RINK.right - RINK.left) * WORLD_SCALE; // 21.8
    const playH = (RINK.bottom - RINK.top) * WORLD_SCALE; // 11.3
    const cornerR = RINK.cornerRadius * WORLD_SCALE; // 2.1

    // Ultra-detailed mirror-reflective, skate-scratched 3D ice surface with 2K Sobel normal + roughness + clearcoat
    const iceShape = this.createRoundedRectShape(playW + 0.3, playH + 0.3, cornerR + 0.15);
    const iceGeo = new THREE.ShapeGeometry(iceShape, 36);
    const posAttr = iceGeo.attributes.position;
    const uvAttr = iceGeo.attributes.uv;
    for (let i = 0; i < posAttr.count; i++) {
      const x = posAttr.getX(i);
      const y = posAttr.getY(i);
      uvAttr.setXY(i, x / rinkW + 0.5, y / rinkH + 0.5);
    }
    uvAttr.needsUpdate = true;
    iceGeo.rotateX(-Math.PI / 2);

    this.iceMat = new THREE.MeshPhysicalMaterial({
      map: this.textures.albedo,
      roughnessMap: this.textures.roughness,
      normalMap: this.textures.normal,
      normalScale: new THREE.Vector2(0.68, 0.68),
      clearcoatNormalMap: this.textures.normal,
      clearcoatNormalScale: new THREE.Vector2(0.24, 0.24),
      roughness: 0.16,
      metalness: 0.08,
      ior: 1.31,
      specularIntensity: 0.95,
      specularColor: new THREE.Color('#e0f2fe'),
      clearcoat: 1.0,
      clearcoatRoughness: 0.025,
      reflectivity: 1.0,
      envMapIntensity: 1.65,
    });
    const iceMesh = new THREE.Mesh(iceGeo, this.iceMat);
    iceMesh.position.y = 0;
    iceMesh.receiveShadow = true;
    this.scene.add(iceMesh);

    // Subtle low-lying chilled arena ice mist hugging the boards and corners (GPU shader, zero CPU cost)
    const mistGeo = new THREE.PlaneGeometry(playW + 0.2, playH + 0.2);
    mistGeo.rotateX(-Math.PI / 2);
    this.iceMistMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uStrength: { value: 1.0 },
      },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform float uStrength;
        varying vec2 vUv;
        float hash(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
        }
        float noise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          float a = hash(i);
          float b = hash(i + vec2(1.0, 0.0));
          float c = hash(i + vec2(0.0, 1.0));
          float d = hash(i + vec2(1.0, 1.0));
          return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
        }
        void main() {
          vec2 p = vUv * vec2(7.0, 4.0);
          float n1 = noise(p + vec2(uTime * 0.12, -uTime * 0.07));
          float n2 = noise(p * 2.1 - vec2(uTime * 0.16, uTime * 0.09));
          float wisp = smoothstep(0.50, 0.90, n1 * 0.62 + n2 * 0.38);
          // Concentrate mist gently near the perimeter boards & corners, keeping center ice crystal-clear
          vec2 centered = (vUv - 0.5) * 2.0;
          float edgeMask = smoothstep(0.55, 1.08, length(centered));
          float alpha = wisp * (0.015 + edgeMask * 0.048) * uStrength;
          gl_FragColor = vec4(0.55, 0.86, 1.0, alpha);
        }
      `,
    });
    const mistMesh = new THREE.Mesh(mistGeo, this.iceMistMat);
    mistMesh.position.y = 0.035;
    mistMesh.renderOrder = 1;
    this.scene.add(mistMesh);

    // 3D Beveled Dasher Boards (outer ring minus inner playable rink) with scuffed fiberglass PBR maps
    const boardThick = 0.58;
    const boardHeight = 1.02;
    const outerShape = this.createRoundedRectShape(
      playW + boardThick * 2,
      playH + boardThick * 2,
      cornerR + boardThick,
    );
    const innerHole = this.createRoundedRectShape(playW, playH, cornerR);
    outerShape.holes.push(innerHole);

    const boardGeo = new THREE.ExtrudeGeometry(outerShape, {
      depth: boardHeight,
      bevelEnabled: true,
      bevelThickness: 0.045,
      bevelSize: 0.035,
      bevelSegments: 3,
      curveSegments: 32,
    });
    boardGeo.rotateX(-Math.PI / 2);
    const boardMat = new THREE.MeshPhysicalMaterial({
      color: 0xf4f9ff,
      map: this.textures.boardAlbedo,
      roughnessMap: this.textures.boardRoughness,
      roughness: 0.30,
      metalness: 0.06,
      clearcoat: 0.62,
      clearcoatRoughness: 0.12,
      envMapIntensity: 1.35,
    });
    const boardMesh = new THREE.Mesh(boardGeo, boardMat);
    boardMesh.castShadow = true;
    boardMesh.receiveShadow = true;
    this.scene.add(boardMesh);

    // Prominent Yellow Hockey Kickplate along bottom inner edge of boards (slightly inset to avoid z-fighting)
    const kickOuter = this.createRoundedRectShape(playW + 0.04, playH + 0.04, cornerR + 0.02);
    kickOuter.holes.push(
      this.createRoundedRectShape(playW - 0.06, playH - 0.06, Math.max(0.1, cornerR - 0.03)),
    );
    const kickGeo = new THREE.ExtrudeGeometry(kickOuter, {
      depth: 0.24,
      bevelEnabled: true,
      bevelThickness: 0.015,
      bevelSize: 0.012,
      bevelSegments: 2,
      curveSegments: 32,
    });
    kickGeo.rotateX(-Math.PI / 2);
    const kickMat = new THREE.MeshStandardMaterial({
      color: 0xfacc15,
      roughness: 0.24,
      metalness: 0.14,
      envMapIntensity: 1.25,
    });
    const kickMesh = new THREE.Mesh(kickGeo, kickMat);
    kickMesh.position.y = 0.01;
    kickMesh.receiveShadow = true;
    this.scene.add(kickMesh);

    // Pro Hockey Top Cap Rail (glossy royal-blue/cyan beveled cap + inner neon trim)
    const railOuter = this.createRoundedRectShape(
      playW + boardThick * 2 + 0.06,
      playH + boardThick * 2 + 0.06,
      cornerR + boardThick + 0.03,
    );
    railOuter.holes.push(this.createRoundedRectShape(playW - 0.03, playH - 0.03, cornerR - 0.015));
    const railGeo = new THREE.ExtrudeGeometry(railOuter, {
      depth: 0.10,
      bevelEnabled: true,
      bevelThickness: 0.02,
      bevelSize: 0.02,
      bevelSegments: 2,
      curveSegments: 28,
    });
    railGeo.rotateX(-Math.PI / 2);
    this.boardRailMat = new THREE.MeshPhysicalMaterial({
      color: 0x0369a1,
      emissive: new THREE.Color(0x0ea5e9),
      emissiveIntensity: 0.65,
      roughness: 0.18,
      metalness: 0.45,
      clearcoat: 0.9,
      clearcoatRoughness: 0.08,
    });
    const railMesh = new THREE.Mesh(railGeo, this.boardRailMat);
    railMesh.position.y = boardHeight + 0.03;
    this.scene.add(railMesh);

    // Crystal-clear 3D Plexiglass Barrier along far wall, left/right ends, and corners
    // (kept open along the near camera straightaway so the 3/4 broadcast sightline is unobstructed)
    const glassHeight = 1.55;
    const glassPts = this.createRoundedRectShape(
      playW + boardThick * 0.52,
      playH + boardThick * 0.52,
      cornerR + boardThick * 0.26,
    ).getSpacedPoints(72);

    const glassMat = new THREE.MeshPhysicalMaterial({
      color: 0xe0f2fe,
      transparent: true,
      opacity: 0.17,
      roughness: 0.04,
      metalness: 0.12,
      reflectivity: 1.0,
      clearcoat: 1.0,
      clearcoatRoughness: 0.03,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const glassEdgeMat = new THREE.MeshBasicMaterial({
      color: 0xbae6fd,
      transparent: true,
      opacity: 0.38,
    });

    const stanchionGeo = new THREE.CylinderGeometry(0.042, 0.042, glassHeight + 0.08, 12);
    const stanchionMat = new THREE.MeshStandardMaterial({
      color: 0xdbeafe,
      metalness: 0.94,
      roughness: 0.14,
    });

    const stanchionPositions: Array<{ x: number; z: number }> = [];
    const nearCutZ = playH * 0.42; // Keep near straightaway open for crystal-clear camera view

    for (let i = 0; i < glassPts.length - 1; i++) {
      const a = glassPts[i];
      const b = glassPts[i + 1];
      const az = -a.y;
      const bz = -b.y;
      if (az > nearCutZ && bz > nearCutZ) continue;

      const dx = b.x - a.x;
      const dz = bz - az;
      const segLen = Math.hypot(dx, dz);
      if (segLen < 0.01) continue;

      const panel = new THREE.Mesh(new THREE.PlaneGeometry(segLen + 0.02, glassHeight), glassMat);
      panel.position.set((a.x + b.x) * 0.5, boardHeight + 0.13 + glassHeight * 0.5, (az + bz) * 0.5);
      panel.rotation.y = -Math.atan2(dz, dx);
      this.scene.add(panel);

      // Subtle glass top bevel specular strip
      const topRim = new THREE.Mesh(new THREE.BoxGeometry(segLen + 0.01, 0.028, 0.028), glassEdgeMat);
      topRim.position.set((a.x + b.x) * 0.5, boardHeight + 0.13 + glassHeight, (az + bz) * 0.5);
      topRim.rotation.y = -Math.atan2(dz, dx);
      this.scene.add(topRim);

      if (i % 3 === 0) {
        stanchionPositions.push({ x: a.x, z: az });
      }
    }

    if (stanchionPositions.length > 0) {
      const stanchionInst = new THREE.InstancedMesh(
        stanchionGeo,
        stanchionMat,
        stanchionPositions.length,
      );
      for (let i = 0; i < stanchionPositions.length; i++) {
        const sp = stanchionPositions[i];
        this.dummyObj.position.set(sp.x, boardHeight + 0.12 + glassHeight * 0.5, sp.z);
        this.dummyObj.rotation.set(0, 0, 0);
        this.dummyObj.scale.set(1, 1, 1);
        this.dummyObj.updateMatrix();
        stanchionInst.setMatrixAt(i, this.dummyObj.matrix);
      }
      stanchionInst.instanceMatrix.needsUpdate = true;
      this.scene.add(stanchionInst);
    }
  }

  private buildStadiumSurround(): void {
    // Dark arena concrete floor deck beneath and around the rink
    const deckGeo = new THREE.PlaneGeometry(90, 72);
    deckGeo.rotateX(-Math.PI / 2);
    const deckMat = new THREE.MeshStandardMaterial({
      color: 0x061022,
      roughness: 0.62,
      metalness: 0.28,
    });
    const deck = new THREE.Mesh(deckGeo, deckMat);
    deck.position.y = -0.06;
    deck.receiveShadow = true;
    this.scene.add(deck);

    // Tiered 3D Stadium Seating Bowl (back + left & right end zones)
    const tierMat = new THREE.MeshStandardMaterial({
      color: 0x0b1932,
      roughness: 0.58,
      metalness: 0.22,
    });
    const railStepMat = new THREE.MeshStandardMaterial({
      color: 0x1e3a5f,
      roughness: 0.45,
      metalness: 0.4,
    });

    const seatTransforms: Array<{ x: number; y: number; z: number; ry: number; color: number }> = [];
    const seatPalette = [0x0f2547, 0x16325c, 0x1e3a6e, 0x0c1f3d, 0x1b3b6f];
    let seatSeed = 4242;
    const seatRand = () => {
      seatSeed = (seatSeed * 16807) % 2147483647;
      return (seatSeed - 1) / 2147483646;
    };

    for (let t = 0; t < 5; t++) {
      const y = 0.75 + t * 1.18;
      const distZ = 8.3 + t * 1.75;
      const backW = 30 + t * 3.4;
      const backStand = new THREE.Mesh(new THREE.BoxGeometry(backW, 1.05, 1.65), tierMat);
      backStand.position.set(0, y, -distZ);
      this.scene.add(backStand);

      // Subtle aisle step nosing
      const nosing = new THREE.Mesh(new THREE.BoxGeometry(backW, 0.08, 0.08), railStepMat);
      nosing.position.set(0, y + 0.53, -distZ + 0.84);
      this.scene.add(nosing);

      // Populate sleek instanced stadium seatbacks along the back tier
      const cols = Math.floor(backW / 0.72);
      for (let c = 0; c < cols; c++) {
        if (c % 12 === 6) continue; // Walk aisle gap
        const sx = -backW * 0.5 + 0.5 + c * 0.72;
        const col = seatPalette[Math.floor(seatRand() * seatPalette.length)];
        seatTransforms.push({ x: sx, y: y + 0.68, z: -distZ + 0.05, ry: 0, color: col });
      }

      // Side arena bleachers (left & right ends)
      const sideX = 14.0 + t * 1.8;
      const sideLen = 18.5 + t * 2.8;
      for (const sgn of [-1, 1]) {
        const sideStand = new THREE.Mesh(new THREE.BoxGeometry(1.65, 1.05, sideLen), tierMat);
        sideStand.position.set(sgn * sideX, y, -0.8);
        this.scene.add(sideStand);

        const sCols = Math.floor(sideLen / 0.82);
        for (let c = 0; c < sCols; c++) {
          if (c % 9 === 4) continue;
          const sz = -0.8 - sideLen * 0.5 + 0.55 + c * 0.82;
          const col = seatPalette[Math.floor(seatRand() * seatPalette.length)];
          seatTransforms.push({
            x: sgn * (sideX - 0.05),
            y: y + 0.68,
            z: sz,
            ry: sgn > 0 ? -Math.PI * 0.5 : Math.PI * 0.5,
            color: col,
          });
        }
      }
    }

    // Single InstancedMesh for all 3D stadium seatbacks (ultra-fast 1 draw call)
    if (seatTransforms.length > 0) {
      const seatGeo = new THREE.BoxGeometry(0.48, 0.42, 0.16);
      const seatMat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.65,
        metalness: 0.15,
      });
      const seatInst = new THREE.InstancedMesh(seatGeo, seatMat, seatTransforms.length);
      const tmpCol = new THREE.Color();
      for (let i = 0; i < seatTransforms.length; i++) {
        const st = seatTransforms[i];
        this.dummyObj.position.set(st.x, st.y, st.z);
        this.dummyObj.rotation.set(0, st.ry, 0);
        this.dummyObj.scale.set(1, 0.92 + (i % 3) * 0.08, 1);
        this.dummyObj.updateMatrix();
        seatInst.setMatrixAt(i, this.dummyObj.matrix);
        tmpCol.setHex(st.color);
        seatInst.setColorAt(i, tmpCol);
      }
      seatInst.instanceMatrix.needsUpdate = true;
      if (seatInst.instanceColor) seatInst.instanceColor.needsUpdate = true;
      this.scene.add(seatInst);

      // GPU-Animated Stadium Crowd Silhouettes (1 draw call; idle sway + energetic goal/hat-trick wave)
      const crowdTransforms: Array<{ x: number; y: number; z: number; ry: number; color: number }> = [];
      const jerseyPalette = [0x172554, 0x0c4a6e, 0x881337, 0x1e293b, 0x334155, 0x115e59, 0x78350f, 0x475569];
      for (let i = 0; i < seatTransforms.length; i++) {
        if (seatRand() > 0.62) continue;
        const st = seatTransforms[i];
        const jCol = jerseyPalette[Math.floor(seatRand() * jerseyPalette.length)];
        crowdTransforms.push({
          x: st.x,
          y: st.y + 0.16,
          z: st.z + (st.ry === 0 ? 0.12 : 0),
          ry: st.ry,
          color: jCol,
        });
      }

      if (crowdTransforms.length > 0) {
        const crowdGeo = new THREE.CapsuleGeometry(0.17, 0.34, 4, 8);
        const crowdMat = new THREE.MeshStandardMaterial({
          color: 0xffffff,
          roughness: 0.78,
          metalness: 0.08,
        });
        crowdMat.customProgramCacheKey = () => 'arena-crowd-v1';
        crowdMat.onBeforeCompile = (shader) => {
          shader.uniforms.uTime = this.crowdUniforms.uTime;
          shader.uniforms.uCheer = this.crowdUniforms.uCheer;
          shader.vertexShader = shader.vertexShader
            .replace(
              '#include <common>',
              `#include <common>
               uniform float uTime;
               uniform float uCheer;`,
            )
            .replace(
              '#include <begin_vertex>',
              `#include <begin_vertex>
               float seed = instanceMatrix[3][0] * 0.73 + instanceMatrix[3][2] * 0.51;
               float sway = sin(uTime * 1.65 + seed) * 0.025;
               float jump = abs(sin(uTime * 7.8 + seed * 1.4)) * 0.28 * uCheer;
               transformed.x += sway * (position.y + 0.3);
               transformed.y += jump;`,
            );
        };
        const crowdInst = new THREE.InstancedMesh(crowdGeo, crowdMat, crowdTransforms.length);
        for (let i = 0; i < crowdTransforms.length; i++) {
          const ct = crowdTransforms[i];
          this.dummyObj.position.set(ct.x, ct.y, ct.z);
          this.dummyObj.rotation.set(0, ct.ry, 0);
          const hScale = 0.88 + (i % 5) * 0.06;
          this.dummyObj.scale.set(0.95 + (i % 3) * 0.06, hScale, 0.9);
          this.dummyObj.updateMatrix();
          crowdInst.setMatrixAt(i, this.dummyObj.matrix);
          tmpCol.setHex(ct.color);
          crowdInst.setColorAt(i, tmpCol);
        }
        crowdInst.instanceMatrix.needsUpdate = true;
        if (crowdInst.instanceColor) crowdInst.instanceColor.needsUpdate = true;
        this.scene.add(crowdInst);
      }

      // Subtle Stadium Camera-Flash Sparkles in the seating bowl
      const flashCount = 28;
      const flashPos = new Float32Array(flashCount * 3);
      const flashSeed = new Float32Array(flashCount);
      for (let i = 0; i < flashCount; i++) {
        const st = seatTransforms[Math.floor(seatRand() * seatTransforms.length)];
        flashPos[i * 3] = st.x;
        flashPos[i * 3 + 1] = st.y + 0.45;
        flashPos[i * 3 + 2] = st.z + 0.15;
        flashSeed[i] = seatRand() * 40.0;
      }
      const flashGeo = new THREE.BufferGeometry();
      flashGeo.setAttribute('position', new THREE.BufferAttribute(flashPos, 3));
      flashGeo.setAttribute('aSeed', new THREE.BufferAttribute(flashSeed, 1));
      this.crowdFlashMat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: {
          uTime: this.crowdUniforms.uTime,
          uCheer: this.crowdUniforms.uCheer,
        },
        vertexShader: `
          attribute float aSeed;
          uniform float uTime;
          uniform float uCheer;
          varying float vFlash;
          void main() {
            float rate = mix(0.65, 3.2, uCheer);
            float phase = fract(uTime * rate * 0.18 + aSeed);
            vFlash = smoothstep(0.965 - uCheer * 0.04, 0.992, phase) * smoothstep(1.0, 0.992, phase);
            vec4 mv = modelViewMatrix * vec4(position, 1.0);
            gl_PointSize = clamp((38.0 + uCheer * 22.0) / max(1.0, -mv.z), 2.0, 9.0) * (0.4 + vFlash * 1.4);
            gl_Position = projectionMatrix * mv;
          }
        `,
        fragmentShader: `
          varying float vFlash;
          void main() {
            float d = length(gl_PointCoord - 0.5) * 2.0;
            float star = (1.0 - smoothstep(0.0, 1.0, d));
            gl_FragColor = vec4(1.0, 0.98, 0.92, star * star * vFlash * 0.92);
          }
        `,
      });
      const flashPoints = new THREE.Points(flashGeo, this.crowdFlashMat);
      flashPoints.frustumCulled = false;
      this.scene.add(flashPoints);
    }

    // Glowing Animated Stadium LED Fascia Ribbon Boards (cleanly mitered at x = ±14.9, z = -9.2)
    this.ledRibbonMat = new THREE.MeshStandardMaterial({
      map: this.textures.ledRibbon,
      emissiveMap: this.textures.ledRibbon,
      emissive: new THREE.Color(0x38bdf8),
      emissiveIntensity: 1.15,
      roughness: 0.25,
      metalness: 0.1,
    });
    const backRibbon = new THREE.Mesh(new THREE.PlaneGeometry(29.8, 0.68), this.ledRibbonMat);
    backRibbon.position.set(0, 3.65, -9.2);
    this.scene.add(backRibbon);

    for (const sgn of [-1, 1]) {
      const sideRibbon = new THREE.Mesh(new THREE.PlaneGeometry(17.6, 0.68), this.ledRibbonMat);
      sideRibbon.position.set(sgn * 14.9, 3.65, -0.4);
      sideRibbon.rotation.y = sgn > 0 ? -Math.PI * 0.5 : Math.PI * 0.5;
      this.scene.add(sideRibbon);
    }

    // Overhead Steel Lighting Truss & Volumetric-Style Arena Spotlights
    const trussMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      metalness: 0.85,
      roughness: 0.35,
    });
    const trussBeam = new THREE.Mesh(new THREE.BoxGeometry(30, 0.35, 0.45), trussMat);
    trussBeam.position.set(0, 12.6, -5.2);
    this.scene.add(trussBeam);

    // Custom Fresnel-faded Volumetric Light Cone Shader with subtle atmospheric beam shimmer
    const volConeGeo = new THREE.ConeGeometry(4.4, 13.0, 28, 1, true);
    this.volConeMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: {
        uColor: { value: new THREE.Color('#7dd3fc') },
        uOpacity: { value: 0.12 },
        uTime: { value: 0 },
      },
      vertexShader: `
        varying vec2 vUv;
        varying vec3 vNormalDir;
        varying vec3 vViewDir;
        void main() {
          vUv = uv;
          vec4 worldPos = modelMatrix * vec4(position, 1.0);
          vNormalDir = normalize(mat3(modelMatrix) * normal);
          vViewDir = normalize(cameraPosition - worldPos.xyz);
          gl_Position = projectionMatrix * viewMatrix * worldPos;
        }
      `,
      fragmentShader: `
        uniform vec3 uColor;
        uniform float uOpacity;
        uniform float uTime;
        varying vec2 vUv;
        varying vec3 vNormalDir;
        varying vec3 vViewDir;
        void main() {
          float edgeFade = pow(abs(dot(normalize(vNormalDir), normalize(vViewDir))), 2.1);
          float vertFade = smoothstep(0.0, 0.45, vUv.y) * smoothstep(1.0, 0.72, vUv.y);
          float breathe = 0.88 + 0.12 * sin(uTime * 0.9 + vUv.x * 6.2831);
          float alpha = edgeFade * vertFade * uOpacity * breathe;
          gl_FragColor = vec4(uColor, alpha);
        }
      `,
    });
    this.volConeMatAlt = this.volConeMat.clone();

    const fixtureMat = new THREE.MeshBasicMaterial({ color: 0xe0f2fe });
    const spotPositions: Array<[number, number, number]> = [
      [-7.8, 6.2, -3.2],
      [-2.6, 6.4, -2.0],
      [2.6, 6.4, -2.0],
      [7.8, 6.2, -3.2],
    ];
    this.spotCones = [];
    spotPositions.forEach(([sx, sy, sz], idx) => {
      const pivot = new THREE.Group();
      pivot.position.set(sx, 12.6, sz);
      const cone = new THREE.Mesh(volConeGeo, idx % 2 === 0 ? this.volConeMat : this.volConeMatAlt);
      cone.position.set(0, sy - 12.6, 0);
      pivot.add(cone);
      this.scene.add(pivot);
      this.spotCones.push({ pivot, baseX: sx, baseZ: sz, idx });

      const lampHousing = new THREE.Mesh(new THREE.BoxGeometry(1.65, 0.24, 0.62), trussMat);
      lampHousing.position.set(sx, 12.6, sz);
      this.scene.add(lampHousing);

      const lampFace = new THREE.Mesh(new THREE.PlaneGeometry(1.45, 0.46), fixtureMat);
      lampFace.rotation.x = Math.PI * 0.5;
      lampFace.position.set(sx, 12.46, sz);
      this.scene.add(lampFace);
    });

    // Subtle GPU-animated floating arena frost motes caught in the stadium spotlights
    const moteCount = 140;
    const motePos = new Float32Array(moteCount * 3);
    const moteSeed = new Float32Array(moteCount);
    let mSeed = 9001;
    const mRand = () => {
      mSeed = (mSeed * 16807) % 2147483647;
      return (mSeed - 1) / 2147483646;
    };
    for (let i = 0; i < moteCount; i++) {
      motePos[i * 3] = (mRand() - 0.5) * 24;
      motePos[i * 3 + 1] = 1.0 + mRand() * 8.8;
      motePos[i * 3 + 2] = (mRand() - 0.5) * 14 - 1.0;
      moteSeed[i] = mRand() * Math.PI * 2;
    }
    const moteGeo = new THREE.BufferGeometry();
    moteGeo.setAttribute('position', new THREE.BufferAttribute(motePos, 3));
    moteGeo.setAttribute('aSeed', new THREE.BufferAttribute(moteSeed, 1));
    this.dustPointsMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uStrength: { value: 1.0 },
      },
      vertexShader: `
        attribute float aSeed;
        uniform float uTime;
        uniform float uStrength;
        varying float vAlpha;
        void main() {
          vec3 p = position;
          p.x += sin(uTime * 0.35 + aSeed) * 0.45;
          p.y += cos(uTime * 0.28 + aSeed * 1.3) * 0.32;
          vAlpha = (0.24 + 0.24 * sin(uTime * 1.4 + aSeed * 2.0)) * uStrength;
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_PointSize = clamp(26.0 / max(1.0, -mv.z), 1.5, 4.8);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: `
        varying float vAlpha;
        void main() {
          float d = length(gl_PointCoord - 0.5) * 2.0;
          float a = (1.0 - smoothstep(0.2, 1.0, d)) * vAlpha;
          gl_FragColor = vec4(0.78, 0.95, 1.0, a);
        }
      `,
    });
    const dustPoints = new THREE.Points(moteGeo, this.dustPointsMat);
    dustPoints.frustumCulled = false;
    this.scene.add(dustPoints);
  }

  public getPuckTemplate(): THREE.Group | null {
    return this.puckTemplate;
  }

  private getPuckSkinTexture(
    skinId: PuckSkinId,
    customPuck?: CustomPuckColors,
  ): THREE.CanvasTexture {
    const key =
      skinId === 'custom_neon'
        ? `${skinId}_${customPuck?.primaryHex ?? DEFAULT_CUSTOM_PUCK.primaryHex}_${customPuck?.glowHex ?? DEFAULT_CUSTOM_PUCK.glowHex}`
        : skinId;
    let tex = this.puckSkinTextures.get(key);
    if (!tex) {
      const canvas = createPuckSkinCanvas(skinId, 256, customPuck);
      tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = this.maxAnisotropy;
      tex.needsUpdate = true;
      if (this.puckSkinTextures.size > 24) {
        for (const [k, v] of this.puckSkinTextures.entries()) {
          if (k.startsWith('custom_neon_')) {
            v.dispose();
            this.puckSkinTextures.delete(k);
          }
        }
      }
      this.puckSkinTextures.set(key, tex);
    }
    return tex;
  }

  private buildPuckInstance(
    skinId: PuckSkinId,
    customPuck?: CustomPuckColors,
  ): {
    group: THREE.Group;
    bodyMat: THREE.MeshStandardMaterial;
    rimMat: THREE.MeshStandardMaterial;
    capMat: THREE.MeshStandardMaterial;
  } {
    const group = new THREE.Group();
    const skin = resolvePuckSkinVisual(skinId, customPuck);
    const tex = this.getPuckSkinTexture(skinId, customPuck);

    const bodyMat = new THREE.MeshStandardMaterial({
      color: skin.bodyColor,
      metalness: skin.metalness,
      roughness: skin.roughness,
    });
    const rimMat = new THREE.MeshStandardMaterial({
      color: skin.rimColor,
      emissive: new THREE.Color(skin.rimColor),
      emissiveIntensity: skin.emissiveIntensity,
      metalness: 0.65,
      roughness: 0.18,
    });
    const capMat = new THREE.MeshStandardMaterial({
      map: tex,
      metalness: skin.metalness * 0.6,
      roughness: skin.roughness * 0.85,
      emissive: new THREE.Color(skin.accentColor),
      emissiveIntensity: 0.12,
    });

    if (this.puckTemplate) {
      const clone = this.puckTemplate.clone(true);
      clone.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          if (obj.name.includes('RimRing')) obj.material = rimMat;
          else if (obj.name.includes('TopCap')) obj.material = capMat;
          else obj.material = bodyMat;
          obj.castShadow = true;
          obj.receiveShadow = true;
        }
      });
      group.add(clone);
    } else {
      const cyl = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.4, 0.22, 32), bodyMat);
      cyl.position.y = 0.11;
      cyl.castShadow = true;
      group.add(cyl);
      const cap = new THREE.Mesh(new THREE.CircleGeometry(0.37, 32), capMat);
      cap.rotation.x = -Math.PI / 2;
      cap.position.y = 0.222;
      group.add(cap);
    }

    return { group, bodyMat, rimMat, capMat };
  }

  private initMainPuck(): void {
    const built = this.buildPuckInstance('classic_black');
    this.puckModel = built.group;
    this.puckBodyMat = built.bodyMat;
    this.puckRimMat = built.rimMat;
    this.puckCapMat = built.capMat;

    // Top-surface holographic physics decal disc (crisp independent spin & bank-flash feedback)
    const puckBox = new THREE.Box3().setFromObject(this.puckModel);
    const decalY = (Number.isFinite(puckBox.max.y) ? puckBox.max.y : 0.22) + 0.012;
    const decalRadius = Math.max(0.32, ((puckBox.max.x - puckBox.min.x) * 0.5 || 0.4) * 0.82);

    this.puckDecalMat = new THREE.MeshBasicMaterial({
      transparent: true,
      opacity: 0.96,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
    });
    const decalGeo = new THREE.CircleGeometry(decalRadius, 32);
    decalGeo.rotateX(-Math.PI / 2);
    this.puckDecalMesh = new THREE.Mesh(decalGeo, this.puckDecalMat);
    this.puckDecalMesh.position.y = decalY;
    this.puckDecalMesh.renderOrder = 3;
    this.puckDecalMesh.visible = false;
    this.puckModel.add(this.puckDecalMesh);

    this.puckGroup.add(this.puckModel);

    // Grounded contact shadow blob decal
    const shGeo = new THREE.PlaneGeometry(1.12, 1.12);
    shGeo.rotateX(-Math.PI / 2);
    this.puckContactShadow = new THREE.Mesh(shGeo, this.contactShadowMat);
    this.puckContactShadow.position.y = 0.012;
    this.puckGroup.add(this.puckContactShadow);

    this.scene.add(this.puckGroup);
  }

  public applyPuckSkin(
    skinId: PuckSkinId,
    customPuck?: CustomPuckColors,
    decalId?: PuckDecalId,
  ): void {
    const skin = resolvePuckSkinVisual(skinId, customPuck);
    const tex = this.getPuckSkinTexture(skinId, customPuck);
    if (this.puckBodyMat) {
      this.puckBodyMat.color.setHex(skin.bodyColor);
      this.puckBodyMat.metalness = skin.metalness;
      this.puckBodyMat.roughness = skin.roughness;
    }
    if (this.puckRimMat) {
      this.puckRimMat.color.setHex(skin.rimColor);
      this.puckRimMat.emissive.setHex(skin.rimColor);
      this.puckRimMat.emissiveIntensity = skin.emissiveIntensity;
    }
    if (this.puckCapMat) {
      this.puckCapMat.map = tex;
      this.puckCapMat.metalness = skin.metalness * 0.6;
      this.puckCapMat.roughness = skin.roughness * 0.85;
      this.puckCapMat.emissive.setHex(skin.accentColor);
      this.puckCapMat.emissiveIntensity =
        skinId === 'custom_neon' ? Math.min(0.42, skin.emissiveIntensity * 0.2) : 0.12;
      this.puckCapMat.needsUpdate = true;
    }
    this.puckGlowLight.color.setHex(skin.accentColor);

    if (decalId !== undefined) {
      this.equippedDecalId = decalId;
    }
    if (this.puckDecalMesh && this.puckDecalMat) {
      if (this.equippedDecalId === 'none') {
        this.puckDecalMesh.visible = false;
      } else {
        const decalHex =
          skinId === 'custom_neon'
            ? customPuck?.glowHex || DEFAULT_CUSTOM_PUCK.glowHex
            : skin.accentHex;
        const decalCanvas = createPuckDecalCanvas(this.equippedDecalId, decalHex, 256);
        if (this.puckDecalTexture) this.puckDecalTexture.dispose();
        this.puckDecalTexture = new THREE.CanvasTexture(decalCanvas);
        this.puckDecalTexture.colorSpace = THREE.SRGBColorSpace;
        this.puckDecalTexture.needsUpdate = true;
        this.puckDecalMat.map = this.puckDecalTexture;
        this.puckDecalMat.needsUpdate = true;
        this.puckDecalMesh.visible = true;
      }
    }
  }

  private initAimVisuals(): void {
    this.aimPrimaryGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(),
      new THREE.Vector3(),
    ]);
    const primaryMat = new THREE.LineBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.95,
    });
    this.aimPrimaryLine = new THREE.Line(this.aimPrimaryGeo, primaryMat);
    this.aimGroup.add(this.aimPrimaryLine);

    this.aimBounceGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(),
      new THREE.Vector3(),
    ]);
    const bounceMat = new THREE.LineBasicMaterial({
      color: 0xfde047,
      transparent: true,
      opacity: 0.95,
    });
    this.aimBounceLine = new THREE.Line(this.aimBounceGeo, bounceMat);
    this.aimGroup.add(this.aimBounceLine);

    const ringGeo = new THREE.RingGeometry(0.18, 0.34, 24);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xfde047,
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.aimBounceRing = new THREE.Mesh(ringGeo, ringMat);
    this.aimBounceRing.position.y = 0.06;
    this.aimGroup.add(this.aimBounceRing);

    // Pull-back slingshot indicator
    this.aimPullGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(),
      new THREE.Vector3(),
    ]);
    const pullMat = new THREE.LineBasicMaterial({
      color: 0x7dd3fc,
      transparent: true,
      opacity: 0.72,
    });
    this.aimPullLine = new THREE.Line(this.aimPullGeo, pullMat);
    this.aimGroup.add(this.aimPullLine);

    const pRingGeo = new THREE.RingGeometry(0.48, 0.58, 32);
    pRingGeo.rotateX(-Math.PI / 2);
    const pRingMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.75,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.aimPowerRing = new THREE.Mesh(pRingGeo, pRingMat);
    this.aimPowerRing.position.y = 0.04;
    this.aimGroup.add(this.aimPowerRing);

    // Post-teleport aim trajectory line + glowing exit ring
    this.aimTeleportGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(),
      new THREE.Vector3(),
    ]);
    this.aimTeleportLine = new THREE.Line(
      this.aimTeleportGeo,
      new THREE.LineBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.92 }),
    );
    this.aimTeleportLine.visible = false;
    this.aimGroup.add(this.aimTeleportLine);

    const tRingGeo = new THREE.RingGeometry(0.28, 0.44, 24);
    tRingGeo.rotateX(-Math.PI / 2);
    this.aimTeleportRing = new THREE.Mesh(
      tRingGeo,
      new THREE.MeshBasicMaterial({
        color: 0x22d3ee,
        transparent: true,
        opacity: 0.9,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    this.aimTeleportRing.position.y = 0.06;
    this.aimTeleportRing.visible = false;
    this.aimGroup.add(this.aimTeleportRing);

    this.aimGroup.visible = false;
    this.scene.add(this.aimGroup);
  }

  public updateAimPreview(
    preview: AimPreview | null,
    puckX: number,
    puckY: number,
    pullDirX: number,
    pullDirY: number,
    power01: number,
    isAi = false,
  ): void {
    if (!preview || preview.segments.length < 2 || power01 <= 0.02) {
      this.aimGroup.visible = false;
      return;
    }
    this.aimGroup.visible = true;

    const p0 = preview.segments[0];
    const p1 = preview.segments[1];
    const y = 0.08;

    this.aimPrimaryGeo.setFromPoints([
      new THREE.Vector3(rinkToWorldX(p0.x), y, rinkToWorldZ(p0.y)),
      new THREE.Vector3(rinkToWorldX(p1.x), y, rinkToWorldZ(p1.y)),
    ]);
    (this.aimPrimaryLine.material as THREE.LineBasicMaterial).color.setHex(
      isAi ? 0xfb7185 : 0x38bdf8,
    );

    if (preview.segments.length >= 3 && preview.bouncePoint) {
      const p2 = preview.segments[2];
      this.aimBounceLine.visible = true;
      this.aimBounceRing.visible = true;
      this.aimBounceGeo.setFromPoints([
        new THREE.Vector3(rinkToWorldX(p1.x), y, rinkToWorldZ(p1.y)),
        new THREE.Vector3(rinkToWorldX(p2.x), y, rinkToWorldZ(p2.y)),
      ]);
      this.aimBounceRing.position.set(
        rinkToWorldX(preview.bouncePoint.x),
        0.06,
        rinkToWorldZ(preview.bouncePoint.y),
      );
      const pulse = 1 + Math.sin(this.animTime * 10) * 0.16;
      this.aimBounceRing.scale.set(pulse, 1, pulse);
    } else {
      this.aimBounceLine.visible = false;
      this.aimBounceRing.visible = false;
    }

    if (preview.postTeleportSegments && preview.postTeleportSegments.length >= 2 && preview.teleportExit) {
      const tp0 = preview.postTeleportSegments[0];
      const tp1 = preview.postTeleportSegments[1];
      const tpCol = preview.teleportColorHex ?? 0x22d3ee;
      this.aimTeleportLine.visible = true;
      this.aimTeleportRing.visible = true;
      this.aimTeleportGeo.setFromPoints([
        new THREE.Vector3(rinkToWorldX(tp0.x), y + 0.01, rinkToWorldZ(tp0.y)),
        new THREE.Vector3(rinkToWorldX(tp1.x), y + 0.01, rinkToWorldZ(tp1.y)),
      ]);
      (this.aimTeleportLine.material as THREE.LineBasicMaterial).color.setHex(tpCol);
      (this.aimTeleportRing.material as THREE.MeshBasicMaterial).color.setHex(tpCol);
      this.aimTeleportRing.position.set(
        rinkToWorldX(preview.teleportExit.x),
        0.065,
        rinkToWorldZ(preview.teleportExit.y),
      );
      const tPulse = 1 + Math.sin(this.animTime * 12) * 0.18;
      this.aimTeleportRing.scale.set(tPulse, 1, tPulse);
    } else {
      this.aimTeleportLine.visible = false;
      this.aimTeleportRing.visible = false;
    }

    const wx = rinkToWorldX(puckX);
    const wz = rinkToWorldZ(puckY);
    const pullLen = 0.55 + power01 * 2.1;
    this.aimPullGeo.setFromPoints([
      new THREE.Vector3(wx, y, wz),
      new THREE.Vector3(wx - pullDirX * pullLen, y, wz - pullDirY * pullLen),
    ]);
    this.aimPowerRing.position.set(wx, 0.04, wz);
    const s = 1 + power01 * 0.42;
    this.aimPowerRing.scale.set(s, 1, s);
    const pCol = isAi ? 0xf43f5e : power01 > 0.78 ? 0xf97316 : 0x38bdf8;
    (this.aimPowerRing.material as THREE.MeshBasicMaterial).color.setHex(pCol);
  }

  private initTrailMesh(): void {
    const vertCount = TRAIL_MAX_POINTS * 2;
    this.trailPositions = new Float32Array(vertCount * 3);
    this.trailColors = new Float32Array(vertCount * 3);
    const indices: number[] = [];
    for (let i = 0; i < TRAIL_MAX_POINTS - 1; i++) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, b, c, b, d, c);
    }

    this.trailGeo = new THREE.BufferGeometry();
    this.trailGeo.setAttribute('position', new THREE.BufferAttribute(this.trailPositions, 3));
    this.trailGeo.setAttribute('color', new THREE.BufferAttribute(this.trailColors, 3));
    this.trailGeo.setIndex(indices);

    this.trailMat = new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.78,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.trailMesh = new THREE.Mesh(this.trailGeo, this.trailMat);
    this.trailMesh.frustumCulled = false;
    this.scene.add(this.trailMesh);

    // Pre-allocate pooled 3D Plasma Trail Rings (zero runtime allocations/recompiles)
    const ringGeo = new THREE.TorusGeometry(0.32, 0.032, 8, 24);
    ringGeo.rotateX(Math.PI / 2);
    for (let i = 0; i < MAX_PLASMA_TRAIL_RINGS; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(ringGeo, mat);
      mesh.position.y = 0.08;
      mesh.visible = false;
      this.scene.add(mesh);
      this.plasmaTrailRings.push({
        mesh,
        mat,
        active: false,
        life: 0,
        maxLife: 0.48,
      });
    }
  }

  private spawnPlasmaTrailRing(rx: number, ry: number, colorHex: number): void {
    const ring = this.plasmaTrailRings.find((r) => !r.active) ?? this.plasmaTrailRings[0];
    if (!ring) return;
    ring.active = true;
    ring.maxLife = 0.48;
    ring.life = ring.maxLife;
    ring.mat.color.setHex(colorHex);
    ring.mat.opacity = 0.9;
    ring.mesh.position.set(rinkToWorldX(rx), 0.08, rinkToWorldZ(ry));
    ring.mesh.scale.setScalar(0.65);
    ring.mesh.visible = true;
  }

  public updateTrail(
    points: Vec2[],
    trailDef: TrailColorDef,
    hotStreak = false,
    trailStyle: TrailEffectId = 'neon_ribbon',
    dt = 1 / 60,
  ): void {
    const count = Math.min(points.length, TRAIL_MAX_POINTS);
    if (count < 2) {
      this.trailMesh.visible = false;
      return;
    }
    this.trailMesh.visible = true;

    const cPrimary = new THREE.Color(hotStreak ? 0xfacc15 : trailDef.primary);
    const cCore = new THREE.Color(hotStreak ? 0xfef08a : trailDef.core);
    const tmpCol = new THREE.Color();

    // Style-specific ribbon profile
    const widthMul =
      trailStyle === 'frost_dust'
        ? 1.55
        : trailStyle === 'ice_sparks'
          ? 0.68
          : trailStyle === 'plasma_rings'
            ? 0.56
            : 1.0;
    this.trailMat.opacity =
      trailStyle === 'frost_dust'
        ? 0.52
        : trailStyle === 'plasma_rings'
          ? 0.58
          : 0.78;

    for (let i = 0; i < TRAIL_MAX_POINTS; i++) {
      const idx = Math.min(i, count - 1);
      const pt = points[points.length - count + idx];
      const nextPt = points[Math.min(points.length - 1, points.length - count + idx + 1)];
      const prevPt = points[Math.max(0, points.length - count + idx - 1)];

      let tx = nextPt.x - prevPt.x;
      let ty = nextPt.y - prevPt.y;
      const len = Math.hypot(tx, ty) || 1;
      tx /= len;
      ty /= len;
      const nx = -ty;
      const ny = tx;

      const t = i / Math.max(1, count - 1);
      const halfW = (0.04 + t * 0.34) * widthMul * (hotStreak ? 1.28 : 1.0);
      const wx = rinkToWorldX(pt.x);
      const wz = rinkToWorldZ(pt.y);
      const wy = 0.05;

      const vIdx = i * 6;
      this.trailPositions[vIdx] = wx + nx * halfW;
      this.trailPositions[vIdx + 1] = wy;
      this.trailPositions[vIdx + 2] = wz + ny * halfW;
      this.trailPositions[vIdx + 3] = wx - nx * halfW;
      this.trailPositions[vIdx + 4] = wy;
      this.trailPositions[vIdx + 5] = wz - ny * halfW;

      tmpCol.copy(cPrimary).lerp(cCore, t * 0.7).multiplyScalar(t * t);
      this.trailColors[vIdx] = tmpCol.r;
      this.trailColors[vIdx + 1] = tmpCol.g;
      this.trailColors[vIdx + 2] = tmpCol.b;
      this.trailColors[vIdx + 3] = tmpCol.r;
      this.trailColors[vIdx + 4] = tmpCol.g;
      this.trailColors[vIdx + 5] = tmpCol.b;
    }

    this.trailGeo.attributes.position.needsUpdate = true;
    this.trailGeo.attributes.color.needsUpdate = true;
    this.trailGeo.setDrawRange(0, (count - 1) * 6);

    // Emit style-specific 3D wake effects along the moving puck
    const head = points[points.length - 1];
    const prev = points[points.length - 2];
    const segDist = Math.hypot(head.x - prev.x, head.y - prev.y);
    if (segDist > 2.5 && trailStyle !== 'neon_ribbon') {
      this.trailFxAccum += dt;
      const fxCol = hotStreak ? 0xfacc15 : trailDef.primary;
      const coreCol = hotStreak ? 0xfef08a : trailDef.core;
      if (trailStyle === 'ice_sparks' && this.trailFxAccum >= 0.032) {
        this.trailFxAccum = 0;
        const inv = 1 / segDist;
        this.spawnIceSpray(head.x, head.y, -(head.x - prev.x) * inv, -(head.y - prev.y) * inv, 2, coreCol, 0.55);
      } else if (trailStyle === 'plasma_rings' && this.trailFxAccum >= 0.068) {
        this.trailFxAccum = 0;
        this.spawnPlasmaTrailRing(head.x, head.y, fxCol);
      } else if (trailStyle === 'frost_dust' && this.trailFxAccum >= 0.042) {
        this.trailFxAccum = 0;
        this.spawnIceSpray(head.x, head.y, (Math.random() - 0.5) * 2, (Math.random() - 0.5) * 2, 2, trailDef.secondary, 0.32);
      }
    }
  }

  private initParticles(): void {
    const geo = new THREE.OctahedronGeometry(0.11, 0);
    const mat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: new THREE.Color(0x38bdf8),
      emissiveIntensity: 0.7,
      roughness: 0.15,
      metalness: 0.25,
    });
    this.particleMesh = new THREE.InstancedMesh(geo, mat, MAX_PARTICLES);
    this.particleMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.particleMesh.frustumCulled = false;

    const zeroMat = new THREE.Matrix4().makeScale(0, 0, 0);
    const initCol = new THREE.Color(0xe0f2fe);
    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.particles.push({
        active: false,
        x: 0,
        y: -10,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        rx: 0,
        ry: 0,
        rz: 0,
        vrx: 0,
        vry: 0,
        life: 0,
        maxLife: 0.5,
        size: 1,
        color: initCol.clone(),
      });
      this.particleMesh.setMatrixAt(i, zeroMat);
      this.particleMesh.setColorAt(i, initCol);
    }
    this.particleMesh.instanceMatrix.needsUpdate = true;
    if (this.particleMesh.instanceColor) this.particleMesh.instanceColor.needsUpdate = true;
    this.scene.add(this.particleMesh);
  }

  public spawnIceSpray(
    rx: number,
    ry: number,
    nx: number,
    ny: number,
    count: number,
    colorHex = 0xe0f2fe,
    speedScale = 1,
  ): void {
    const wx = rinkToWorldX(rx);
    const wz = rinkToWorldZ(ry);
    const col = new THREE.Color(colorHex);
    let spawned = 0;
    for (let i = 0; i < MAX_PARTICLES && spawned < count; i++) {
      const p = this.particles[i];
      if (p.active) continue;
      p.active = true;
      p.x = wx + (Math.random() - 0.5) * 0.25;
      p.y = 0.08 + Math.random() * 0.18;
      p.z = wz + (Math.random() - 0.5) * 0.25;
      const spread = (Math.random() - 0.5) * 1.4;
      const spd = (2.2 + Math.random() * 4.8) * speedScale;
      const ang = Math.atan2(ny, nx) + spread;
      p.vx = Math.cos(ang) * spd;
      p.vz = Math.sin(ang) * spd;
      p.vy = (1.8 + Math.random() * 3.8) * speedScale;
      p.rx = Math.random() * Math.PI;
      p.ry = Math.random() * Math.PI;
      p.rz = Math.random() * Math.PI;
      p.vrx = (Math.random() - 0.5) * 12;
      p.vry = (Math.random() - 0.5) * 12;
      p.maxLife = 0.28 + Math.random() * 0.42;
      p.life = p.maxLife;
      p.size = 0.45 + Math.random() * 0.95;
      p.color.copy(col);
      this.particleMesh.setColorAt(i, p.color);
      spawned++;
    }
    if (spawned > 0 && this.particleMesh.instanceColor) {
      this.particleMesh.instanceColor.needsUpdate = true;
    }
  }

  public spawnGoalCelebrationBurst(rx: number, ry: number, side: 'left' | 'right' = 'right'): void {
    const wx = rinkToWorldX(rx);
    const wz = rinkToWorldZ(ry);
    const palette = [0x38bdf8, 0xfacc15, 0xf43f5e, 0x34d399, 0xa855f7, 0xffffff, 0xfb923c];
    const tmpCol = new THREE.Color();
    const inwardDir = side === 'left' ? 1 : -1;
    const targetCount = 96;
    let spawned = 0;

    for (let i = 0; i < MAX_PARTICLES && spawned < targetCount; i++) {
      const p = this.particles[i];
      if (p.active) continue;
      p.active = true;
      p.x = wx + (Math.random() - 0.5) * 0.7;
      p.y = 0.22 + Math.random() * 0.55;
      p.z = wz + (Math.random() - 0.5) * 1.4;

      const ang = Math.random() * Math.PI * 2;
      const radial = 1.6 + Math.random() * 5.2;
      p.vx = Math.cos(ang) * radial + inwardDir * (1.2 + Math.random() * 2.4);
      p.vz = Math.sin(ang) * radial;
      p.vy = 4.4 + Math.random() * 5.4; // High fountain arc

      p.rx = Math.random() * Math.PI * 2;
      p.ry = Math.random() * Math.PI * 2;
      p.rz = Math.random() * Math.PI * 2;
      p.vrx = (Math.random() - 0.5) * 16;
      p.vry = (Math.random() - 0.5) * 16;
      p.maxLife = 0.8 + Math.random() * 0.75;
      p.life = p.maxLife;
      p.size = 0.65 + Math.random() * 1.15;
      tmpCol.setHex(palette[spawned % palette.length]);
      p.color.copy(tmpCol);
      this.particleMesh.setColorAt(i, p.color);
      spawned++;
    }

    if (spawned > 0 && this.particleMesh.instanceColor) {
      this.particleMesh.instanceColor.needsUpdate = true;
    }

    // Concentric celebratory shockwave rings at the net
    this.spawnShockwave(rx, ry, 0xfacc15, 5.4, 0.72);
    this.spawnShockwave(rx, ry, 0x34d399, 3.8, 0.52);
  }

  public spawnHatTrickBurst(
    rx: number,
    ry: number,
    side: 'left' | 'right' = 'right',
    accentHex = 0xfacc15,
  ): void {
    const palette = [0xfacc15, 0xfef08a, accentHex, 0x38bdf8, 0xffffff, 0xf43f5e, 0x34d399];
    const tmpCol = new THREE.Color();
    const sources: Array<{ x: number; y: number; count: number; inward: number }> = [
      { x: rx, y: ry, count: 110, inward: side === 'left' ? 1 : -1 },
      { x: 300, y: 155, count: 42, inward: 0.4 },
      { x: 660, y: 385, count: 42, inward: -0.4 },
    ];
    let totalSpawned = 0;

    for (const src of sources) {
      const wx = rinkToWorldX(src.x);
      const wz = rinkToWorldZ(src.y);
      let spawned = 0;
      for (let i = 0; i < MAX_PARTICLES && spawned < src.count; i++) {
        const p = this.particles[i];
        if (p.active) continue;
        p.active = true;
        p.x = wx + (Math.random() - 0.5) * 0.9;
        p.y = 0.25 + Math.random() * 0.65;
        p.z = wz + (Math.random() - 0.5) * 1.6;

        const ang = Math.random() * Math.PI * 2;
        const radial = 1.8 + Math.random() * 6.2;
        p.vx = Math.cos(ang) * radial + src.inward * (1.2 + Math.random() * 2.4);
        p.vz = Math.sin(ang) * radial;
        p.vy = 5.4 + Math.random() * 6.4;

        p.rx = Math.random() * Math.PI * 2;
        p.ry = Math.random() * Math.PI * 2;
        p.rz = Math.random() * Math.PI * 2;
        p.vrx = (Math.random() - 0.5) * 18;
        p.vry = (Math.random() - 0.5) * 18;
        p.maxLife = 1.1 + Math.random() * 1.0;
        p.life = p.maxLife;
        p.size = 0.72 + Math.random() * 1.25;
        tmpCol.setHex(palette[(totalSpawned + spawned) % palette.length]);
        p.color.copy(tmpCol);
        this.particleMesh.setColorAt(i, p.color);
        spawned++;
      }
      totalSpawned += spawned;
    }

    if (totalSpawned > 0 && this.particleMesh.instanceColor) {
      this.particleMesh.instanceColor.needsUpdate = true;
    }

    // Triple championship golden & accent shockwaves
    this.spawnShockwave(rx, ry, 0xfacc15, 6.8, 0.85);
    this.spawnShockwave(rx, ry, accentHex, 5.2, 0.68);
    this.spawnShockwave(480, 270, 0xfef08a, 7.2, 0.92);
  }

  public clearParticles(): void {
    const zeroMat = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < this.particles.length; i++) {
      this.particles[i].active = false;
      this.particles[i].life = 0;
      this.particleMesh?.setMatrixAt(i, zeroMat);
    }
    if (this.particleMesh) this.particleMesh.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < this.confetti.length; i++) {
      this.confetti[i].active = false;
      this.confetti[i].life = 0;
      this.confettiMesh?.setMatrixAt(i, zeroMat);
    }
    if (this.confettiMesh) this.confettiMesh.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < this.fireworkSparks.length; i++) {
      this.fireworkSparks[i].active = false;
      this.fireworkSparks[i].life = 0;
      this.fireworkMesh?.setMatrixAt(i, zeroMat);
    }
    if (this.fireworkMesh) this.fireworkMesh.instanceMatrix.needsUpdate = true;
    this.fireworkRockets = [];

    for (const sw of this.shockwaves) {
      sw.active = false;
      sw.mesh.visible = false;
    }
    for (const sw of this.wallShockwaves) {
      sw.active = false;
      sw.mesh.visible = false;
    }
    for (const pr of this.plasmaTrailRings) {
      pr.active = false;
      pr.mesh.visible = false;
    }
  }

  public setFireworkBurstCallback(cb: ((isGrand: boolean) => void) | null): void {
    this.fireworkBurstCallback = cb;
  }

  public getActiveConfettiCount(): number {
    let n = 0;
    for (let i = 0; i < this.confetti.length; i++) {
      if (this.confetti[i].active) n++;
    }
    return n;
  }

  public getActiveFireworkCount(): number {
    let n = this.fireworkRockets.length;
    for (let i = 0; i < this.fireworkSparks.length; i++) {
      if (this.fireworkSparks[i].active) n++;
    }
    return n;
  }

  private initConfettiAndFireworks(): void {
    const zeroMat = new THREE.Matrix4().makeScale(0, 0, 0);
    const initCol = new THREE.Color(0xfacc15);

    // 1. Tumbling 3D Confetti Ribbon Cards (DoubleSide metallic shimmer)
    const confettiGeo = new THREE.PlaneGeometry(0.19, 0.34);
    const confettiMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: new THREE.Color(0x222222),
      emissiveIntensity: 0.38,
      metalness: 0.42,
      roughness: 0.28,
      side: THREE.DoubleSide,
    });
    this.confettiMesh = new THREE.InstancedMesh(confettiGeo, confettiMat, MAX_CONFETTI);
    this.confettiMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.confettiMesh.frustumCulled = false;

    for (let i = 0; i < MAX_CONFETTI; i++) {
      this.confetti.push({
        active: false,
        x: 0,
        y: -10,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        rx: 0,
        ry: 0,
        rz: 0,
        vrx: 0,
        vry: 0,
        vrz: 0,
        flutterPhase: 0,
        flutterFreq: 6,
        life: 0,
        maxLife: 3.5,
        scaleX: 1,
        scaleY: 1,
      });
      this.confettiMesh.setMatrixAt(i, zeroMat);
      this.confettiMesh.setColorAt(i, initCol);
    }
    this.confettiMesh.instanceMatrix.needsUpdate = true;
    if (this.confettiMesh.instanceColor) this.confettiMesh.instanceColor.needsUpdate = true;
    this.scene.add(this.confettiMesh);

    // 2. HDR-Blooming Stadium Firework Sparks & Crackle Stars
    const fwGeo = new THREE.OctahedronGeometry(0.14, 0);
    const fwMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      toneMapped: false,
      transparent: true,
      opacity: 0.96,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.fireworkMesh = new THREE.InstancedMesh(fwGeo, fwMat, MAX_FIREWORK_SPARKS);
    this.fireworkMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.fireworkMesh.frustumCulled = false;

    for (let i = 0; i < MAX_FIREWORK_SPARKS; i++) {
      this.fireworkSparks.push({
        active: false,
        x: 0,
        y: -20,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        life: 0,
        maxLife: 1.2,
        size: 1,
        drag: 0.96,
        gravity: 4.5,
        twinkle: false,
        canCrackle: false,
        colorHex: 0xfacc15,
      });
      this.fireworkMesh.setMatrixAt(i, zeroMat);
      this.fireworkMesh.setColorAt(i, initCol);
    }
    this.fireworkMesh.instanceMatrix.needsUpdate = true;
    if (this.fireworkMesh.instanceColor) this.fireworkMesh.instanceColor.needsUpdate = true;
    this.scene.add(this.fireworkMesh);
  }

  /**
   * Fires pressurized 3D confetti cannons from all 4 rink corners arcing toward center ice!
   */
  public fireConfettiCannons(salvoCountPerCorner = 42): void {
    const palette = [
      0xfacc15, // Championship Gold
      0x38bdf8, // Ice Cyan
      0xf43f5e, // Arena Crimson
      0x34d399, // Emerald
      0xa855f7, // Electric Violet
      0xffffff, // Crisp Snow White
      0xfb923c, // Solar Amber
    ];
    const corners: Array<{ wx: number; wz: number; rx: number; ry: number }> = [
      { wx: -10.3, wz: -5.1, rx: 72, ry: 72 },
      { wx: 10.3, wz: -5.1, rx: 888, ry: 72 },
      { wx: -10.3, wz: 5.1, rx: 72, ry: 468 },
      { wx: 10.3, wz: 5.1, rx: 888, ry: 468 },
    ];

    let totalSpawned = 0;
    let cursor = 0;
    for (const c of corners) {
      // Aim inward toward center ice trophy with generous fan spread
      const dirX = -Math.sign(c.wx);
      const dirZ = -Math.sign(c.wz);
      let spawned = 0;
      for (let attempt = 0; attempt < MAX_CONFETTI && spawned < salvoCountPerCorner; attempt++) {
        const idx = (cursor + attempt) % MAX_CONFETTI;
        const p = this.confetti[idx];
        if (p.active) continue;
        p.active = true;
        p.x = c.wx + (Math.random() - 0.5) * 0.6;
        p.y = 1.05 + Math.random() * 0.45;
        p.z = c.wz + (Math.random() - 0.5) * 0.6;

        const speed = 7.2 + Math.random() * 6.8;
        p.vx = dirX * (0.58 + Math.random() * 0.55) * speed + (Math.random() - 0.5) * 3.2;
        p.vz = dirZ * (0.34 + Math.random() * 0.48) * speed + (Math.random() - 0.5) * 2.8;
        p.vy = 6.8 + Math.random() * 6.4;

        p.rx = Math.random() * Math.PI * 2;
        p.ry = Math.random() * Math.PI * 2;
        p.rz = Math.random() * Math.PI * 2;
        p.vrx = (Math.random() - 0.5) * 14;
        p.vry = (Math.random() - 0.5) * 14;
        p.vrz = (Math.random() - 0.5) * 10;
        p.flutterPhase = Math.random() * Math.PI * 2;
        p.flutterFreq = 4.5 + Math.random() * 4.5;
        p.maxLife = 3.2 + Math.random() * 2.2;
        p.life = p.maxLife;
        p.scaleX = 0.75 + Math.random() * 0.65;
        p.scaleY = 0.75 + Math.random() * 0.75;

        const hex = palette[(totalSpawned + spawned) % palette.length];
        this.tmpColor.setHex(hex);
        this.confettiMesh.setColorAt(idx, this.tmpColor);
        spawned++;
        totalSpawned++;
        cursor = (idx + 1) % MAX_CONFETTI;
      }

      // Corner cannon muzzle flash shockwave
      this.spawnShockwave(c.rx, c.ry, 0xfacc15, 3.2, 0.42);
    }

    if (totalSpawned > 0 && this.confettiMesh.instanceColor) {
      this.confettiMesh.instanceColor.needsUpdate = true;
    }
  }

  /**
   * Launches a stadium firework shell high above the scoreboard/rafters.
   */
  public launchStadiumFirework(isGrand = false): void {
    const palettes: Array<[number, number]> = [
      [0xfacc15, 0xffffff], // Championship Gold + White
      [0x38bdf8, 0xe0f2fe], // Glacial Cyan + Ice
      [0xf43f5e, 0xfde047], // Arena Crimson + Gold
      [0xa855f7, 0x38bdf8], // Electric Violet + Cyan
      [0x34d399, 0xfef08a], // Emerald + Starlight
    ];
    const [primary, secondary] = palettes[Math.floor(Math.random() * palettes.length)];
    const startX = (Math.random() - 0.5) * 18.0;
    const startZ = -7.2 - Math.random() * 5.2;
    const targetY = 5.8 + Math.random() * 3.4;

    this.fireworkRockets.push({
      x: startX,
      y: 1.8,
      z: startZ,
      vx: (Math.random() - 0.5) * 1.4,
      vy: 12.2 + Math.random() * 3.4,
      vz: (Math.random() - 0.5) * 1.1,
      targetY,
      colorHex: primary,
      secondaryHex: secondary,
      trailAccum: 0,
      isGrand,
    });
  }

  private spawnFireworkSpark(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    colorHex: number,
    life: number,
    size: number,
    drag: number,
    gravity: number,
    twinkle: boolean,
    canCrackle: boolean,
  ): void {
    for (let i = 0; i < MAX_FIREWORK_SPARKS; i++) {
      const s = this.fireworkSparks[i];
      if (s.active) continue;
      s.active = true;
      s.x = x;
      s.y = y;
      s.z = z;
      s.vx = vx;
      s.vy = vy;
      s.vz = vz;
      s.maxLife = life;
      s.life = life;
      s.size = size;
      s.drag = drag;
      s.gravity = gravity;
      s.twinkle = twinkle;
      s.canCrackle = canCrackle;
      s.colorHex = colorHex;
      // HDR multiplier > 1.2 so UnrealBloomPass makes stadium fireworks glow dramatically!
      this.tmpColor.setHex(colorHex).multiplyScalar(this.graphicsQuality === 'ultra' ? 2.15 : 1.35);
      this.fireworkMesh.setColorAt(i, this.tmpColor);
      if (this.fireworkMesh.instanceColor) {
        this.fireworkMesh.instanceColor.needsUpdate = true;
      }
      return;
    }
  }

  private explodeFirework(rocket: FireworkRocket): void {
    const count = rocket.isGrand ? 54 : 38;
    for (let i = 0; i < count; i++) {
      // Fibonacci-like spherical distribution with jitter for lush chrysanthemum shells
      const u = Math.random();
      const v = Math.random();
      const theta = u * Math.PI * 2;
      const phi = Math.acos(2 * v - 1);
      const speed = (rocket.isGrand ? 5.2 : 3.8) + Math.random() * (rocket.isGrand ? 4.4 : 3.4);
      const sinP = Math.sin(phi);
      const vx = Math.cos(theta) * sinP * speed;
      const vy = Math.cos(phi) * speed + 1.2;
      const vz = Math.sin(theta) * sinP * speed;
      const col = i % 3 === 0 ? rocket.secondaryHex : rocket.colorHex;
      this.spawnFireworkSpark(
        rocket.x,
        rocket.y,
        rocket.z,
        vx,
        vy,
        vz,
        col,
        0.95 + Math.random() * 0.65,
        (rocket.isGrand ? 1.35 : 1.05) + Math.random() * 0.45,
        0.94,
        3.8,
        i % 2 === 0,
        i % 4 === 0,
      );
    }
    this.fireworkBurstCallback?.(rocket.isGrand);
  }

  private initEditorOverlay(): void {
    // Faint tactical placement grid on the ice surface (only visible in Editor mode)
    const pts: number[] = [];
    const y = 0.032;
    const minX = rinkToWorldX(RINK.left + 20);
    const maxX = rinkToWorldX(RINK.right - 20);
    const minZ = rinkToWorldZ(RINK.top + 20);
    const maxZ = rinkToWorldZ(RINK.bottom - 20);
    const step = 40 * WORLD_SCALE;

    for (let x = minX; x <= maxX + 0.01; x += step) {
      pts.push(x, y, minZ, x, y, maxZ);
    }
    for (let z = minZ; z <= maxZ + 0.01; z += step) {
      pts.push(minX, y, z, maxX, y, z);
    }
    const gridGeo = new THREE.BufferGeometry();
    gridGeo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    const gridMat = new THREE.LineBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.2,
      depthWrite: false,
    });
    this.editorGridLines = new THREE.LineSegments(gridGeo, gridMat);
    this.editorOverlayGroup.add(this.editorGridLines);

    // Glowing selection ring highlighting the active object in the Level Editor
    const ringGeo = new THREE.RingGeometry(0.86, 1.04, 36);
    ringGeo.rotateX(-Math.PI / 2);
    this.editorSelectRingMat = new THREE.MeshBasicMaterial({
      color: 0xfacc15,
      transparent: true,
      opacity: 0.92,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.editorSelectRing = new THREE.Mesh(ringGeo, this.editorSelectRingMat);
    this.editorSelectRing.position.y = 0.06;
    this.editorSelectRing.visible = false;
    this.editorOverlayGroup.add(this.editorSelectRing);

    // Patrol range preview line for moving obstacles
    this.editorPatrolGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 0.07, 0),
      new THREE.Vector3(1, 0.07, 0),
    ]);
    const patrolMat = new THREE.LineBasicMaterial({
      color: 0x34d399,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    });
    this.editorPatrolLine = new THREE.Line(this.editorPatrolGeo, patrolMat);
    this.editorPatrolLine.visible = false;
    this.editorOverlayGroup.add(this.editorPatrolLine);

    this.editorOverlayGroup.visible = false;
    this.scene.add(this.editorOverlayGroup);
  }

  public setEditorMode(active: boolean): void {
    this.editorOverlayGroup.visible = active;
    if (!active) {
      this.editorSelectRing.visible = false;
      this.editorPatrolLine.visible = false;
    }
  }

  public updateEditorOverlay(
    selection: { x: number; y: number; radius: number } | null,
    moverPatrol?: { x: number; y: number; axis: 'x' | 'y'; range: number } | null,
  ): void {
    if (!selection) {
      this.editorSelectRing.visible = false;
    } else {
      this.editorSelectRing.visible = true;
      this.editorSelectRing.position.set(rinkToWorldX(selection.x), 0.065, rinkToWorldZ(selection.y));
      const worldR = Math.max(0.55, selection.radius * WORLD_SCALE);
      this.editorSelectRing.scale.set(worldR, 1, worldR);
    }

    if (moverPatrol) {
      this.editorPatrolLine.visible = true;
      const x0 = moverPatrol.axis === 'x' ? moverPatrol.x - moverPatrol.range : moverPatrol.x;
      const x1 = moverPatrol.axis === 'x' ? moverPatrol.x + moverPatrol.range : moverPatrol.x;
      const y0 = moverPatrol.axis === 'y' ? moverPatrol.y - moverPatrol.range : moverPatrol.y;
      const y1 = moverPatrol.axis === 'y' ? moverPatrol.y + moverPatrol.range : moverPatrol.y;
      this.editorPatrolGeo.setFromPoints([
        new THREE.Vector3(rinkToWorldX(x0), 0.08, rinkToWorldZ(y0)),
        new THREE.Vector3(rinkToWorldX(x1), 0.08, rinkToWorldZ(y1)),
      ]);
    } else {
      this.editorPatrolLine.visible = false;
    }
  }

  private initShockwaves(): void {
    const geo = new THREE.RingGeometry(0.24, 0.42, 28);
    geo.rotateX(-Math.PI / 2);
    for (let i = 0; i < MAX_SHOCKWAVES; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.y = 0.032;
      mesh.visible = false;
      this.scene.add(mesh);
      this.shockwaves.push({
        mesh,
        mat,
        active: false,
        life: 0,
        maxLife: 0.42,
        maxScale: 2.8,
      });
    }

    // Vertical wall-aligned board-impact shockwave rings (dramatic bank bounce feedback)
    const wallGeo = new THREE.RingGeometry(0.16, 0.34, 28);
    for (let i = 0; i < 10; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0x7dd3fc,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(wallGeo, mat);
      mesh.visible = false;
      this.scene.add(mesh);
      this.wallShockwaves.push({
        mesh,
        mat,
        active: false,
        life: 0,
        maxLife: 0.36,
        maxScale: 2.2,
      });
    }
  }

  private initPowerupFieldVisuals(): void {
    // 1. Temporary Giant Blocking Pad barrier (Endless Survival)
    this.tempPadBarrierMat = new THREE.MeshStandardMaterial({
      color: 0x10b981,
      emissive: new THREE.Color(0x34d399),
      emissiveIntensity: 1.35,
      transparent: true,
      opacity: 0.72,
      roughness: 0.16,
      metalness: 0.35,
    });
    const padBody = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.92, 5.15), this.tempPadBarrierMat);
    padBody.position.y = 0.46;
    this.tempPadBarrierGroup.add(padBody);
    const padTrim = new THREE.Mesh(
      new THREE.BoxGeometry(0.84, 0.11, 5.25),
      new THREE.MeshBasicMaterial({ color: 0xa7f3d0 }),
    );
    padTrim.position.y = 0.96;
    this.tempPadBarrierGroup.add(padTrim);
    this.tempPadBarrierGroup.visible = false;
    this.scene.add(this.tempPadBarrierGroup);

    // 2. 2P Showdown Goalie Giant Pads energy shield auras (left & right goalies)
    this.goalieShieldAuras = [];
    this.goalieShieldMats = [];
    for (let i = 0; i < 2; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: i === 0 ? 0x38bdf8 : 0xfb7185,
        transparent: true,
        opacity: 0.36,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const shield = new THREE.Mesh(new THREE.BoxGeometry(0.96, 1.32, 2.85), mat);
      shield.position.y = 0.66;
      shield.visible = false;
      this.scene.add(shield);
      this.goalieShieldAuras.push(shield);
      this.goalieShieldMats.push(mat);
    }

    // 3. Magnetic Puck Pull pulsing vortex ring at target goal mouth
    this.magneticRingMat = new THREE.MeshBasicMaterial({
      color: 0xe879f9,
      transparent: true,
      opacity: 0.75,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const outerGeo = new THREE.RingGeometry(1.15, 1.48, 36);
    outerGeo.rotateX(-Math.PI / 2);
    this.magneticRingOuter = new THREE.Mesh(outerGeo, this.magneticRingMat);
    this.magneticRingOuter.position.y = 0.045;
    this.magneticFieldGroup.add(this.magneticRingOuter);

    const innerGeo = new THREE.RingGeometry(0.55, 0.78, 32);
    innerGeo.rotateX(-Math.PI / 2);
    this.magneticRingInner = new THREE.Mesh(innerGeo, this.magneticRingMat);
    this.magneticRingInner.position.y = 0.052;
    this.magneticFieldGroup.add(this.magneticRingInner);

    this.magneticFieldGroup.visible = false;
    this.scene.add(this.magneticFieldGroup);
  }

  public spawnShockwave(
    rx: number,
    ry: number,
    colorHex = 0x38bdf8,
    maxScale = 2.6,
    duration = 0.4,
    nx?: number,
    ny?: number,
  ): void {
    const sw = this.shockwaves.find((s) => !s.active) ?? this.shockwaves[0];
    if (sw) {
      sw.active = true;
      sw.life = duration;
      sw.maxLife = duration;
      sw.maxScale = maxScale;
      sw.mat.color.setHex(colorHex);
      sw.mat.opacity = 0.88;
      sw.mesh.position.set(rinkToWorldX(rx), 0.032, rinkToWorldZ(ry));
      sw.mesh.scale.setScalar(0.35);
      sw.mesh.visible = true;
    }

    // When a surface normal is supplied (board / wall bank hit), also project a vertical impact ring on the board
    if (nx !== undefined && ny !== undefined) {
      const nLen = Math.hypot(nx, ny);
      if (nLen > 0.01) {
        const wsw = this.wallShockwaves.find((s) => !s.active) ?? this.wallShockwaves[0];
        if (wsw) {
          wsw.active = true;
          wsw.life = duration * 0.85;
          wsw.maxLife = duration * 0.85;
          wsw.maxScale = maxScale * 0.82;
          wsw.mat.color.setHex(colorHex);
          wsw.mat.opacity = 0.92;
          wsw.mesh.position.set(
            rinkToWorldX(rx) + (nx / nLen) * 0.08,
            0.34,
            rinkToWorldZ(ry) + (ny / nLen) * 0.08,
          );
          wsw.mesh.rotation.set(0, Math.atan2(nx / nLen, ny / nLen), 0);
          wsw.mesh.scale.setScalar(0.32);
          wsw.mesh.visible = true;
        }
      }
    }
  }

  public triggerBoardImpact(strength01: number): void {
    const s = Math.max(0.2, Math.min(1, strength01));
    this.boardImpactFlash = Math.min(1, Math.max(this.boardImpactFlash, 0.38 + s * 0.62));
  }

  public triggerPuckFlick(vx: number, vy: number, power01: number): void {
    const p = Math.max(0.15, Math.min(1, power01));
    const spd = Math.hypot(vx, vy) || 1;
    // Crisp launch pitch + gyroscopic spin boost + subtle elastic squash
    this.puckTiltImpX += (vy / spd) * (0.14 + p * 0.16);
    this.puckTiltImpZ -= (vx / spd) * (0.14 + p * 0.16);
    this.puckSpinBoost = Math.min(22, this.puckSpinBoost + 7 + p * 12);
    this.puckSquash = Math.max(this.puckSquash, 0.16 + p * 0.14);
    this.puckDecalSpinBoost = Math.min(20, this.puckDecalSpinBoost + 5 + p * 8);
    this.puckDecalFlash = Math.min(1, this.puckDecalFlash + 0.35 + p * 0.4);
  }

  public triggerPuckImpact(strength01: number, nx = 0, ny = 0): void {
    const s = Math.max(0.2, Math.min(1, strength01));
    this.puckWobbleAmp = Math.min(0.34, Math.max(this.puckWobbleAmp, 0.1 + s * 0.2));
    this.puckWobblePhase = 0;
    this.puckHopVel = Math.max(this.puckHopVel, 0.55 + s * 1.25);
    this.puckSpinBoost = Math.min(26, this.puckSpinBoost + 5 + s * 11);
    this.puckSquash = Math.max(this.puckSquash, 0.14 + s * 0.18);
    const nLen = Math.hypot(nx, ny);
    if (nLen > 0.01) {
      // Directional bank tilt away from the impacted board/wall normal
      this.puckTiltImpX += (ny / nLen) * (0.16 + s * 0.2);
      this.puckTiltImpZ -= (nx / nLen) * (0.16 + s * 0.2);
    }
    this.puckDecalSpinBoost = Math.min(18, this.puckDecalSpinBoost + 6.5 + s * 9.5);
    this.puckDecalFlash = Math.min(1, this.puckDecalFlash + 0.55 + s * 0.45);
  }

  public triggerGoalNetRipple(side: 'left' | 'right'): void {
    for (const g of this.goals) {
      if (g.side === side) {
        g.rippleAmp = 1.35;
        g.rippleAge = 0;
      }
    }
  }

  public triggerWallHit(index: number): void {
    const wv = this.wallVisuals[index];
    if (wv) {
      wv.hitTimer = 0.24;
    }
  }

  private clearLevelGroup(): void {
    while (this.levelGroup.children.length > 0) {
      this.levelGroup.remove(this.levelGroup.children[0]);
    }
    this.goals = [];
    this.wallVisuals = [];
    this.bumperVisuals = [];
    this.moverVisuals = [];
    this.bossVisual = null;
    this.boostVisuals = [];
    this.teleporterVisuals = [];
    this.slickMats = [];
  }

  private buildGoal3D(cfg: GoalConfig): GoalVisual3D {
    const side = cfg.side ?? 'right';
    const isLeftBlue = side === 'left';
    const frameMat = isLeftBlue ? this.matGoalFrameBlue : this.matGoalFrame;
    const dir = side === 'left' ? -1 : 1;
    const group = new THREE.Group();
    const gx = rinkToWorldX(cfg.x);
    const gz = rinkToWorldZ(cfg.y);
    const openW = cfg.openingHeight * WORLD_SCALE;
    const depth = cfg.depth * WORLD_SCALE;
    const postR = Math.max(0.085, cfg.postRadius * WORLD_SCALE * 0.62);
    const goalH = 1.38;

    group.position.set(gx, 0, gz);

    // Front left & right vertical goal posts
    const postGeo = new THREE.CylinderGeometry(postR, postR, goalH, 16);
    const topPost = new THREE.Mesh(postGeo, frameMat);
    topPost.position.set(0, goalH * 0.5, -openW * 0.5);
    topPost.castShadow = true;
    group.add(topPost);

    const botPost = new THREE.Mesh(postGeo, frameMat);
    botPost.position.set(0, goalH * 0.5, openW * 0.5);
    botPost.castShadow = true;
    group.add(botPost);

    // Top crossbar
    const crossGeo = new THREE.CylinderGeometry(postR, postR, openW + postR * 2, 16);
    crossGeo.rotateX(Math.PI / 2);
    const cross = new THREE.Mesh(crossGeo, frameMat);
    cross.position.set(0, goalH, 0);
    cross.castShadow = true;
    group.add(cross);

    // Bottom base frame, white padding skirt & back frame tubes
    const backX = dir * depth;
    const backCross = new THREE.Mesh(crossGeo, frameMat);
    backCross.position.set(backX, 0.09, 0);
    group.add(backCross);

    const backTopBar = new THREE.Mesh(crossGeo, frameMat);
    backTopBar.position.set(backX * 0.86, goalH * 0.92, 0);
    group.add(backTopBar);

    // Center rear vertical support bar
    const rearPost = new THREE.Mesh(
      new THREE.CylinderGeometry(postR * 0.72, postR * 0.72, goalH * 0.9, 12),
      frameMat,
    );
    rearPost.position.set(backX * 0.93, goalH * 0.45, 0);
    rearPost.rotation.z = dir * -0.14;
    group.add(rearPost);

    const skirtMat = new THREE.MeshStandardMaterial({
      color: 0xf1f5f9,
      roughness: 0.45,
      metalness: 0.08,
    });
    const backSkirt = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.22, openW), skirtMat);
    backSkirt.position.set(backX * 0.94, 0.11, 0);
    group.add(backSkirt);

    const sideTubeGeo = new THREE.CylinderGeometry(postR * 0.82, postR * 0.82, depth, 12);
    sideTubeGeo.rotateZ(Math.PI / 2);
    for (const sgn of [-1, 1]) {
      const botSide = new THREE.Mesh(sideTubeGeo, frameMat);
      botSide.position.set(backX * 0.5, 0.09, sgn * openW * 0.5);
      group.add(botSide);

      const topSide = new THREE.Mesh(sideTubeGeo, frameMat);
      topSide.position.set(backX * 0.43, goalH * 0.96, sgn * openW * 0.5);
      group.add(topSide);
    }

    // Translucent diamond-weave hockey netting with multi-harmonic GPU vertex-shader cloth ripple on goal impact
    const netUniforms = {
      uRippleTime: { value: 0 },
      uRippleAmp: { value: 0 },
      uRippleDir: { value: dir },
    };
    const netMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: new THREE.Color(0xdbeafe),
      emissiveIntensity: 0.36,
      alphaMap: this.textures.netAlpha,
      transparent: true,
      opacity: 0.95,
      roughness: 0.52,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    netMat.customProgramCacheKey = () => 'goal-net-ripple-v2';
    netMat.onBeforeCompile = (shader) => {
      shader.uniforms.uRippleTime = netUniforms.uRippleTime;
      shader.uniforms.uRippleAmp = netUniforms.uRippleAmp;
      shader.uniforms.uRippleDir = netUniforms.uRippleDir;
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
           uniform float uRippleTime;
           uniform float uRippleAmp;
           uniform float uRippleDir;`,
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
           if (uRippleAmp > 0.001) {
             float pinEdge = sin(uv.x * 3.14159265) * sin(uv.y * 3.14159265);
             float distCenter = length(uv - vec2(0.5, 0.42));
             float primaryWave = sin(distCenter * 18.0 - uRippleTime * 24.0) * 0.16;
             float harmonicWave = sin(uv.x * 12.0 + uRippleTime * 19.0) * cos(uv.y * 9.0 - uRippleTime * 14.0) * 0.06;
             float billow = 0.30 * exp(-distCenter * 2.1);
             transformed.z += (primaryWave + harmonicWave + billow) * pinEdge * uRippleAmp * uRippleDir;
           }`,
        );
    };

    const backNet = new THREE.Mesh(new THREE.PlaneGeometry(openW, goalH, 16, 8), netMat);
    backNet.position.set(backX * 0.92, goalH * 0.5, 0);
    backNet.rotation.y = Math.PI / 2;
    group.add(backNet);

    const topNet = new THREE.Mesh(new THREE.PlaneGeometry(depth, openW, 8, 12), netMat);
    topNet.position.set(backX * 0.46, goalH * 0.96, 0);
    topNet.rotation.x = Math.PI / 2;
    group.add(topNet);

    for (const sgn of [-1, 1]) {
      const sideNet = new THREE.Mesh(new THREE.PlaneGeometry(depth, goalH, 8, 8), netMat);
      sideNet.position.set(backX * 0.46, goalH * 0.5, sgn * openW * 0.5);
      group.add(sideNet);
    }

    // Elevated Pro Goal Judge Lamp perched behind the net (Blue for Left net, Red for Right net)
    const lampPedestal = new THREE.Mesh(
      new THREE.CylinderGeometry(0.06, 0.14, 0.72, 14),
      this.matSteelWall,
    );
    lampPedestal.position.set(backX + dir * 0.32, 0.36, 0);
    group.add(lampPedestal);

    const lampMat = new THREE.MeshStandardMaterial({
      color: isLeftBlue ? 0x1e40af : 0x991b1b,
      emissive: new THREE.Color(isLeftBlue ? 0x38bdf8 : 0xef4444),
      emissiveIntensity: 0.38,
      roughness: 0.16,
    });
    const lampBulb = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.15, 0.24, 16), lampMat);
    lampBulb.position.set(backX + dir * 0.32, 0.82, 0);
    group.add(lampBulb);

    this.levelGroup.add(group);
    return { group, lampMat, netMat, netUniforms, rippleAmp: 0, rippleAge: 0, side };
  }

  public buildLevel(level: LevelDef): void {
    this.clearLevelGroup();

    // 1. Goals
    this.goals.push(this.buildGoal3D(level.goal));
    if (level.leftGoal) {
      this.goals.push(this.buildGoal3D(level.leftGoal));
    }

    // 2. Slick Ice Patches (mirror-glossy crystalline cyan overlays + animated shimmer shader)
    if (level.slickPatches) {
      for (const sp of level.slickPatches) {
        const geo = new THREE.PlaneGeometry(sp.width * WORLD_SCALE, sp.height * WORLD_SCALE);
        geo.rotateX(-Math.PI / 2);
        const mat = new THREE.MeshPhysicalMaterial({
          color: 0x38bdf8,
          emissive: new THREE.Color(0x0284c7),
          emissiveIntensity: 0.32,
          transparent: true,
          opacity: 0.4,
          roughness: 0.025,
          clearcoat: 1.0,
          clearcoatRoughness: 0.02,
          depthWrite: false,
        });
        const mesh = new THREE.Mesh(geo, mat);
        mesh.position.set(rinkToWorldX(sp.x), 0.015, rinkToWorldZ(sp.y));
        this.levelGroup.add(mesh);
        this.slickMats.push(mat);

        // Sweeping crystalline shimmer glaze
        const shimmerMesh = new THREE.Mesh(geo, this.slickShimmerMat);
        shimmerMesh.position.set(rinkToWorldX(sp.x), 0.019, rinkToWorldZ(sp.y));
        this.levelGroup.add(shimmerMesh);

        // Crisp glowing border outline
        const edges = new THREE.EdgesGeometry(geo);
        const line = new THREE.LineSegments(
          edges,
          new THREE.LineBasicMaterial({ color: 0x7dd3fc, transparent: true, opacity: 0.76 }),
        );
        line.position.set(rinkToWorldX(sp.x), 0.022, rinkToWorldZ(sp.y));
        this.levelGroup.add(line);
      }
    }

    // 3. Boost Pads (glowing cyan speed strips with animated scrolling chevrons)
    for (const bp of level.boosts) {
      const w = bp.width * WORLD_SCALE;
      const h = bp.height * WORLD_SCALE;
      const padGroup = new THREE.Group();
      padGroup.position.set(rinkToWorldX(bp.x), 0.02, rinkToWorldZ(bp.y));
      padGroup.rotation.y = -Math.atan2(bp.dirY, bp.dirX);

      const mat = new THREE.MeshBasicMaterial({
        color: 0x06b6d4,
        transparent: true,
        opacity: 0.42,
        depthWrite: false,
      });
      const baseGeo = new THREE.PlaneGeometry(w, h).rotateX(-Math.PI / 2);
      const base = new THREE.Mesh(baseGeo, mat);
      padGroup.add(base);

      // Glowing rail edges along the boost strip
      const edges = new THREE.EdgesGeometry(baseGeo);
      const outline = new THREE.LineSegments(
        edges,
        new THREE.LineBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.82 }),
      );
      outline.position.y = 0.006;
      padGroup.add(outline);

      // 3 animated scrolling chevrons
      const chevrons: THREE.Group[] = [];
      const chevMat = new THREE.MeshBasicMaterial({
        color: 0xe0f2fe,
        transparent: true,
        opacity: 0.9,
        depthWrite: false,
      });
      for (let c = 0; c < 3; c++) {
        const cGroup = new THREE.Group();
        const bar1 = new THREE.Mesh(new THREE.PlaneGeometry(0.45, 0.1).rotateX(-Math.PI / 2), chevMat);
        bar1.position.set(0, 0.012, -0.14);
        bar1.rotation.y = -0.55;
        cGroup.add(bar1);
        const bar2 = new THREE.Mesh(new THREE.PlaneGeometry(0.45, 0.1).rotateX(-Math.PI / 2), chevMat);
        bar2.position.set(0, 0.012, 0.14);
        bar2.rotation.y = 0.55;
        cGroup.add(bar2);
        padGroup.add(cGroup);
        chevrons.push(cGroup);
      }

      this.boostVisuals.push({ padMat: mat, chevrons, width: w });
      this.levelGroup.add(padGroup);
    }

    // 4. Static Walls / Angled Steel Deflectors & Defender Blocks (with hit recoil & neon trim flash)
    for (const w of level.walls) {
      const ww = w.width * WORLD_SCALE;
      const wh = w.height * WORLD_SCALE;
      const isSteel = w.style === 'steel';
      const tall = isSteel ? 0.62 : 0.78;
      const wallGroup = new THREE.Group();
      wallGroup.position.set(rinkToWorldX(w.x), 0, rinkToWorldZ(w.y));
      wallGroup.rotation.y = -(w.angleDeg * Math.PI) / 180;

      const mat = isSteel ? this.matSteelWall : this.matDefenderWall;
      const block = new THREE.Mesh(new THREE.BoxGeometry(ww, tall, wh), mat);
      block.position.y = tall * 0.5;
      block.castShadow = true;
      block.receiveShadow = true;
      wallGroup.add(block);

      // Per-wall neon trim rail so impact flares light up the exact deflector hit
      const trimMat = (isSteel ? this.matWallTrim : this.matSteelWall).clone();
      const trim = new THREE.Mesh(
        new THREE.BoxGeometry(ww + 0.04, 0.075, wh + 0.04),
        trimMat,
      );
      trim.position.y = tall + 0.038;
      wallGroup.add(trim);

      this.levelGroup.add(wallGroup);
      this.wallVisuals.push({ group: wallGroup, trimMat, hitTimer: 0, isSteel });
    }

    // 5. 3D Bumper Posts (bumper.glb)
    for (const bp of level.bumpers) {
      const group = new THREE.Group();
      const targetR = bp.radius * WORLD_SCALE;
      const ringMats: THREE.MeshStandardMaterial[] = [];

      if (this.bumperTemplate) {
        const clone = this.bumperTemplate.clone(true);
        clone.traverse((obj) => {
          if (obj instanceof THREE.Mesh) {
            if (obj.name.includes('Neon') || obj.name.includes('Core')) {
              const m = (obj.material as THREE.MeshStandardMaterial).clone();
              obj.material = m;
              ringMats.push(m);
            }
          }
        });
        clone.scale.setScalar(targetR / 1.06);
        group.add(clone);
      } else {
        const cyl = new THREE.Mesh(
          new THREE.CylinderGeometry(targetR, targetR, 0.7, 24),
          this.matWallTrim,
        );
        cyl.position.y = 0.35;
        cyl.castShadow = true;
        group.add(cyl);
      }

      group.position.set(rinkToWorldX(bp.x), 0, rinkToWorldZ(bp.y));
      this.levelGroup.add(group);
      this.bumperVisuals.push({ group, baseScale: 1, popTimer: 0, ringMats });
    }

    // 6. Moving Goalies & Sliding Blockers + Patrol Rail Tracks
    for (const m of level.movers) {
      // Subtle glowing ice rail showing patrol track
      const railLen = (m.range * 2 + (m.axis === 'x' ? m.width : m.height)) * WORLD_SCALE;
      const railGeo =
        m.axis === 'x'
          ? new THREE.PlaneGeometry(railLen, 0.12).rotateX(-Math.PI / 2)
          : new THREE.PlaneGeometry(0.12, railLen).rotateX(-Math.PI / 2);
      const rail = new THREE.Mesh(railGeo, this.matRailTrack);
      rail.position.set(rinkToWorldX(m.x), 0.014, rinkToWorldZ(m.y));
      this.levelGroup.add(rail);

      const group = new THREE.Group();
      const mw = m.width * WORLD_SCALE;
      const mh = m.height * WORLD_SCALE;

      if (m.kind === 'goalie' && this.goalieTemplate) {
        const clone = this.goalieTemplate.clone(true);
        const sy = Math.max(0.75, mh / 1.68);
        clone.scale.set(sy, sy, sy);
        if (m.x < RINK.width * 0.5) {
          clone.rotation.y = Math.PI;
        }
        group.add(clone);
      } else {
        const body = new THREE.Mesh(
          new THREE.BoxGeometry(mw, 0.72, mh),
          this.matDefenderWall,
        );
        body.position.y = 0.36;
        body.castShadow = true;
        body.receiveShadow = true;
        group.add(body);

        const cap = new THREE.Mesh(
          new THREE.BoxGeometry(mw + 0.05, 0.08, mh + 0.05),
          this.matWallTrim,
        );
        cap.position.y = 0.75;
        group.add(cap);
      }

      const shGeo = new THREE.PlaneGeometry(Math.max(mw, 0.9) * 1.35, Math.max(mh, 0.9) * 1.15);
      shGeo.rotateX(-Math.PI / 2);
      const sh = new THREE.Mesh(shGeo, this.contactShadowMat);
      sh.position.y = 0.012;
      group.add(sh);

      group.position.set(rinkToWorldX(m.x), 0, rinkToWorldZ(m.y));
      this.levelGroup.add(group);
      this.moverVisuals.push({ group, kind: m.kind, baseScaleY: 1 });
    }

    // 7. Boss Goalie (Level 13: Iron Curtain & Level 55: Obsidian Colossus)
    if (level.isBoss && level.bossConfig) {
      const cfg = level.bossConfig;
      const isGrandmaster = level.id >= 55;
      const group = new THREE.Group();
      const emissiveMats: THREE.MeshStandardMaterial[] = [];
      let stickPivot: THREE.Object3D | null = null;

      if (this.bossTemplate) {
        const clone = this.bossTemplate.clone(true);
        clone.traverse((obj) => {
          if (obj.name === 'StickPivot') {
            stickPivot = obj;
          }
          if (obj instanceof THREE.Mesh) {
            const mat = (obj.material as THREE.MeshStandardMaterial).clone();
            if (isGrandmaster && !obj.name.includes('Neon') && !obj.name.includes('Visor')) {
              mat.color.multiplyScalar(0.68);
              mat.metalness = Math.min(0.95, mat.metalness + 0.25);
            }
            obj.material = mat;
            if (obj.name.includes('Neon') || obj.name.includes('Visor') || obj.name.includes('Blade')) {
              emissiveMats.push(mat);
            }
          }
        });
        const targetZ = cfg.height * WORLD_SCALE;
        const s = targetZ / 1.93;
        clone.scale.setScalar(s);
        group.add(clone);
      }

      const auraGeo = new THREE.RingGeometry(0.95, 1.36, 32);
      auraGeo.rotateX(-Math.PI / 2);
      const auraMat = new THREE.MeshBasicMaterial({
        color: isGrandmaster ? 0xf59e0b : 0xf43f5e,
        transparent: true,
        opacity: 0.52,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const auraMesh = new THREE.Mesh(auraGeo, auraMat);
      auraMesh.position.y = 0.025;
      group.add(auraMesh);

      const arcGeo = new THREE.RingGeometry(0.6, 2.05, 24, 1, Math.PI * 0.65, Math.PI * 0.7);
      arcGeo.rotateX(-Math.PI / 2);
      const swipeArcMat = new THREE.MeshBasicMaterial({
        color: isGrandmaster ? 0xfacc15 : 0xf97316,
        transparent: true,
        opacity: 0.0,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const swipeArcMesh = new THREE.Mesh(arcGeo, swipeArcMat);
      swipeArcMesh.position.set(-0.35, 0.04, 0);
      group.add(swipeArcMesh);

      group.position.set(rinkToWorldX(cfg.x), 0, rinkToWorldZ(cfg.y));
      this.levelGroup.add(group);
      this.bossVisual = {
        group,
        stickPivot,
        swipeArcMesh,
        swipeArcMat,
        auraMesh,
        auraMat,
        emissiveMats,
        isGrandmaster,
      };
    }

    // 8. Paired Glowing 3D Ice Teleporter Portals (Trickshot Challenge)
    if (level.teleporters && level.teleporters.length > 0) {
      for (const pair of level.teleporters) {
        const portals = [pair.a, pair.b];
        for (const p of portals) {
          const r = p.radius * WORLD_SCALE;
          const group = new THREE.Group();
          group.position.set(rinkToWorldX(p.x), 0, rinkToWorldZ(p.y));

          // High-contrast dark metallic base ring so the glowing portal pops crisply on bright ice
          const bezel = new THREE.Mesh(
            new THREE.RingGeometry(r * 0.84, r * 1.16, 36).rotateX(-Math.PI / 2),
            new THREE.MeshStandardMaterial({
              color: 0x0b162c,
              metalness: 0.72,
              roughness: 0.25,
            }),
          );
          bezel.position.y = 0.016;
          group.add(bezel);

          // Deep portal abyss center disc beneath the glowing vortex
          const abyss = new THREE.Mesh(
            new THREE.CircleGeometry(r * 0.88, 32).rotateX(-Math.PI / 2),
            new THREE.MeshBasicMaterial({
              color: 0x050d20,
              transparent: true,
              opacity: 0.82,
              depthWrite: false,
            }),
          );
          abyss.position.y = 0.019;
          group.add(abyss);

          // Swirling glowing ice vortex disc flush on the ice
          const vortexMat = new THREE.MeshBasicMaterial({
            color: pair.colorHex,
            transparent: true,
            opacity: 0.65,
            blending: THREE.AdditiveBlending,
            side: THREE.DoubleSide,
            depthWrite: false,
          });
          const vortex = new THREE.Mesh(
            new THREE.CircleGeometry(r * 0.86, 32).rotateX(-Math.PI / 2),
            vortexMat,
          );
          vortex.position.y = 0.026;
          group.add(vortex);

          // Crisp outer metallic neon torus ring
          const ringMat = new THREE.MeshStandardMaterial({
            color: pair.colorHex,
            emissive: new THREE.Color(pair.colorHex),
            emissiveIntensity: 2.1,
            metalness: 0.55,
            roughness: 0.16,
          });
          const outerRing = new THREE.Mesh(
            new THREE.TorusGeometry(r, 0.082, 12, 36),
            ringMat,
          );
          outerRing.rotation.x = Math.PI / 2;
          outerRing.position.y = 0.075;
          group.add(outerRing);

          // Inner counter-rotating segmented energy ring
          const innerRing = new THREE.Mesh(
            new THREE.RingGeometry(r * 0.52, r * 0.72, 24, 1, 0, Math.PI * 1.55).rotateX(-Math.PI / 2),
            new THREE.MeshBasicMaterial({
              color: 0xffffff,
              transparent: true,
              opacity: 0.85,
              blending: THREE.AdditiveBlending,
              side: THREE.DoubleSide,
              depthWrite: false,
            }),
          );
          innerRing.position.y = 0.04;
          group.add(innerRing);

          // Floating vertical halo ring hovering above the portal
          const haloRing = new THREE.Mesh(
            new THREE.TorusGeometry(r * 0.78, 0.032, 8, 28),
            new THREE.MeshBasicMaterial({
              color: pair.colorHex,
              transparent: true,
              opacity: 0.7,
              blending: THREE.AdditiveBlending,
              depthWrite: false,
            }),
          );
          haloRing.rotation.x = Math.PI / 2;
          haloRing.position.y = 0.28;
          group.add(haloRing);

          // Optional exit-direction chevron arrow if this portal redirects the puck
          if (p.exitAngleDeg !== undefined) {
            const arrowGroup = new THREE.Group();
            const rad = (p.exitAngleDeg * Math.PI) / 180;
            arrowGroup.rotation.y = -rad;
            const arrowMat = new THREE.MeshBasicMaterial({
              color: 0xffffff,
              transparent: true,
              opacity: 0.9,
              depthWrite: false,
            });
            const b1 = new THREE.Mesh(new THREE.PlaneGeometry(0.36, 0.08).rotateX(-Math.PI / 2), arrowMat);
            b1.position.set(r + 0.28, 0.045, -0.11);
            b1.rotation.y = -0.55;
            const b2 = new THREE.Mesh(new THREE.PlaneGeometry(0.36, 0.08).rotateX(-Math.PI / 2), arrowMat);
            b2.position.set(r + 0.28, 0.045, 0.11);
            b2.rotation.y = 0.55;
            arrowGroup.add(b1, b2);
            group.add(arrowGroup);
          }

          this.levelGroup.add(group);
          this.teleporterVisuals.push({
            pairId: pair.id,
            group,
            outerRing,
            innerRing,
            haloRing,
            vortexMat,
            ringMat,
            pulseTimer: 0,
          });
        }
      }
    }
  }

  public triggerBumperPop(index: number): void {
    const bv = this.bumperVisuals[index];
    if (bv) bv.popTimer = 0.24;
  }

  public syncPowerups(
    items: Array<{ id: number; kind: RinkPowerupKind; x: number; y: number }>,
  ): void {
    const aliveIds = new Set(items.map((i) => i.id));
    for (const [id, vis] of this.powerupVisuals.entries()) {
      if (!aliveIds.has(id)) {
        this.powerupGroup.remove(vis.group);
        this.powerupVisuals.delete(id);
      }
    }

    for (const item of items) {
      let vis = this.powerupVisuals.get(item.id);
      if (!vis) {
        const group = new THREE.Group();
        let col = 0x22d3ee;
        if (item.kind === 'explosive') col = 0xf97316;
        else if (item.kind === 'giant_pads') col = 0x10b981;
        else if (item.kind === 'magnetic_pull') col = 0xe879f9;

        const orbMat = new THREE.MeshStandardMaterial({
          color: col,
          emissive: new THREE.Color(col),
          emissiveIntensity: 1.65,
          metalness: 0.45,
          roughness: 0.14,
        });

        let orb: THREE.Object3D;
        if (item.kind === 'giant_pads') {
          // Glowing 3D Shield / Blocking Pad Capsule icon
          const padIcon = new THREE.Group();
          const shieldPlate = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.56, 0.48), orbMat);
          padIcon.add(shieldPlate);
          const trimMat = new THREE.MeshBasicMaterial({ color: 0xa7f3d0 });
          const crossV = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.42, 0.1), trimMat);
          const crossH = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.1, 0.34), trimMat);
          padIcon.add(crossV, crossH);
          padIcon.position.y = 0.56;
          orb = padIcon;
        } else if (item.kind === 'magnetic_pull') {
          // Glowing 3D Dual-Pole Magnet Capsule icon
          const magIcon = new THREE.Group();
          const arch = new THREE.Mesh(
            new THREE.TorusGeometry(0.24, 0.085, 10, 20, Math.PI),
            orbMat,
          );
          arch.position.y = 0.06;
          magIcon.add(arch);
          const tipMat = new THREE.MeshBasicMaterial({ color: 0xfef08a });
          const leftPole = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.24, 12), tipMat);
          leftPole.position.set(-0.24, -0.06, 0);
          const rightPole = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.24, 12), tipMat);
          rightPole.position.set(0.24, -0.06, 0);
          magIcon.add(leftPole, rightPole);
          magIcon.position.y = 0.58;
          orb = magIcon;
        } else {
          const mesh = new THREE.Mesh(new THREE.OctahedronGeometry(0.36, 0), orbMat);
          mesh.position.y = 0.52;
          orb = mesh;
        }
        group.add(orb);

        const ring = new THREE.Mesh(
          new THREE.TorusGeometry(0.56, 0.05, 10, 28),
          new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.88 }),
        );
        ring.rotation.x = Math.PI / 2;
        ring.position.y = 0.08;
        group.add(ring);

        this.powerupGroup.add(group);
        vis = { id: item.id, group, orb, ring, kind: item.kind };
        this.powerupVisuals.set(item.id, vis);
      }
      vis.group.position.set(rinkToWorldX(item.x), 0, rinkToWorldZ(item.y));
    }
  }

  public syncActiveGoaliePowerups(opts: {
    moverHeightScales?: number[];
    tempPadWall?: WallObstacle | null;
    magneticTarget?: { x: number; y: number } | null;
  }): void {
    this.moverScaleTargets = opts.moverHeightScales ?? [];

    // Temporary Giant Blocking Pad barrier (Endless Survival)
    if (opts.tempPadWall) {
      this.tempPadBarrierGroup.visible = true;
      this.tempPadBarrierGroup.position.set(
        rinkToWorldX(opts.tempPadWall.x),
        0,
        rinkToWorldZ(opts.tempPadWall.y),
      );
    } else {
      this.tempPadBarrierGroup.visible = false;
    }

    // Magnetic Puck Pull vortex ring at target goal mouth
    if (opts.magneticTarget) {
      this.magneticFieldGroup.visible = true;
      this.magneticFieldGroup.position.set(
        rinkToWorldX(opts.magneticTarget.x),
        0,
        rinkToWorldZ(opts.magneticTarget.y),
      );
    } else {
      this.magneticFieldGroup.visible = false;
    }
  }

  public syncExtraPucks(
    pucks: Array<{ x: number; y: number }>,
    skinId: PuckSkinId,
  ): void {
    while (this.extraPuckMeshes.length < pucks.length) {
      const built = this.buildPuckInstance(skinId);
      built.rimMat.emissive.setHex(0x22d3ee);
      built.rimMat.emissiveIntensity = 1.8;
      this.extraPuckGroup.add(built.group);
      this.extraPuckMeshes.push(built.group);
    }
    for (let i = 0; i < this.extraPuckMeshes.length; i++) {
      const m = this.extraPuckMeshes[i];
      if (i < pucks.length) {
        m.visible = true;
        m.position.set(rinkToWorldX(pucks[i].x), 0, rinkToWorldZ(pucks[i].y));
        m.rotation.y += 0.12;
      } else {
        m.visible = false;
      }
    }
  }

  public updateFrame(
    dt: number,
    simTime: number,
    puckX: number,
    puckY: number,
    puckVx: number,
    puckVy: number,
    level: LevelDef,
    bossState: BossGoalieState | null,
    leftLampTimer: number,
    rightLampTimer: number,
    overrideMovers?: { x: number; y: number }[],
    hatTrickTimer = 0,
    hatTrickAccentHex = 0xfacc15,
  ): void {
    this.animTime += dt;
    const isHatTrick = hatTrickTimer > 0;
    const isGoalHorn = leftLampTimer > 0 || rightLampTimer > 0;
    const leftGoalScored = leftLampTimer >= rightLampTimer && leftLampTimer > 0;

    // Update GPU-animated stadium crowd & camera flashes (reacts to goals, hat-tricks, and close shots)
    this.crowdUniforms.uTime.value = this.animTime;
    if (this.crowdPulse > 0.005) {
      this.crowdPulse = Math.max(0, this.crowdPulse - dt * 1.45);
    } else {
      this.crowdPulse = 0;
    }
    const targetCheer = isHatTrick || this.cupTrophyVisible
      ? 1.0
      : isGoalHorn
        ? 0.85
        : this.crowdPulse;
    this.crowdUniforms.uCheer.value = THREE.MathUtils.lerp(
      this.crowdUniforms.uCheer.value,
      targetCheer,
      Math.min(1, dt * (targetCheer > 0 ? 7.0 : 2.2)),
    );

    // Animate 3D Frozen Cup Trophy rising and rotating on center ice
    if (this.cupTrophyVisible) {
      this.cupTrophyRise = Math.min(1, this.cupTrophyRise + dt * 1.15);
      const eased = 1 - Math.pow(1 - this.cupTrophyRise, 3);
      this.cupTrophyGroup.position.y = -3.2 + eased * 3.22 + Math.sin(this.animTime * 2.4) * 0.06;
      this.cupTrophyGroup.rotation.y += dt * 0.85;
    }

    if (this.boardImpactFlash > 0.005) {
      this.boardImpactFlash = Math.max(0, this.boardImpactFlash - dt * 3.8);
    } else {
      this.boardImpactFlash = 0;
    }

    if (this.textures?.ledRibbon) {
      const ledSpeed = isHatTrick ? 0.2 : isGoalHorn ? 0.13 : 0.045;
      this.textures.ledRibbon.offset.x = (this.animTime * ledSpeed) % 1;
    }
    if (this.volConeMat) this.volConeMat.uniforms.uTime.value = this.animTime;
    if (this.volConeMatAlt) this.volConeMatAlt.uniforms.uTime.value = this.animTime;
    if (this.dustPointsMat) this.dustPointsMat.uniforms.uTime.value = this.animTime;
    if (this.iceMistMat) this.iceMistMat.uniforms.uTime.value = this.animTime;
    if (this.slickShimmerMat) this.slickShimmerMat.uniforms.uTime.value = this.animTime;

    // Dramatic Stadium Lighting: Frozen Cup Trophy Show -> Hat-Trick Show -> Goal-Horn Strobes -> Ambient Sweep
    const isCupCelebration = this.cupTrophyVisible;
    if (isCupCelebration) {
      const wave = Math.sin(this.animTime * 7.5);
      const pulse = Math.abs(Math.sin(this.animTime * 10.5));
      const colA = wave >= 0 ? 0xfacc15 : 0x38bdf8;
      const colB = wave >= 0 ? 0x38bdf8 : 0xf43f5e;
      this.volConeMat.uniforms.uColor.value.setHex(colA);
      this.volConeMat.uniforms.uOpacity.value = 0.16 + pulse * 0.08;
      this.volConeMatAlt.uniforms.uColor.value.setHex(colB);
      this.volConeMatAlt.uniforms.uOpacity.value = 0.16 + Math.abs(Math.cos(this.animTime * 10.5)) * 0.08;

      // Sweeping arena spotlights converging & criss-crossing over the rising Frozen Cup trophy
      for (const sc of this.spotCones) {
        const phase = this.animTime * 2.85 + sc.idx * 1.45;
        const convergeZ = -Math.sign(sc.baseX || 1) * 0.22;
        sc.pivot.rotation.z = convergeZ + Math.sin(phase) * 0.36;
        sc.pivot.rotation.x = Math.cos(phase * 0.9) * 0.22;
      }
      if (this.ledRibbonMat) {
        this.ledRibbonMat.emissive.setHex(wave >= 0 ? 0xfacc15 : 0x38bdf8);
        this.ledRibbonMat.emissiveIntensity = 1.65 + pulse * 0.85;
      }
      if (this.boardRailMat) {
        this.boardRailMat.emissive.setHex(wave >= 0 ? 0xfacc15 : 0x38bdf8);
        this.boardRailMat.emissiveIntensity = 1.25 + pulse * 0.75;
      }
      if (this.rimLight) {
        this.rimLight.color.setHex(wave >= 0 ? 0xfacc15 : 0x7dd3fc);
        this.rimLight.intensity = 1.65 + pulse * 0.45;
      }
    } else if (isHatTrick) {
      const strobe = Math.sin(this.animTime * 11);
      const colA = strobe >= 0 ? 0xfacc15 : hatTrickAccentHex;
      const colB = strobe >= 0 ? 0x38bdf8 : 0xf43f5e;
      this.volConeMat.uniforms.uColor.value.setHex(colA);
      this.volConeMat.uniforms.uOpacity.value = 0.28 + Math.abs(Math.sin(this.animTime * 8)) * 0.14;
      this.volConeMatAlt.uniforms.uColor.value.setHex(colB);
      this.volConeMatAlt.uniforms.uOpacity.value = 0.28 + Math.abs(Math.cos(this.animTime * 8)) * 0.14;

      for (const sc of this.spotCones) {
        const phase = this.animTime * 3.4 + sc.idx * 1.15;
        sc.pivot.rotation.z = Math.sin(phase) * 0.34;
        sc.pivot.rotation.x = Math.cos(phase * 0.85) * 0.16;
      }
      if (this.ledRibbonMat) {
        this.ledRibbonMat.emissive.setHex(strobe >= 0 ? 0xfacc15 : hatTrickAccentHex);
        this.ledRibbonMat.emissiveIntensity = 1.9 + Math.abs(Math.sin(this.animTime * 12)) * 1.1;
      }
      if (this.boardRailMat) {
        this.boardRailMat.emissive.setHex(strobe >= 0 ? 0xfacc15 : hatTrickAccentHex);
        this.boardRailMat.emissiveIntensity = 1.45 + Math.abs(Math.sin(this.animTime * 14)) * 0.95;
      }
      if (this.rimLight) {
        this.rimLight.color.setHex(strobe >= 0 ? 0xfacc15 : 0x38bdf8);
        this.rimLight.intensity = 2.1 + Math.abs(Math.sin(this.animTime * 9)) * 0.7;
      }
    } else if (isGoalHorn) {
      // Crisp Goal-Horn Light Strobes (red/gold for right net, electric blue/white for left net)
      const hornStrobe = Math.sin(this.animTime * 18);
      const primaryCol = leftGoalScored ? 0x38bdf8 : 0xef4444;
      const altCol = leftGoalScored ? 0xe0f2fe : 0xfacc15;
      this.volConeMat.uniforms.uColor.value.setHex(hornStrobe >= 0 ? primaryCol : altCol);
      this.volConeMat.uniforms.uOpacity.value = 0.22 + Math.abs(hornStrobe) * 0.12;
      this.volConeMatAlt.uniforms.uColor.value.setHex(hornStrobe >= 0 ? altCol : primaryCol);
      this.volConeMatAlt.uniforms.uOpacity.value = 0.20 + Math.abs(Math.cos(this.animTime * 18)) * 0.12;

      const targetSweep = leftGoalScored ? 0.22 : -0.22;
      for (const sc of this.spotCones) {
        const phase = this.animTime * 4.5 + sc.idx * 0.9;
        sc.pivot.rotation.z = THREE.MathUtils.lerp(
          sc.pivot.rotation.z,
          targetSweep + Math.sin(phase) * 0.14,
          Math.min(1, dt * 8),
        );
        sc.pivot.rotation.x = Math.cos(phase) * 0.08;
      }
      if (this.ledRibbonMat) {
        this.ledRibbonMat.emissive.setHex(hornStrobe >= 0 ? primaryCol : altCol);
        this.ledRibbonMat.emissiveIntensity = 1.65 + Math.abs(hornStrobe) * 0.95;
      }
      if (this.boardRailMat) {
        this.boardRailMat.emissive.setHex(primaryCol);
        this.boardRailMat.emissiveIntensity = 0.85 + Math.abs(hornStrobe) * 0.45;
      }
      if (this.rimLight) {
        this.rimLight.color.setHex(primaryCol);
        this.rimLight.intensity = 1.65 + Math.abs(hornStrobe) * 0.5;
      }
    } else {
      this.volConeMat.uniforms.uColor.value.setHex(0x7dd3fc);
      this.volConeMat.uniforms.uOpacity.value = 0.13;
      this.volConeMatAlt.uniforms.uColor.value.setHex(0x93c5fd);
      this.volConeMatAlt.uniforms.uOpacity.value = 0.12;
      for (const sc of this.spotCones) {
        const idleZ = Math.sin(this.animTime * 0.42 + sc.idx * 1.4) * 0.055;
        const idleX = Math.cos(this.animTime * 0.35 + sc.idx * 1.1) * 0.03;
        sc.pivot.rotation.z = THREE.MathUtils.lerp(sc.pivot.rotation.z, idleZ, Math.min(1, dt * 4));
        sc.pivot.rotation.x = THREE.MathUtils.lerp(sc.pivot.rotation.x, idleX, Math.min(1, dt * 4));
      }
      if (this.ledRibbonMat) {
        this.ledRibbonMat.emissive.setHex(0x38bdf8);
        this.ledRibbonMat.emissiveIntensity = 1.2 + this.boardImpactFlash * 0.45;
      }
      if (this.boardRailMat) {
        this.boardRailMat.emissive.setHex(this.boardImpactFlash > 0.25 ? 0x7dd3fc : 0x0ea5e9);
        this.boardRailMat.emissiveIntensity = 0.68 + this.boardImpactFlash * 1.35;
      }
      if (this.rimLight) {
        this.rimLight.color.setHex(0x38bdf8);
        this.rimLight.intensity = 1.25;
      }
    }

    // 1. Update Main 3D Puck position, gyroscopic spin, spring-damped tilt, squash-stretch, wobble & micro-hop
    const wx = rinkToWorldX(puckX);
    const wz = rinkToWorldZ(puckY);
    this.puckGroup.position.set(wx, 0, wz);
    const speed = Math.hypot(puckVx, puckVy);
    if (this.puckSpinBoost > 0.05) {
      this.puckSpinBoost *= Math.pow(0.14, dt);
    } else {
      this.puckSpinBoost = 0;
    }
    this.puckSpinAngle += (speed * 0.017 + 0.65 + this.puckSpinBoost) * dt;

    if (this.puckDecalSpinBoost > 0.05) {
      this.puckDecalSpinBoost *= Math.pow(0.18, dt);
    } else {
      this.puckDecalSpinBoost = 0;
    }
    if (this.puckDecalFlash > 0.01) {
      this.puckDecalFlash = Math.max(0, this.puckDecalFlash - dt * 2.8);
    }
    if (this.puckDecalMesh && this.puckDecalMesh.visible && this.puckDecalMat) {
      const decalSpeedMul = this.equippedDecalId === 'vortex' ? 1.85 : 1.15;
      this.puckDecalSpinAngle += (speed * 0.012 * decalSpeedMul + 0.8 + this.puckDecalSpinBoost) * dt;
      this.puckDecalMesh.rotation.z = -this.puckDecalSpinAngle;
      const pulse = 0.82 + Math.min(0.18, speed / 2200) + this.puckDecalFlash * 0.25;
      this.puckDecalMat.opacity = Math.min(1, pulse);
      const sc = 1 + this.puckDecalFlash * 0.14;
      this.puckDecalMesh.scale.set(sc, sc, 1);
    }

    if (this.puckWobbleAmp > 0.002) {
      this.puckWobblePhase += dt * 36;
      this.puckWobbleAmp *= Math.pow(0.06, dt);
    } else {
      this.puckWobbleAmp = 0;
    }
    if (this.puckSquash > 0.002) {
      this.puckSquash *= Math.pow(0.03, dt);
    } else {
      this.puckSquash = 0;
    }
    this.puckTiltImpX *= Math.pow(0.04, dt);
    this.puckTiltImpZ *= Math.pow(0.04, dt);

    if (this.puckHopY > 0 || this.puckHopVel > 0) {
      this.puckHopVel -= 14.5 * dt;
      this.puckHopY += this.puckHopVel * dt;
      if (this.puckHopY < 0) {
        this.puckHopY = 0;
        this.puckHopVel = 0;
      }
    }

    if (this.puckModel) {
      this.puckModel.position.y = this.puckHopY;
      this.puckModel.rotation.y = this.puckSpinAngle;
      // Smooth spring-damped forward lean + directional bank-bounce tilt + decaying wobble
      const leanScale = Math.min(0.15, speed / 8500);
      const targetTiltX = (puckVy / (speed + 1)) * leanScale + this.puckTiltImpX;
      const targetTiltZ = -(puckVx / (speed + 1)) * leanScale + this.puckTiltImpZ;
      const tiltLerp = Math.min(1, dt * 16);
      this.puckTiltX = THREE.MathUtils.lerp(this.puckTiltX, targetTiltX, tiltLerp);
      this.puckTiltZ = THREE.MathUtils.lerp(this.puckTiltZ, targetTiltZ, tiltLerp);
      const wobX = Math.sin(this.puckWobblePhase) * this.puckWobbleAmp;
      const wobZ = Math.cos(this.puckWobblePhase * 1.15) * this.puckWobbleAmp;
      this.puckModel.rotation.x = this.puckTiltX + wobX;
      this.puckModel.rotation.z = this.puckTiltZ + wobZ;

      const sy = 1 - this.puckSquash * 0.45;
      const sxz = 1 + this.puckSquash * 0.24;
      this.puckModel.scale.set(sxz, sy, sxz);
    }
    this.puckGlowLight.position.set(wx, 0.55 + this.puckHopY, wz);
    this.puckGlowLight.intensity = 1.5 + Math.min(2.4, speed / 380);

    // 2. Update Moving Goalies & Blockers + Giant Blocking Pads scale & shield aura
    for (let i = 0; i < this.goalieShieldAuras.length; i++) {
      this.goalieShieldAuras[i].visible = false;
    }
    for (let i = 0; i < this.moverVisuals.length; i++) {
      const mv = this.moverVisuals[i];
      let mx = 0;
      let mz = 0;
      if (overrideMovers && overrideMovers[i]) {
        mx = rinkToWorldX(overrideMovers[i].x);
        mz = rinkToWorldZ(overrideMovers[i].y);
        mv.group.position.set(mx, 0, mz);
      } else if (level.movers[i]) {
        const pose = getMoverPose(level.movers[i], simTime);
        mx = rinkToWorldX(pose.x);
        mz = rinkToWorldZ(pose.y);
        mv.group.position.set(mx, 0, mz);
      }
      const targetScale = this.moverScaleTargets[i] ?? 1;
      const curScaleZ = mv.group.scale.z;
      const nextScaleZ = THREE.MathUtils.lerp(curScaleZ, targetScale, Math.min(1, dt * 10));
      mv.group.scale.set(1 + (nextScaleZ - 1) * 0.25, 1 + (nextScaleZ - 1) * 0.18, nextScaleZ);

      if (targetScale > 1.05 && i < this.goalieShieldAuras.length) {
        const shield = this.goalieShieldAuras[i];
        shield.visible = true;
        shield.position.set(mx, 0.66, mz);
        const sPulse = 1 + Math.sin(this.animTime * 8) * 0.05;
        shield.scale.set(1, sPulse, 1);
        this.goalieShieldMats[i].opacity = 0.28 + Math.sin(this.animTime * 7) * 0.1;
      }
    }

    // Animate Endless Giant Pad barrier & Magnetic Puck Pull vortex rings
    if (this.tempPadBarrierGroup.visible && this.tempPadBarrierMat) {
      this.tempPadBarrierMat.emissiveIntensity = 1.15 + Math.sin(this.animTime * 6.5) * 0.4;
    }
    if (this.magneticFieldGroup.visible) {
      this.magneticRingOuter.rotation.z = this.animTime * 2.2;
      this.magneticRingInner.rotation.z = -this.animTime * 3.6;
      const mPulse = 0.92 + Math.sin(this.animTime * 7.5) * 0.12;
      this.magneticRingOuter.scale.setScalar(mPulse);
      this.magneticRingInner.scale.setScalar(1.08 - Math.sin(this.animTime * 7.5) * 0.14);
      this.magneticRingMat.opacity = 0.58 + Math.sin(this.animTime * 8) * 0.2;
    }

    // 3. Update Boss Goalie (Level 13 & Level 55) + Articulated Stick Swipe
    if (this.bossVisual && bossState) {
      this.bossVisual.group.position.set(rinkToWorldX(bossState.x), 0, rinkToWorldZ(bossState.y));
      if (this.bossVisual.stickPivot) {
        if (bossState.phase === 'telegraph') {
          this.bossVisual.stickPivot.rotation.y = -bossState.swipeDirY * 0.65;
        } else if (bossState.phase === 'swipe') {
          const swing = -0.65 + bossState.swipeProgress * 1.55;
          this.bossVisual.stickPivot.rotation.y = bossState.swipeDirY * swing;
        } else {
          this.bossVisual.stickPivot.rotation.y *= 0.85;
        }
      }
      if (bossState.phase === 'telegraph') {
        this.bossVisual.swipeArcMat.color.setHex(0xfacc15);
        this.bossVisual.swipeArcMat.opacity = 0.45 + Math.sin(this.animTime * 28) * 0.2;
      } else if (bossState.phase === 'swipe') {
        this.bossVisual.swipeArcMat.color.setHex(0xf43f5e);
        this.bossVisual.swipeArcMat.opacity = 0.82;
      } else {
        this.bossVisual.swipeArcMat.opacity = 0;
      }
      const flash = bossState.hitFlashTimer > 0;
      const baseInt = flash ? 3.4 : bossState.enraged ? 2.5 : 1.5;
      const idleCol = this.bossVisual.isGrandmaster ? 0xf59e0b : 0xf97316;
      for (const m of this.bossVisual.emissiveMats) {
        m.emissiveIntensity = baseInt;
        if (flash) m.emissive.setHex(0xffffff);
        else m.emissive.setHex(bossState.enraged ? 0xff2244 : idleCol);
      }
      const auraScale = 1 + Math.sin(this.animTime * (bossState.enraged ? 9 : 4)) * 0.09;
      this.bossVisual.auraMesh.scale.set(auraScale, 1, auraScale);
      this.bossVisual.auraMat.color.setHex(
        bossState.enraged ? 0xff1e42 : this.bossVisual.isGrandmaster ? 0xf59e0b : 0xf43f5e,
      );
    }

    // 4. Bumper impact squash & bounce pulse + Deflector wall hit recoil & glow
    for (const bv of this.bumperVisuals) {
      if (bv.popTimer > 0) {
        bv.popTimer = Math.max(0, bv.popTimer - dt);
        const t = bv.popTimer / 0.24;
        const s = 1 + Math.sin(t * Math.PI) * 0.25;
        bv.group.scale.set(s, 1 / Math.sqrt(s), s);
        for (const rm of bv.ringMats) rm.emissiveIntensity = 1.6 + t * 2.8;
      } else {
        bv.group.scale.set(1, 1, 1);
        for (const rm of bv.ringMats) rm.emissiveIntensity = 1.45;
      }
    }

    for (const wv of this.wallVisuals) {
      if (wv.hitTimer > 0) {
        wv.hitTimer = Math.max(0, wv.hitTimer - dt);
        const t = wv.hitTimer / 0.24;
        const compress = 1 - Math.sin(t * Math.PI) * 0.07;
        const bulge = 1 + Math.sin(t * Math.PI) * 0.06;
        wv.group.scale.set(bulge, compress, bulge);
        wv.trimMat.emissive.setHex(wv.isSteel ? 0x7dd3fc : 0x38bdf8);
        wv.trimMat.emissiveIntensity = (wv.isSteel ? 1.55 : 0.4) + t * 2.4;
      } else {
        wv.group.scale.set(1, 1, 1);
        wv.trimMat.emissiveIntensity = wv.isSteel ? 1.55 : 0.0;
      }
    }

    // 5. Animate Boost Pads (scrolling chevrons), Slick Ice Shimmer & Powerup Orbs
    const pulse = 0.36 + Math.sin(this.animTime * 6.5) * 0.14;
    for (const bv of this.boostVisuals) {
      bv.padMat.opacity = pulse;
      const span = bv.width * 0.78;
      for (let c = 0; c < bv.chevrons.length; c++) {
        const phase = (this.animTime * 1.45 + c / bv.chevrons.length) % 1;
        bv.chevrons[c].position.x = (phase - 0.5) * span;
        const fade = Math.sin(phase * Math.PI);
        bv.chevrons[c].scale.setScalar(0.75 + fade * 0.35);
      }
    }
    const slickPulse = 0.28 + Math.sin(this.animTime * 3.2) * 0.09;
    for (const sm of this.slickMats) sm.emissiveIntensity = slickPulse;

    for (let i = 0; i < this.teleporterVisuals.length; i++) {
      const tv = this.teleporterVisuals[i];
      if (tv.pulseTimer > 0) {
        tv.pulseTimer = Math.max(0, tv.pulseTimer - dt);
      }
      const pBoost = tv.pulseTimer > 0 ? tv.pulseTimer / 0.45 : 0;
      tv.innerRing.rotation.y += dt * (2.6 + pBoost * 6.5) * (i % 2 === 0 ? 1 : -1);
      tv.haloRing.position.y = 0.28 + Math.sin(this.animTime * 3.8 + i * 1.4) * 0.08 + pBoost * 0.16;
      const haloScale = 1 + Math.sin(this.animTime * 5.2 + i) * 0.07 + pBoost * 0.28;
      tv.haloRing.scale.setScalar(haloScale);
      tv.vortexMat.opacity = 0.34 + Math.sin(this.animTime * 4.5 + i) * 0.12 + pBoost * 0.4;
      tv.ringMat.emissiveIntensity = 1.7 + Math.sin(this.animTime * 4.2 + i) * 0.35 + pBoost * 2.4;
    }

    for (const pv of this.powerupVisuals.values()) {
      pv.orb.rotation.y += dt * 2.6;
      if (pv.kind === 'splitter' || pv.kind === 'explosive') {
        pv.orb.rotation.x += dt * 1.4;
      }
      pv.orb.position.y = 0.55 + Math.sin(this.animTime * 4.5 + pv.id) * 0.11;
      pv.ring.rotation.z += dt * 2.4;
    }

    // 6. Goal Judge Lamps & 3D Net Cloth Ripple Decay + Emissive Shimmer
    let activeLampX = rinkToWorldX(855);
    let maxLamp = 0;
    for (const g of this.goals) {
      if (g.rippleAmp > 0.002) {
        g.rippleAge += dt;
        g.rippleAmp *= Math.pow(0.14, dt);
        g.netUniforms.uRippleTime.value = g.rippleAge;
        g.netUniforms.uRippleAmp.value = g.rippleAmp;
        g.netMat.emissiveIntensity = 0.36 + g.rippleAmp * 0.85;
      } else if (g.netUniforms.uRippleAmp.value !== 0) {
        g.rippleAmp = 0;
        g.netUniforms.uRippleAmp.value = 0;
        g.netMat.emissiveIntensity = 0.36;
      }

      const timer = g.side === 'left' ? leftLampTimer : rightLampTimer;
      if (isHatTrick) {
        const phaseOffset = g.side === 'left' ? 0 : Math.PI;
        g.lampMat.emissiveIntensity = 1.4 + Math.abs(Math.sin(this.animTime * 22 + phaseOffset)) * 3.4;
      } else if (timer > 0) {
        const flash = 0.9 + Math.abs(Math.sin(this.animTime * 20)) * 3.2;
        g.lampMat.emissiveIntensity = flash;
        if (timer > maxLamp) {
          maxLamp = timer;
          activeLampX = g.group.position.x + (g.side === 'left' ? -1.0 : 1.0);
        }
      } else {
        g.lampMat.emissiveIntensity = 0.2;
      }
    }
    if (isHatTrick) {
      this.goalLampLight.color.setHex(Math.sin(this.animTime * 14) >= 0 ? 0xfacc15 : hatTrickAccentHex);
      this.goalLampLight.position.set(Math.sin(this.animTime * 4.8) * 8.5, 3.2, Math.cos(this.animTime * 3.2) * 3.0);
      this.goalLampLight.intensity = 8.5 + Math.sin(this.animTime * 24) * 3.0;
    } else {
      this.goalLampLight.color.setHex(leftGoalScored ? 0x38bdf8 : 0xef4444);
      this.goalLampLight.position.set(activeLampX, 1.8, 0);
      this.goalLampLight.intensity = maxLamp > 0 ? 6.5 + Math.sin(this.animTime * 24) * 3.0 : 0;
    }

    // 7. Update Pooled 3D Shockwave Rings (Flat Ice + Vertical Wall-Aligned) & Plasma Trail Rings
    for (const sw of this.shockwaves) {
      if (!sw.active) continue;
      sw.life -= dt;
      if (sw.life <= 0) {
        sw.active = false;
        sw.mesh.visible = false;
        continue;
      }
      const p = 1 - sw.life / sw.maxLife;
      const eased = 1 - Math.pow(1 - p, 3);
      sw.mesh.scale.setScalar(0.35 + eased * sw.maxScale);
      sw.mat.opacity = (1 - p) * 0.88;
    }

    for (const sw of this.wallShockwaves) {
      if (!sw.active) continue;
      sw.life -= dt;
      if (sw.life <= 0) {
        sw.active = false;
        sw.mesh.visible = false;
        continue;
      }
      const p = 1 - sw.life / sw.maxLife;
      const eased = 1 - Math.pow(1 - p, 3);
      sw.mesh.scale.setScalar(0.32 + eased * sw.maxScale);
      sw.mat.opacity = (1 - p) * 0.92;
    }

    for (const pr of this.plasmaTrailRings) {
      if (!pr.active) continue;
      pr.life -= dt;
      if (pr.life <= 0) {
        pr.active = false;
        pr.mesh.visible = false;
        continue;
      }
      const p = 1 - pr.life / pr.maxLife;
      const sc = 0.65 + p * 1.45;
      pr.mesh.scale.setScalar(sc);
      pr.mesh.position.y = 0.08 + p * 0.24;
      pr.mat.opacity = (1 - p) * 0.85;
    }

    // 8. Update 3D Ice-Shredding & Spark Particle Pool
    let anyDirty = false;
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      anyDirty = true;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        this.dummyObj.position.set(0, -10, 0);
        this.dummyObj.scale.set(0, 0, 0);
        this.dummyObj.updateMatrix();
        this.particleMesh.setMatrixAt(i, this.dummyObj.matrix);
        continue;
      }
      p.vy -= 11.5 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      if (p.y < 0.04) {
        p.y = 0.04;
        p.vy = -p.vy * 0.35;
        p.vx *= 0.72;
        p.vz *= 0.72;
      }
      p.rx += p.vrx * dt;
      p.ry += p.vry * dt;
      const frac = p.life / p.maxLife;
      const sc = p.size * Math.min(1, frac * 1.8);
      this.dummyObj.position.set(p.x, p.y, p.z);
      this.dummyObj.rotation.set(p.rx, p.ry, p.rz);
      this.dummyObj.scale.set(sc, sc, sc);
      this.dummyObj.updateMatrix();
      this.particleMesh.setMatrixAt(i, this.dummyObj.matrix);
    }
    if (anyDirty) {
      this.particleMesh.instanceMatrix.needsUpdate = true;
    }

    // 9. Update 3D Tumbling Confetti Cannon Particles
    let confettiDirty = false;
    for (let i = 0; i < MAX_CONFETTI; i++) {
      const c = this.confetti[i];
      if (!c.active) continue;
      confettiDirty = true;
      c.life -= dt;
      if (c.life <= 0) {
        c.active = false;
        this.dummyObj.position.set(0, -10, 0);
        this.dummyObj.scale.set(0, 0, 0);
        this.dummyObj.updateMatrix();
        this.confettiMesh.setMatrixAt(i, this.dummyObj.matrix);
        continue;
      }

      if (c.y > 0.045) {
        // Air drag + gentle gravity + sinusoidal fluttering descent
        const drag = Math.pow(0.28, dt);
        c.vx *= drag;
        c.vz *= drag;
        c.vy = Math.max(-2.15, c.vy - 7.8 * dt);
        c.flutterPhase += c.flutterFreq * dt;
        const flutterX = Math.cos(c.flutterPhase) * 1.15;
        const flutterZ = Math.sin(c.flutterPhase * 1.13) * 1.15;
        c.x += (c.vx + flutterX) * dt;
        c.y += c.vy * dt;
        c.z += (c.vz + flutterZ) * dt;
        c.rx += c.vrx * dt;
        c.ry += c.vry * dt;
        c.rz += c.vrz * dt;
        if (c.y <= 0.045) {
          c.y = 0.045;
          c.rx = Math.PI / 2;
          c.rz = 0;
          c.vx = 0;
          c.vy = 0;
          c.vz = 0;
        }
      }

      const fade = Math.min(1, c.life / 0.65);
      this.dummyObj.position.set(c.x, c.y, c.z);
      this.dummyObj.rotation.set(c.rx, c.ry, c.rz);
      this.dummyObj.scale.set(c.scaleX * fade, c.scaleY * fade, 1);
      this.dummyObj.updateMatrix();
      this.confettiMesh.setMatrixAt(i, this.dummyObj.matrix);
    }
    if (confettiDirty) {
      this.confettiMesh.instanceMatrix.needsUpdate = true;
    }

    // 10. Update Stadium Firework Rockets, Glowing Trails & Secondary Crackle Sparks
    if (this.fireworkRockets.length > 0) {
      for (let i = this.fireworkRockets.length - 1; i >= 0; i--) {
        const r = this.fireworkRockets[i];
        r.vy -= 5.2 * dt;
        r.x += r.vx * dt;
        r.y += r.vy * dt;
        r.z += r.vz * dt;
        r.trailAccum += dt;
        if (r.trailAccum >= 0.025) {
          r.trailAccum = 0;
          this.spawnFireworkSpark(
            r.x,
            r.y,
            r.z,
            (Math.random() - 0.5) * 0.9,
            -1.4 - Math.random() * 0.8,
            (Math.random() - 0.5) * 0.9,
            0xfef08a,
            0.34,
            0.65,
            0.9,
            1.6,
            false,
            false,
          );
        }
        if (r.y >= r.targetY || r.vy <= 1.2) {
          this.explodeFirework(r);
          this.fireworkRockets.splice(i, 1);
        }
      }
    }

    let fwDirty = false;
    for (let i = 0; i < MAX_FIREWORK_SPARKS; i++) {
      const s = this.fireworkSparks[i];
      if (!s.active) continue;
      fwDirty = true;
      s.life -= dt;
      if (s.life <= 0) {
        s.active = false;
        // Secondary crackle sub-sparks on dying primary starburst sparks
        if (s.canCrackle) {
          s.canCrackle = false;
          for (let k = 0; k < 2; k++) {
            const ang = Math.random() * Math.PI * 2;
            const spd = 1.6 + Math.random() * 1.9;
            this.spawnFireworkSpark(
              s.x,
              s.y,
              s.z,
              Math.cos(ang) * spd,
              0.8 + Math.random() * 1.5,
              Math.sin(ang) * spd,
              0xffffff,
              0.28 + Math.random() * 0.16,
              0.55,
              0.92,
              4.2,
              true,
              false,
            );
          }
        }
        this.dummyObj.position.set(0, -20, 0);
        this.dummyObj.scale.set(0, 0, 0);
        this.dummyObj.updateMatrix();
        this.fireworkMesh.setMatrixAt(i, this.dummyObj.matrix);
        continue;
      }

      const dragMul = Math.pow(s.drag, dt * 60);
      s.vx *= dragMul;
      s.vy = s.vy * dragMul - s.gravity * dt;
      s.vz *= dragMul;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.z += s.vz * dt;

      const frac = s.life / s.maxLife;
      const flicker = s.twinkle ? 0.55 + Math.abs(Math.sin(this.animTime * 42 + i)) * 0.65 : 1.0;
      const sc = s.size * Math.min(1, frac * 1.65) * flicker;
      this.dummyObj.position.set(s.x, s.y, s.z);
      this.dummyObj.rotation.set(this.animTime * 3 + i, this.animTime * 2, 0);
      this.dummyObj.scale.set(sc, sc * 1.35, sc);
      this.dummyObj.updateMatrix();
      this.fireworkMesh.setMatrixAt(i, this.dummyObj.matrix);
    }
    if (fwDirty) {
      this.fireworkMesh.instanceMatrix.needsUpdate = true;
    }

    // 11. Subtle pulse on Level Editor selection ring
    if (this.editorOverlayGroup.visible && this.editorSelectRing.visible) {
      this.editorSelectRingMat.opacity = 0.72 + Math.sin(this.animTime * 7.5) * 0.24;
    }
  }
}
