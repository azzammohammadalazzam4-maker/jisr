/**
 * Humanoid 3D avatar driven by the same 105-float landmark frames used for
 * recognition. It replays recorded motion (or the illustrative letter frames
 * from lib/letters.ts) as articulated body + hand geometry.
 *
 * Honesty: this is a stylised human figure, not a linguistically validated
 * signing avatar. It can only show motion that exists in the data it is given.
 */

import { useEffect, useRef } from "react";
import * as THREE from "three";
import { RELAXED_HAND, handPoints, idleFrame, neutralPose } from "../lib/letters";

export type AvatarAngle = "front" | "quarter" | "side";

type Props = {
  frames: number[][] | null;
  playing: boolean;
  speed?: number;
  durationMs?: number;
  onFinish?: () => void;
  angle?: AvatarAngle;
  /** Bump this number to restart playback from the first frame. */
  restartKey?: number;
};

type HandRig = {
  group: THREE.Group;
  joints: THREE.Mesh[];
  bones: THREE.Mesh[];
  palm: THREE.Mesh;
};

type Runtime = {
  avatar: THREE.Group;
  head: THREE.Group;
  torso: THREE.Mesh;
  pelvis: THREE.Mesh;
  waist: THREE.Mesh;
  neck: THREE.Mesh;
  shoulderL: THREE.Mesh;
  shoulderR: THREE.Mesh;
  upperL: THREE.Mesh;
  upperR: THREE.Mesh;
  foreL: THREE.Mesh;
  foreR: THREE.Mesh;
  elbowL: THREE.Mesh;
  elbowR: THREE.Mesh;
  thighL: THREE.Mesh;
  thighR: THREE.Mesh;
  handL: HandRig;
  handR: HandRig;
  camera: THREE.PerspectiveCamera;
};

const HAND_BONES: [number, number][] = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20],
  [0, 17],
];

const UP = new THREE.Vector3(0, 1, 0);
const NEUTRAL = neutralPose();

const SKIN = 0xe3ac86;
const SKIN_DARK = 0xc98f6c;
const SHIRT = 0x1b3a56;
const SHIRT_DARK = 0x152e45;
const TROUSERS = 0x18283a;
const HAIR = 0x1d1613;
const GOLD = 0xc9a25a;
const EYE = 0x241b18;
const LIP = 0xa96058;

/** Feature space (y down) -> scene space (y up). */
function toV(point: { x: number; y: number }, z: number): THREE.Vector3 {
  return new THREE.Vector3(point.x, -point.y, z);
}

function midV(a: THREE.Vector3, b: THREE.Vector3): THREE.Vector3 {
  return new THREE.Vector3((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
}

function placeSegment(mesh: THREE.Mesh, a: THREE.Vector3, b: THREE.Vector3, radius: number): void {
  const dir = new THREE.Vector3().subVectors(b, a);
  const length = dir.length();
  if (length < 1e-4) {
    mesh.visible = false;
    return;
  }
  mesh.visible = true;
  mesh.position.copy(a).addScaledVector(dir, 0.5);
  mesh.quaternion.setFromUnitVectors(UP, dir.normalize());
  mesh.scale.set(radius, length, radius);
}

function flatMaterial(color: number, roughness = 0.8): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness: 0.03 });
}

