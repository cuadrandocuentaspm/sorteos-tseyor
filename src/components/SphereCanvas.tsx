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
  vel: THREE.Vector3;
  angVel: THREE.Vector3;
  radius: number;
  isWinner: boolean;
}

const SPHERE_RADIUS = 2.28;
const GRAVITY = -13.5;
const BAFFLE_COUNT = 4;

// Pre-allocated reusable math buffers (no GC churn & NEVER subScaledVector)
const TMP_DIFF = new THREE.Vector3();
const TMP_NORMAL = new THREE.Vector3();
const TMP_REL_VEL = new THREE.Vector3();
const TMP_TANGENT = new THREE.Vector3();
const TMP_AXIS = new THREE.Vector3();
const TMP_QUAT = new THREE.Quaternion();
const TMP_TARGET_QUAT_A = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, 0));
const TMP_TARGET_QUAT_B = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, Math.PI, 0));
const TMP_CAM_FORWARD = new THREE.Vector3(0, 0, 1);
const TMP_LOCAL_Z = new THREE.Vector3();
const TMP_BAFFLE_LOCAL = new THREE.Vector3();
const TMP_BAFFLE_VEL = new THREE.Vector3();
const TMP_PROJ_CENTER = new THREE.Vector3();
const TMP_CRANK_PROJ = new THREE.Vector3();
const TMP_RAMP_PREV = new THREE.Vector3();
const TMP_RAMP_POS = new THREE.Vector3();
const TMP_RAMP_DIR = new THREE.Vector3();
const UP_VEC = new THREE.Vector3(0, 1, 0);
const WINNER_SCALE_VEC = new THREE.Vector3(1.55, 1.55, 1.55);

// Prolonged 4-segment zigzag waypoints from sphere bottom outlet to showcase vitrine
const ZIGZAG_WAYPOINTS = [
  new THREE.Vector3(0, -SPHERE_RADIUS + 0.08, 0.12),
  new THREE.Vector3(0, -2.58, 0.25),
  new THREE.Vector3(-1.38, -2.98, 0.32),
  new THREE.Vector3(1.28, -3.45, 0.36),
  new THREE.Vector3(-1.12, -3.92, 0.4),
  new THREE.Vector3(0.95, -4.34, 0.44),
  new THREE.Vector3(0, -4.72, 0.56),
];

function createMarbleTexture(num: number): THREE.CanvasTexture {
  const width = 256;
  const height = 128;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    // Clean ceramic white base with subtle warm-cool shading
    const bgGrad = ctx.createLinearGradient(0, 0, 0, height);
    bgGrad.addColorStop(0, '#f8fafc');
    bgGrad.addColorStop(0.5, '#ffffff');
    bgGrad.addColorStop(1, '#e2e8f0');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, width, height);

    // Subtle decorative equatorial sheen band (leaves white smooth zones between faces)
    ctx.fillStyle = 'rgba(14, 165, 233, 0.07)';
    ctx.fillRect(0, height * 0.42, width, height * 0.16);

    // Draw two opposite numbered circular medallions (u = 0.25 and u = 0.75)
    // With SphereGeometry UV mapping, u=0.25 faces +Z and u=0.75 faces -Z.
    const label = String(num);
    const fontSize = label.length >= 3 ? 28 : label.length === 2 ? 36 : 40;
    const drawFace = (cx: number) => {
      const cy = height / 2;
      const r = 34;

      // Outer sky-blue ring
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fillStyle = '#0284c7';
      ctx.fill();

      // Inner white medallion
      ctx.beginPath();
      ctx.arc(cx, cy, r - 5, 0, Math.PI * 2);
      ctx.fillStyle = '#f8fafc';
      ctx.fill();

      // Bold number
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

interface ConfettiParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  rotation: number;
  vRot: number;
  alpha: number;
}

const CONFETTI_COLORS = ['#38bdf8', '#fbbf24', '#ffffff', '#34d399', '#60a5fa', '#fde047'];

// Precompute cumulative arc lengths along zigzag for organic gravity-accelerated rolling
const ZIGZAG_SEG_LENGTHS: number[] = [];
let ZIGZAG_TOTAL_LENGTH = 0;
for (let i = 0; i < ZIGZAG_WAYPOINTS.length - 1; i += 1) {
  const len = ZIGZAG_WAYPOINTS[i].distanceTo(ZIGZAG_WAYPOINTS[i + 1]);
  ZIGZAG_SEG_LENGTHS.push(len);
  ZIGZAG_TOTAL_LENGTH += len;
}

