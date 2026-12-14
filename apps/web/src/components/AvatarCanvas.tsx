/**
 * Skeletal playback of *recorded* motion.
 *
 * The avatar does not invent signing: it replays the landmark frames that were
 * enrolled for a sign, so what you see is the data that was actually recorded.
 * See docs/LIMITATIONS.md before calling this a linguistically validated avatar.
 */

import { useEffect, useRef } from "react";
import * as THREE from "three";

type Props = {
  frames: number[][] | null;
  playing: boolean;
  speed?: number;
  durationMs?: number;
  onFinish?: () => void;
};

const POSE_POINTS = 9;
const HAND_POINTS = 21;
const TOTAL_JOINTS = POSE_POINTS + HAND_POINTS * 2;

const HAND_BONES: [number, number][] = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20],
  [0, 17],
];

const POSE_BONES: [number, number][] = [
  [0, 1], [0, 2], [1, 2], [1, 3], [3, 5], [2, 4], [4, 6], [5, 6],
];

type Runtime = {
  joints: THREE.Mesh[];
  poseLine: THREE.Line;
  leftLine: THREE.Line;
  rightLine: THREE.Line;
};

function makeLine(count: number, color: number): THREE.Line {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  const material = new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.85 });
  return new THREE.Line(geometry, material);
}

function writeLine(line: THREE.Line, points: number[][], pairs: [number, number][]): void {
  const attr = line.geometry.getAttribute("position") as THREE.BufferAttribute;
  const array = attr.array as Float32Array;
  pairs.forEach(([a, b], i) => {
    const pa = points[a] ?? [0, 0];
    const pb = points[b] ?? [0, 0];
    array[i * 6 + 0] = pa[0] * 0.5;
    array[i * 6 + 1] = -pa[1] * 0.5;
    array[i * 6 + 2] = 0;
    array[i * 6 + 3] = pb[0] * 0.5;
    array[i * 6 + 4] = -pb[1] * 0.5;
    array[i * 6 + 5] = 0;
  });
  attr.needsUpdate = true;
  line.geometry.computeBoundingSphere();
}

function frameParts(frame: number[]) {
  const pose: number[][] = [];
  const left: number[][] = [];
  const right: number[][] = [];
  for (let i = 0; i < POSE_POINTS; i += 1) pose.push([frame[i * 2], frame[i * 2 + 1]]);
  for (let i = 0; i < HAND_POINTS; i += 1) left.push([frame[18 + i * 2], frame[18 + i * 2 + 1]]);
  for (let i = 0; i < HAND_POINTS; i += 1) right.push([frame[60 + i * 2], frame[60 + i * 2 + 1]]);
  const presence = [frame[102] ?? 1, frame[103] ?? 0, frame[104] ?? 0];
  return { pose, left, right, presence };
}

