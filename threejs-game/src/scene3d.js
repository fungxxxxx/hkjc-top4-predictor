import {
  Scene,
  PerspectiveCamera,
  WebGLRenderer,
  Color,
  FogExp2,
  AmbientLight,
  DirectionalLight,
  HemisphereLight,
  PointLight,
  Group,
  Mesh,
  BoxGeometry,
  CylinderGeometry,
  SphereGeometry,
  PlaneGeometry,
  RingGeometry,
  ConeGeometry,
  MeshStandardMaterial,
  MeshBasicMaterial,
  CanvasTexture,
  Sprite,
  SpriteMaterial,
  BufferGeometry,
  Float32BufferAttribute,
  Points,
  PointsMaterial,
  Vector3,
  DoubleSide,
  RepeatWrapping,
  SRGBColorSpace
} from "three";

// Vibrant HKJC Jockey Silk palettes (body, sleeve/trim, cap)
const SILK_PALETTES = [
  { body: "#e11d48", trim: "#fde047", cap: "#e11d48" }, // #1 Crimson & Gold
  { body: "#2563eb", trim: "#ffffff", cap: "#1d4ed8" }, // #2 Royal Blue
  { body: "#16a34a", trim: "#fef08a", cap: "#15803d" }, // #3 Emerald
  { body: "#f59e0b", trim: "#111827", cap: "#d97706" }, // #4 Amber & Black
  { body: "#ec4899", trim: "#ffffff", cap: "#db2777" }, // #5 Hot Pink
  { body: "#06b6d4", trim: "#0f172a", cap: "#0891b2" }, // #6 Cyan
  { body: "#f97316", trim: "#ffffff", cap: "#ea580c" }, // #7 Orange
  { body: "#84cc16", trim: "#1e293b", cap: "#65a30d" }, // #8 Lime
  { body: "#facc15", trim: "#b91c1c", cap: "#eab308" }, // #9 Gold & Red
  { body: "#ffffff", trim: "#dc2626", cap: "#dc2626" }, // #10 White & Red
  { body: "#14b8a6", trim: "#fef08a", cap: "#0d9488" }, // #11 Teal
  { body: "#e2e8f0", trim: "#2563eb", cap: "#2563eb" }  // #12 Silver & Blue
];

const COAT_COLORS = [
  0x5c3317, 0x7b3f00, 0x3b2314, 0x8b4513, 0x4a2c16, 0x6b3e26,
  0x2b1d14, 0x8e542a, 0x4e2a12, 0x704224, 0x9ca3af, 0x3d2415
];

// Oval track geometry (Happy Valley night circuit — clockwise!)
// Track coordinate param s in [0, TOTAL_LEN]:
// Home straight along x = +RADIUS from z = +HALF_STR -> -HALF_STR (Finish at z = -HALF_STR + 18)
const HALF_STR = 68;     // Straight length = 136m in 3D units
const BASE_R = 46;       // Inner-rail radius of turns
const TRACK_W = 19;      // Wide enough for 12 horses + passing room
const STR_LEN = HALF_STR * 2;
const TURN_LEN = Math.PI * BASE_R;
const LAP_LEN = STR_LEN * 2 + TURN_LEN * 2;

export function sampleOvalPoint(s, laneOffset = 0) {
  // laneOffset: 0 = near inner rail, TRACK_W = outer rail
  // Clockwise loop viewed from above (+Y):
  // Segment 0: Home straight (x = +(BASE_R + lane), z from +HALF_STR to -HALF_STR) -> heading (0, 0, -1)
  // Segment 1: Top bend (center (0, -HALF_STR), angle from 0 to -PI) -> clockwise!
  // Segment 2: Back straight (x = -(BASE_R + lane), z from -HALF_STR to +HALF_STR) -> heading (0, 0, +1)
  // Segment 3: Home bend (center (0, +HALF_STR), angle from PI to 0) -> clockwise into home straight!
  let d = ((s % LAP_LEN) + LAP_LEN) % LAP_LEN;
  const r = BASE_R + 1.5 + laneOffset;

  if (d < STR_LEN) {
    const t = d / STR_LEN;
    return {
      x: r,
      z: HALF_STR - t * STR_LEN,
      yaw: Math.PI // facing -Z
    };
  }
  d -= STR_LEN;
  if (d < TURN_LEN) {
    const theta = -(d / TURN_LEN) * Math.PI; // 0 -> -PI
    return {
      x: Math.cos(theta) * r,
      z: -HALF_STR + Math.sin(theta) * r,
      yaw: Math.PI - theta
    };
  }
  d -= TURN_LEN;
  if (d < STR_LEN) {
    const t = d / STR_LEN;
    return {
      x: -r,
      z: -HALF_STR + t * STR_LEN,
      yaw: 0 // facing +Z
    };
  }
  d -= STR_LEN;
  const theta = Math.PI - (d / TURN_LEN) * Math.PI; // PI -> 0
  return {
    x: Math.cos(theta) * r,
    z: HALF_STR + Math.sin(theta) * r,
    yaw: Math.PI - theta
  };
}

function makeNumberTexture(num, bgColor, textColor = "#ffffff", border = "#ffffff") {
  const c = document.createElement("canvas");
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext("2d");
  ctx.fillStyle = bgColor;
  ctx.beginPath();
  ctx.roundRect(10, 10, 108, 108, 22);
  ctx.fill();
  ctx.lineWidth = 8;
  ctx.strokeStyle = border;
  ctx.stroke();
  ctx.fillStyle = textColor;
  ctx.font = "bold 68px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(String(num), 64, 68);
  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  return tex;
}