function sampleZigzagPath(t: number, out: THREE.Vector3): void {
  const clamped = Math.max(0, Math.min(1, t));
  // Subtle organic curve: gravity accelerates down the chute then eases to a soft stop in the cradle
  const overallDist = clamped * ZIGZAG_TOTAL_LENGTH;
  let accum = 0;
  let idx = 0;
  for (let i = 0; i < ZIGZAG_SEG_LENGTHS.length; i += 1) {
    if (accum + ZIGZAG_SEG_LENGTHS[i] >= overallDist || i === ZIGZAG_SEG_LENGTHS.length - 1) {
      idx = i;
      break;
    }
    accum += ZIGZAG_SEG_LENGTHS[i];
  }
  const segLen = Math.max(0.0001, ZIGZAG_SEG_LENGTHS[idx]);
  const rawLocal = Math.max(0, Math.min(1, (overallDist - accum) / segLen));

  // Gravity-style easing per slope with gentle cushioning at corner bumpers
  const isFinal = idx === ZIGZAG_SEG_LENGTHS.length - 1;
  const easedLocal = isFinal
    ? 1 - Math.pow(1 - rawLocal, 2.2) // decelerates naturally into cradle
    : rawLocal < 0.82
    ? Math.pow(rawLocal / 0.82, 1.35) * 0.86
    : 0.86 + ((rawLocal - 0.82) / 0.18) * 0.14;

  out.lerpVectors(ZIGZAG_WAYPOINTS[idx], ZIGZAG_WAYPOINTS[idx + 1], easedLocal);

  // Subtle organic hop right after each corner bumper deflection
  if (idx >= 1 && !isFinal) {
    const hop = Math.sin(rawLocal * Math.PI) * 0.065;
    out.y += hop;
  }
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
  animationDurationMs = 6000,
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

  const launchConfetti = () => {
    const canvas = confettiCanvasRef.current;
    if (!canvas) return;
    const width = canvas.clientWidth || canvas.width || 600;
    const height = canvas.clientHeight || canvas.height || 460;
    canvas.width = width;
    canvas.height = height;

    const originX = width * 0.5;
    const originY = height * 0.72;
    const particles: ConfettiParticle[] = [];
    for (let i = 0; i < 95; i += 1) {
      const angle = -Math.PI * 0.5 + (Math.random() - 0.5) * Math.PI * 1.1;
      const speed = 3.2 + Math.random() * 6.8;
      particles.push({
        x: originX + (Math.random() - 0.5) * 40,
        y: originY + (Math.random() - 0.5) * 16,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 1.5,
        size: 5 + Math.random() * 6,
        color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
        rotation: Math.random() * Math.PI * 2,
        vRot: (Math.random() - 0.5) * 0.25,
        alpha: 1,
      });
    }
    confettiParticlesRef.current = particles;

    cancelAnimationFrame(confettiRafRef.current);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const started = performance.now();
    const step = (now: number) => {
      const elapsed = now - started;
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      let alive = 0;
      for (let i = 0; i < confettiParticlesRef.current.length; i += 1) {
        const p = confettiParticlesRef.current[i];
        p.vy += 0.14;
        p.vx *= 0.985;
        p.x += p.vx;
        p.y += p.vy;
        p.rotation += p.vRot;
        if (elapsed > 1900) {
          p.alpha = Math.max(0, 1 - (elapsed - 1900) / 1400);
        }
        if (p.alpha > 0.02 && p.y < canvas.height + 24) {
          alive += 1;
          ctx.save();
          ctx.globalAlpha = p.alpha;
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rotation);
          ctx.fillStyle = p.color;
          ctx.fillRect(-p.size * 0.5, -p.size * 0.28, p.size, p.size * 0.56);
          ctx.restore();
        }
      }

      if (alive > 0 && elapsed < 3400) {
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

  const eligibleNumbers = useMemo(() => {
    const excludedSet = new Set(excludedNumbers);
    const list: number[] = [];
    const safeMin = Math.max(0, Math.floor(minNum));
    const safeMax = Math.max(safeMin + 1, Math.min(safeMin + 199, Math.floor(maxNum)));
    for (let n = safeMin; n <= safeMax; n += 1) {
      if (!excludedSet.has(n)) list.push(n);
    }
    return list;
  }, [minNum, maxNum, excludedNumbers]);

  const poolKey = useMemo(() => eligibleNumbers.join(','), [eligibleNumbers]);

  // Mutable live props ref so the Three.js RAF loop reads fresh values without rebuilding scene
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

  const canDrag = interactive && spinMode === 'manual' && (status === 'running' || status === 'idle' || status === 'draft');
  const shouldShowHint =
    showTutorialHint &&
    canDrag &&
    !hasDragged &&
    spinMode === 'manual' &&
    animationStartMs === null;

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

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

      const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 100);
      camera.position.set(2.9, 0.25, 10.6);
      camera.lookAt(0.35, -1.15, 0);

      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: 'high-performance',
      });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.12;
      renderer.domElement.style.display = 'block';
      renderer.domElement.style.width = '100%';
      renderer.domElement.style.height = '100%';
      renderer.domElement.style.touchAction = 'none';
      renderer.domElement.addEventListener('webglcontextlost', handleContextLost, false);

      container.innerHTML = '';
      container.appendChild(renderer.domElement);

      // Lighting tailored for translucent blue glass + white ceramic marbles
      const hemiLight = new THREE.HemisphereLight(0xe0f2fe, 0x0c2d57, 1.4);
      scene.add(hemiLight);

      const keyLight = new THREE.DirectionalLight(0xffffff, 2.2);
      keyLight.position.set(5.5, 7, 8);
      scene.add(keyLight);

      const rimLight = new THREE.DirectionalLight(0x38bdf8, 1.6);
      rimLight.position.set(-6, 3, -5);
      scene.add(rimLight);

      const bottomFill = new THREE.DirectionalLight(0x7dd3fc, 0.9);
      bottomFill.position.set(0, -6, 5);
      scene.add(bottomFill);

      // --- Rotating drum group (NO exterior cage!) ---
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

      // Subtle inner back-face tint for depth
      const innerSphereMat = new THREE.MeshBasicMaterial({
        color: 0x0284c7,
        transparent: true,
        opacity: 0.09,
        depthWrite: false,
        side: THREE.BackSide,
      });
      materialsToDispose.push(innerSphereMat);
      const innerSphereMesh = new THREE.Mesh(sphereGeo, innerSphereMat);
      innerSphereMesh.renderOrder = 0;
      drumGroup.add(innerSphereMesh);

      // Subtle specular equatorial halo ring (acrylic seam, NOT a cage)
      const seamGeo = new THREE.TorusGeometry(SPHERE_RADIUS + 0.015, 0.018, 12, 64);
      geometriesToDispose.push(seamGeo);
      const seamMat = new THREE.MeshBasicMaterial({
        color: 0xbae6fd,
        transparent: true,
        opacity: 0.28,
        depthWrite: false,
      });
      materialsToDispose.push(seamMat);
      const seamRing = new THREE.Mesh(seamGeo, seamMat);
      seamRing.rotation.y = Math.PI / 2;
      drumGroup.add(seamRing);

      // Discrete interior baffles (conmutable via bafflesEnabled)
      const baffleGroup = new THREE.Group();
      drumGroup.add(baffleGroup);
      const baffleGeo = new THREE.BoxGeometry(SPHERE_RADIUS * 1.15, 0.34, 0.075);
      geometriesToDispose.push(baffleGeo);
      const baffleMat = new THREE.MeshStandardMaterial({
        color: 0x7dd3fc,
        transparent: true,
        opacity: 0.42,
        roughness: 0.25,
        metalness: 0.15,
      });
      materialsToDispose.push(baffleMat);
      const baffleAngles: number[] = [];
      for (let i = 0; i < BAFFLE_COUNT; i += 1) {
        const theta = (i / BAFFLE_COUNT) * Math.PI * 2;
        baffleAngles.push(theta);
        const baffle = new THREE.Mesh(baffleGeo, baffleMat);
        const r = SPHERE_RADIUS - 0.22;
        baffle.position.set(0, Math.sin(theta) * r, Math.cos(theta) * r);
        baffle.rotation.x = -theta;
        baffleGroup.add(baffle);
      }

      // Metallic axle hubs (strictly on left/right sides)
      const metalMat = new THREE.MeshStandardMaterial({
        color: 0xcbd5e1,
        roughness: 0.26,
        metalness: 0.85,
      });
      const darkMetalMat = new THREE.MeshStandardMaterial({
        color: 0x1e293b,
        roughness: 0.42,
        metalness: 0.72,
      });
      const gripMat = new THREE.MeshStandardMaterial({
        color: 0x38bdf8,
        emissive: 0x0284c7,
        emissiveIntensity: canDrag ? 0.45 : 0.1,
        roughness: 0.22,
        metalness: 0.18,
      });
      materialsToDispose.push(metalMat, darkMetalMat, gripMat);

      const hubGeo = new THREE.CylinderGeometry(0.18, 0.22, 0.24, 24);
      geometriesToDispose.push(hubGeo);
      const leftHub = new THREE.Mesh(hubGeo, metalMat);
      leftHub.rotation.z = Math.PI / 2;
      leftHub.position.set(-SPHERE_RADIUS - 0.08, 0, 0);
      drumGroup.add(leftHub);

      const rightHub = new THREE.Mesh(hubGeo, metalMat);
      rightHub.rotation.z = Math.PI / 2;
      rightHub.position.set(SPHERE_RADIUS + 0.08, 0, 0);
      drumGroup.add(rightHub);

      // --- Right-hand Crank coupled 1:1 to drumGroup.rotation.x ---
      const crankGroup = new THREE.Group();
      crankGroup.position.set(SPHERE_RADIUS + 0.16, 0, 0);
      drumGroup.add(crankGroup);

      const axleGeo = new THREE.CylinderGeometry(0.085, 0.085, 0.92, 18);
      geometriesToDispose.push(axleGeo);
      const axleMesh = new THREE.Mesh(axleGeo, metalMat);
      axleMesh.rotation.z = Math.PI / 2;
      axleMesh.position.set(0.42, 0, 0);
      crankGroup.add(axleMesh);

      const armGeo = new THREE.BoxGeometry(0.11, 1.32, 0.14);
      geometriesToDispose.push(armGeo);
      const armMesh = new THREE.Mesh(armGeo, metalMat);
      armMesh.position.set(0.9, 0.58, 0);
      crankGroup.add(armMesh);

      const armCapGeo = new THREE.CylinderGeometry(0.1, 0.1, 0.15, 16);
      geometriesToDispose.push(armCapGeo);
      const armTopCap = new THREE.Mesh(armCapGeo, metalMat);
      armTopCap.rotation.z = Math.PI / 2;
      armTopCap.position.set(0.9, 1.24, 0);
      crankGroup.add(armTopCap);

      const gripGeo = new THREE.CylinderGeometry(0.185, 0.16, 0.82, 24);
      geometriesToDispose.push(gripGeo);
      const gripMesh = new THREE.Mesh(gripGeo, gripMat);
      gripMesh.rotation.z = Math.PI / 2;
      gripMesh.position.set(1.34, 1.24, 0);
      crankGroup.add(gripMesh);

      // --- Minimalist support frame (strictly outside sphere sides) ---
      const standPostGeo = new THREE.CylinderGeometry(0.09, 0.13, 4.9, 16);
      geometriesToDispose.push(standPostGeo);

      const leftPost = new THREE.Mesh(standPostGeo, darkMetalMat);
      leftPost.position.set(-SPHERE_RADIUS - 0.42, -2.4, 0);
      scene.add(leftPost);

      const rightPost = new THREE.Mesh(standPostGeo, darkMetalMat);
      rightPost.position.set(SPHERE_RADIUS + 0.42, -2.4, 0);
      scene.add(rightPost);

      const bearingGeo = new THREE.TorusGeometry(0.18, 0.055, 12, 24);
      geometriesToDispose.push(bearingGeo);
      const leftBearing = new THREE.Mesh(bearingGeo, metalMat);
      leftBearing.rotation.y = Math.PI / 2;
      leftBearing.position.set(-SPHERE_RADIUS - 0.42, 0, 0);
      scene.add(leftBearing);

      const rightBearing = new THREE.Mesh(bearingGeo, metalMat);
      rightBearing.rotation.y = Math.PI / 2;
      rightBearing.position.set(SPHERE_RADIUS + 0.42, 0, 0);
      scene.add(rightBearing);

      const baseGeo = new THREE.BoxGeometry((SPHERE_RADIUS + 0.72) * 2, 0.18, 1.85);
      geometriesToDispose.push(baseGeo);
      const baseMesh = new THREE.Mesh(baseGeo, darkMetalMat);
      baseMesh.position.set(0, -4.98, 0.25);
      scene.add(baseMesh);

      // --- Outlet funnel + upgraded U-channel acrylic Zigzag chute ---
      const rampFloorMat = new THREE.MeshPhysicalMaterial({
        color: 0x0ea5e9,
        transparent: true,
        opacity: 0.34,
        roughness: 0.16,
        metalness: 0.12,
        clearcoat: 0.8,
        depthWrite: false,
      });
      const rampWallMat = new THREE.MeshPhysicalMaterial({
        color: 0x7dd3fc,
        transparent: true,
        opacity: 0.24,
        roughness: 0.14,
        metalness: 0.18,
        depthWrite: false,
      });
      const railMat = new THREE.MeshStandardMaterial({
        color: 0xe0f2fe,
        emissive: 0x0284c7,
        emissiveIntensity: 0.35,
        transparent: true,
        opacity: 0.72,
        roughness: 0.18,
        metalness: 0.5,
      });
      materialsToDispose.push(rampFloorMat, rampWallMat, railMat);

      const segOrientQuat = new THREE.Quaternion();
      const segDirNorm = new THREE.Vector3();
      const bumperGeo = new THREE.CylinderGeometry(0.11, 0.11, 0.42, 16);
      geometriesToDispose.push(bumperGeo);

      for (let i = 0; i < ZIGZAG_WAYPOINTS.length - 1; i += 1) {
        const a = ZIGZAG_WAYPOINTS[i];
        const b = ZIGZAG_WAYPOINTS[i + 1];
        const mid = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5);
        const segVec = new THREE.Vector3().subVectors(b, a);
        const len = segVec.length();
        segDirNorm.copy(segVec).divideScalar(len);
        segOrientQuat.setFromUnitVectors(UP_VEC, segDirNorm);

        // Chute bottom bed
        const bedGeo = new THREE.BoxGeometry(0.54, len + 0.14, 0.08);
        geometriesToDispose.push(bedGeo);
        const bedMesh = new THREE.Mesh(bedGeo, rampFloorMat);
        bedMesh.position.copy(mid);
        bedMesh.position.y -= 0.2;
        bedMesh.quaternion.copy(segOrientQuat);
        scene.add(bedMesh);

        // Left & right translucent U-channel retaining walls
        const sideWallGeo = new THREE.BoxGeometry(0.05, len + 0.14, 0.28);
        geometriesToDispose.push(sideWallGeo);
        const leftWall = new THREE.Mesh(sideWallGeo, rampWallMat);
        leftWall.position.copy(mid);
        leftWall.position.y -= 0.14;
        leftWall.position.z += 0.11;
        leftWall.quaternion.copy(segOrientQuat);
        leftWall.translateX(-0.26);
        scene.add(leftWall);

        const rightWall = new THREE.Mesh(sideWallGeo, rampWallMat);
        rightWall.position.copy(mid);
        rightWall.position.y -= 0.14;
        rightWall.position.z += 0.11;
        rightWall.quaternion.copy(segOrientQuat);
        rightWall.translateX(0.26);
        scene.add(rightWall);

        // Subtle glowing front lip rail
        const railGeo = new THREE.CylinderGeometry(0.022, 0.022, len + 0.08, 10);
        geometriesToDispose.push(railGeo);
        const rail = new THREE.Mesh(railGeo, railMat);
        rail.position.copy(mid);
        rail.position.y -= 0.12;
        rail.position.z += 0.25;
        rail.quaternion.copy(segOrientQuat);
        scene.add(rail);

        // Corner bumper cylinder deflecting the ball smoothly at turns
        if (i >= 1 && i < ZIGZAG_WAYPOINTS.length - 1) {
          const bumper = new THREE.Mesh(bumperGeo, railMat);
          bumper.rotation.x = Math.PI / 2;
          bumper.position.copy(b);
          bumper.position.y -= 0.18;
          bumper.position.z += 0.04;
          scene.add(bumper);
        }
      }

      // Showcase vitrine cradle at the bottom center
      const cradleGeo = new THREE.CylinderGeometry(0.56, 0.64, 0.14, 32);
      geometriesToDispose.push(cradleGeo);
      const cradleMat = new THREE.MeshStandardMaterial({
        color: 0x0ea5e9,
        emissive: 0x0369a1,
        emissiveIntensity: 0.45,
        roughness: 0.2,
        metalness: 0.55,
      });
      materialsToDispose.push(cradleMat);
      const cradleMesh = new THREE.Mesh(cradleGeo, cradleMat);
      cradleMesh.position.set(0, -5.06, 0.56);
      scene.add(cradleMesh);

      const glassRimGeo = new THREE.TorusGeometry(0.58, 0.028, 12, 36);
      geometriesToDispose.push(glassRimGeo);
      const glassRimMesh = new THREE.Mesh(glassRimGeo, railMat);
      glassRimMesh.rotation.x = Math.PI / 2;
      glassRimMesh.position.set(0, -4.96, 0.56);
      scene.add(glassRimMesh);

      // --- Double-sided marbles ---
      const count = eligibleNumbers.length;
      const marbleRadius = Math.max(0.165, Math.min(0.32, 1.02 / Math.cbrt(Math.max(count, 8))));
      const marbleGeo = new THREE.SphereGeometry(marbleRadius, 22, 18);
      geometriesToDispose.push(marbleGeo);

      const marbles: MarbleBody[] = [];
      for (let i = 0; i < count; i += 1) {
        const num = eligibleNumbers[i];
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

        // Seed marbles neatly in the lower hemisphere without overlap
        const layerAngle = i * 2.39996;
        const dist = 0.25 + Math.sqrt((i + 0.5) / Math.max(count, 1)) * (SPHERE_RADIUS - marbleRadius - 0.35);
        const px = Math.cos(layerAngle) * dist * 0.85;
        const pz = Math.sin(layerAngle) * dist * 0.85;
        const py = -Math.sqrt(Math.max(0, (SPHERE_RADIUS - marbleRadius - 0.2) ** 2 - px * px - pz * pz)) * 0.72 + (i % 3) * 0.14;

        mesh.position.set(px, Math.min(py, -0.15), pz);
        // Align marble face casually forward at rest
        mesh.rotation.set(0, (i % 2 === 0 ? 0 : Math.PI) + (i % 5) * 0.12, 0);
        scene.add(mesh);

        marbles.push({
          num,
          mesh,
          pos: mesh.position.clone(),
          vel: new THREE.Vector3(0, 0, 0),
          angVel: new THREE.Vector3(0, 0, 0),
          radius: marbleRadius,
          isWinner: false,
        });
      }

      // --- State variables for drum spin, pointer drag, and extraction ---
      let drumAngle = 0;
      let drumVel = 0;
      let lastRemoteTs = 0;
      let isDragging = false;
      let dragAnchor: 'crank' | 'sphere' = 'sphere';
      let lastDragAngle = 0;
      let lastPointerY = 0;
      let pendingDragDelta = 0;
      let lastBroadcastMs = 0;
      let lastSentVel = 0;
      let animationCompletedFired = false;
      let lastAnimStartSeen: number | null = null;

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
          p.interactive && p.spinMode === 'manual' && p.animationStartMs === null;
        if (!allow) return;

        const drumPt = projectWorldPoint(0, 0, 0, TMP_PROJ_CENTER);
        const crankPt = projectWorldPoint(SPHERE_RADIUS + 0.9, 0, 0, TMP_CRANK_PROJ);
        const dDrum = Math.hypot(e.clientX - drumPt.x, e.clientY - drumPt.y);
        const dCrank = Math.hypot(e.clientX - crankPt.x, e.clientY - crankPt.y);

        dragAnchor = dCrank < dDrum ? 'crank' : 'sphere';
        const pivot = dragAnchor === 'crank' ? crankPt : drumPt;

        isDragging = true;
        setHasDragged(true);
        lastDragAngle = Math.atan2(e.clientY - pivot.y, e.clientX - pivot.x);
        lastPointerY = e.clientY;
        pendingDragDelta = 0;
        renderer!.domElement.setPointerCapture(e.pointerId);
      };

      const onPointerMove = (e: PointerEvent) => {
        if (!isDragging) return;
        const pivot =
          dragAnchor === 'crank'
            ? projectWorldPoint(SPHERE_RADIUS + 0.9, 0, 0, TMP_CRANK_PROJ)
            : projectWorldPoint(0, 0, 0, TMP_PROJ_CENTER);

        const dx = e.clientX - pivot.x;
        const dyPivot = e.clientY - pivot.y;
        const distFromPivot = Math.hypot(dx, dyPivot);
        const angle = Math.atan2(dyPivot, dx);

        let dTheta = angle - lastDragAngle;
        if (dTheta > Math.PI) dTheta -= Math.PI * 2;
        if (dTheta < -Math.PI) dTheta += Math.PI * 2;
        lastDragAngle = angle;

        const dy = e.clientY - lastPointerY;
        lastPointerY = e.clientY;

        // Smooth blend: circular drag around pivot + vertical drag near center / on crank handle
        const radiusFactor = Math.min(1, distFromPivot / 48);
        const vertWeight = dragAnchor === 'crank' ? Math.max(0.45, 1 - radiusFactor * 0.45) : 1 - radiusFactor * 0.55;
        const blended = dTheta * radiusFactor + dy * 0.014 * vertWeight;
        const clamped = THREE.MathUtils.clamp(blended, -0.45, 0.45);
        pendingDragDelta = THREE.MathUtils.clamp(pendingDragDelta + clamped, -0.9, 0.9);
      };

      const onPointerUp = (e: PointerEvent) => {
        if (!isDragging) return;
        isDragging = false;
        try {
          renderer!.domElement.releasePointerCapture(e.pointerId);
        } catch {
          // ignore if capture already released
        }
        if (livePropsRef.current.onCrankChange) {
          livePropsRef.current.onCrankChange(drumAngle, drumVel);
        }
      };

      renderer.domElement.addEventListener('pointerdown', onPointerDown);
      renderer.domElement.addEventListener('pointermove', onPointerMove);
      renderer.domElement.addEventListener('pointerup', onPointerUp);
      renderer.domElement.addEventListener('pointercancel', onPointerUp);

      // ResizeObserver guard (handles 0-size containers safely)
      const updateSize = () => {
        if (!container || !renderer) return;
        const w = container.clientWidth;
        const h = container.clientHeight;
        if (w <= 0 || h <= 0) return;
        camera.aspect = w / h;
        // Pull camera slightly back on narrow mobile portrait screens so crank stays visible
        camera.position.z = w < 460 ? 13.0 : w < 640 ? 11.8 : 10.6;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h, false);
      };

      updateSize();
      const resizeObserver = new ResizeObserver(() => updateSize());
      resizeObserver.observe(container);

      // --- Main animation & physics loop ---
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
        }

        // Apply remote crank sync for non-dragging spectators/moderators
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

        let extractProgress = 0;
        let showWinnerInVitrine = isCompleted;

        if (isExtracting && props.animationStartMs !== null) {
          const syncedNow = Date.now() + props.serverTimeOffsetMs;
          const elapsed = Math.max(0, syncedNow - props.animationStartMs);
          const total = Math.max(2500, props.animationDurationMs);
          const spinOnlyEnd = props.spinMode === 'auto' ? total * 0.34 : total * 0.08;
          const rampDuration = total - spinOnlyEnd;

          if (elapsed >= spinOnlyEnd) {
            extractProgress = Math.min(1, (elapsed - spinOnlyEnd) / Math.max(1000, rampDuration));
            if (extractProgress >= 1) {
              showWinnerInVitrine = true;
              if (!animationCompletedFired && props.onAnimationComplete) {
                animationCompletedFired = true;
                props.onAnimationComplete();
              }
            }
          }
        }

        // Drive drum angular velocity
        if (isAutoRunning && extractProgress < 0.7) {
          // Smooth accelerated spin during auto mode, easing down once ball drops
          const targetVel = extractProgress < 0.05 ? 6.8 : 2.1;
          drumVel = THREE.MathUtils.lerp(drumVel, targetVel, dt * 3.5);
          drumAngle += drumVel * dt;
        } else if (isDragging) {
          // Apply accumulated drag delta smoothly; holding mouse still naturally decays velocity to 0
          const appliedDelta = pendingDragDelta;
          pendingDragDelta = 0;
          drumAngle += appliedDelta;
          const instantVel = THREE.MathUtils.clamp(appliedDelta / dt, -14, 14);
          drumVel = THREE.MathUtils.lerp(drumVel, instantVel, 0.45);
          if (Math.abs(drumVel) < 0.02) drumVel = 0;
        } else {
          // Strong damping + zero cut so drum never drifts on its own
          const damping = isRunning ? 0.94 : 0.85;
          drumVel *= Math.pow(damping, dt * 60);
          if (Math.abs(drumVel) < 0.015) {
            drumVel = 0;
          }
          drumAngle += drumVel * dt;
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

        drumGroup.rotation.x = drumAngle;

        const winnerBody =
          props.winnerNum !== null
            ? marbles.find((m) => m.num === props.winnerNum) ?? null
            : null;

        // Only treat physics as actively tumbling when the drum is actually turning!
        const isSpinning = Math.abs(drumVel) > 0.08;

        // --- Step 1: Integrate winner animation + non-winning gravity & baffles ---
        for (let i = 0; i < marbles.length; i += 1) {
          const m = marbles[i];
          m.isWinner = Boolean(winnerBody && m === winnerBody);

          if (m.isWinner && (extractProgress > 0 || showWinnerInVitrine)) {
            if (showWinnerInVitrine) {
              // Seated smoothly in showcase cradle + slow reveal orienting nearer numbered face toward camera (+Z)
              TMP_RAMP_POS.copy(ZIGZAG_WAYPOINTS[ZIGZAG_WAYPOINTS.length - 1]);
              m.pos.lerp(TMP_RAMP_POS, Math.min(1, dt * 6));
              m.mesh.position.copy(m.pos);
              m.mesh.scale.lerp(WINNER_SCALE_VEC, Math.min(1, dt * 4.2));

              TMP_LOCAL_Z.set(0, 0, 1).applyQuaternion(m.mesh.quaternion);
              const dotFront = TMP_LOCAL_Z.dot(TMP_CAM_FORWARD);
              const targetQuat = dotFront >= 0 ? TMP_TARGET_QUAT_A : TMP_TARGET_QUAT_B;
              m.mesh.quaternion.slerp(targetQuat, Math.min(1, dt * 3.4));

              // Fire celebratory confetti once per revealed draw
              const confettiKey = `${props.animationStartMs ?? props.status}:${props.winnerNum}`;
              if (
                isExtracting &&
                lastConfettiDrawRef.current !== confettiKey
              ) {
                lastConfettiDrawRef.current = confettiKey;
                launchConfetti();
              }
            } else {
              // 3-phase organic extraction:
              //   Phase A (0.00 -> 0.66): Organic gravity-accelerated roll down U-channel zigzag, resting naturally
              //   Phase B (0.66 -> 0.73): Brief dramatic pause in whatever orientation the ball landed
              //   Phase C (0.73 -> 1.00): Slow smooth reveal rotating numbered face toward camera (+Z)
              const rollPhaseEnd = 0.66;
              const revealPhaseStart = 0.73;

              if (extractProgress <= rollPhaseEnd) {
                const rollT = extractProgress / rollPhaseEnd;
                const prevRollT = Math.max(0, (extractProgress - 0.012) / rollPhaseEnd);
                sampleZigzagPath(prevRollT, TMP_RAMP_PREV);
                sampleZigzagPath(rollT, TMP_RAMP_POS);
                m.pos.copy(TMP_RAMP_POS);
                m.mesh.position.copy(m.pos);
                m.mesh.scale.setScalar(1.0 + rollT * 0.25);

                TMP_RAMP_DIR.subVectors(TMP_RAMP_POS, TMP_RAMP_PREV);
                const dist = TMP_RAMP_DIR.length();
                if (dist > 0.0001) {
                  TMP_RAMP_DIR.divideScalar(dist);
                  TMP_AXIS.crossVectors(UP_VEC, TMP_RAMP_DIR).normalize();
                  if (TMP_AXIS.lengthSq() > 0.0001) {
                    TMP_QUAT.setFromAxisAngle(TMP_AXIS, (dist / m.radius) * 0.92);
                    m.mesh.quaternion.premultiply(TMP_QUAT);
                  }
                }
              } else if (extractProgress < revealPhaseStart) {
                // Resting naturally in cradle just before the slow reveal turn
                TMP_RAMP_POS.copy(ZIGZAG_WAYPOINTS[ZIGZAG_WAYPOINTS.length - 1]);
                m.pos.copy(TMP_RAMP_POS);
                m.mesh.position.copy(m.pos);
                m.mesh.scale.setScalar(1.25);
              } else {
                // Slow graceful turn toward the nearer numbered face + gentle zoom spotlight
                const revealT = Math.min(1, (extractProgress - revealPhaseStart) / (1 - revealPhaseStart));
                const smoothReveal =
                  revealT < 0.5
                    ? 2 * revealT * revealT
                    : 1 - Math.pow(-2 * revealT + 2, 2) / 2;

                TMP_RAMP_POS.copy(ZIGZAG_WAYPOINTS[ZIGZAG_WAYPOINTS.length - 1]);
                m.pos.copy(TMP_RAMP_POS);
                m.mesh.position.copy(m.pos);
                m.mesh.scale.setScalar(1.25 + smoothReveal * 0.3);

                TMP_LOCAL_Z.set(0, 0, 1).applyQuaternion(m.mesh.quaternion);
                const targetQuat =
                  TMP_LOCAL_Z.dot(TMP_CAM_FORWARD) >= 0 ? TMP_TARGET_QUAT_A : TMP_TARGET_QUAT_B;
                m.mesh.quaternion.slerp(targetQuat, Math.min(1, dt * (1.8 + smoothReveal * 3.8)));

                const confettiKey = `${props.animationStartMs ?? props.status}:${props.winnerNum}`;
                if (revealT > 0.88 && lastConfettiDrawRef.current !== confettiKey) {
                  lastConfettiDrawRef.current = confettiKey;
                  launchConfetti();
                }
              }
            }
            continue;
          }

          // Keep non-winning marbles inside sphere at natural scale
          m.mesh.scale.setScalar(1);

          // Apply gravity
          m.vel.y += GRAVITY * dt;

          // Subtle lateral agitation only when actually spinning fast for authentic mixing
          if (isSpinning && Math.abs(drumVel) > 1.4) {
            const agit = Math.min(3.5, Math.abs(drumVel) * 0.45);
            m.vel.x += Math.sin(nowPerf * 0.008 + i * 1.7) * agit * dt;
            m.vel.z += Math.cos(nowPerf * 0.007 + i * 2.3) * agit * dt;
          }

          m.pos.addScaledVector(m.vel, dt);

          // Interior baffle impulse collisions (sign matches drumGroup.rotation.x: theta - drumAngle)
          if (props.bafflesEnabled && isSpinning) {
            for (let b = 0; b < baffleAngles.length; b += 1) {
              const theta = baffleAngles[b] - drumAngle;
              const by = Math.sin(theta) * (SPHERE_RADIUS - 0.22);
              const bz = Math.cos(theta) * (SPHERE_RADIUS - 0.22);
              TMP_BAFFLE_LOCAL.set(m.pos.x, m.pos.y - by, m.pos.z - bz);
              const d = TMP_BAFFLE_LOCAL.length();
              const hitR = m.radius + 0.16;
              if (d < hitR && Math.abs(m.pos.x) < SPHERE_RADIUS * 0.58) {
                TMP_NORMAL.set(0, -Math.sin(theta), -Math.cos(theta)).normalize();
                TMP_BAFFLE_VEL.set(0, -drumVel * bz, drumVel * by);
                m.vel.lerp(TMP_BAFFLE_VEL, 0.34);
                m.vel.addScaledVector(TMP_NORMAL, Math.abs(drumVel) * 0.35);
                m.pos.addScaledVector(TMP_NORMAL, (hitR - d) * 0.45);
              }
            }
          }
        }

        // --- Step 2: 3 constraint-relaxation iterations (marble-marble FIRST, sphere wall SECOND) ---
        // Resolves pile pressure stably so marbles NEVER snap-bounce off the wall in a loop.
        for (let iter = 0; iter < 3; iter += 1) {
          const applyImpulse = iter === 0;

          // Marble-marble collisions (strictly addScaledVector, NEVER subScaledVector)
          for (let i = 0; i < marbles.length; i += 1) {
            const a = marbles[i];
            if (a.isWinner && (extractProgress > 0 || showWinnerInVitrine)) continue;

            for (let j = i + 1; j < marbles.length; j += 1) {
              const b = marbles[j];
              if (b.isWinner && (extractProgress > 0 || showWinnerInVitrine)) continue;

              TMP_DIFF.subVectors(b.pos, a.pos);
              const minDist = a.radius + b.radius + 0.004;
              const distSq = TMP_DIFF.lengthSq();
              if (distSq > 0.000001 && distSq < minDist * minDist) {
                const dist = Math.sqrt(distSq);
                TMP_NORMAL.copy(TMP_DIFF).divideScalar(dist);
                const overlap = (minDist - dist) * 0.5;

                a.pos.addScaledVector(TMP_NORMAL, -overlap);
                b.pos.addScaledVector(TMP_NORMAL, overlap);

                if (applyImpulse) {
                  TMP_REL_VEL.subVectors(b.vel, a.vel);
                  const vn = TMP_REL_VEL.dot(TMP_NORMAL);
                  if (vn < -0.35) {
                    const restitution = isSpinning ? 0.28 : 0.0;
                    const impulse = -(1 + restitution) * vn * 0.5;
                    a.vel.addScaledVector(TMP_NORMAL, -impulse);
                    b.vel.addScaledVector(TMP_NORMAL, impulse);
                  } else if (vn < 0) {
                    // Dead-zone damping eliminates micro-jitter in resting pile
                    const impulse = -vn * 0.5;
                    a.vel.addScaledVector(TMP_NORMAL, -impulse);
                    b.vel.addScaledVector(TMP_NORMAL, impulse);
                  }
                }
              }
            }
          }

          // Sphere inner-wall containment (always resolved LAST in each iteration)
          for (let i = 0; i < marbles.length; i += 1) {
            const m = marbles[i];
            if (m.isWinner && (extractProgress > 0 || showWinnerInVitrine)) continue;

            const maxDist = SPHERE_RADIUS - m.radius - 0.03;
            const distSq = m.pos.lengthSq();
            if (distSq > maxDist * maxDist) {
              const dist = Math.sqrt(distSq);
              TMP_NORMAL.copy(m.pos).divideScalar(dist);
              m.pos.copy(TMP_NORMAL).multiplyScalar(maxDist);

              if (applyImpulse) {
                // Wall linear velocity from drum rotation around X axis: omega = (drumVel, 0, 0)
                const wallVelY = -drumVel * m.pos.z;
                const wallVelZ = drumVel * m.pos.y;
                TMP_REL_VEL.set(m.vel.x, m.vel.y - wallVelY, m.vel.z - wallVelZ);

                const vn = TMP_REL_VEL.dot(TMP_NORMAL);
                if (vn > 0.35) {
                  const restitution = isSpinning ? 0.25 : 0.0;
                  m.vel.addScaledVector(TMP_NORMAL, -(1 + restitution) * vn);
                } else if (vn > 0) {
                  m.vel.addScaledVector(TMP_NORMAL, -vn);
                }

                // Friction transfers drum spin into marble lift & rotation
                const friction = isSpinning ? 0.16 : 0.32;
                TMP_TANGENT.copy(TMP_REL_VEL).addScaledVector(TMP_NORMAL, -Math.max(0, vn));
                m.vel.addScaledVector(TMP_TANGENT, -friction);

                if (isSpinning) {
                  TMP_AXIS.crossVectors(TMP_NORMAL, TMP_TANGENT);
                  m.angVel.addScaledVector(TMP_AXIS, 0.32);
                }
              }
            }
          }
        }

        // --- Step 3: Damping, rest snap & mesh sync ---
        for (let i = 0; i < marbles.length; i += 1) {
          const m = marbles[i];
          if (m.isWinner && (extractProgress > 0 || showWinnerInVitrine)) continue;

          const linDamp = isSpinning ? 0.986 : 0.84;
          const angDamp = isSpinning ? 0.955 : 0.74;
          m.vel.multiplyScalar(Math.pow(linDamp, dt * 60));
          m.angVel.multiplyScalar(Math.pow(angDamp, dt * 60));

          if (!isSpinning) {
            if (m.vel.lengthSq() < 0.008) m.vel.set(0, 0, 0);
            if (m.angVel.lengthSq() < 0.01) m.angVel.set(0, 0, 0);
          }

          m.mesh.position.copy(m.pos);
          const angSpeed = m.angVel.length();
          if (angSpeed > 0.006) {
            TMP_AXIS.copy(m.angVel).divideScalar(angSpeed);
            TMP_QUAT.setFromAxisAngle(TMP_AXIS, angSpeed * dt);
            m.mesh.quaternion.premultiply(TMP_QUAT);
          }
        }

        // Project 3D right-hand crank handle position for the animated tutorial ring
        if (crankHintElRef.current && renderer) {
          const w = renderer.domElement.clientWidth;
          const h = renderer.domElement.clientHeight;
          if (w > 0 && h > 0) {
            TMP_CRANK_PROJ.set(SPHERE_RADIUS + 1.15, 0.35, 0).project(camera);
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
  }, [poolKey, eligibleNumbers]);

  if (webglFailed) {
    return (
      <div
        className={`relative flex w-full flex-col items-center justify-center rounded-3xl border border-sky-400/25 bg-slate-900/70 p-8 text-center ${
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
          Rango activo: {minNum}–{maxNum} · {eligibleNumbers.length} bolas elegibles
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
        aria-label="Bombo 3D de sorteos con manivela lateral derecha"
      />

      {/* Celebratory confetti burst overlay (zero extra dependencies) */}
      <canvas
        ref={confettiCanvasRef}
        className="pointer-events-none absolute inset-0 z-20 h-full w-full"
        aria-hidden="true"
      />

      {/* Projected animated crank zone ring + top instruction pill for manual mode */}
      {shouldShowHint && (
        <>
          <div
            ref={crankHintElRef}
            className="pointer-events-none absolute z-10 flex -translate-x-1/2 -translate-y-1/2 flex-col items-center"
            style={{ left: '78%', top: '38%' }}
          >
            <div className="relative flex h-24 w-24 items-center justify-center">
              <span className="animate-live-ring absolute inset-0 rounded-full border-2 border-dashed border-sky-300/75" />
              <svg
                viewBox="0 0 64 64"
                className="animate-crank-hint h-20 w-20 text-sky-300 drop-shadow-[0_0_8px_rgba(56,189,248,0.8)]"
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
              <span className="h-3 w-3 rounded-full bg-sky-300 shadow-[0_0_12px_rgba(56,189,248,1)]" />
            </div>
            <span className="mt-1 whitespace-nowrap rounded-full border border-sky-300/45 bg-slate-950/85 px-2.5 py-0.5 text-[11px] font-bold text-sky-100 shadow-md">
              Gira la manivela aquí
            </span>
          </div>

          <div className="pointer-events-none absolute inset-x-0 top-4 flex justify-center px-4">
            <div className="flex items-center gap-2 rounded-full border border-sky-300/35 bg-slate-950/75 px-3.5 py-1.5 text-xs font-medium text-sky-100 shadow-lg backdrop-blur-md">
              <span>Arrastra en círculo o arriba/abajo sobre la manivela</span>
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
        {eligibleNumbers.length} bolas · {minNum}–{maxNum}
      </div>
    </div>
  );
}