export function HumanoidAvatar({
  frames,
  playing,
  speed = 1,
  durationMs,
  onFinish,
  angle = "front",
  restartKey = 0,
}: Props) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const runtimeRef = useRef<Runtime | null>(null);
  const framesRef = useRef<number[][] | null>(frames);
  const playingRef = useRef(playing);
  const speedRef = useRef(Math.max(0.1, speed));
  const durationRef = useRef(durationMs && durationMs > 200 ? durationMs : 2400);
  const finishRef = useRef(onFinish);
  const clockRef = useRef(0);
  const appliedRef = useRef(-1);
  const angleRef = useRef<AvatarAngle>(angle);

  useEffect(() => {
    framesRef.current = frames;
    clockRef.current = 0;
    appliedRef.current = -1;
  }, [frames]);

  useEffect(() => {
    playingRef.current = playing;
    if (playing && clockRef.current >= durationRef.current) clockRef.current = 0;
  }, [playing]);

  useEffect(() => {
    clockRef.current = 0;
    appliedRef.current = -1;
  }, [restartKey]);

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
    angleRef.current = angle;
  }, [angle]);

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 100);

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setClearColor(0x000000, 0);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    mount.appendChild(renderer.domElement);

    scene.add(new THREE.HemisphereLight(0xf2f8ff, 0x1a2633, 1.05));
    const key = new THREE.DirectionalLight(0xfff4e2, 2.2);
    key.position.set(2.6, 4.2, 4.4);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.camera.left = -1.6;
    key.shadow.camera.right = 1.6;
    key.shadow.camera.top = 2.2;
    key.shadow.camera.bottom = -1.8;
    key.shadow.camera.near = 0.5;
    key.shadow.camera.far = 14;
    key.shadow.bias = -0.0006;
    key.shadow.radius = 4;
    scene.add(key);
    const rim = new THREE.DirectionalLight(0x69e6ff, 1.15);
    rim.position.set(-3.4, 1.2, -2.6);
    scene.add(rim);
    const fill = new THREE.DirectionalLight(0xcfe4ff, 0.55);
    fill.position.set(-2, -1.5, 3);
    scene.add(fill);

    // Soft floor shadow so the figure stands in a space, not in a void.
    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(1.9, 48),
      new THREE.ShadowMaterial({ opacity: 0.24 }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -1.62;
    floor.receiveShadow = true;
    scene.add(floor);

    const avatar = new THREE.Group();
    scene.add(avatar);

    const skinMat = flatMaterial(SKIN, 0.58);
    const skinDarkMat = flatMaterial(SKIN_DARK, 0.68);
    const shirtMat = flatMaterial(SHIRT, 0.86);
    const shirtDarkMat = flatMaterial(SHIRT_DARK, 0.92);
    const trousersMat = flatMaterial(TROUSERS, 0.92);
    const hairMat = flatMaterial(HAIR, 0.62);
    const goldMat = new THREE.MeshStandardMaterial({ color: GOLD, roughness: 0.32, metalness: 0.75 });
    const eyeMat = flatMaterial(EYE, 0.3);
    const whiteMat = flatMaterial(0xf3ede7, 0.35);
    const lipMat = flatMaterial(LIP, 0.55);
    const buttonMat = flatMaterial(0xd7e2ec, 0.45);

    const cylinderGeo = new THREE.CylinderGeometry(1, 1, 1, 24);
    const torsoGeo = new THREE.CylinderGeometry(1, 0.74, 1, 28);

    // Torso: tapered, shoulder-width at the top and narrower at the waist.
    const torso = new THREE.Mesh(torsoGeo, shirtMat);
    avatar.add(torso);

    const pelvis = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 18), trousersMat);
    avatar.add(pelvis);

    // Waistband bridges shirt and trousers so the silhouette does not read as
    // a floating capsule.
    const waist = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 24), trousersMat);
    avatar.add(waist);

    const thighL = new THREE.Mesh(cylinderGeo, trousersMat);
    const thighR = new THREE.Mesh(cylinderGeo, trousersMat);
    avatar.add(thighL, thighR);

    const neck = new THREE.Mesh(cylinderGeo, skinMat);
    avatar.add(neck);

    const shoulderGeo = new THREE.SphereGeometry(0.118, 20, 16);
    const shoulderL = new THREE.Mesh(shoulderGeo, shirtMat);
    const shoulderR = new THREE.Mesh(shoulderGeo.clone(), shirtMat);
    avatar.add(shoulderL, shoulderR);

    const elbowGeo = new THREE.SphereGeometry(0.082, 18, 14);
    const elbowL = new THREE.Mesh(elbowGeo, shirtMat);
    const elbowR = new THREE.Mesh(elbowGeo.clone(), shirtMat);
    avatar.add(elbowL, elbowR);

    const upperL = new THREE.Mesh(cylinderGeo, shirtMat);
    const upperR = new THREE.Mesh(cylinderGeo, shirtMat);
    const foreL = new THREE.Mesh(cylinderGeo, skinMat);
    const foreR = new THREE.Mesh(cylinderGeo, skinMat);
    avatar.add(upperL, upperR, foreL, foreR);

    const pin = new THREE.Mesh(new THREE.SphereGeometry(0.022, 12, 10), goldMat);
    avatar.add(pin);

    // Shirt front: a placket line and three buttons, like a simple shirt.
    const placket = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.62, 0.014), shirtDarkMat);
    avatar.add(placket);
    const buttonGeo = new THREE.SphereGeometry(0.015, 12, 10);
    const buttons = [0, 1, 2].map(() => {
      const button = new THREE.Mesh(buttonGeo, buttonMat);
      button.scale.set(1, 1, 0.5);
      avatar.add(button);
      return button;
    });

    // Head group: skull, face features, hair cap and bun.
    const head = new THREE.Group();
    avatar.add(head);
    const skull = new THREE.Mesh(new THREE.SphereGeometry(0.19, 28, 22), skinMat);
    skull.scale.set(0.94, 1.02, 0.92);
    head.add(skull);

    const hairCap = new THREE.Mesh(new THREE.SphereGeometry(0.198, 28, 22), hairMat);
    hairCap.scale.set(1.0, 1.03, 1.0);
    hairCap.position.set(0, 0.03, -0.035);
    head.add(hairCap);

    const bun = new THREE.Mesh(new THREE.SphereGeometry(0.088, 18, 14), hairMat);
    bun.position.set(0, 0.15, -0.17);
    bun.scale.set(0.9, 1.1, 0.9);
    head.add(bun);

    const eyeGeo = new THREE.SphereGeometry(0.023, 12, 10);
    const eyeL = new THREE.Mesh(eyeGeo, eyeMat);
    const eyeR = new THREE.Mesh(eyeGeo.clone(), eyeMat);
    eyeL.position.set(0.072, 0.015, 0.168);
    eyeR.position.set(-0.072, 0.015, 0.168);
    head.add(eyeL, eyeR);

    // White of the eye, iris and a small light dot: the face reads at a glance.
    const scleraGeo = new THREE.SphereGeometry(0.03, 16, 12);
    const irisGeo = new THREE.SphereGeometry(0.018, 14, 10);
    const glintGeo = new THREE.SphereGeometry(0.006, 8, 6);
    const eyeParts: { mesh: THREE.Mesh; baseY: number }[] = [];
    for (const side of [1, -1]) {
      const sclera = new THREE.Mesh(scleraGeo, whiteMat);
      sclera.position.set(0.072 * side, 0.015, 0.158);
      sclera.scale.set(1, 0.92, 0.6);
      const iris = new THREE.Mesh(irisGeo, eyeMat);
      iris.position.set(0.072 * side, 0.015, 0.171);
      iris.scale.set(1, 1, 0.45);
      const glint = new THREE.Mesh(glintGeo, whiteMat);
      glint.position.set(0.072 * side + 0.006, 0.022, 0.178);
      head.add(sclera, iris, glint);
      eyeParts.push({ mesh: sclera, baseY: 0.92 }, { mesh: iris, baseY: 1 }, { mesh: glint, baseY: 1 });
    }

    // Subtle cheek and chin shading gives the face more depth.
    const cheekGeo = new THREE.SphereGeometry(0.05, 14, 12);
    const cheeks: THREE.Mesh[] = [];
    for (const side of [1, -1]) {
      const cheek = new THREE.Mesh(cheekGeo, skinDarkMat);
      cheek.position.set(0.088 * side, -0.03, 0.146);
      cheek.scale.set(1, 0.85, 0.55);
      head.add(cheek);
      cheeks.push(cheek);
    }
    const chin = new THREE.Mesh(new THREE.SphereGeometry(0.062, 14, 12), skinMat);
    chin.position.set(0, -0.125, 0.13);
    chin.scale.set(1, 0.8, 0.8);
    head.add(chin);

    const browGeo = new THREE.BoxGeometry(0.06, 0.011, 0.012);
    const browL = new THREE.Mesh(browGeo, hairMat);
    const browR = new THREE.Mesh(browGeo.clone(), hairMat);
    browL.position.set(0.072, 0.06, 0.171);
    browR.position.set(-0.072, 0.06, 0.171);
    browL.rotation.z = -0.12;
    browR.rotation.z = 0.12;
    head.add(browL, browR);

    const noseMesh = new THREE.Mesh(new THREE.SphereGeometry(0.028, 12, 10), skinDarkMat);
    noseMesh.scale.set(0.8, 1.0, 0.8);
    noseMesh.position.set(0, -0.035, 0.186);
    head.add(noseMesh);

    const mouth = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.016, 0.014), lipMat);
    mouth.position.set(0, -0.085, 0.174);
    head.add(mouth);

    const earGeo = new THREE.SphereGeometry(0.034, 12, 10);
    const earL = new THREE.Mesh(earGeo, skinDarkMat);
    const earR = new THREE.Mesh(earGeo.clone(), skinDarkMat);
    earL.position.set(0.176, -0.005, 0.0);
    earR.position.set(-0.176, -0.005, 0.0);
    earL.scale.set(0.6, 1, 0.9);
    earR.scale.set(0.6, 1, 0.9);
    head.add(earL, earR);

    // Hands.
    const jointGeo = new THREE.SphereGeometry(0.021, 12, 10);
    const buildHand = (): HandRig => {
      const group = new THREE.Group();
      avatar.add(group);
      const joints: THREE.Mesh[] = [];
      for (let i = 0; i < 21; i += 1) {
        const joint = new THREE.Mesh(jointGeo, skinMat);
        group.add(joint);
        joints.push(joint);
      }
      const bones: THREE.Mesh[] = [];
      for (let i = 0; i < HAND_BONES.length; i += 1) {
        const bone = new THREE.Mesh(cylinderGeo, skinMat);
        group.add(bone);
        bones.push(bone);
      }
      const palm = new THREE.Mesh(cylinderGeo, skinMat);
      group.add(palm);
      return { group, joints, bones, palm };
    };

    const handL = buildHand();
    const handR = buildHand();

    // Every part casts a soft shadow on the floor plane.
    avatar.traverse((object) => {
      if (object instanceof THREE.Mesh) object.castShadow = true;
    });

    const runtime: Runtime = {
      avatar,
      head,
      torso,
      pelvis,
      waist,
      neck,
      shoulderL,
      shoulderR,
      upperL,
      upperR,
      foreL,
      foreR,
      elbowL,
      elbowR,
      thighL,
      thighR,
      handL,
      handR,
      camera,
    };
    runtimeRef.current = runtime;

    const applyHand = (
      rig: HandRig,
      points: { x: number; y: number }[],
      present: boolean,
      depth: number,
      mirror: boolean,
    ): void => {
      rig.group.visible = present;
      if (!present) return;
      const vecs = points.map((point) => {
        const vec = toV(point, depth);
        if (mirror) vec.x = -vec.x;
        return vec;
      });
      rig.joints.forEach((joint, i) => {
        if (vecs[i]) joint.position.copy(vecs[i]);
      });
      HAND_BONES.forEach(([a, b], i) => {
        placeSegment(rig.bones[i], vecs[a], vecs[b], 0.0195);
      });
      // Palm spans wrist (0) to middle-finger MCP (9), flattened front-to-back.
      const wrist = vecs[0];
      const mcp = vecs[9];
      const dir = new THREE.Vector3().subVectors(mcp, wrist);
      const length = dir.length();
      rig.palm.visible = length > 1e-4;
      if (rig.palm.visible) {
        rig.palm.position.copy(wrist).addScaledVector(dir, 0.5);
        rig.palm.quaternion.setFromUnitVectors(UP, dir.clone().normalize());
        rig.palm.scale.set(0.068, length, 0.038);
      }
    };

    const apply = (frame: number[]) => {
      const pose: { x: number; y: number }[] = [];
      for (let i = 0; i < 9; i += 1) pose.push({ x: frame[i * 2], y: frame[i * 2 + 1] });
      const presence = [frame[102] ?? 1, frame[103] ?? 0, frame[104] ?? 0];
      const body = presence[0] > 0.5 ? pose : NEUTRAL;

      const lShoulder = toV(body[1], 0);
      const rShoulder = toV(body[2], 0);
      const shoulderMid = midV(lShoulder, rShoulder);
      const hipL = toV(body[7], 0);
      const hipR = toV(body[8], 0);
      const hipMid = midV(hipL, hipR);

      // Torso.
      const torsoTop = shoulderMid.clone().add(new THREE.Vector3(0, 0.08, 0));
      placeSegment(torso, hipMid, torsoTop, 1);
      torso.scale.set(0.42, hipMid.distanceTo(torsoTop), 0.30);

      pelvis.position.copy(hipMid).add(new THREE.Vector3(0, -0.035, 0));
      pelvis.scale.set(0.30, 0.16, 0.245);

      waist.position.copy(hipMid).add(new THREE.Vector3(0, 0.045, 0));
      waist.scale.set(0.325, 0.10, 0.26);

      const kneeL = hipL.clone().add(new THREE.Vector3(0, -0.66, 0.02));
      const kneeR = hipR.clone().add(new THREE.Vector3(0, -0.66, 0.02));
      placeSegment(thighL, hipL, kneeL, 1);
      placeSegment(thighR, hipR, kneeR, 1);
      thighL.scale.set(0.128, hipL.distanceTo(kneeL), 0.118);
      thighR.scale.set(0.128, hipR.distanceTo(kneeR), 0.118);

      shoulderL.position.copy(lShoulder);
      shoulderR.position.copy(rShoulder);

      const noseWorld = toV(body[0], 0.02);
      const headCenter = noseWorld.clone().add(new THREE.Vector3(0, 0.085, 0));
      head.position.copy(headCenter);
      head.rotation.z = THREE.MathUtils.clamp((shoulderMid.x - noseWorld.x) * 0.5, -0.22, 0.22);
      head.rotation.y = THREE.MathUtils.clamp((noseWorld.x - shoulderMid.x) * 0.18, -0.12, 0.12);

      placeSegment(neck, shoulderMid.clone().add(new THREE.Vector3(0, -0.03, 0.01)), headCenter, 0.066);

      const elbL = toV(body[3], 0.20);
      const elbR = toV(body[4], 0.20);
      const leftHas = presence[1] > 0.5;
      const rightHas = presence[2] > 0.5;
      // A hand the camera did not see still stays on the arm, relaxed at the
      // wrist, instead of vanishing for a frame.
      const leftRest = handPoints(RELAXED_HAND.curls, 1, 170, { x: body[5].x, y: body[5].y }, 1.25);
      const rightRest = handPoints(RELAXED_HAND.curls, 1, -170, { x: body[6].x, y: body[6].y }, 1.25);
      const leftWrist = toV(leftHas ? { x: frame[18], y: frame[19] } : body[5], 0.42);
      const rightWrist = toV(rightHas ? { x: frame[60], y: frame[61] } : body[6], 0.46);

      placeSegment(upperL, lShoulder, elbL, 0.082);
      placeSegment(upperR, rShoulder, elbR, 0.082);
      placeSegment(foreL, elbL, leftWrist, 0.062);
      placeSegment(foreR, elbR, rightWrist, 0.062);
      elbowL.position.copy(elbL);
      elbowR.position.copy(elbR);

      pin.position.set(0.11, shoulderMid.y - 0.2, 0.3);
      placket.position.set(0, shoulderMid.y - 0.34, 0.302);
      buttons.forEach((button, index) => {
        button.position.set(0, shoulderMid.y - 0.18 - index * 0.18, 0.312);
      });

      const leftPoints: { x: number; y: number }[] = [];
      const rightPoints: { x: number; y: number }[] = [];
      for (let i = 0; i < 21; i += 1) {
        leftPoints.push(leftHas ? { x: frame[18 + i * 2], y: frame[19 + i * 2] } : leftRest[i]);
        rightPoints.push(rightHas ? { x: frame[60 + i * 2], y: frame[61 + i * 2] } : rightRest[i]);
      }
      applyHand(handL, leftPoints, true, 0.42, false);
      applyHand(handR, rightPoints, true, 0.46, false);
    };

    // Camera framing: head to hips.
    const placeCamera = (mode: AvatarAngle) => {
      const degrees = mode === "front" ? 0 : mode === "quarter" ? 26 : 52;
      const rad = (degrees * Math.PI) / 180;
      const radius = 5.25;
      camera.position.set(Math.sin(rad) * radius, -0.28, Math.cos(rad) * radius);
      camera.lookAt(0, -0.34, 0);
    };
    placeCamera(angleRef.current);

    let raf = 0;
    let last = performance.now();
    // Smoothed frame vector that the figure shows right now.
    let current: number[] = idleFrame(0);
    let previous: number[] | null = null;
    let activity = 0;
    let seeded = false;

    const show = (target: number[], alpha: number) => {
      if (!seeded) {
        current = target.slice();
        seeded = true;
      } else {
        const a = Math.min(1, Math.max(0.02, alpha));
        for (let i = 0; i < current.length; i += 1) current[i] += (target[i] - current[i]) * a;
      }
      apply(current);
    };

    const loop = (now: number) => {
      const dt = Math.min(120, Math.max(1, now - last));
      last = now;
      const data = framesRef.current;
      const duration = durationRef.current;
      const time = now / 1000;

      let target: number[] | null = null;
      let alpha = 1 - Math.exp(-dt / 60);
      if (data && data.length > 0) {
        if (playingRef.current) {
          clockRef.current += dt * speedRef.current;
          const progress = Math.min(1, clockRef.current / duration);
          // Blend two neighbouring frames so the motion is smooth at 60 fps.
          const pos = progress * (data.length - 1);
          const lo = Math.floor(pos);
          const hi = Math.min(data.length - 1, lo + 1);
          const t = pos - lo;
          const a = data[lo];
          const b = data[hi];
          const mixed = new Array<number>(a.length);
          for (let i = 0; i < a.length; i += 1) {
            const av = a[i];
            const bv = b[i] ?? av;
            mixed[i] = av + (bv - av) * t;
          }
          target = mixed;
          alpha = 1 - Math.exp(-dt / 32);
          if (progress >= 1) {
            playingRef.current = false;
            finishRef.current?.();
          }
        } else if (clockRef.current < duration) {
          // Paused mid-way (avatar studio): show the frame at the clock.
          const index = Math.min(data.length - 1, Math.floor((clockRef.current / duration) * data.length));
          target = data[index];
        }
      }
      // Nothing playing: breathing and both hands resting, like a person.
      if (!target) target = idleFrame(time);
      show(target, alpha);

      // How much the hands move right now: drives face and head expression.
      if (previous) {
        const moved = Math.hypot(
          current[18] - previous[18],
          current[19] - previous[19],
          current[60] - previous[60],
          current[61] - previous[61],
        );
        const level = Math.min(1, moved / (dt / 1000) / 1.5);
        activity += (level - activity) * Math.min(1, dt / 150);
      }
      previous = current.slice();

      // Face: eyebrows lift with the gesture, the mouth moves as if speaking,
      // the cheeks lift a little and the eyes blink now and then.
      const browLift = 0.004 + activity * 0.022 + Math.sin(time * 1.6) * 0.0015;
      browL.position.y = 0.06 + browLift;
      browR.position.y = 0.06 + browLift;
      browL.rotation.z = -0.12 - activity * 0.14;
      browR.rotation.z = 0.12 + activity * 0.14;
      const talk = activity * Math.max(0, Math.sin(time * 13));
      mouth.scale.set(1 + activity * 0.25, 1 + talk * 1.4 + activity * 0.25, 1);
      mouth.position.y = -0.085 - activity * 0.004;
      cheeks.forEach((cheek) => {
        cheek.position.y = -0.03 + activity * 0.012;
      });
      const blinkCycle = time % 4.3;
      const blink = blinkCycle > 4.06 ? Math.max(0, 1 - Math.abs(blinkCycle - 4.14) / 0.07) : 0;
      eyeParts.forEach((part) => {
        part.mesh.scale.y = part.baseY * (1 - blink * 0.9);
      });

      // Head: gentle nod while signing and a look toward the moving hands.
      head.rotation.x = Math.sin(time * 1.3) * 0.025 + activity * Math.sin(time * 6.5) * 0.03;
      const handsX = (current[18] + current[60]) / 2;
      head.rotation.y += THREE.MathUtils.clamp(-handsX * 0.12, -0.2, 0.2);

      // Camera follows the selected view smoothly.
      const targetDeg = angleRef.current === "front" ? 0 : angleRef.current === "quarter" ? 26 : 52;
      const desired = new THREE.Vector3(
        Math.sin((targetDeg * Math.PI) / 180) * 5.25,
        -0.28,
        Math.cos((targetDeg * Math.PI) / 180) * 5.25,
      );
      camera.position.lerp(desired, 0.12);
      camera.lookAt(0, -0.34, 0);

      renderer.render(scene, camera);
      raf = requestAnimationFrame(loop);
    };
    apply(idleFrame(0));
    raf = requestAnimationFrame(loop);

    const resize = () => {
      const width = mount.clientWidth || 360;
      const height = mount.clientHeight || 420;
      renderer.setSize(width, height);
      renderer.domElement.style.display = "block";
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(mount);

    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
      renderer.dispose();
      scene.traverse((object) => {
        if (object instanceof THREE.Mesh) {
          object.geometry.dispose();
          const material = object.material as THREE.Material | THREE.Material[];
          if (Array.isArray(material)) material.forEach((m) => m.dispose());
          else material.dispose();
        }
      });
      cylinderGeo.dispose();
      torsoGeo.dispose();
      jointGeo.dispose();
      if (renderer.domElement.parentElement === mount) mount.removeChild(renderer.domElement);
      runtimeRef.current = null;
    };
  }, []);

  return (
    <div
      className="avatar-stage humanoid-stage"
      ref={mountRef}
      aria-label="أفاتار بشري يعرض حركة الإشارة المسجّلة"
    />
  );
}
