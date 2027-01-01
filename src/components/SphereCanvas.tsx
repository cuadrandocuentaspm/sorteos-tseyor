'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import type { DrawStatus, SpinMode } from '@/lib/types';

export interface RemoteCrankState {
  angle: number;
  velocity: number;
  updatedAt: number;
}

export interface SphereCanvasProps {
  minNum: number;
  maxNum: number;
  excludedNumbers?: number[];
  status: DrawStatus | 'idle';
  spinMode: SpinMode;
  bafflesEnabled?: boolean;
  winnerNum: number | null;
  animationStartMs: number | null;
  animationDurationMs?: number;
  serverTimeOffsetMs?: number;
  interactive?: boolean;
  remoteCrankState?: RemoteCrankState | null;
  onCrankChange?: (angle: number, velocity: number) => void;
  onAnimationComplete?: () => void;
  compact?: boolean;
  showTutorialHint?: boolean;
}

interface MarbleBody {
  num: number;
  mesh: THREE.Mesh;
  pos: THREE.Vector3;
  prevPos: THREE.Vector3;
  vel: THREE.Vector3;
  angVel: THREE.Vector3;
  radius: number;
  isWinner: boolean;
}

interface ConfettiParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  shape: 'rect' | 'streamer' | 'circle';
  color: string;
  rotation: number;
  vRot: number;
  flip: number;
  vFlip: number;
  swayPhase: number;
  alpha: number;
}

const SPHERE_RADIUS = 2.25;
const CRANK_WHEEL_X = SPHERE_RADIUS + 1.18;
const CRANK_WHEEL_Y = 0;
const CRANK_WHEEL_Z = 0.22;
const GRAVITY = -110.0;
const BAFFLE_COUNT = 4;
const AUTO_TOTAL_TURNS_RAD = 7.5 * Math.PI * 2; // 7.5 full turns before extracting the ball
const RAIL_HALF_GAP = 0.13;
// Authentic TSEYOR palette + subtle celebratory gold
const CONFETTI_COLORS = ['#153E90', '#3B7DDD', '#9AB9E6', '#FFFFFF', '#60A5FA', '#FBBF24'];

// Pre-allocated reusable math buffers (no per-frame GC churn & zero sub-scaled calls)
const WORLD_UP = new THREE.Vector3(0, 1, 0);
const TMP_DIFF = new THREE.Vector3();
const TMP_NORMAL = new THREE.Vector3();
const TMP_REL_VEL = new THREE.Vector3();
const TMP_TANGENT = new THREE.Vector3();
const TMP_AXIS = new THREE.Vector3();
const TMP_ROLL_AXIS = new THREE.Vector3();
const TMP_FLOOR_NORMAL = new THREE.Vector3();
const TMP_QUAT = new THREE.Quaternion();
const TMP_REST_QUAT = new THREE.Quaternion();
const TMP_TARGET_QUAT_A = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, 0));
const TMP_TARGET_QUAT_B = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, Math.PI, 0));
const TMP_CAM_FORWARD = new THREE.Vector3(0, 0, 1);
const TMP_LOCAL_Z = new THREE.Vector3();
const TMP_BAFFLE_LOCAL = new THREE.Vector3();
const TMP_BAFFLE_VEL = new THREE.Vector3();
const TMP_TARGET_ANG = new THREE.Vector3();
const TMP_PROJ_CENTER = new THREE.Vector3();
const TMP_CRANK_PROJ = new THREE.Vector3();
const TMP_RAMP_POS = new THREE.Vector3();
const TMP_RAMP_DIR = new THREE.Vector3();
const WINNER_SCALE_VEC = new THREE.Vector3(2.35, 2.35, 2.35);
const HERO_POS = new THREE.Vector3(0.45, -0.75, 4.35);
const TMP_LEVITATE_POS = new THREE.Vector3();

// Strictly descending 12-point 3D sweeping S-chute with rounded forward-curving U-bends
const CHUTE_WAYPOINTS = [
  new THREE.Vector3(0, -2.26, 0.14),
  new THREE.Vector3(0, -2.62, 0.14),
  new THREE.Vector3(-0.68, -2.90, 0.16),
  new THREE.Vector3(-1.38, -3.14, 0.18),
  new THREE.Vector3(-1.58, -3.28, 0.34),
  new THREE.Vector3(-1.26, -3.44, 0.48),
  new THREE.Vector3(0, -3.72, 0.50),
  new THREE.Vector3(1.22, -3.96, 0.52),
  new THREE.Vector3(1.44, -4.12, 0.66),
  new THREE.Vector3(1.12, -4.28, 0.76),
  new THREE.Vector3(0.38, -4.50, 0.76),
  new THREE.Vector3(0, -4.56, 0.76),
];

const CHUTE_END_POS = CHUTE_WAYPOINTS[CHUTE_WAYPOINTS.length - 1];
const RAIL_CURVE = new THREE.CatmullRomCurve3(CHUTE_WAYPOINTS, false, 'centripetal', 0.5);

function getRailFrame(
  uRaw: number,
  outPos: THREE.Vector3,
  outTan: THREE.Vector3,
  outSide: THREE.Vector3,
  outNorm: THREE.Vector3
): void {
  const u = Math.max(0, Math.min(1, uRaw));
  RAIL_CURVE.getPointAt(u, outPos);
  RAIL_CURVE.getTangentAt(u, outTan);
  outSide.crossVectors(outTan, WORLD_UP);
  if (outSide.lengthSq() < 1e-4) {
    outSide.set(0, 0, -1);
  } else {
    outSide.normalize();
  }
  outNorm.crossVectors(outSide, outTan).normalize();
  if (outNorm.y < 0) {
    outNorm.negate();
  }
}

interface ChuteSample {
  t: number;
  u: number;
  s: number;
}

interface ChuteSimulation {
  samples: ChuteSample[];
  durationSec: number;
  rEff: number;
}

// Pre-integrated Newtonian rolling-sphere ODE along the 3D S-chute arc length
function buildChuteSimulation(marbleRadius: number): ChuteSimulation {
  const L = RAIL_CURVE.getLength();
  const rEff = Math.sqrt(Math.max(0.01, marbleRadius * marbleRadius - RAIL_HALF_GAP * RAIL_HALF_GAP));
  const inertiaFactor = 1 / (1 + 0.4 * ((marbleRadius * marbleRadius) / (rEff * rEff)));
  const CHUTE_GRAVITY = 72.0;
  const gMag = CHUTE_GRAVITY;
  const simDt = 0.005;

  const tanPrev = new THREE.Vector3();
  const tanNext = new THREE.Vector3();
  const samples: ChuteSample[] = [{ t: 0, u: 0, s: 0 }];

  let s = 0;
  let v = 0.65;
  let t = 0;

  for (let step = 0; step < 1200; step += 1) {
    const u = Math.max(0, Math.min(1, s / L));
    const tan = RAIL_CURVE.getTangentAt(u);
    RAIL_CURVE.getTangentAt(Math.max(0, u - 0.015), tanPrev);
    RAIL_CURVE.getTangentAt(Math.min(1, u + 0.015), tanNext);
    const kappa = tanNext.distanceTo(tanPrev) / (0.03 * L);

    const aGrav = inertiaFactor * gMag * -tan.y;
    const horiz = Math.sqrt(Math.max(0, 1 - tan.y * tan.y));
    const aRoll = -0.045 * gMag * horiz * (v >= 0 ? 1 : -1);
    const aTurn = -0.38 * kappa * v * Math.abs(v);

    v += (aGrav + aRoll + aTurn) * simDt;
    s += v * simDt;
    t += simDt;

    if (s >= L) {
      if (Math.abs(v) > 0.45) {
        s = L;
        v = -v * 0.22;
        samples.push({ t, u: 1, s: L });
      } else {
        samples.push({ t, u: 1, s: L });
        break;
      }
    } else if (s < 0) {
      s = 0;
      v = Math.max(0.2, Math.abs(v) * 0.2);
      samples.push({ t, u: 0, s: 0 });
    } else {
      samples.push({ t, u: s / L, s });
    }
  }

  return { samples, durationSec: Math.max(0.05, t), rEff };
}

function sampleChuteSim(sim: ChuteSimulation, simT: number): { u: number; s: number } {
  const { samples } = sim;
  if (simT <= 0) return { u: samples[0].u, s: samples[0].s };
  const last = samples[samples.length - 1];
  if (simT >= last.t) return { u: last.u, s: last.s };

  let lo = 0;
  let hi = samples.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (samples[mid].t <= simT) lo = mid;
    else hi = mid;
  }
  const a = samples[lo];
  const b = samples[hi];
  const alpha = Math.max(0, Math.min(1, (simT - a.t) / Math.max(1e-6, b.t - a.t)));
  return {
    u: a.u + (b.u - a.u) * alpha,
    s: a.s + (b.s - a.s) * alpha,
  };
}