function makeSkyscraperTexture(tint) {
  const c = document.createElement("canvas");
  c.width = 128;
  c.height = 256;
  const ctx = c.getContext("2d");
  ctx.fillStyle = tint;
  ctx.fillRect(0, 0, 128, 256);
  for (let y = 10; y < 248; y += 14) {
    for (let x = 8; x < 120; x += 14) {
      const lit = Math.random();
      if (lit > 0.42) {
        ctx.fillStyle = lit > 0.85 ? "#fef08a" : lit > 0.65 ? "#bae6fd" : "#fde68a";
        ctx.globalAlpha = 0.45 + Math.random() * 0.55;
        ctx.fillRect(x, y, 8, 8);
      }
    }
  }
  ctx.globalAlpha = 1;
  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  return tex;
}

function makeTurfTexture() {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#1f6f3b";
  ctx.fillRect(0, 0, 256, 256);
  // Mowed grass stripes
  ctx.fillStyle = "#257d43";
  for (let y = 0; y < 256; y += 32) {
    ctx.fillRect(0, y, 256, 16);
  }
  // Subtle grass grain
  for (let i = 0; i < 600; i++) {
    ctx.fillStyle = Math.random() > 0.5 ? "rgba(255,255,255,0.04)" : "rgba(0,0,0,0.06)";
    ctx.fillRect(Math.random() * 256, Math.random() * 256, 3, 3);
  }
  const tex = new CanvasTexture(c);
  tex.wrapS = RepeatWrapping;
  tex.wrapT = RepeatWrapping;
  tex.repeat.set(22, 22);
  tex.colorSpace = SRGBColorSpace;
  return tex;
}

function makeBoardTexture(line1, line2, line3 = "") {
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 192;
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#09131f";
  ctx.fillRect(0, 0, 512, 192);
  ctx.strokeStyle = "#f59e0b";
  ctx.lineWidth = 6;
  ctx.strokeRect(6, 6, 500, 180);

  ctx.fillStyle = "#facc15";
  ctx.font = "bold 32px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.fillText(line1, 256, 56);

  ctx.fillStyle = "#ffffff";
  ctx.font = "bold 38px system-ui, sans-serif";
  ctx.fillText(line2, 256, 114);

  if (line3) {
    ctx.fillStyle = "#38bdf8";
    ctx.font = "bold 24px monospace";
    ctx.fillText(line3, 256, 158);
  }
  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  return tex;
}