export function AvatarCanvas({ frames, playing, speed = 1, durationMs, onFinish }: Props) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const runtimeRef = useRef<Runtime | null>(null);
  const framesRef = useRef<number[][] | null>(null);
  const playingRef = useRef(false);
  const speedRef = useRef(1);
  const durationRef = useRef(2000);
  const finishRef = useRef<(() => void) | undefined>(undefined);
  const indexRef = useRef(0);
  const clockRef = useRef(0);

  useEffect(() => {
    framesRef.current = frames;
    indexRef.current = 0;
    clockRef.current = 0;
  }, [frames]);

  useEffect(() => {
    playingRef.current = playing;
    if (playing) {
      indexRef.current = 0;
      clockRef.current = 0;
    }
  }, [playing]);

  useEffect(() => {
    speedRef.current = Math.max(0.1, speed);
  }, [speed]);

  useEffect(() => {
    durationRef.current = durationMs && durationMs > 200 ? durationMs : 2400;
  }, [durationMs]);

  useEffect(() => {
    finishRef.current = onFinish;
  }, [onFinish]);

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;

    const scene = new THREE.Scene();
    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 100);
    camera.position.set(0, 0, 10);

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setClearColor(0x000000, 0);
    mount.appendChild(renderer.domElement);

    scene.add(new THREE.AmbientLight(0xffffff, 0.75));
    const key = new THREE.DirectionalLight(0xffffff, 1.15);
    key.position.set(2, 3, 5);
    scene.add(key);
    const rim = new THREE.DirectionalLight(0x66e0ff, 0.5);
    rim.position.set(-3, -2, 2);
    scene.add(rim);

    const geometry = new THREE.SphereGeometry(0.016, 10, 10);
    const joints: THREE.Mesh[] = [];
    for (let i = 0; i < TOTAL_JOINTS; i += 1) {
      const color = i < POSE_POINTS ? 0x5eead4 : i < POSE_POINTS + HAND_POINTS ? 0xfacc15 : 0x38bdf8;
      const material = new THREE.MeshStandardMaterial({ color, roughness: 0.35, metalness: 0.1 });
      const mesh = new THREE.Mesh(geometry, material);
      mesh.visible = false;
      scene.add(mesh);
      joints.push(mesh);
    }

    const poseLine = makeLine(POSE_BONES.length * 2, 0x5eead4);
    const leftLine = makeLine(HAND_BONES.length * 2, 0xfacc15);
    const rightLine = makeLine(HAND_BONES.length * 2, 0x38bdf8);
    scene.add(poseLine, leftLine, rightLine);

    runtimeRef.current = { joints, poseLine, leftLine, rightLine };

    let raf = 0;
    let last = performance.now();

    const apply = (frame: number[]) => {
      const { pose, left, right, presence } = frameParts(frame);
      const all = [...pose, ...left, ...right];
      all.forEach((point, i) => {
        const joint = joints[i];
        const visible = i < POSE_POINTS ? presence[0] > 0.5 : i < POSE_POINTS + HAND_POINTS ? presence[1] > 0.5 : presence[2] > 0.5;
        joint.visible = visible;
        joint.position.set(point[0] * 0.5, -point[1] * 0.5, 0);
      });
      poseLine.visible = presence[0] > 0.5;
      leftLine.visible = presence[1] > 0.5;
      rightLine.visible = presence[2] > 0.5;
      writeLine(poseLine, pose, POSE_BONES);
      writeLine(leftLine, left, HAND_BONES);
      writeLine(rightLine, right, HAND_BONES);
    };

    const tick = (now: number) => {
      const dt = Math.min(120, now - last);
      last = now;
      const data = framesRef.current;

      if (data && data.length) {
        if (playingRef.current) {
          clockRef.current += dt * speedRef.current;
          const progress = Math.min(1, clockRef.current / durationRef.current);
          const idx = Math.min(data.length - 1, Math.floor(progress * data.length));
          indexRef.current = idx;
          apply(data[idx]);
          if (progress >= 1) {
            playingRef.current = false;
            finishRef.current?.();
          }
        } else {
          apply(data[Math.min(indexRef.current, data.length - 1)]);
        }
      }
      renderer.render(scene, camera);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);

    const resize = () => {
      const w = mount.clientWidth || 320;
      const h = mount.clientHeight || 240;
      renderer.setSize(w, h, false);
      const aspect = w / h;
      camera.left = -aspect;
      camera.right = aspect;
      camera.top = 1;
      camera.bottom = -1;
      camera.updateProjectionMatrix();
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(mount);

    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
      renderer.dispose();
      geometry.dispose();
      scene.traverse((obj) => {
        if (obj instanceof THREE.Mesh || obj instanceof THREE.Line) {
          (obj as any).material?.dispose?.();
        }
      });
      if (renderer.domElement.parentElement === mount) mount.removeChild(renderer.domElement);
      runtimeRef.current = null;
    };
  }, []);

  return <div className="avatar-stage" ref={mountRef} aria-label="أفاتار يعرض حركة مسجّلة" />;
}