function createMarbleTexture(num: number): THREE.CanvasTexture {
  const width = 256;
  const height = 128;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    // Clean ceramic white surface with subtle shading
    const bgGrad = ctx.createLinearGradient(0, 0, 0, height);
    bgGrad.addColorStop(0, '#f8fafc');
    bgGrad.addColorStop(0.5, '#ffffff');
    bgGrad.addColorStop(1, '#e2e8f0');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, width, height);

    // Subtle equatorial sheen band leaving broad white smooth zones between both numbered faces
    ctx.fillStyle = 'rgba(14, 165, 233, 0.065)';
    ctx.fillRect(0, height * 0.43, width, height * 0.14);

    // Two opposite numbered medallions (u = 0.25 -> +Z, u = 0.75 -> -Z)
    const label = String(num);
    const fontSize = label.length >= 3 ? 28 : label.length === 2 ? 36 : 40;
    const drawFace = (cx: number) => {
      const cy = height / 2;
      const r = 33;

      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fillStyle = '#0284c7';
      ctx.fill();

      ctx.beginPath();
      ctx.arc(cx, cy, r - 5, 0, Math.PI * 2);
      ctx.fillStyle = '#f8fafc';
      ctx.fill();

      ctx.fillStyle = '#082f49';
      ctx.font = `800 ${fontSize}px system-ui, -apple-system, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, cx, cy + 2);
    };

    drawFace(width * 0.25);
    drawFace(width * 0.75);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

function createDrumRoughnessTexture(): THREE.CanvasTexture {
  const width = 256;
  const height = 128;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    ctx.fillStyle = 'rgb(175, 175, 175)';
    ctx.fillRect(0, 0, width, height);

    // Fine frosted micro-stipple pattern for realistic interior acrylic roughness
    let seed = 1337;
    const nextRand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    for (let i = 0; i < 4200; i += 1) {
      const x = nextRand() * width;
      const y = nextRand() * height;
      const r = 0.6 + nextRand() * 1.4;
      const v = Math.floor(120 + nextRand() * 110);
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      ctx.fillRect(x, y, r, r);
    }

    // Subtle frosted meridian grain bands
    ctx.fillStyle = 'rgba(215, 215, 215, 0.25)';
    for (let x = 0; x < width; x += 32) {
      ctx.fillRect(x, 0, 2, height);
    }
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(3, 2);
  texture.needsUpdate = true;
  return texture;
}

export default function SphereCanvas({
  minNum,
  maxNum,
  excludedNumbers = [],
  status,
  spinMode,
  bafflesEnabled = true,
  winnerNum,
  animationStartMs,
  animationDurationMs = 5600,
  serverTimeOffsetMs = 0,
  interactive = false,
  remoteCrankState = null,
  onCrankChange,
  onAnimationComplete,
  compact = false,
  showTutorialHint = true,
}: SphereCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const confettiCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const crankHintElRef = useRef<HTMLDivElement | null>(null);
  const confettiParticlesRef = useRef<ConfettiParticle[]>([]);
  const confettiRafRef = useRef<number>(0);
  const lastConfettiDrawRef = useRef<string | null>(null);
  const [webglFailed, setWebglFailed] = useState(false);
  const [hasDragged, setHasDragged] = useState(false);

  const poolKey = useMemo(() => {
    const excludedSet = new Set(excludedNumbers);
    const list: number[] = [];
    const safeMin = Math.max(0, Math.floor(minNum));
    const safeMax = Math.max(safeMin + 1, Math.min(safeMin + 199, Math.floor(maxNum)));
    for (let n = safeMin; n <= safeMax; n += 1) {
      if (!excludedSet.has(n)) list.push(n);
    }
    return list.join(',');
  }, [minNum, maxNum, excludedNumbers]);

  const eligibleCount = useMemo(() => (poolKey ? poolKey.split(',').length : 0), [poolKey]);

  const launchConfetti = () => {
    const canvas = confettiCanvasRef.current;
    if (!canvas) return;
    const width = canvas.clientWidth || canvas.width || 600;
    const height = canvas.clientHeight || canvas.height || 460;
    canvas.width = width;
    canvas.height = height;

    const spawnBurst = (
      count: number,
      ox: number,
      oy: number,
      spread: number,
      minSpeed: number,
      maxSpeed: number
    ) => {
      const shapes: Array<'rect' | 'streamer' | 'circle'> = ['rect', 'streamer', 'circle'];
      for (let i = 0; i < count; i += 1) {
        const angle = -Math.PI * 0.5 + (Math.random() - 0.5) * spread;
        const speed = minSpeed + Math.random() * (maxSpeed - minSpeed);
        confettiParticlesRef.current.push({
          x: ox + (Math.random() - 0.5) * 38,
          y: oy + (Math.random() - 0.5) * 16,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 1.2,
          size: 5.5 + Math.random() * 6.5,
          shape: shapes[i % shapes.length],
          color: CONFETTI_COLORS[Math.floor(Math.random() * CONFETTI_COLORS.length)],
          rotation: Math.random() * Math.PI * 2,
          vRot: (Math.random() - 0.5) * 0.22,
          flip: Math.random() * Math.PI * 2,
          vFlip: 0.08 + Math.random() * 0.14,
          swayPhase: Math.random() * Math.PI * 2,
          alpha: 1,
        });
      }
    };

    // Wave 1: abundant main fan burst from the showcase vitrine (140 particles)
    confettiParticlesRef.current = [];
    spawnBurst(140, width * 0.5, height * 0.62, Math.PI * 1.25, 3.8, 8.6);
    let wave2Fired = false;
    let wave3Fired = false;

    cancelAnimationFrame(confettiRafRef.current);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const started = performance.now();
    const step = (now: number) => {
      const elapsed = now - started;

      // Wave 2: twin side bursts during levitation (~650ms later)
      if (!wave2Fired && elapsed >= 650) {
        wave2Fired = true;
        spawnBurst(50, width * 0.2, height * 0.58, Math.PI * 0.9, 3.4, 7.2);
        spawnBurst(50, width * 0.8, height * 0.58, Math.PI * 0.9, 3.4, 7.2);
      }

      // Wave 3: celebratory finale shower while the ball centers & zooms (~1850ms later)
      if (!wave3Fired && elapsed >= 1850) {
        wave3Fired = true;
        spawnBurst(45, width * 0.35, height * 0.35, Math.PI * 1.05, 2.4, 5.8);
        spawnBurst(45, width * 0.65, height * 0.35, Math.PI * 1.05, 2.4, 5.8);
      }

      ctx.clearRect(0, 0, canvas.width, canvas.height);

      let alive = 0;
      for (let i = 0; i < confettiParticlesRef.current.length; i += 1) {
        const p = confettiParticlesRef.current[i];
        p.vy += 0.088; // graceful floating descent throughout levitation + reveal
        p.vx *= 0.988;
        p.x += p.vx + Math.sin(elapsed * 0.004 + p.swayPhase) * 0.48;
        p.y += p.vy;
        p.rotation += p.vRot;
        p.flip += p.vFlip;

        if (elapsed > 4800) {
          p.alpha = Math.max(0, 1 - (elapsed - 4800) / 1800);
        }
        if (p.alpha > 0.02 && p.y < canvas.height + 28) {
          alive += 1;
          ctx.save();
          ctx.globalAlpha = p.alpha;
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rotation);
          ctx.scale(Math.max(0.18, Math.abs(Math.cos(p.flip))), 1);
          ctx.fillStyle = p.color;
          if (p.shape === 'circle') {
            ctx.beginPath();
            ctx.arc(0, 0, p.size * 0.42, 0, Math.PI * 2);
            ctx.fill();
          } else if (p.shape === 'streamer') {
            ctx.fillRect(-p.size * 0.95, -p.size * 0.2, p.size * 1.9, p.size * 0.4);
          } else {
            ctx.fillRect(-p.size * 0.52, -p.size * 0.34, p.size * 1.04, p.size * 0.68);
          }
          ctx.restore();
        }
      }

      if (alive > 0 && elapsed < 6800) {
        confettiRafRef.current = requestAnimationFrame(step);
      } else {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
      }
    };
    confettiRafRef.current = requestAnimationFrame(step);
  };

  useEffect(() => {
    return () => cancelAnimationFrame(confettiRafRef.current);
  }, []);

  const livePropsRef = useRef({
    status,
    spinMode,
    bafflesEnabled,
    winnerNum,
    animationStartMs,
    animationDurationMs,
    serverTimeOffsetMs,
    interactive,
    remoteCrankState,
    onCrankChange,
    onAnimationComplete,
  });

  useEffect(() => {
    livePropsRef.current = {
      status,
      spinMode,
      bafflesEnabled,
      winnerNum,
      animationStartMs,
      animationDurationMs,
      serverTimeOffsetMs,
      interactive,
      remoteCrankState,
      onCrankChange,
      onAnimationComplete,
    };
  }, [
    status,
    spinMode,
    bafflesEnabled,
    winnerNum,
    animationStartMs,
    animationDurationMs,
    serverTimeOffsetMs,
    interactive,
    remoteCrankState,
    onCrankChange,
    onAnimationComplete,
  ]);

  const canDrag =
    interactive &&
    spinMode === 'manual' &&
    animationStartMs === null &&
    (status === 'running' || status === 'idle' || status === 'draft');

  const shouldShowHint = showTutorialHint && canDrag && !hasDragged;

  // CRITICAL: Depend ONLY on [poolKey] (string) so periodic poll refreshes NEVER tear down & rebuild the scene!
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const numbers = poolKey
      ? poolKey.split(',').map((s) => Number.parseInt(s, 10)).filter((n) => Number.isFinite(n))
      : [];

    let disposed = false;
    let rafId = 0;
    let renderer: THREE.WebGLRenderer | null = null;
    const textureCache = new Map<number, THREE.CanvasTexture>();
    const geometriesToDispose: THREE.BufferGeometry[] = [];
    const materialsToDispose: THREE.Material[] = [];

    const handleContextLost = (e: Event) => {
      e.preventDefault();
      if (!disposed) setWebglFailed(true);
    };

    try {
      const scene = new THREE.Scene();

      // Straight-on symmetrical frontal camera (drum + chute upright, crank wheel clearly face-on to the right)
      const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 100);
      camera.position.set(0.45, -0.95, 11.8);
      camera.lookAt(0.45, -1.15, 0);

      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        preserveDrawingBuffer: true,
        powerPreference: 'high-performance',
      });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.14;
      renderer.domElement.style.display = 'block';
      renderer.domElement.style.width = '100%';
      renderer.domElement.style.height = '100%';
      renderer.domElement.style.touchAction = 'none';
      renderer.domElement.addEventListener('webglcontextlost', handleContextLost, false);

      container.innerHTML = '';
      container.appendChild(renderer.domElement);

      // Studio lighting tailored for translucent blue glass + glossy ceramic marbles
      scene.add(new THREE.HemisphereLight(0xe0f2fe, 0x0c2d57, 1.45));

      const keyLight = new THREE.DirectionalLight(0xffffff, 2.25);
      keyLight.position.set(4.5, 6.5, 9);
      scene.add(keyLight);

      const rimLight = new THREE.DirectionalLight(0x38bdf8, 1.55);
      rimLight.position.set(-6, 3, -4);
      scene.add(rimLight);

      const bottomFill = new THREE.DirectionalLight(0x7dd3fc, 0.95);
      bottomFill.position.set(0, -6, 6);
      scene.add(bottomFill);

      // --- Shared materials ---
      const metalMat = new THREE.MeshStandardMaterial({
        color: 0xdbeafe,
        roughness: 0.24,
        metalness: 0.86,
      });
      const darkMetalMat = new THREE.MeshStandardMaterial({
        color: 0x1e293b,
        roughness: 0.42,
        metalness: 0.72,
      });
      const accentRingMat = new THREE.MeshStandardMaterial({
        color: 0x38bdf8,
        emissive: 0x0284c7,
        emissiveIntensity: 0.3,
        roughness: 0.22,
        metalness: 0.45,
      });
      const gripMat = new THREE.MeshStandardMaterial({
        color: 0x38bdf8,
        emissive: 0x0284c7,
        emissiveIntensity: 0.42,
        roughness: 0.2,
        metalness: 0.16,
      });
      materialsToDispose.push(metalMat, darkMetalMat, accentRingMat, gripMat);

      // --- Rotating drum group around Z axis (NO exterior cage!) ---
      const drumGroup = new THREE.Group();
      scene.add(drumGroup);

      // Translucent blue glass sphere (no transmission for fast mobile WebGL)
      const sphereGeo = new THREE.SphereGeometry(SPHERE_RADIUS, 44, 32);
      geometriesToDispose.push(sphereGeo);
      const sphereMat = new THREE.MeshPhysicalMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.21,
        roughness: 0.14,
        metalness: 0.06,
        clearcoat: 0.85,
        clearcoatRoughness: 0.12,
        depthWrite: false,
        side: THREE.FrontSide,
      });
      materialsToDispose.push(sphereMat);
      const sphereMesh = new THREE.Mesh(sphereGeo, sphereMat);
      sphereMesh.renderOrder = 3;
      drumGroup.add(sphereMesh);

      const drumRoughnessTex = createDrumRoughnessTexture();
      const innerSphereMat = new THREE.MeshStandardMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.13,
        roughness: 0.68,
        roughnessMap: drumRoughnessTex,
        bumpMap: drumRoughnessTex,
        bumpScale: 0.018,
        depthWrite: false,
        side: THREE.BackSide,
      });
      materialsToDispose.push(innerSphereMat);
      const innerSphereMesh = new THREE.Mesh(sphereGeo, innerSphereMat);
      innerSphereMesh.renderOrder = 0;
      drumGroup.add(innerSphereMesh);

      // Subtle inner rim highlight ring facing forward (acrylic seam, NOT a cage)
      const seamGeo = new THREE.TorusGeometry(SPHERE_RADIUS + 0.015, 0.02, 12, 72);
      geometriesToDispose.push(seamGeo);
      const seamMat = new THREE.MeshBasicMaterial({
        color: 0xbae6fd,
        transparent: true,
        opacity: 0.3,
        depthWrite: false,
      });
      materialsToDispose.push(seamMat);
      drumGroup.add(new THREE.Mesh(seamGeo, seamMat));

      // 4 sleek, low-profile rounded capsule-ribs flush inside the sphere (45°, 135°, 225°, 315°)
      // Rounded crest prevents marbles from ever perching on top under pure gravity (no artificial nudge needed)
      const baffleGroup = new THREE.Group();
      drumGroup.add(baffleGroup);

      const BAFFLE_ARC_R = SPHERE_RADIUS - 0.11; // 2.14
      const BAFFLE_TUBE_R = 0.095;
      const BAFFLE_HALF_PHI = 0.46;
      const BAFFLE_END_Z = BAFFLE_ARC_R * Math.sin(BAFFLE_HALF_PHI); // ~0.95

      const arcPts: THREE.Vector3[] = [];
      for (let s = 0; s <= 16; s += 1) {
        const phi = -BAFFLE_HALF_PHI + (s / 16) * BAFFLE_HALF_PHI * 2;
        arcPts.push(new THREE.Vector3(BAFFLE_ARC_R * Math.cos(phi), 0, BAFFLE_ARC_R * Math.sin(phi)));
      }
      const baffleTubeGeo = new THREE.TubeGeometry(
        new THREE.CatmullRomCurve3(arcPts),
        24,
        BAFFLE_TUBE_R,
        14,
        false
      );
      const baffleCapGeo = new THREE.SphereGeometry(BAFFLE_TUBE_R, 12, 10);
      geometriesToDispose.push(baffleTubeGeo, baffleCapGeo);

      const baffleMat = new THREE.MeshStandardMaterial({
        color: 0x7dd3fc,
        transparent: true,
        opacity: 0.48,
        roughness: 0.36,
        metalness: 0.12,
        bumpMap: drumRoughnessTex,
        bumpScale: 0.008,
      });
      materialsToDispose.push(baffleMat);

      // 4 contoured crescent scoop baffles (45°, 135°, 225°, 315°) anchored at the inner glass wall
      const SCOOP_HALF_DEPTH = 1.05;
      const SCOOP_OUTER_R = SPHERE_RADIUS - 0.03;
      const SCOOP_MAX_DEPTH = 0.4;
      const SCOOP_HALF_THICK = 0.045;
      const scoopShape = new THREE.Shape();
      const scoopSteps = 16;
      for (let s = 0; s <= scoopSteps; s += 1) {
        const z = -SCOOP_HALF_DEPTH + (s / scoopSteps) * SCOOP_HALF_DEPTH * 2;
        const rOut = Math.sqrt(Math.max(0.1, SCOOP_OUTER_R * SCOOP_OUTER_R - z * z));
        if (s === 0) scoopShape.moveTo(z, rOut);
        else scoopShape.lineTo(z, rOut);
      }
      for (let s = scoopSteps; s >= 0; s -= 1) {
        const z = -SCOOP_HALF_DEPTH + (s / scoopSteps) * SCOOP_HALF_DEPTH * 2;
        const t = z / SCOOP_HALF_DEPTH;
        const rOut = Math.sqrt(Math.max(0.1, SCOOP_OUTER_R * SCOOP_OUTER_R - z * z));
        const rIn = rOut - (0.02 + 0.38 * (1 - t * t));
        scoopShape.lineTo(z, rIn);
      }
      scoopShape.closePath();

      const scoopGeo = new THREE.ExtrudeGeometry(scoopShape, {
        depth: 0.075,
        bevelEnabled: true,
        bevelSize: 0.012,
        bevelThickness: 0.012,
        bevelSegments: 2,
        curveSegments: 12,
      });
      scoopGeo.translate(0, 0, -0.0375);
      // Map (u = z_drum, v = r_drum, w = thickness) -> (x = r_drum - SCOOP_OUTER_R, y = -thickness, z = -z_drum)
      scoopGeo.rotateY(Math.PI * 0.5);
      scoopGeo.rotateZ(-Math.PI * 0.5);
      scoopGeo.translate(-SCOOP_OUTER_R, 0, 0);
      geometriesToDispose.push(scoopGeo);

      const scoopAngles: number[] = [];
      const scoopMeshes: THREE.Mesh[] = [];
      for (let i = 0; i < BAFFLE_COUNT; i += 1) {
        const theta = (i / BAFFLE_COUNT) * Math.PI * 2 + Math.PI * 0.25;
        scoopAngles.push(theta);
        const scoopPivot = new THREE.Group();
        scoopPivot.rotation.z = theta;
        const scoopMesh = new THREE.Mesh(scoopGeo, baffleMat);
        scoopMesh.position.set(SCOOP_OUTER_R, 0, 0);
        scoopMesh.scale.x = 0.01;
        scoopMesh.visible = false;
        scoopPivot.add(scoopMesh);
        baffleGroup.add(scoopPivot);
        scoopMeshes.push(scoopMesh);
      }

      // 4 alternating rounded capsule-ribs (0°, 90°, 180°, 270°) — 8 retractable baffles total
      const endX = BAFFLE_ARC_R * Math.cos(BAFFLE_HALF_PHI);
      const ribAngles: number[] = [];
      const bafflePivots: THREE.Group[] = [];
      for (let i = 0; i < BAFFLE_COUNT; i += 1) {
        const theta = (i / BAFFLE_COUNT) * Math.PI * 2;
        ribAngles.push(theta);
        const ribPivot = new THREE.Group();
        ribPivot.rotation.z = theta;
        ribPivot.visible = false;
        ribPivot.add(new THREE.Mesh(baffleTubeGeo, baffleMat));
        const capA = new THREE.Mesh(baffleCapGeo, baffleMat);
        capA.position.set(endX, 0, -BAFFLE_END_Z);
        const capB = new THREE.Mesh(baffleCapGeo, baffleMat);
        capB.position.set(endX, 0, BAFFLE_END_Z);
        ribPivot.add(capA, capB);
        baffleGroup.add(ribPivot);
        bafflePivots.push(ribPivot);
      }

      // 8 subtle low-profile frosted traction micro-ribs hugging the inner curved wall
      const ribGeo = new THREE.TorusGeometry(SPHERE_RADIUS - 0.045, 0.016, 6, 20, 0.9);
      ribGeo.rotateZ(-0.45);
      ribGeo.rotateX(Math.PI * 0.5);
      geometriesToDispose.push(ribGeo);
      const ribMat = new THREE.MeshStandardMaterial({
        color: 0xbae6fd,
        transparent: true,
        opacity: 0.22,
        roughness: 0.72,
        metalness: 0.05,
        depthWrite: false,
      });
      materialsToDispose.push(ribMat);
      for (let i = 0; i < 8; i += 1) {
        const rib = new THREE.Mesh(ribGeo, ribMat);
        rib.rotation.z = (i / 8) * Math.PI * 2 + Math.PI / 8;
        baffleGroup.add(rib);
      }

      // --- Right-side drive shaft connecting drum cleanly to the front-facing crank wheel ---
      const driveShaftGeo = new THREE.CylinderGeometry(0.085, 0.085, 1.24, 18);
      geometriesToDispose.push(driveShaftGeo);
      const driveShaft = new THREE.Mesh(driveShaftGeo, metalMat);
      driveShaft.rotation.z = Math.PI / 2;
      driveShaft.position.set(SPHERE_RADIUS + 0.56, 0, 0.08);
      scene.add(driveShaft);

      const gearBoxGeo = new THREE.CylinderGeometry(0.24, 0.24, 0.28, 24);
      geometriesToDispose.push(gearBoxGeo);
      const gearBox = new THREE.Mesh(gearBoxGeo, darkMetalMat);
      gearBox.rotation.x = Math.PI / 2;
      gearBox.position.set(CRANK_WHEEL_X, CRANK_WHEEL_Y, 0.08);
      scene.add(gearBox);

      // --- FRONT-FACING Right-Hand Crank Wheel (rotates 360° in the X-Y screen plane, 1:1 with drum!) ---
      const crankWheelGroup = new THREE.Group();
      crankWheelGroup.position.set(CRANK_WHEEL_X, CRANK_WHEEL_Y, CRANK_WHEEL_Z);
      scene.add(crankWheelGroup);

      // Outer brushed ring + subtle sky accent ring
      const wheelRingGeo = new THREE.TorusGeometry(0.95, 0.075, 16, 48);
      const wheelRimGeo = new THREE.TorusGeometry(0.95, 0.025, 12, 48);
      geometriesToDispose.push(wheelRingGeo, wheelRimGeo);
      crankWheelGroup.add(new THREE.Mesh(wheelRingGeo, metalMat));
      const wheelRim = new THREE.Mesh(wheelRimGeo, accentRingMat);
      wheelRim.position.z = 0.075;
      crankWheelGroup.add(wheelRim);

      // Center hub cap
      const wheelHubGeo = new THREE.CylinderGeometry(0.18, 0.2, 0.16, 24);
      geometriesToDispose.push(wheelHubGeo);
      const wheelHub = new THREE.Mesh(wheelHubGeo, metalMat);
      wheelHub.rotation.x = Math.PI / 2;
      crankWheelGroup.add(wheelHub);

      // Radial crank spoke + protruding sky-blue handle grip toward viewer (+Z)
      const spokeGeo = new THREE.BoxGeometry(0.14, 0.96, 0.1);
      geometriesToDispose.push(spokeGeo);
      const spoke = new THREE.Mesh(spokeGeo, metalMat);
      spoke.position.set(0, 0.48, 0.02);
      crankWheelGroup.add(spoke);

      const gripGeo = new THREE.CylinderGeometry(0.145, 0.125, 0.56, 24);
      geometriesToDispose.push(gripGeo);
      const grip = new THREE.Mesh(gripGeo, gripMat);
      grip.rotation.x = Math.PI / 2;
      grip.position.set(0, 0.95, 0.34);
      crankWheelGroup.add(grip);

      // Small counterweight spoke opposite the handle for balanced silhouette
      const oppSpokeGeo = new THREE.BoxGeometry(0.1, 0.92, 0.06);
      geometriesToDispose.push(oppSpokeGeo);
      const oppSpoke = new THREE.Mesh(oppSpokeGeo, darkMetalMat);
      oppSpoke.position.set(0, -0.46, 0);
      crankWheelGroup.add(oppSpoke);

      // --- Realistic grounded stand frame (left axle bearing + bolted foot flanges + TSEYOR plaque) ---
      const chromeMat = new THREE.MeshStandardMaterial({
        color: 0xe2e8f0,
        roughness: 0.16,
        metalness: 0.92,
      });
      materialsToDispose.push(chromeMat);

      const LEFT_POST_X = -SPHERE_RADIUS - 0.42;
      const RIGHT_POST_X = CRANK_WHEEL_X;
      const BASE_TOP_Y = -4.86;

      const standPostGeo = new THREE.CylinderGeometry(0.088, 0.115, 4.92, 20);
      const flangeGeo = new THREE.CylinderGeometry(0.24, 0.28, 0.1, 24);
      const bearingGeo = new THREE.CylinderGeometry(0.22, 0.22, 0.28, 24);
      const leftAxleGeo = new THREE.CylinderGeometry(0.085, 0.085, 0.56, 18);
      const leftCapGeo = new THREE.CylinderGeometry(0.16, 0.18, 0.12, 20);
      geometriesToDispose.push(standPostGeo, flangeGeo, bearingGeo, leftAxleGeo, leftCapGeo);

      // Left upright post + bolted foot flange
      const leftPost = new THREE.Mesh(standPostGeo, darkMetalMat);
      leftPost.position.set(LEFT_POST_X, -2.4, 0.04);
      scene.add(leftPost);

      const leftFlange = new THREE.Mesh(flangeGeo, chromeMat);
      leftFlange.position.set(LEFT_POST_X, BASE_TOP_Y + 0.04, 0.04);
      scene.add(leftFlange);

      // Left bearing housing + solid horizontal axle connecting left post straight into the blue sphere!
      const leftBearingHousing = new THREE.Mesh(bearingGeo, darkMetalMat);
      leftBearingHousing.rotation.x = Math.PI / 2;
      leftBearingHousing.position.set(LEFT_POST_X, 0, 0.04);
      scene.add(leftBearingHousing);

      const leftAxle = new THREE.Mesh(leftAxleGeo, chromeMat);
      leftAxle.rotation.z = Math.PI / 2;
      leftAxle.position.set(-SPHERE_RADIUS - 0.18, 0, 0.04);
      scene.add(leftAxle);

      const leftHubCap = new THREE.Mesh(leftCapGeo, chromeMat);
      leftHubCap.rotation.z = Math.PI / 2;
      leftHubCap.position.set(-SPHERE_RADIUS + 0.02, 0, 0.04);
      scene.add(leftHubCap);

      // Right upright post + bolted foot flange
      const rightPost = new THREE.Mesh(standPostGeo, darkMetalMat);
      rightPost.position.set(RIGHT_POST_X, -2.4, 0.04);
      scene.add(rightPost);

      const rightFlange = new THREE.Mesh(flangeGeo, chromeMat);
      rightFlange.position.set(RIGHT_POST_X, BASE_TOP_Y + 0.04, 0.04);
      scene.add(rightFlange);

      // Heavy pedestal baseplate spanning securely under posts, chute pillars, and vitrine
      const baseWidth = RIGHT_POST_X - LEFT_POST_X + 0.96;
      const baseCenterX = (RIGHT_POST_X + LEFT_POST_X) * 0.5;
      const baseGeo = new THREE.BoxGeometry(baseWidth, 0.24, 2.3);
      geometriesToDispose.push(baseGeo);
      const baseMesh = new THREE.Mesh(baseGeo, darkMetalMat);
      baseMesh.position.set(baseCenterX, -4.98, 0.35);
      scene.add(baseMesh);

      // Subtle chrome trim bar along the front edge of the baseplate
      const trimGeo = new THREE.BoxGeometry(baseWidth + 0.04, 0.05, 0.06);
      geometriesToDispose.push(trimGeo);
      const trimBar = new THREE.Mesh(trimGeo, accentRingMat);
      trimBar.position.set(baseCenterX, -4.87, 1.51);
      scene.add(trimBar);

      // Official Sello de TSEYOR watermark centered gracefully behind the translucent glass drum
      const sealTex = new THREE.TextureLoader().load('/sello-tseyor.png');
      sealTex.colorSpace = THREE.SRGBColorSpace;
      const sealMat = new THREE.MeshBasicMaterial({
        map: sealTex,
        transparent: true,
        opacity: 0.25,
        depthWrite: false,
      });
      const sealGeo = new THREE.CircleGeometry(1.78, 48);
      geometriesToDispose.push(sealGeo);
      materialsToDispose.push(sealMat);
      const sealBackdrop = new THREE.Mesh(sealGeo, sealMat);
      sealBackdrop.position.set(0, 0, -SPHERE_RADIUS - 0.55);
      sealBackdrop.renderOrder = -1;
      scene.add(sealBackdrop);

      // --- Double-sided ceramic marbles dimensions (computed first so rails fit tangentially) ---
      const count = numbers.length;
      const marbleRadius = Math.max(0.165, Math.min(0.32, 1.02 / Math.cbrt(Math.max(count, 8))));
      const chuteSim = buildChuteSimulation(marbleRadius);
      const railDrop = chuteSim.rEff + 0.036;

      // --- Realistic Curved 3D S-Chute with Banked Outer Guardrails Anchored to Baseplate ---
      const funnelMat = new THREE.MeshPhysicalMaterial({
        color: 0x3b7ddd,
        transparent: true,
        opacity: 0.34,
        roughness: 0.14,
        metalness: 0.15,
        clearcoat: 0.85,
        depthWrite: false,
      });
      materialsToDispose.push(funnelMat);

      // Machined collar ring + tapered exit funnel at the bottom of the blue sphere
      const collarGeo = new THREE.TorusGeometry(0.45, 0.055, 14, 32);
      geometriesToDispose.push(collarGeo);
      const collarMesh = new THREE.Mesh(collarGeo, chromeMat);
      collarMesh.rotation.x = Math.PI / 2;
      collarMesh.position.set(0, -SPHERE_RADIUS + 0.06, 0.14);
      scene.add(collarMesh);

      const funnelGeo = new THREE.CylinderGeometry(0.46, 0.32, 0.38, 28, 1, true);
      geometriesToDispose.push(funnelGeo);
      const funnelMesh = new THREE.Mesh(funnelGeo, funnelMat);
      funnelMesh.position.set(0, -SPHERE_RADIUS - 0.12, 0.14);
      scene.add(funnelMesh);

      // Build tangent-perpendicular twin chrome tubes from u=0.05 (under funnel) to u=1.0
      const railSamples = 72;
      const railAPts: THREE.Vector3[] = [];
      const railBPts: THREE.Vector3[] = [];
      const fPos = new THREE.Vector3();
      const fTan = new THREE.Vector3();
      const fSide = new THREE.Vector3();
      const fNorm = new THREE.Vector3();

      for (let i = 0; i <= railSamples; i += 1) {
        const u = 0.05 + (i / railSamples) * 0.95;
        getRailFrame(u, fPos, fTan, fSide, fNorm);
        railAPts.push(
          fPos.clone().addScaledVector(fNorm, -railDrop).addScaledVector(fSide, RAIL_HALF_GAP)
        );
        railBPts.push(
          fPos.clone().addScaledVector(fNorm, -railDrop).addScaledVector(fSide, -RAIL_HALF_GAP)
        );
      }

      const railAGeo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(railAPts), 96, 0.036, 12, false);
      const railBGeo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(railBPts), 96, 0.036, 12, false);
      geometriesToDispose.push(railAGeo, railBGeo);
      scene.add(new THREE.Mesh(railAGeo, chromeMat));
      scene.add(new THREE.Mesh(railBGeo, chromeMat));

      // Raised curved outer banking guardrails on both U-bends
      const leftGuardPts: THREE.Vector3[] = [];
      for (let i = 0; i <= 24; i += 1) {
        const u = 0.2 + (i / 24) * 0.24;
        getRailFrame(u, fPos, fTan, fSide, fNorm);
        leftGuardPts.push(
          fPos
            .clone()
            .addScaledVector(fSide, marbleRadius + 0.05)
            .addScaledVector(fNorm, 0.02)
        );
      }
      const leftGuardGeo = new THREE.TubeGeometry(
        new THREE.CatmullRomCurve3(leftGuardPts),
        48,
        0.028,
        10,
        false
      );
      geometriesToDispose.push(leftGuardGeo);
      scene.add(new THREE.Mesh(leftGuardGeo, chromeMat));

      const rightGuardPts: THREE.Vector3[] = [];
      for (let i = 0; i <= 24; i += 1) {
        const u = 0.62 + (i / 24) * 0.24;
        getRailFrame(u, fPos, fTan, fSide, fNorm);
        rightGuardPts.push(
          fPos
            .clone()
            .addScaledVector(fSide, -(marbleRadius + 0.05))
            .addScaledVector(fNorm, 0.02)
        );
      }
      const rightGuardGeo = new THREE.TubeGeometry(
        new THREE.CatmullRomCurve3(rightGuardPts),
        48,
        0.028,
        10,
        false
      );
      geometriesToDispose.push(rightGuardGeo);
      scene.add(new THREE.Mesh(rightGuardGeo, chromeMat));

      // 11 horizontal cross-ties aligned strictly along the rail's local side vector
      const crossTieGeo = new THREE.CylinderGeometry(0.022, 0.022, RAIL_HALF_GAP * 2 + 0.03, 10);
      geometriesToDispose.push(crossTieGeo);
      for (let i = 1; i <= 11; i += 1) {
        const u = 0.08 + (i / 12) * 0.88;
        getRailFrame(u, fPos, fTan, fSide, fNorm);
        const tie = new THREE.Mesh(crossTieGeo, darkMetalMat);
        tie.position.copy(fPos).addScaledVector(fNorm, -railDrop);
        tie.quaternion.setFromUnitVectors(WORLD_UP, fSide);
        scene.add(tie);
      }

      // 3 vertical brushed-steel support pillars anchoring the twin-tube rail squarely onto the baseplate!
      const addRailPillar = (px: number, topY: number, pz: number) => {
        const h = Math.max(0.2, topY - BASE_TOP_Y);
        const pGeo = new THREE.CylinderGeometry(0.048, 0.058, h, 16);
        const fGeo = new THREE.CylinderGeometry(0.14, 0.16, 0.07, 18);
        geometriesToDispose.push(pGeo, fGeo);
        const pillar = new THREE.Mesh(pGeo, chromeMat);
        pillar.position.set(px, BASE_TOP_Y + h * 0.5, pz);
        scene.add(pillar);
        const foot = new THREE.Mesh(fGeo, darkMetalMat);
        foot.position.set(px, BASE_TOP_Y + 0.03, pz);
        scene.add(foot);
      };

      // Left U-bend support, right U-bend support, and showcase cradle column
      addRailPillar(-1.58, -3.5, 0.34);
      addRailPillar(1.44, -4.34, 0.66);
      addRailPillar(0, -4.74, 0.76);

      // Showcase vitrine pedestal solidly resting on baseplate
      const cradleGeo = new THREE.CylinderGeometry(0.58, 0.68, 0.2, 36);
      geometriesToDispose.push(cradleGeo);
      const cradleMat = new THREE.MeshStandardMaterial({
        color: 0x153e90,
        emissive: 0x153e90,
        emissiveIntensity: 0.45,
        roughness: 0.2,
        metalness: 0.58,
      });
      materialsToDispose.push(cradleMat);
      const cradleMesh = new THREE.Mesh(cradleGeo, cradleMat);
      cradleMesh.position.set(0, -4.84, 0.76);
      scene.add(cradleMesh);

      const glassRimGeo = new THREE.TorusGeometry(0.6, 0.032, 12, 40);
      geometriesToDispose.push(glassRimGeo);
      const glassRimMesh = new THREE.Mesh(glassRimGeo, chromeMat);
      glassRimMesh.rotation.x = Math.PI / 2;
      glassRimMesh.position.set(0, -4.74, 0.76);
      scene.add(glassRimMesh);

      // --- Double-sided ceramic marbles ---
      const marbleGeo = new THREE.SphereGeometry(marbleRadius, 24, 18);
      geometriesToDispose.push(marbleGeo);

      const initProps = livePropsRef.current;
      const initiallyCompleted =
        (initProps.status === 'completed' || initProps.status === 'closed') &&
        initProps.winnerNum !== null;

      const marbles: MarbleBody[] = [];
      for (let i = 0; i < count; i += 1) {
        const num = numbers[i];
        const texture = createMarbleTexture(num);
        textureCache.set(num, texture);

        const mat = new THREE.MeshStandardMaterial({
          map: texture,
          roughness: 0.22,
          metalness: 0.05,
        });
        materialsToDispose.push(mat);

        const mesh = new THREE.Mesh(marbleGeo, mat);
        mesh.renderOrder = 2;

        const isInitWinner = initiallyCompleted && num === initProps.winnerNum;
        if (isInitWinner) {
          // Already completed on mount: place directly hovering in hero center showcase (never re-drops!)
          mesh.position.copy(HERO_POS);
          mesh.scale.copy(WINNER_SCALE_VEC);
          mesh.rotation.set(0, 0, 0);
        } else {
          const layerAngle = i * 2.39996;
          const dist =
            0.25 + Math.sqrt((i + 0.5) / Math.max(count, 1)) * (SPHERE_RADIUS - marbleRadius - 0.38);
          const px = Math.cos(layerAngle) * dist * 0.85;
          const pz = Math.sin(layerAngle) * dist * 0.68;
          const py =
            -Math.sqrt(Math.max(0, (SPHERE_RADIUS - marbleRadius - 0.2) ** 2 - px * px - pz * pz)) *
              0.72 +
            (i % 3) * 0.14;
          mesh.position.set(px, Math.min(py, -0.15), pz);
          // Seed with varied natural 3D orientations
          mesh.rotation.set((i * 1.1) % Math.PI, (i * 1.7) % (Math.PI * 2), (i * 0.6) % Math.PI);
        }
        scene.add(mesh);

        marbles.push({
          num,
          mesh,
          pos: mesh.position.clone(),
          prevPos: mesh.position.clone(),
          vel: new THREE.Vector3(0, 0, 0),
          angVel: new THREE.Vector3(0, 0, 0),
          radius: marbleRadius,
          isWinner: isInitWinner,
        });
      }

      // --- Drum spin, circular drag & extraction phase state ---
      let drumAngle = 0;
      let drumVel = 0;
      let idleStoppedSec = 0;
      let baffleDeploy = 0;
      let lastRemoteTs = 0;
      let isDragging = false;
      let dragAnchor: 'crank' | 'sphere' = 'crank';
      let lastDragAngle = 0;
      let pendingDragDelta = 0;
      let lastBroadcastMs = 0;
      let lastSentVel = 0;
      let animationCompletedFired = false;
      let lastAnimStartSeen: number | null = null;
      let prevAutoAngle = 0;
      let exitTumbleSeeded = false;
      let restQuatCaptured = false;
      let prevChuteS = 0;
      const contactFlags = new Uint8Array(marbles.length);

      const projectWorldPoint = (wx: number, wy: number, wz: number, buf: THREE.Vector3) => {
        const rect = renderer!.domElement.getBoundingClientRect();
        buf.set(wx, wy, wz).project(camera);
        return {
          x: rect.left + (buf.x * 0.5 + 0.5) * rect.width,
          y: rect.top + (-buf.y * 0.5 + 0.5) * rect.height,
        };
      };

      const onPointerDown = (e: PointerEvent) => {
        const p = livePropsRef.current;
        const allow =
          p.interactive &&
          p.spinMode === 'manual' &&
          p.animationStartMs === null &&
          (p.status === 'running' || p.status === 'idle' || p.status === 'draft');
        if (!allow) return;

        const drumPt = projectWorldPoint(0, 0, 0, TMP_PROJ_CENTER);
        const crankPt = projectWorldPoint(CRANK_WHEEL_X, CRANK_WHEEL_Y, CRANK_WHEEL_Z, TMP_CRANK_PROJ);
        const dDrum = Math.hypot(e.clientX - drumPt.x, e.clientY - drumPt.y);
        const dCrank = Math.hypot(e.clientX - crankPt.x, e.clientY - crankPt.y);

        dragAnchor = dCrank < dDrum * 0.85 ? 'crank' : 'sphere';
        const pivot = dragAnchor === 'crank' ? crankPt : drumPt;

        isDragging = true;
        setHasDragged(true);
        lastDragAngle = Math.atan2(e.clientY - pivot.y, e.clientX - pivot.x);
        pendingDragDelta = 0;
        renderer!.domElement.setPointerCapture(e.pointerId);
      };

      const onPointerMove = (e: PointerEvent) => {
        if (!isDragging) return;
        const pivot =
          dragAnchor === 'crank'
            ? projectWorldPoint(CRANK_WHEEL_X, CRANK_WHEEL_Y, CRANK_WHEEL_Z, TMP_CRANK_PROJ)
            : projectWorldPoint(0, 0, 0, TMP_PROJ_CENTER);

        const dx = e.clientX - pivot.x;
        const dy = e.clientY - pivot.y;
        const distFromPivot = Math.hypot(dx, dy);
        const angle = Math.atan2(dy, dx);

        let dTheta = angle - lastDragAngle;
        if (dTheta > Math.PI) dTheta -= Math.PI * 2;
        if (dTheta < -Math.PI) dTheta += Math.PI * 2;
        lastDragAngle = angle;

        // Smooth attenuation only very close to the exact center pixel so no sudden PI jump occurs
        const radiusWeight = Math.min(1, distFromPivot / 26);
        const clamped = THREE.MathUtils.clamp(dTheta * radiusWeight, -0.45, 0.45);
        pendingDragDelta = THREE.MathUtils.clamp(pendingDragDelta + clamped, -1.0, 1.0);
      };

      const onPointerUp = (e: PointerEvent) => {
        if (!isDragging) return;
        isDragging = false;
        try {
          renderer!.domElement.releasePointerCapture(e.pointerId);
        } catch {
          // ignore
        }
        if (livePropsRef.current.onCrankChange) {
          livePropsRef.current.onCrankChange(drumAngle, drumVel);
        }
      };

      renderer.domElement.addEventListener('pointerdown', onPointerDown);
      renderer.domElement.addEventListener('pointermove', onPointerMove);
      renderer.domElement.addEventListener('pointerup', onPointerUp);
      renderer.domElement.addEventListener('pointercancel', onPointerUp);

      const updateSize = () => {
        if (!container || !renderer) return;
        const w = container.clientWidth;
        const h = container.clientHeight;
        if (w <= 0 || h <= 0) return;
        camera.aspect = w / h;
        camera.position.z = w < 460 ? 14.4 : w < 640 ? 12.9 : 11.8;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h, false);
      };

      updateSize();
      const resizeObserver = new ResizeObserver(() => updateSize());
      resizeObserver.observe(container);

      let lastFrameTime = performance.now();

      const tick = (nowPerf: number) => {
        if (disposed || !renderer) return;
        rafId = requestAnimationFrame(tick);

        const dt = Math.min(0.033, Math.max(0.004, (nowPerf - lastFrameTime) / 1000));
        lastFrameTime = nowPerf;

        const props = livePropsRef.current;
        baffleGroup.visible = Boolean(props.bafflesEnabled);

        if (props.animationStartMs !== lastAnimStartSeen) {
          lastAnimStartSeen = props.animationStartMs;
          animationCompletedFired = false;
          exitTumbleSeeded = false;
          restQuatCaptured = false;
          prevAutoAngle = drumAngle;
          prevChuteS = 0;
        }

        // Apply remote crank sync for spectators/other moderators
        if (!isDragging && props.remoteCrankState && props.remoteCrankState.updatedAt > lastRemoteTs) {
          lastRemoteTs = props.remoteCrankState.updatedAt;
          drumAngle = THREE.MathUtils.lerp(drumAngle, props.remoteCrankState.angle, 0.55);
          drumVel = props.remoteCrankState.velocity;
        }

        const isRunning = props.status === 'running';
        const isAutoRunning = isRunning && props.spinMode === 'auto';
        const isExtracting =
          isRunning && props.animationStartMs !== null && props.winnerNum !== null;
        const isCompleted =
          (props.status === 'completed' || props.status === 'closed') &&
          props.winnerNum !== null;

        let extractElapsedSec = 0;
        let extractTotalSec = 4.0;
        let extractActive = false;
        let showWinnerInVitrine = isCompleted;
        let inAutoSpinPhase = false;
        let inAutoSettlePause = false;

        if (isExtracting && props.animationStartMs !== null) {
          const syncedNow = Date.now() + props.serverTimeOffsetMs;
          const elapsed = Math.max(0, syncedNow - props.animationStartMs);
          const total = Math.max(4000, props.animationDurationMs);
          const spinPhaseEnd = props.spinMode === 'auto' ? total * 0.418 : 0;
          const settlePhaseEnd = props.spinMode === 'auto' ? total * 0.518 : total * 0.08;

          if (elapsed < spinPhaseEnd) {
            if (isAutoRunning) {
              inAutoSpinPhase = true;
              // Exact smooth integral totaling 7.5 full turns (47.12 rad) before settling & dropping!
              const u = Math.max(0, Math.min(1, elapsed / Math.max(1000, spinPhaseEnd)));
              const easedU = u * u * (3 - 2 * u);
              const targetAngle = AUTO_TOTAL_TURNS_RAD * easedU;
              const delta = targetAngle - prevAutoAngle;
              prevAutoAngle = targetAngle;
              drumAngle = targetAngle;
              drumVel = THREE.MathUtils.clamp(delta / dt, -18, 18);
            }
          } else if (elapsed < settlePhaseEnd) {
            if (isAutoRunning) {
              inAutoSettlePause = true;
              drumVel = 0;
              drumAngle = AUTO_TOTAL_TURNS_RAD;
              prevAutoAngle = AUTO_TOTAL_TURNS_RAD;
            }
          } else {
            extractActive = true;
            extractElapsedSec = (elapsed - settlePhaseEnd) / 1000;
            extractTotalSec = Math.max(2.0, (total - settlePhaseEnd) / 1000);
            if (extractElapsedSec >= extractTotalSec) {
              showWinnerInVitrine = true;
              if (!animationCompletedFired && props.onAnimationComplete) {
                animationCompletedFired = true;
                props.onAnimationComplete();
              }
            }
          }
        }

        if (!inAutoSpinPhase && !inAutoSettlePause) {
          if (isDragging) {
            const appliedDelta = pendingDragDelta;
            pendingDragDelta = 0;
            drumAngle += appliedDelta;
            const instantVel = THREE.MathUtils.clamp(appliedDelta / dt, -15, 15);
            drumVel = THREE.MathUtils.lerp(drumVel, instantVel, 0.48);
            if (Math.abs(drumVel) < 0.02) drumVel = 0;
          } else {
            const damping = isRunning ? 0.88 : 0.82;
            drumVel *= Math.pow(damping, dt * 60);
            if (Math.abs(drumVel) < 0.015) drumVel = 0;
            drumAngle += drumVel * dt;
          }
        }

        // Throttled broadcast while dragging or coasting
        if (
          props.onCrankChange &&
          (isDragging || Math.abs(drumVel) > 0.03 || Math.abs(lastSentVel) > 0.03) &&
          nowPerf - lastBroadcastMs > 35
        ) {
          lastBroadcastMs = nowPerf;
          lastSentVel = drumVel;
          props.onCrankChange(drumAngle, drumVel);
        }

        // Both drum AND front-facing crank wheel rotate clockwise 1:1 with positive drumAngle!
        drumGroup.rotation.z = -drumAngle;
        crankWheelGroup.rotation.z = -drumAngle;

        const winnerBody =
          props.winnerNum !== null
            ? marbles.find((m) => m.num === props.winnerNum) ?? null
            : null;

        const isSpinning = Math.abs(drumVel) > 0.08;
        if (isSpinning) {
          idleStoppedSec = 0;
        } else {
          idleStoppedSec += dt;
        }

        // Smoothly retract all 8 baffles flush into the glass when stopped & extend them while spinning
        const targetDeploy = props.bafflesEnabled && isSpinning ? 1 : 0;
        baffleDeploy +=
          (targetDeploy - baffleDeploy) * Math.min(1, dt * (targetDeploy > baffleDeploy ? 10 : 8));
        if (baffleDeploy < 0.01) baffleDeploy = 0;
        baffleMat.opacity = 0.48 * baffleDeploy;
        const showBaffles = Boolean(props.bafflesEnabled) && baffleDeploy > 0.02;
        const retractOffset = (1 - baffleDeploy) * 0.13;
        for (let b = 0; b < scoopMeshes.length; b += 1) {
          const scoop = scoopMeshes[b];
          scoop.visible = showBaffles;
          scoop.scale.x = Math.max(0.01, baffleDeploy);
        }
        for (let b = 0; b < bafflePivots.length; b += 1) {
          const pivot = bafflePivots[b];
          const theta = ribAngles[b];
          pivot.visible = showBaffles;
          pivot.position.set(
            Math.cos(theta) * retractOffset,
            Math.sin(theta) * retractOffset,
            0
          );
        }

        // --- Step 1: Winner extraction animation (runs once per frame) ---
        for (let i = 0; i < marbles.length; i += 1) {
          const m = marbles[i];
          m.isWinner = Boolean(winnerBody && m === winnerBody);

          if (m.isWinner && (extractActive || showWinnerInVitrine)) {
            if (showWinnerInVitrine) {
              // Hero showcase: gracefully hovering centered over the drum with subtle breath
              const breathY = Math.sin(nowPerf * 0.0022) * 0.045;
              TMP_LEVITATE_POS.set(HERO_POS.x, HERO_POS.y + breathY, HERO_POS.z);
              m.pos.lerp(TMP_LEVITATE_POS, Math.min(1, dt * 6));
              m.mesh.position.copy(m.pos);
              m.mesh.scale.lerp(WINNER_SCALE_VEC, Math.min(1, dt * 5));

              TMP_LOCAL_Z.set(0, 0, 1).applyQuaternion(m.mesh.quaternion);
              const targetQuat =
                TMP_LOCAL_Z.dot(TMP_CAM_FORWARD) >= 0 ? TMP_TARGET_QUAT_A : TMP_TARGET_QUAT_B;
              m.mesh.quaternion.slerp(targetQuat, Math.min(1, dt * 6));

              const confettiKey = `${props.animationStartMs ?? props.status}:${props.winnerNum}`;
              if (isExtracting && lastConfettiDrawRef.current !== confettiKey) {
                lastConfettiDrawRef.current = confettiKey;
                launchConfetti();
              }
            } else {
              // 3-phase Newtonian extraction:
              //   Phase A (roll): Pre-integrated rolling-sphere ODE down 3D banked S-chute
              //   Phase B (pause): Brief natural rest motionless in cradle
              //   Phase C (reveal): Levitation to hero center + zoom (2.35x) + centering + confetti
              const rollDurationSec = Math.min(chuteSim.durationSec, extractTotalSec * 0.46);
              const cradlePauseSec = 0.35;
              const revealStartSec = rollDurationSec + cradlePauseSec;

              if (!exitTumbleSeeded) {
                exitTumbleSeeded = true;
                m.mesh.quaternion.setFromEuler(
                  new THREE.Euler(0.95, 1.35 + (m.num % 5) * 0.35, 0.72)
                );
              }

              if (extractElapsedSec <= rollDurationSec) {
                const simT = (extractElapsedSec / Math.max(0.05, rollDurationSec)) * chuteSim.durationSec;
                const { u, s } = sampleChuteSim(chuteSim, simT);
                getRailFrame(u, TMP_RAMP_POS, TMP_RAMP_DIR, TMP_TANGENT, TMP_FLOOR_NORMAL);
                m.pos.copy(TMP_RAMP_POS);
                m.mesh.position.copy(m.pos);
                m.mesh.scale.setScalar(1.0 + u * 0.14);

                const ds = s - prevChuteS;
                prevChuteS = s;
                if (Math.abs(ds) > 0.00005) {
                  TMP_ROLL_AXIS.crossVectors(TMP_FLOOR_NORMAL, TMP_RAMP_DIR);
                  if (TMP_ROLL_AXIS.lengthSq() > 1e-6) {
                    TMP_ROLL_AXIS.normalize();
                    TMP_QUAT.setFromAxisAngle(TMP_ROLL_AXIS, ds / chuteSim.rEff);
                    m.mesh.quaternion.premultiply(TMP_QUAT);
                  }
                }
              } else if (extractElapsedSec < revealStartSec) {
                // Brief natural rest in cradle in landed random orientation
                m.pos.copy(CHUTE_END_POS);
                m.mesh.position.copy(m.pos);
                m.mesh.scale.setScalar(1.14);
              } else {
                if (!restQuatCaptured) {
                  restQuatCaptured = true;
                  TMP_REST_QUAT.copy(m.mesh.quaternion);
                }

                const revealSpan = Math.max(0.3, extractTotalSec - revealStartSec);
                const revealT = Math.min(1, (extractElapsedSec - revealStartSec) / revealSpan);
                // Smooth cubic ease-in-out for majestic levitation, zoom & number centering
                const smoothReveal =
                  revealT < 0.5
                    ? 4 * revealT * revealT * revealT
                    : 1 - Math.pow(-2 * revealT + 2, 3) / 2;

                // Fire 3-wave continuous confetti RIGHT AS levitation begins!
                const confettiKey = `${props.animationStartMs ?? props.status}:${props.winnerNum}`;
                if (revealT >= 0.01 && lastConfettiDrawRef.current !== confettiKey) {
                  lastConfettiDrawRef.current = confettiKey;
                  launchConfetti();
                }

                // Levitate gracefully from showcase cradle -> hero center in front of camera
                TMP_LEVITATE_POS.lerpVectors(CHUTE_END_POS, HERO_POS, smoothReveal);
                m.pos.copy(TMP_LEVITATE_POS);
                m.mesh.position.copy(m.pos);
                m.mesh.scale.setScalar(1.14 + smoothReveal * 1.21); // 1.14x -> 2.35x

                // Slowly rotate nearer numbered face squarely toward camera (+Z)
                TMP_LOCAL_Z.set(0, 0, 1).applyQuaternion(TMP_REST_QUAT);
                const targetQuat =
                  TMP_LOCAL_Z.dot(TMP_CAM_FORWARD) >= 0 ? TMP_TARGET_QUAT_A : TMP_TARGET_QUAT_B;
                m.mesh.quaternion.copy(TMP_REST_QUAT).slerp(targetQuat, smoothReveal);
              }
            }
            continue;
          }

          m.mesh.scale.setScalar(1);
        }

        // --- Step 2: 4 physics sub-steps per frame (-72.0 ~1g gravity, Coulomb friction, OBB baffles) ---
        for (let i = 0; i < marbles.length; i += 1) {
          const m = marbles[i];
          if (m.isWinner && (extractActive || showWinnerInVitrine)) continue;
          m.prevPos.copy(m.pos);
        }

        const subSteps = 4;
        const subDt = dt / subSteps;
        const airLinFactor = Math.pow(0.9985, subDt * 60);
        const airAngFactor = Math.pow(0.994, subDt * 60);
        const pileLinFactor = Math.pow(0.94, subDt * 60);
        const pileAngFactor = Math.pow(0.9, subDt * 60);
        const idleAngKill = Math.pow(0.55, subDt * 60);
        const contactAngBrake = Math.pow(0.72, subDt * 60);

        for (let step = 0; step < subSteps; step += 1) {
          contactFlags.fill(0);

          for (let i = 0; i < marbles.length; i += 1) {
            const m = marbles[i];
            if (m.isWinner && (extractActive || showWinnerInVitrine)) continue;

            m.vel.y += GRAVITY * subDt;

            // Subtle lateral agitation in Z/depth when spinning briskly for authentic 3D mixing
            if (isSpinning && Math.abs(drumVel) > 1.8) {
              const agit = Math.min(5.5, Math.abs(drumVel) * 0.55);
              m.vel.z += Math.sin(nowPerf * 0.009 + i * 1.9) * agit * subDt;
              m.vel.x += Math.cos(nowPerf * 0.007 + i * 1.3) * (agit * 0.45) * subDt;
            }

            m.pos.addScaledVector(m.vel, subDt);

            // Exact collision synced 1:1 with all 8 retractable baffles (4 crescent scoops + 4 rounded ribs)
            if (props.bafflesEnabled && baffleDeploy > 0.08) {
              // 1) 4 telescoping crescent scoop baffles (OBB anchored at SCOOP_OUTER_R)
              const effScoopRMin = SCOOP_OUTER_R - SCOOP_MAX_DEPTH * baffleDeploy;
              const scoopZLimit = 1.02;
              for (let b = 0; b < scoopAngles.length; b += 1) {
                const theta = scoopAngles[b] - drumAngle;
                const rx = Math.cos(theta);
                const ry = Math.sin(theta);
                const tx = -ry;
                const ty = rx;

                const localR = m.pos.x * rx + m.pos.y * ry;
                const localT = m.pos.x * tx + m.pos.y * ty;
                const localZ = m.pos.z;

                const cR = Math.max(effScoopRMin, Math.min(SCOOP_OUTER_R, localR));
                const cT = Math.max(-SCOOP_HALF_THICK, Math.min(SCOOP_HALF_THICK, localT));
                const cZ = Math.max(-scoopZLimit, Math.min(scoopZLimit, localZ));

                const dR = localR - cR;
                const dT = localT - cT;
                const dZ = localZ - cZ;
                const distSq = dR * dR + dT * dT + dZ * dZ;

                if (distSq < m.radius * m.radius) {
                  contactFlags[i] = 1;
                  let dist = 0;
                  if (distSq > 1e-8) {
                    dist = Math.sqrt(distSq);
                    const nR = dR / dist;
                    const nT = dT / dist;
                    const nZ = dZ / dist;
                    TMP_NORMAL.set(nR * rx + nT * tx, nR * ry + nT * ty, nZ);
                  } else {
                    const sign = localT >= 0 ? 1 : -1;
                    TMP_NORMAL.set(sign * tx, sign * ty, 0);
                  }

                  m.pos.addScaledVector(TMP_NORMAL, m.radius - dist);

                  TMP_BAFFLE_VEL.set(drumVel * m.pos.y, -drumVel * m.pos.x, 0);
                  TMP_REL_VEL.subVectors(m.vel, TMP_BAFFLE_VEL);
                  const vn = TMP_REL_VEL.dot(TMP_NORMAL);

                  if (vn < 0) {
                    const restitution = vn < -1.4 ? (isSpinning ? 0.25 : 0.12) : 0.0;
                    const jn = -(1 + restitution) * vn;
                    m.vel.addScaledVector(TMP_NORMAL, jn);

                    TMP_TANGENT.copy(TMP_REL_VEL).addScaledVector(TMP_NORMAL, -vn);
                    const vt = TMP_TANGENT.length();
                    if (vt > 1e-4) {
                      const jt = Math.min(vt, 0.14 * jn);
                      m.vel.addScaledVector(TMP_TANGENT, -(jt / vt));
                      if (isSpinning || vt > 1.4) {
                        TMP_TARGET_ANG.crossVectors(TMP_NORMAL, TMP_TANGENT).divideScalar(m.radius);
                        m.angVel.lerp(TMP_TARGET_ANG, 0.2);
                      }
                    }
                  }
                }
              }

              // 2) 4 alternating rounded capsule-arc ribs
              const effArcR = BAFFLE_ARC_R + retractOffset;
              const effTubeR = BAFFLE_TUBE_R * baffleDeploy;
              for (let b = 0; b < ribAngles.length; b += 1) {
                const theta = ribAngles[b] - drumAngle;
                const rx = Math.cos(theta);
                const ry = Math.sin(theta);

                const cZ = Math.max(-BAFFLE_END_Z, Math.min(BAFFLE_END_Z, m.pos.z));
                const rArc = Math.sqrt(Math.max(0.1, effArcR * effArcR - cZ * cZ));

                TMP_DIFF.set(m.pos.x - rx * rArc, m.pos.y - ry * rArc, m.pos.z - cZ);
                const hitR = m.radius + effTubeR;
                const distSq = TMP_DIFF.lengthSq();

                if (distSq < hitR * hitR) {
                  contactFlags[i] = 1;
                  let dist = 0;
                  if (distSq > 1e-8) {
                    dist = Math.sqrt(distSq);
                    TMP_NORMAL.copy(TMP_DIFF).divideScalar(dist);
                  } else {
                    TMP_NORMAL.set(-rx, -ry, 0);
                  }

                  m.pos.addScaledVector(TMP_NORMAL, hitR - dist);

                  // Exact surface velocity of rotating rib for omega = (0, 0, -drumVel): (drumVel * y, -drumVel * x, 0)
                  TMP_BAFFLE_VEL.set(drumVel * m.pos.y, -drumVel * m.pos.x, 0);
                  TMP_REL_VEL.subVectors(m.vel, TMP_BAFFLE_VEL);
                  const vn = TMP_REL_VEL.dot(TMP_NORMAL);

                  if (vn < 0) {
                    const restitution = vn < -1.4 ? (isSpinning ? 0.25 : 0.12) : 0.0;
                    const jn = -(1 + restitution) * vn;
                    m.vel.addScaledVector(TMP_NORMAL, jn);

                    // Coulomb tangential friction + physically signed rolling spin coupling
                    TMP_TANGENT.copy(TMP_REL_VEL).addScaledVector(TMP_NORMAL, -vn);
                    const vt = TMP_TANGENT.length();
                    if (vt > 1e-4) {
                      const jt = Math.min(vt, 0.14 * jn);
                      m.vel.addScaledVector(TMP_TANGENT, -(jt / vt));
                      if (isSpinning || vt > 1.4) {
                        TMP_TARGET_ANG.crossVectors(TMP_NORMAL, TMP_TANGENT).divideScalar(m.radius);
                        m.angVel.lerp(TMP_TARGET_ANG, 0.2);
                      }
                    }
                  }
                }
              }
            }
          }

          // 2 constraint-relaxation iterations per sub-step (8 total per frame)
          for (let iter = 0; iter < 2; iter += 1) {
            const applyImpulse = iter === 0;

            for (let i = 0; i < marbles.length; i += 1) {
              const a = marbles[i];
              if (a.isWinner && (extractActive || showWinnerInVitrine)) continue;

              for (let j = i + 1; j < marbles.length; j += 1) {
                const b = marbles[j];
                if (b.isWinner && (extractActive || showWinnerInVitrine)) continue;

                TMP_DIFF.subVectors(b.pos, a.pos);
                const minDist = a.radius + b.radius + 0.004;
                const distSq = TMP_DIFF.lengthSq();
                if (distSq > 0.000001 && distSq < minDist * minDist) {
                  const dist = Math.sqrt(distSq);
                  TMP_NORMAL.copy(TMP_DIFF).divideScalar(dist);
                  const overlap = (minDist - dist) * 0.5;

                  a.pos.addScaledVector(TMP_NORMAL, -overlap);
                  b.pos.addScaledVector(TMP_NORMAL, overlap);
                  contactFlags[i] = 1;
                  contactFlags[j] = 1;

                  if (applyImpulse) {
                    TMP_REL_VEL.subVectors(b.vel, a.vel);
                    const vn = TMP_REL_VEL.dot(TMP_NORMAL);
                    let jn = 0;
                    if (vn < 0) {
                      jn =
                        (vn < -1.2 ? -(1 + (isSpinning ? 0.36 : 0.16)) * vn : -vn) * 0.5;
                      a.vel.addScaledVector(TMP_NORMAL, -jn);
                      b.vel.addScaledVector(TMP_NORMAL, jn);
                    }

                    // Low Coulomb friction between smooth ceramic marbles (no viscous sticking)
                    TMP_TANGENT.copy(TMP_REL_VEL).addScaledVector(TMP_NORMAL, -vn);
                    const vt = TMP_TANGENT.length();
                    if (vt > 1e-4 && jn > 0) {
                      const jt = Math.min(vt * 0.5, 0.04 * jn);
                      a.vel.addScaledVector(TMP_TANGENT, jt / vt);
                      b.vel.addScaledVector(TMP_TANGENT, -(jt / vt));
                    }

                    if (!isSpinning) {
                      a.angVel.multiplyScalar(contactAngBrake);
                      b.angVel.multiplyScalar(contactAngBrake);
                    }
                  }
                }
              }
            }

            for (let i = 0; i < marbles.length; i += 1) {
              const m = marbles[i];
              if (m.isWinner && (extractActive || showWinnerInVitrine)) continue;

              const maxDist = SPHERE_RADIUS - m.radius - 0.03;
              const distSq = m.pos.lengthSq();
              if (distSq > maxDist * maxDist) {
                const dist = Math.sqrt(distSq);
                TMP_NORMAL.copy(m.pos).divideScalar(dist);
                m.pos.copy(TMP_NORMAL).multiplyScalar(maxDist);
                contactFlags[i] = 1;

                if (applyImpulse) {
                  // Smooth glass wall slip (0.72×) prevents spin-cycle centrifugation so baffles do the lifting
                  const wallSpin = drumVel * 0.72;
                  const wallVelX = wallSpin * m.pos.y;
                  const wallVelY = -wallSpin * m.pos.x;
                  TMP_REL_VEL.set(m.vel.x - wallVelX, m.vel.y - wallVelY, m.vel.z);

                  const vn = TMP_REL_VEL.dot(TMP_NORMAL);
                  const jn =
                    vn > 1.4
                      ? (1 + (isSpinning ? 0.32 : 0.14)) * vn
                      : vn > 0
                      ? vn
                      : 0;
                  if (jn > 0) {
                    m.vel.addScaledVector(TMP_NORMAL, -jn);
                  }

                  // Coulomb acrylic wall friction + exact no-slip rolling spin
                  const muWall = isSpinning ? 0.12 : 0.06;
                  TMP_TANGENT.copy(TMP_REL_VEL).addScaledVector(TMP_NORMAL, -vn);
                  const vt = TMP_TANGENT.length();
                  if (vt > 1e-4) {
                    if (jn > 0) {
                      const jt = Math.min(vt, muWall * jn);
                      m.vel.addScaledVector(TMP_TANGENT, -(jt / vt));
                    }
                    if (isSpinning || vt > 1.4) {
                      TMP_TARGET_ANG.crossVectors(TMP_TANGENT, TMP_NORMAL).divideScalar(m.radius);
                      m.angVel.lerp(TMP_TARGET_ANG, 0.25);
                    }
                  }

                  // Encourage clean cascading detachment in the upper hemisphere before 12 o'clock
                  if (isSpinning && m.pos.y > 0.85 && vt > 1e-4) {
                    m.vel.addScaledVector(TMP_TANGENT, -0.08);
                  }

                  // Subtle interior micro-rib roughness kick when spinning (zero viscosity when stopped)
                  if (isSpinning && Math.abs(drumVel) > 1.2) {
                    const relAngle = Math.atan2(m.pos.y, m.pos.x) + drumAngle;
                    const ribWave = Math.sin(relAngle * 16);
                    const kickScale = Math.min(1, Math.abs(drumVel) / 8) * 0.35;
                    m.vel.addScaledVector(TMP_NORMAL, -Math.abs(ribWave) * kickScale * 0.45);
                    m.vel.z += ribWave * Math.sin(i * 2.13 + relAngle * 3) * kickScale;
                  }
                }
              }
            }
          }

          // Air drag + low-speed bottom-pile settle only (zero viscosity on steep side walls!)
          for (let i = 0; i < marbles.length; i += 1) {
            const m = marbles[i];
            if (m.isWinner && (extractActive || showWinnerInVitrine)) continue;

            m.vel.multiplyScalar(airLinFactor);
            m.angVel.multiplyScalar(airAngFactor);

            const angLenSq = m.angVel.lengthSq();
            if (angLenSq > 196) {
              m.angVel.multiplyScalar(14 / Math.sqrt(angLenSq));
            }

            if (!isSpinning && contactFlags[i] === 1) {
              const velSq = m.vel.lengthSq();
              const speed = Math.sqrt(velSq);
              const maxRollAng = (speed / m.radius) * 1.1;
              if (velSq < 0.08) {
                m.angVel.multiplyScalar(idleAngKill);
                if (m.angVel.lengthSq() < 0.04) m.angVel.set(0, 0, 0);
              } else {
                const angSpeed = m.angVel.length();
                if (angSpeed > maxRollAng && angSpeed > 1e-4) {
                  const targetAng = maxRollAng + (angSpeed - maxRollAng) * contactAngBrake;
                  m.angVel.multiplyScalar(targetAng / angSpeed);
                }
              }

              if (velSq < 1.5) {
                m.vel.multiplyScalar(pileLinFactor);
                m.angVel.multiplyScalar(pileAngFactor);
                if (m.pos.y < -0.35) {
                  if (m.vel.lengthSq() < 0.03) m.vel.set(0, 0, 0);
                  if (m.angVel.lengthSq() < 0.02) m.angVel.set(0, 0, 0);
                }
              }
            }
          }
        }

        // --- Step 3: Mesh sync for non-winning marbles ---
        for (let i = 0; i < marbles.length; i += 1) {
          const m = marbles[i];
          if (m.isWinner && (extractActive || showWinnerInVitrine)) continue;

          TMP_DIFF.subVectors(m.pos, m.prevPos);
          const actualDist = TMP_DIFF.length();
          const actualSpeed = actualDist / dt;

          if (!isSpinning) {
            if (idleStoppedSec > 0.9 || actualSpeed < 0.8) {
              m.angVel.set(0, 0, 0);
              if (idleStoppedSec > 0.9 && actualSpeed < 0.5 && m.pos.y < -0.4) {
                m.vel.set(0, 0, 0);
                m.pos.copy(m.prevPos);
              }
            } else {
              const maxActualAng = actualSpeed / m.radius;
              const curAng = m.angVel.length();
              if (curAng > maxActualAng && curAng > 1e-4) {
                m.angVel.multiplyScalar(maxActualAng / curAng);
              }
            }
          }

          m.mesh.position.copy(m.pos);
          const angSpeed = m.angVel.length();
          if (angSpeed > 0.01) {
            TMP_AXIS.copy(m.angVel).divideScalar(angSpeed);
            TMP_QUAT.setFromAxisAngle(TMP_AXIS, angSpeed * dt);
            m.mesh.quaternion.premultiply(TMP_QUAT);
          }
        }

        // Project front-facing crank wheel center for the animated circular tutorial ring
        if (crankHintElRef.current && renderer) {
          const w = renderer.domElement.clientWidth;
          const h = renderer.domElement.clientHeight;
          if (w > 0 && h > 0) {
            TMP_CRANK_PROJ.set(CRANK_WHEEL_X, CRANK_WHEEL_Y, CRANK_WHEEL_Z).project(camera);
            const px = (TMP_CRANK_PROJ.x * 0.5 + 0.5) * w;
            const py = (-TMP_CRANK_PROJ.y * 0.5 + 0.5) * h;
            crankHintElRef.current.style.left = `${px}px`;
            crankHintElRef.current.style.top = `${py}px`;
          }
        }

        renderer.render(scene, camera);
      };

      rafId = requestAnimationFrame(tick);

      return () => {
        disposed = true;
        cancelAnimationFrame(rafId);
        resizeObserver.disconnect();
        renderer?.domElement.removeEventListener('pointerdown', onPointerDown);
        renderer?.domElement.removeEventListener('pointermove', onPointerMove);
        renderer?.domElement.removeEventListener('pointerup', onPointerUp);
        renderer?.domElement.removeEventListener('pointercancel', onPointerUp);
        renderer?.domElement.removeEventListener('webglcontextlost', handleContextLost);
        textureCache.forEach((tex) => tex.dispose());
        drumRoughnessTex.dispose();
        sealTex.dispose();
        geometriesToDispose.forEach((geo) => geo.dispose());
        materialsToDispose.forEach((mat) => mat.dispose());
        renderer?.dispose();
      };
    } catch {
      if (!disposed) setWebglFailed(true);
      return () => {
        disposed = true;
        cancelAnimationFrame(rafId);
      };
    }
  }, [poolKey]);

  if (webglFailed) {
    return (
      <div
        className={`sphere-drum-stage relative flex w-full flex-col items-center justify-center rounded-3xl border border-sky-400/25 bg-slate-900/70 p-8 text-center ${
          compact ? 'h-[360px]' : 'h-[430px] sm:h-[500px]'
        }`}
      >
        <div className="mb-4 flex h-32 w-32 items-center justify-center rounded-full border-2 border-sky-300/60 bg-gradient-to-br from-sky-400/30 to-blue-900/80 shadow-xl">
          <div className="flex h-16 w-16 items-center justify-center rounded-full border-4 border-sky-500 bg-slate-50 text-2xl font-extrabold text-slate-900">
            {winnerNum !== null && (status === 'completed' || status === 'closed') ? winnerNum : '?'}
          </div>
        </div>
        <p className="text-sm font-medium text-sky-200">
          Vista 2D alternativa (WebGL no disponible en este dispositivo)
        </p>
        <p className="mt-1 text-xs text-slate-400">
          Rango activo: {minNum}–{maxNum} · {eligibleCount} bolas elegibles
        </p>
      </div>
    );
  }

  return (
    <div
      className={`sphere-drum-stage relative w-full overflow-hidden rounded-3xl border border-sky-400/20 bg-[radial-gradient(circle_at_50%_38%,rgba(14,165,233,0.18),rgba(6,18,36,0.92)_72%)] shadow-[0_24px_60px_rgba(2,12,27,0.65)] ${
        compact ? 'h-[380px] sm:h-[430px]' : 'h-[430px] sm:h-[520px]'
      }`}
    >
      <div
        ref={containerRef}
        className={`h-full w-full ${canDrag ? 'cursor-grab active:cursor-grabbing' : 'cursor-default'}`}
        aria-label="Bombo 3D de sorteos con manivela frontal derecha"
      />

      {/* Celebratory confetti burst overlay */}
      <canvas
        ref={confettiCanvasRef}
        className="pointer-events-none absolute inset-0 z-20 h-full w-full"
        aria-hidden="true"
      />

      {/* Animated circular guide ring directly over the front-facing crank wheel */}
      {shouldShowHint && (
        <>
          <div
            ref={crankHintElRef}
            className="pointer-events-none absolute z-10 flex -translate-x-1/2 -translate-y-1/2 flex-col items-center"
            style={{ left: '78%', top: '42%' }}
          >
            <div className="relative flex h-28 w-28 items-center justify-center">
              <span className="animate-live-ring absolute inset-0 rounded-full border-2 border-dashed border-sky-300/75" />
              <svg
                viewBox="0 0 64 64"
                className="animate-crank-hint h-24 w-24 text-sky-300 drop-shadow-[0_0_8px_rgba(56,189,248,0.85)]"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.8"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M50 32a18 18 0 1 1-6.5-13.8" />
                <path d="M43 9l2.4 9.6-9.6-1.4" />
              </svg>
            </div>
            <span className="mt-1 whitespace-nowrap rounded-full border border-sky-300/45 bg-slate-950/85 px-2.5 py-0.5 text-[11px] font-bold text-sky-100 shadow-md">
              Gira la manivela aquí
            </span>
          </div>

          <div className="pointer-events-none absolute inset-x-0 top-4 flex justify-center px-4">
            <div className="rounded-full border border-sky-300/35 bg-slate-950/75 px-3.5 py-1.5 text-xs font-medium text-sky-100 shadow-lg backdrop-blur-md">
              Arrastra en círculo la manivela o la esfera
            </div>
          </div>
        </>
      )}

      {/* Subtle status badge */}
      <div className="pointer-events-none absolute bottom-3 left-3 flex items-center gap-2 rounded-full border border-white/10 bg-slate-950/65 px-3 py-1 text-[11px] font-medium text-slate-300 backdrop-blur-sm">
        <span
          className={`h-2 w-2 rounded-full ${
            status === 'running'
              ? 'animate-pulse bg-emerald-400'
              : status === 'completed' || status === 'closed'
              ? 'bg-sky-400'
              : status === 'stopped'
              ? 'bg-amber-400'
              : 'bg-slate-400'
          }`}
        />
        <span>
          {status === 'running'
            ? animationStartMs !== null
              ? 'Extrayendo bola…'
              : spinMode === 'manual'
              ? 'Giro manual en directo'
              : 'Mezclando en directo'
            : status === 'completed'
            ? 'Resultado listo · pendiente de cierre'
            : status === 'closed'
            ? 'Sorteo cerrado'
            : status === 'stopped'
            ? 'Sorteo detenido'
            : 'Listo para sortear'}
        </span>
      </div>

      <div className="pointer-events-none absolute bottom-3 right-3 rounded-full border border-white/10 bg-slate-950/65 px-3 py-1 text-[11px] font-medium text-sky-200 backdrop-blur-sm">
        {eligibleCount} bolas · {minNum}–{maxNum}
      </div>
    </div>
  );
}