function createHorseActor(horse, isBetHorse) {
  const root = new Group();
  const bodyGroup = new Group();
  root.add(bodyGroup);

  const coatHex = COAT_COLORS[(horse.no - 1) % COAT_COLORS.length];
  const silk = SILK_PALETTES[(horse.no - 1) % SILK_PALETTES.length];

  const coatMat = new MeshStandardMaterial({ color: coatHex, roughness: 0.65, metalness: 0.05 });
  const darkMat = new MeshStandardMaterial({ color: 0x1a1410, roughness: 0.8 });
  const silkMat = new MeshStandardMaterial({ color: silk.body, roughness: 0.45 });
  const trimMat = new MeshStandardMaterial({ color: silk.trim, roughness: 0.45 });
  const capMat = new MeshStandardMaterial({ color: silk.cap, roughness: 0.35 });
  const pantsMat = new MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.7 });
  const skinMat = new MeshStandardMaterial({ color: 0xf1c27d, roughness: 0.6 });

  // Torso (elongated muscular body facing +Z in local space)
  const torso = new Mesh(new BoxGeometry(0.82, 0.85, 2.05), coatMat);
  torso.position.set(0, 1.48, 0);
  torso.castShadow = true;
  bodyGroup.add(torso);

  // Chest & rump rounding
  const chest = new Mesh(new SphereGeometry(0.46, 10, 8), coatMat);
  chest.position.set(0, 1.5, 0.92);
  bodyGroup.add(chest);
  const rump = new Mesh(new SphereGeometry(0.45, 10, 8), coatMat);
  rump.position.set(0, 1.5, -0.92);
  bodyGroup.add(rump);

  // Neck & Head pivot (bobs slightly during gallop)
  const neckGroup = new Group();
  neckGroup.position.set(0, 1.72, 0.88);
  bodyGroup.add(neckGroup);

  const neck = new Mesh(new BoxGeometry(0.38, 0.95, 0.46), coatMat);
  neck.position.set(0, 0.42, 0.22);
  neck.rotation.x = 0.48;
  neckGroup.add(neck);

  const head = new Mesh(new BoxGeometry(0.32, 0.34, 0.72), coatMat);
  head.position.set(0, 0.82, 0.62);
  head.rotation.x = 0.25;
  neckGroup.add(head);

  const mane = new Mesh(new BoxGeometry(0.12, 0.88, 0.22), darkMat);
  mane.position.set(0, 0.48, 0.04);
  mane.rotation.x = 0.48;
  neckGroup.add(mane);

  // Ears
  [-0.1, 0.1].forEach(ex => {
    const ear = new Mesh(new ConeGeometry(0.06, 0.2, 5), coatMat);
    ear.position.set(ex, 1.04, 0.45);
    neckGroup.add(ear);
  });

  // Tail (flows behind)
  const tailPivot = new Group();
  tailPivot.position.set(0, 1.62, -1.18);
  bodyGroup.add(tailPivot);
  const tail = new Mesh(new CylinderGeometry(0.08, 0.14, 0.95, 6), darkMat);
  tail.position.set(0, -0.35, -0.22);
  tail.rotation.x = -0.55;
  tailPivot.add(tail);

  // Saddlecloth with horse number
  const clothMat = new MeshStandardMaterial({ color: 0xffffff, roughness: 0.6 });
  const cloth = new Mesh(new BoxGeometry(0.88, 0.52, 0.78), clothMat);
  cloth.position.set(0, 1.66, 0.05);
  bodyGroup.add(cloth);

  // 4 Articulated Galloping Legs
  const legGeo = new CylinderGeometry(0.095, 0.07, 1.18, 6);
  const hoofGeo = new CylinderGeometry(0.085, 0.095, 0.14, 6);
  const legSpecs = [
    { x: -0.27, z: 0.74, phase: 0 },        // Front Left
    { x: 0.27, z: 0.74, phase: 0.55 },      // Front Right
    { x: -0.27, z: -0.74, phase: Math.PI }, // Hind Left
    { x: 0.27, z: -0.74, phase: Math.PI + 0.55 } // Hind Right
  ];
  const legs = legSpecs.map(spec => {
    const pivot = new Group();
    pivot.position.set(spec.x, 1.24, spec.z);
    const legMesh = new Mesh(legGeo, coatMat);
    legMesh.position.y = -0.56;
    pivot.add(legMesh);
    const hoof = new Mesh(hoofGeo, darkMat);
    hoof.position.y = -1.16;
    pivot.add(hoof);
    bodyGroup.add(pivot);
    return { pivot, phase: spec.phase };
  });

  // 3D Jockey crouching in racing stance
  const jockeyGroup = new Group();
  jockeyGroup.position.set(0, 1.98, 0.08);
  bodyGroup.add(jockeyGroup);

  const jTorso = new Mesh(new BoxGeometry(0.46, 0.58, 0.52), silkMat);
  jTorso.position.set(0, 0.34, 0.14);
  jTorso.rotation.x = 0.72;
  jockeyGroup.add(jTorso);

  const sash = new Mesh(new BoxGeometry(0.49, 0.16, 0.55), trimMat);
  sash.position.set(0, 0.36, 0.14);
  sash.rotation.x = 0.72;
  jockeyGroup.add(sash);

  const jHead = new Mesh(new SphereGeometry(0.18, 10, 8), skinMat);
  jHead.position.set(0, 0.64, 0.44);
  jockeyGroup.add(jHead);

  const jHelmet = new Mesh(new SphereGeometry(0.2, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.6), capMat);
  jHelmet.position.set(0, 0.67, 0.44);
  jockeyGroup.add(jHelmet);

  // Jockey thighs
  [-0.26, 0.26].forEach(lx => {
    const leg = new Mesh(new BoxGeometry(0.16, 0.42, 0.24), pantsMat);
    leg.position.set(lx, 0.04, 0.04);
    leg.rotation.x = -0.5;
    jockeyGroup.add(leg);
  });

  // Floating crisp Horse Number Sprite Badge
  const badgeTex = makeNumberTexture(
    horse.no,
    isBetHorse ? "#f59e0b" : silk.body,
    isBetHorse ? "#111827" : "#ffffff",
    isBetHorse ? "#fef08a" : "#ffffff"
  );
  const badge = new Sprite(new SpriteMaterial({ map: badgeTex, depthTest: false }));
  badge.position.set(0, 3.65, 0);
  badge.scale.set(isBetHorse ? 1.55 : 1.15, isBetHorse ? 1.55 : 1.15, 1);
  badge.renderOrder = 10;
  root.add(badge);

  // Golden Ground Halo for user's bet horses!
  const haloMat = new MeshBasicMaterial({
    color: 0xfacc15,
    side: DoubleSide,
    transparent: true,
    opacity: isBetHorse ? 0.85 : 0.0
  });
  const halo = new Mesh(new RingGeometry(0.95, 1.38, 24), haloMat);
  halo.rotation.x = -Math.PI / 2;
  halo.position.y = 0.06;
  root.add(halo);

  return {
    horse,
    root,
    bodyGroup,
    neckGroup,
    tailPivot,
    jockeyGroup,
    legs,
    badge,
    halo,
    haloMat,
    silk,
    isBetHorse,
    gallopPhase: Math.random() * Math.PI * 2,
    s: 0,
    lane: 0,
    speed: 0,
    finished: false,
    finishTime: 0
  };
}

export class HappyValley3DScene {
  constructor(container) {
    this.container = container;
    this.scene = new Scene();
    this.scene.background = new Color(0x071121);
    this.scene.fog = new FogExp2(0x071121, 0.0028);

    const w = Math.max(320, container.clientWidth);
    const h = Math.max(320, container.clientHeight);

    this.camera = new PerspectiveCamera(52, w / h, 0.5, 900);
    this.camera.position.set(BASE_R + 26, 18, HALF_STR + 18);

    this.renderer = new WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    this.renderer.setSize(w, h);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = false; // Keep 60fps rock-solid across all devices
    this.renderer.outputColorSpace = SRGBColorSpace;
    container.innerHTML = "";
    container.appendChild(this.renderer.domElement);

    this.actors = [];
    this.actorGroup = new Group();
    this.scene.add(this.actorGroup);

    this.gateDoors = [];
    this.gateGroup = new Group();
    this.scene.add(this.gateGroup);

    this.cameraMode = "broadcast"; // broadcast | follow | aerial | finish
    this.followHorseNo = null;
    this.windDeg = 45;
    this.windSpeed = 18;
    this.cameraLookTarget = new Vector3(BASE_R + 8, 1.5, 0);

    this.racePhase = "idle"; // idle | racing | finished
    this.raceDuration = 22.0; // seconds at 1x speed
    this.raceElapsed = 0;
    this.raceLength3D = LAP_LEN * 0.96; // Nearly a full electrifying Happy Valley circuit!
    this.finishS = STR_LEN - 14; // Home straight near grandstand
    this.startS = this.finishS - this.raceLength3D; // Wraps smoothly cleanly around the oval

    this.buildStadium();
    this.buildWindParticles();
    this.buildDustParticles();
    this.bindResize();
  }

  bindResize() {
    this._onResize = () => {
      if (!this.container) return;
      const w = Math.max(300, this.container.clientWidth);
      const h = Math.max(260, this.container.clientHeight);
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(w, h);
    };
    window.addEventListener("resize", this._onResize);
  }

  buildStadium() {
    // Lighting — Happy Valley Night Floodlights
    this.scene.add(new AmbientLight(0x8aa8d6, 0.65));
    this.scene.add(new HemisphereLight(0x9ec5fe, 0x123822, 0.75));

    const mainLight = new DirectionalLight(0xfff5dc, 1.55);
    mainLight.position.set(110, 95, 25);
    this.scene.add(mainLight);

    const fillLight = new DirectionalLight(0x93c5fd, 0.65);
    fillLight.position.set(-90, 70, -40);
    this.scene.add(fillLight);

    // Ground base
    const groundMat = new MeshStandardMaterial({ color: 0x0b1724, roughness: 0.95 });
    const ground = new Mesh(new PlaneGeometry(900, 900), groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.15;
    this.scene.add(ground);

    // Lush Turf Track + Infield built smoothly along the oval
    const turfTex = makeTurfTexture();
    const turfMat = new MeshStandardMaterial({ map: turfTex, roughness: 0.88 });
    const infieldMat = new MeshStandardMaterial({ color: 0x134e2a, roughness: 0.92 });

    // Build flat oval turf using segmented quads around the circuit for crisp curvature
    const segs = 96;
    const turfPos = [];
    const turfUv = [];
    const turfIdx = [];
    for (let i = 0; i <= segs; i++) {
      const s = (i / segs) * LAP_LEN;
      const pIn = sampleOvalPoint(s, -1.2);
      const pOut = sampleOvalPoint(s, TRACK_W + 1.2);
      turfPos.push(pIn.x, 0, pIn.z, pOut.x, 0, pOut.z);
      turfUv.push(0, i * 0.45, 1, i * 0.45);
      if (i < segs) {
        const b = i * 2;
        turfIdx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
      }
    }
    const turfGeo = new BufferGeometry();
    turfGeo.setAttribute("position", new Float32BufferAttribute(turfPos, 3));
    turfGeo.setAttribute("uv", new Float32BufferAttribute(turfUv, 2));
    turfGeo.setIndex(turfIdx);
    turfGeo.computeVertexNormals();
    this.scene.add(new Mesh(turfGeo, turfMat));

    // Infield oval cover
    const infieldRect = new Mesh(new PlaneGeometry(BASE_R * 2.02, STR_LEN), infieldMat);
    infieldRect.rotation.x = -Math.PI / 2;
    infieldRect.position.set(0, -0.04, 0);
    this.scene.add(infieldRect);
    [-HALF_STR, HALF_STR].forEach(zPos => {
      const cap = new Mesh(new CylinderGeometry(BASE_R + 0.5, BASE_R + 0.5, 0.1, 36), infieldMat);
      cap.position.set(0, -0.09, zPos);
      this.scene.add(cap);
    });

    // White Inner & Outer Running Rails
    const railMat = new MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.4 });
    const postGeo = new CylinderGeometry(0.09, 0.09, 1.15, 5);
    const barGeo = new BoxGeometry(0.14, 0.18, 6.2);
    const railSegs = 84;
    for (let i = 0; i < railSegs; i++) {
      const s = (i / railSegs) * LAP_LEN;
      const sNext = ((i + 1) / railSegs) * LAP_LEN;
      [-0.6, TRACK_W + 0.6].forEach(lane => {
        const p1 = sampleOvalPoint(s, lane);
        const p2 = sampleOvalPoint(sNext, lane);
        const post = new Mesh(postGeo, railMat);
        post.position.set(p1.x, 0.55, p1.z);
        this.scene.add(post);

        const bar = new Mesh(barGeo, railMat);
        const mx = (p1.x + p2.x) * 0.5;
        const mz = (p1.z + p2.z) * 0.5;
        bar.position.set(mx, 1.05, mz);
        bar.scale.z = Math.hypot(p2.x - p1.x, p2.z - p1.z) / 6.2;
        bar.lookAt(p2.x, 1.05, p2.z);
        this.scene.add(bar);
      });
    }

    // Checkered Finish Line & Glowing Winning Post!
    const fpIn = sampleOvalPoint(this.finishS, -0.4);
    const fpOut = sampleOvalPoint(this.finishS, TRACK_W + 0.4);
    const finishLine = new Mesh(
      new PlaneGeometry(TRACK_W + 1.2, 1.4),
      new MeshBasicMaterial({ color: 0xffffff })
    );
    finishLine.rotation.x = -Math.PI / 2;
    finishLine.position.set((fpIn.x + fpOut.x) / 2, 0.03, fpIn.z);
    this.scene.add(finishLine);

    const postMat = new MeshStandardMaterial({ color: 0xef4444, emissive: 0x7f1d1d, roughness: 0.3 });
    const winPost = new Mesh(new CylinderGeometry(0.28, 0.34, 6.5, 10), postMat);
    winPost.position.set(fpIn.x - 1.2, 3.25, fpIn.z);
    this.scene.add(winPost);
    const winOrb = new Mesh(
      new SphereGeometry(0.65, 12, 10),
      new MeshBasicMaterial({ color: 0xfacc15 })
    );
    winOrb.position.set(fpIn.x - 1.2, 6.8, fpIn.z);
    this.scene.add(winOrb);

    // Distance Marker Poles (200M, 400M, 600M, 800M before finish)
    [200, 400, 600].forEach((mDist, idx) => {
      const mS = this.finishS - (idx + 1) * 42;
      const p = sampleOvalPoint(mS, -1.6);
      const pole = new Mesh(new CylinderGeometry(0.12, 0.12, 3.2, 6), railMat);
      pole.position.set(p.x, 1.6, p.z);
      this.scene.add(pole);
      const sp = new Sprite(
        new SpriteMaterial({ map: makeNumberTexture(`${mDist}m`, "#0f172a", "#facc15", "#facc15") })
      );
      sp.position.set(p.x, 3.8, p.z);
      sp.scale.set(2.4, 2.4, 1);
      this.scene.add(sp);
    });

    // Iconic Happy Valley Illuminated Grandstand (East / Home Straight side)
    const standMat = new MeshStandardMaterial({ color: 0x1e293b, roughness: 0.7 });
    const glassMat = new MeshStandardMaterial({ color: 0x38bdf8, emissive: 0x0ea5e9, emissiveIntensity: 0.35, roughness: 0.25 });
    const roofMat = new MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.4 });
    const stand = new Group();
    stand.position.set(BASE_R + TRACK_W + 17, 0, -10);
    const baseBlock = new Mesh(new BoxGeometry(18, 16, 118), standMat);
    baseBlock.position.set(0, 8, 0);
    stand.add(baseBlock);
    [4.5, 9.5, 14.0].forEach(y => {
      const tierGlass = new Mesh(new BoxGeometry(1.2, 2.2, 114), glassMat);
      tierGlass.position.set(-9.1, y, 0);
      stand.add(tierGlass);
    });
    const canopy = new Mesh(new BoxGeometry(24, 1.1, 122), roofMat);
    canopy.position.set(-2.5, 17.5, 0);
    canopy.rotation.z = 0.08;
    stand.add(canopy);
    this.scene.add(stand);

    // Giant Infield LED Jumbotron Board
    this.boardMat = new MeshBasicMaterial({
      map: makeBoardTexture("HAPPY VALLEY NIGHT RACING", "跑馬地夜賽 · 準備開閘", "ZERO-ODDS 3D SIMULATOR")
    });
    const boardGroup = new Group();
    boardGroup.position.set(16, 0, -24);
    boardGroup.rotation.y = Math.PI * 0.46;
    const boardScreen = new Mesh(new PlaneGeometry(26, 9.8), this.boardMat);
    boardScreen.position.set(0, 10.5, 0);
    boardGroup.add(boardScreen);
    [-9, 9].forEach(px => {
      const leg = new Mesh(new CylinderGeometry(0.45, 0.55, 6.2, 8), standMat);
      leg.position.set(px, 3.1, -0.4);
      boardGroup.add(leg);
    });
    this.scene.add(boardGroup);

    // 6 Tall Stadium Floodlight Towers with Warm Glow
    const towerCoords = [
      [BASE_R + TRACK_W + 8, -72],
      [BASE_R + TRACK_W + 8, 52],
      [-BASE_R - TRACK_W - 8, -72],
      [-BASE_R - TRACK_W - 8, 52],
      [0, -HALF_STR - BASE_R - TRACK_W - 8],
      [0, HALF_STR + BASE_R + TRACK_W + 8]
    ];
    const poleSteel = new MeshStandardMaterial({ color: 0x64748b, metalness: 0.6, roughness: 0.4 });
    const lampMat = new MeshBasicMaterial({ color: 0xfffbeb });
    towerCoords.forEach(([tx, tz], i) => {
      const mast = new Mesh(new CylinderGeometry(0.45, 0.85, 36, 8), poleSteel);
      mast.position.set(tx, 18, tz);
      this.scene.add(mast);
      const bank = new Mesh(new BoxGeometry(6.5, 2.8, 1.4), lampMat);
      bank.position.set(tx, 36, tz);
      bank.lookAt(0, 0, 0);
      this.scene.add(bank);
      if (i < 2) {
        const pt = new PointLight(0xfff1cc, 650, 160, 1.6);
        pt.position.set(tx * 0.88, 33, tz);
        this.scene.add(pt);
      }
    });

    // Surrounding Hong Kong Night Skyline Towers (Happy Valley signature backdrop!)
    const buildingTints = ["#0f1d33", "#13233b", "#182842", "#0c1829"];
    for (let i = 0; i < 36; i++) {
      const ang = (i / 36) * Math.PI * 2;
      const rad = 148 + (i % 4) * 26;
      const bx = Math.cos(ang) * rad;
      const bz = Math.sin(ang) * (rad * 1.15);
      // Leave slight gap directly behind grandstand so skyline wraps cleanly
      const bw = 14 + (i % 5) * 4.5;
      const bd = 14 + ((i + 2) % 4) * 4;
      const bh = 38 + ((i * 19) % 75);
      const bMat = new MeshStandardMaterial({
        map: makeSkyscraperTexture(buildingTints[i % buildingTints.length]),
        roughness: 0.75
      });
      const bMesh = new Mesh(new BoxGeometry(bw, bh, bd), bMat);
      bMesh.position.set(bx, bh / 2, bz);
      this.scene.add(bMesh);
    }
  }

  buildStartingGate() {
    this.gateGroup.clear();
    this.gateDoors = [];
    const pMid = sampleOvalPoint(this.startS, TRACK_W * 0.48);
    const pAhead = sampleOvalPoint(this.startS + 2, TRACK_W * 0.48);
    this.gateGroup.position.set(pMid.x, 0, pMid.z);
    this.gateGroup.lookAt(pAhead.x, 0, pAhead.z);

    const frameMat = new MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.5, roughness: 0.4 });
    const doorMat = new MeshStandardMaterial({ color: 0xef4444, roughness: 0.45 });
    const topBeam = new Mesh(new BoxGeometry(TRACK_W + 1.5, 0.55, 1.4), frameMat);
    topBeam.position.set(0, 3.6, 0);
    this.gateGroup.add(topBeam);

    for (let i = 0; i < 12; i++) {
      const lx = -TRACK_W * 0.46 + (i / 11) * (TRACK_W * 0.92);
      const divider = new Mesh(new BoxGeometry(0.12, 2.3, 3.1), frameMat);
      divider.position.set(lx - 0.72, 1.2, 0);
      this.gateGroup.add(divider);

      const doorPivot = new Group();
      doorPivot.position.set(lx - 0.65, 1.1, 1.45);
      const door = new Mesh(new BoxGeometry(1.25, 1.85, 0.08), doorMat);
      door.position.set(0.62, 0, 0);
      doorPivot.add(door);
      this.gateGroup.add(doorPivot);
      this.gateDoors.push(doorPivot);
    }
  }

  buildWindParticles() {
    const count = 200;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 200;
      positions[i * 3 + 1] = 2 + Math.random() * 24;
      positions[i * 3 + 2] = (Math.random() - 0.5) * 240;
    }
    const geo = new BufferGeometry();
    geo.setAttribute("position", new Float32BufferAttribute(positions, 3));
    const mat = new PointsMaterial({
      color: 0xbae6fd,
      size: 0.65,
      transparent: true,
      opacity: 0.45
    });
    this.windPoints = new Points(geo, mat);
    this.scene.add(this.windPoints);
  }

  buildDustParticles() {
    const count = 140;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = 0;
      positions[i * 3 + 1] = -20; // hidden until racing
      positions[i * 3 + 2] = 0;
    }
    const geo = new BufferGeometry();
    geo.setAttribute("position", new Float32BufferAttribute(positions, 3));
    this.dustLife = new Float32Array(count).fill(0);
    this.dustVel = new Float32Array(count * 3);
    this.dustCursor = 0;
    this.dustPoints = new Points(
      geo,
      new PointsMaterial({ color: 0x86efac, size: 0.55, transparent: true, opacity: 0.55 })
    );
    this.scene.add(this.dustPoints);
  }

  updateJumbotron(line1, line2, line3) {
    if (!this.boardMat) return;
    if (this.boardMat.map) this.boardMat.map.dispose();
    this.boardMat.map = makeBoardTexture(line1, line2, line3);
    this.boardMat.needsUpdate = true;
  }

  setWind(deg, speed) {
    this.windDeg = deg;
    this.windSpeed = speed;
    if (this.windPoints) {
      this.windPoints.material.opacity = speed < 3 ? 0.05 : Math.min(0.75, 0.2 + speed / 55);
    }
  }

  setCameraMode(mode, followNo = null) {
    this.cameraMode = mode;
    if (followNo != null) this.followHorseNo = followNo;
  }

  setupRace(race, rankings, betHorseNos = new Set()) {
    this.actorGroup.clear();
    this.actors = [];
    this.racePhase = "idle";
    this.raceElapsed = 0;
    this.buildStartingGate();

    // Sort by draw so horses load into stalls 1..12 accurately
    const byDraw = [...rankings].sort((a, b) => a.draw - b.draw);
    byDraw.forEach((h, idx) => {
      const isBet = betHorseNos.has(h.no);
      const actor = createHorseActor(h, isBet);
      const lane = 1.0 + (idx / Math.max(1, byDraw.length - 1)) * (TRACK_W - 2.4);
      actor.startLane = lane;
      actor.lane = lane;
      actor.s = this.startS - 0.6;
      const pt = sampleOvalPoint(actor.s, actor.lane);
      actor.root.position.set(pt.x, 0, pt.z);
      actor.root.rotation.y = pt.yaw;
      this.actorGroup.add(actor.root);
      this.actors.push(actor);
    });

    if (betHorseNos.size > 0) {
      this.followHorseNo = [...betHorseNos][0];
    } else if (rankings.length > 0) {
      this.followHorseNo = rankings[0].no;
    }

    this.updateJumbotron(race.name, `${race.distance}米 · 準備開閘`, `跑馬地「C+3」草地夜賽`);
    // Position camera nicely overlooking the starting gate
    const gPt = sampleOvalPoint(this.startS + 14, TRACK_W * 0.5);
    this.camera.position.set(gPt.x + 14, 11, gPt.z + 18);
    this.cameraLookTarget.set(gPt.x, 1.8, gPt.z - 8);
    this.camera.lookAt(this.cameraLookTarget);
  }

  highlightBetHorses(betHorseNos) {
    this.actors.forEach(a => {
      const isBet = betHorseNos.has(a.horse.no);
      a.isBetHorse = isBet;
      a.haloMat.opacity = isBet ? 0.85 : 0.0;
      if (a.badge.material.map) a.badge.material.map.dispose();
      a.badge.material.map = makeNumberTexture(
        a.horse.no,
        isBet ? "#f59e0b" : a.silk.body,
        isBet ? "#111827" : "#ffffff",
        isBet ? "#fef08a" : "#ffffff"
      );
      a.badge.scale.set(isBet ? 1.55 : 1.15, isBet ? 1.55 : 1.15, 1);
      a.badge.material.needsUpdate = true;
    });
    if (betHorseNos.size > 0) {
      this.followHorseNo = [...betHorseNos][0];
    }
  }

  startRace(finishOrderHorses, windHeadwind) {
    this.racePhase = "racing";
    this.raceElapsed = 0;
    this.raceDuration = 21.5;

    // Assign exact realistic finish times (winner = 21.0s, photo-finish gaps!)
    const finishRankByNo = {};
    finishOrderHorses.forEach((h, idx) => {
      finishRankByNo[h.no] = idx;
    });

    const winnerTime = 20.6;
    const rankFinishTimes = [];
    let accGap = 0;
    for (let i = 0; i < finishOrderHorses.length; i++) {
      if (i > 0) {
        // Thrilling tight gaps at the top (0.06s - 0.28s)
        accGap += i <= 3 ? 0.07 + Math.random() * 0.22 : 0.14 + Math.random() * 0.34;
      }
      rankFinishTimes.push(winnerTime + accGap);
    }

    this.actors.forEach(a => {
      const finIdx = finishRankByNo[a.horse.no] ?? 6;
      a.finishRank = finIdx;
      a.targetFinishTime = rankFinishTimes[finIdx];
      a.finished = false;
      a.finishTime = 0;

      // Build sectional pace profile by running style + headwind!
      // earlyBias > 0 means faster early & slower late; < 0 means patient early & huge late kick!
      const styleMap = { 領放: 0.075, 前置: 0.032, 居中: -0.025, 後上: -0.072 };
      let earlyBias = styleMap[a.horse.style] ?? 0;
      if (windHeadwind > 10 && a.horse.style === "領放") earlyBias += 0.018;
      if (windHeadwind > 10 && a.horse.style === "後上") earlyBias -= 0.015;
      a.earlyBias = earlyBias + (Math.random() - 0.5) * 0.015;

      // Target rail lane during mid-race vs passing lane in home straight
      a.midLane = a.horse.style === "領放" || a.horse.style === "前置"
        ? 1.2 + Math.random() * 4.5
        : 2.5 + Math.random() * 7.5;
      a.straightLane = finIdx <= 3 && a.horse.style === "後上"
        ? 6.5 + Math.random() * 7.5 // dramatic outside sweep!
        : 1.5 + (finIdx % 5) * 2.2 + Math.random() * 1.5;
    });
  }

  emitDust(x, z) {
    const pos = this.dustPoints.geometry.attributes.position.array;
    const i = this.dustCursor;
    this.dustCursor = (this.dustCursor + 1) % this.dustLife.length;
    pos[i * 3] = x + (Math.random() - 0.5) * 0.6;
    pos[i * 3 + 1] = 0.25;
    pos[i * 3 + 2] = z + (Math.random() - 0.5) * 0.6;
    this.dustVel[i * 3] = (Math.random() - 0.5) * 1.5;
    this.dustVel[i * 3 + 1] = 1.6 + Math.random() * 1.8;
    this.dustVel[i * 3 + 2] = (Math.random() - 0.5) * 1.5;
    this.dustLife[i] = 0.45 + Math.random() * 0.3;
  }

  update(dt, speedMultiplier = 1, autoSlowMo = true) {
    const rawDt = Math.min(dt, 0.05);

    // Animate wind streak particles continuously
    if (this.windPoints) {
      const pos = this.windPoints.geometry.attributes.position.array;
      // Blowing FROM windDeg -> moving toward windDeg + 180
      const rad = ((this.windDeg + 180) * Math.PI) / 180;
      const vx = Math.sin(rad) * (this.windSpeed * 1.25);
      const vz = -Math.cos(rad) * (this.windSpeed * 1.25);
      for (let i = 0; i < pos.length; i += 3) {
        pos[i] += vx * rawDt;
        pos[i + 2] += vz * rawDt;
        if (pos[i] > 110) pos[i] = -110;
        if (pos[i] < -110) pos[i] = 110;
        if (pos[i + 2] > 130) pos[i + 2] = -130;
        if (pos[i + 2] < -130) pos[i + 2] = 130;
      }
      this.windPoints.geometry.attributes.position.needsUpdate = true;
    }

    // Update hoof dust particles
    if (this.dustPoints) {
      const pos = this.dustPoints.geometry.attributes.position.array;
      for (let i = 0; i < this.dustLife.length; i++) {
        if (this.dustLife[i] > 0) {
          this.dustLife[i] -= rawDt;
          pos[i * 3] += this.dustVel[i * 3] * rawDt;
          pos[i * 3 + 1] += this.dustVel[i * 3 + 1] * rawDt;
          this.dustVel[i * 3 + 1] -= 5.2 * rawDt;
          pos[i * 3 + 2] += this.dustVel[i * 3 + 2] * rawDt;
          if (this.dustLife[i] <= 0 || pos[i * 3 + 1] < 0) pos[i * 3 + 1] = -20;
        }
      }
      this.dustPoints.geometry.attributes.position.needsUpdate = true;
    }

    let leaderProgress = 0;
    let allFinished = false;
    let liveOrder = [];

    if (this.racePhase === "idle") {
      // Gentle idle breathing / orbiting camera preview before gate opens
      const t = performance.now() * 0.001;
      this.actors.forEach((a, idx) => {
        a.neckGroup.rotation.x = Math.sin(t * 2.1 + idx) * 0.06;
        a.tailPivot.rotation.z = Math.sin(t * 2.5 + idx) * 0.12;
      });
      this.renderer.render(this.scene, this.camera);
      return { progress: 0, liveOrder: [], finished: false, effectiveSlowMo: false };
    }

    // Check if leader is in final 6% stretch for dramatic photo-finish slow-motion!
    const preLeader = this.actors.reduce((m, a) => Math.max(m, (a.s - this.startS) / this.raceLength3D), 0);
    const inPhotoZone = autoSlowMo && this.racePhase === "racing" && preLeader > 0.935 && preLeader < 1.015;
    const simDt = rawDt * (inPhotoZone ? 0.35 : speedMultiplier);
    this.raceElapsed += simDt;

    // Swing starting gate doors open in first 0.5s
    const doorOpen = Math.min(1, this.raceElapsed / 0.45);
    this.gateDoors.forEach(d => {
      d.rotation.y = -doorOpen * 1.45;
    });

    allFinished = true;
    this.actors.forEach(a => {
      const normT = this.raceElapsed / a.targetFinishTime;
      let progress;
      if (normT <= 1.0) {
        // Smooth sectional curve: starts from 0 with acceleration, shifts by earlyBias mid-race, lands EXACTLY at 1.0 at targetFinishTime!
        const easeStart = Math.min(1, normT * 8);
        const startLag = -0.015 * (1 - easeStart);
        const midCurve = a.earlyBias * Math.sin(normT * Math.PI);
        progress = Math.max(0, normT + midCurve + startLag);
      } else {
        // Smooth cool-down gallop past winning post
        const past = normT - 1.0;
        progress = 1.0 + Math.min(0.14, past * 0.72 * Math.exp(-past * 1.6));
      }

      const prevS = a.s;
      a.s = this.startS + progress * this.raceLength3D;
      a.speed = Math.max(0.5, (a.s - prevS) / Math.max(0.001, simDt));
      if (progress >= 1.0 && !a.finished) {
        a.finished = true;
        a.finishTime = this.raceElapsed;
      }
      if (!a.finished) allFinished = false;
      if (progress > leaderProgress) leaderProgress = progress;

      // Smooth lane transitions: Gate -> Mid-race rail -> Home straight sprint lane
      const pClamp = Math.min(1, progress);
      let targetLane = a.startLane;
      if (pClamp < 0.15) {
        const k = pClamp / 0.15;
        targetLane = a.startLane + (a.midLane - a.startLane) * k;
      } else if (pClamp < 0.72) {
        targetLane = a.midLane;
      } else {
        const k = (pClamp - 0.72) / 0.28;
        targetLane = a.midLane + (a.straightLane - a.midLane) * k;
      }
      a.lane += (targetLane - a.lane) * Math.min(1, simDt * 3.5);

      const pt = sampleOvalPoint(a.s, a.lane);
      a.root.position.set(pt.x, 0, pt.z);
      a.root.rotation.y = pt.yaw;

      // Gallop leg animation synced to horse velocity!
      const gSpeed = Math.min(26, Math.max(6, a.speed * 0.92));
      a.gallopPhase += simDt * gSpeed;
      const ph = a.gallopPhase;
      a.bodyGroup.position.y = Math.abs(Math.sin(ph)) * 0.18;
      a.bodyGroup.rotation.x = Math.sin(ph) * 0.07;
      a.neckGroup.rotation.x = Math.sin(ph - 0.5) * 0.16;
      a.tailPivot.rotation.x = -0.35 + Math.sin(ph * 1.3) * 0.22;
      a.jockeyGroup.position.y = 1.96 + Math.sin(ph + 0.4) * 0.08;

      a.legs.forEach(leg => {
        leg.pivot.rotation.x = Math.sin(ph + leg.phase) * 0.78;
      });

      // Emit occasional turf dust when galloping fast
      if (a.speed > 10 && Math.random() < 0.18) {
        this.emitDust(pt.x, pt.z);
      }
    });

    // Live sorted order (finished horses sorted by finishTime, others by s)
    liveOrder = [...this.actors].sort((a, b) => {
      if (a.finished && b.finished) return a.finishTime - b.finishTime;
      if (a.finished) return -1;
      if (b.finished) return 1;
      return b.s - a.s;
    });

    // Update Camera Smoothly!
    this.updateCamera(liveOrder, rawDt, leaderProgress);

    // Finish trigger slightly after top 6 cross the post
    const top4Done = liveOrder.slice(0, 4).every(a => a.finished);
    const finishedNow = this.racePhase === "racing" && (allFinished || (top4Done && this.raceElapsed > (liveOrder[3]?.finishTime || 20) + 1.1));
    if (finishedNow) {
      this.racePhase = "finished";
    }

    this.renderer.render(this.scene, this.camera);
    return {
      progress: Math.min(1, leaderProgress),
      liveOrder,
      finished: finishedNow,
      effectiveSlowMo: inPhotoZone
    };
  }

  updateCamera(liveOrder, dt, progress) {
    if (!liveOrder.length) return;
    const leader = liveOrder[0];
    const followActor =
      this.cameraMode === "follow"
        ? this.actors.find(a => a.horse.no === this.followHorseNo) || leader
        : leader;

    const targetPos = new Vector3();
    const lookAt = new Vector3();

    if (this.cameraMode === "aerial") {
      targetPos.set(leader.root.position.x * 0.35, 92, leader.root.position.z * 0.45 + 42);
      lookAt.set(leader.root.position.x * 0.6, 0, leader.root.position.z * 0.6);
    } else if (this.cameraMode === "finish") {
      const fp = sampleOvalPoint(this.finishS - 3, TRACK_W * 0.5);
      targetPos.set(fp.x - 16, 4.8, fp.z - 14);
      lookAt.set(leader.root.position.x, 1.8, leader.root.position.z);
    } else if (this.cameraMode === "follow") {
      const ptBehind = sampleOvalPoint(followActor.s - 10, followActor.lane + 3.2);
      targetPos.set(ptBehind.x, 5.2, ptBehind.z);
      const ptAhead = sampleOvalPoint(followActor.s + 8, followActor.lane);
      lookAt.set(ptAhead.x, 2.0, ptAhead.z);
    } else {
      // Broadcast TV camera: sweeps smoothly inside/outside depending on straight vs bend
      const focusS = leader.s - 3.5;
      if (progress > 0.76) {
        // Dramatic home-straight infield rail tracking shot!
        const camPt = sampleOvalPoint(focusS + 10, -11.5);
        targetPos.set(camPt.x, 7.2, camPt.z);
      } else {
        const camPt = sampleOvalPoint(focusS - 9, TRACK_W + 11);
        targetPos.set(camPt.x, 13.5, camPt.z);
      }
      lookAt.set(leader.root.position.x, 1.9, leader.root.position.z);
    }

    const lerpAmt = Math.min(1, dt * 4.5);
    this.camera.position.lerp(targetPos, lerpAmt);
    this.cameraLookTarget.lerp(lookAt, Math.min(1, dt * 6.5));
    this.camera.lookAt(this.cameraLookTarget);
  }
}
