import * as THREE from 'three';
import type { TextureBank } from '../engine/textures';
import type { CrewMember } from '../characters/crewBuilder';

export interface CockpitRig {
  root: THREE.Group;
  cameraAnchor: THREE.Vector3;
  cameraLookOffset: THREE.Vector3;
  mirrorScreenMat: THREE.MeshBasicMaterial;
  sideMirrorMat: THREE.MeshBasicMaterial;
  setVehicleLabel: (label: string) => void;
  setCrewStyle: (crew: CrewMember) => void;
  update: (params: {
    dt: number;
    time: number;
    steerAngle: number;
    speedKmh: number;
    rpmNorm: number;
    gear: string;
    boostNorm: number;
    headlightsOn: boolean;
    wipersActive: boolean;
    rainIntensity: number;
  }) => void;
  dispose: () => void;
}

export function createCockpitRig(textures: TextureBank): CockpitRig {
  const root = new THREE.Group();
  // Positioned in car-local space centered around the front cabin
  // Driver sits on the LEFT (-X in +Z forward? Wait: in right-handed +Y up, +Z forward, +X is LEFT!)
  // Let's verify: forward=(0,0,1), up=(0,1,0) => forward x up = (-1,0,0) is RIGHT, (+1,0,0) is LEFT!
  // So driver left-hand drive sits at +X = +0.34!
  const driverX = 0.34;
  const dashZ = 0.56;
  const dashY = 0.86;

  const leatherMat = new THREE.MeshStandardMaterial({
    color: 0x262523,
    roughness: 0.62,
    metalness: 0.08,
    normalMap: textures.leatherNormal,
    normalScale: new THREE.Vector2(0.55, 0.55),
  });

  const trimDarkMat = new THREE.MeshStandardMaterial({
    color: 0x16181a,
    roughness: 0.54,
    metalness: 0.25,
  });

  const brushedMetalMat = new THREE.MeshStandardMaterial({
    color: 0x8d959b,
    metalness: 0.84,
    roughness: 0.28,
  });

  const stitchMat = new THREE.MeshBasicMaterial({ color: 0x8b8e90 });

  // 1. Sculpted Wide Dashboard Cowl + Upper Lip + Contrast Stitch Line
  const dashMain = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.24, 0.42), leatherMat);
  dashMain.position.set(0, dashY - 0.13, dashZ + 0.04);
  root.add(dashMain);

  const dashUpperCowl = new THREE.Mesh(new THREE.BoxGeometry(1.54, 0.045, 0.34), leatherMat);
  dashUpperCowl.position.set(0, dashY + 0.005, dashZ + 0.05);
  dashUpperCowl.rotation.x = 0.05;
  root.add(dashUpperCowl);

  // Sculpted driver instrument binnacle brow framing the amber digital cluster
  const binnacleTop = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.036, 0.24), leatherMat);
  binnacleTop.position.set(driverX, dashY + 0.135, dashZ - 0.02);
  root.add(binnacleTop);

  const binnacleBack = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.145, 0.03), trimDarkMat);
  binnacleBack.position.set(driverX, dashY + 0.06, dashZ + 0.06);
  root.add(binnacleBack);

  for (const bx of [-0.33, 0.33]) {
    const bSide = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.15, 0.22), leatherMat);
    bSide.position.set(driverX + bx, dashY + 0.06, dashZ - 0.02);
    root.add(bSide);
  }

  // Subtle white contrast stitching line across dashboard seam
  const stitchLine = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.004, 0.006), stitchMat);
  stitchLine.position.set(0, dashY - 0.05, dashZ - 0.171);
  root.add(stitchLine);

  // Glovebox door inset on passenger side (-X)
  const glovebox = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.16, 0.02), trimDarkMat);
  glovebox.position.set(-0.42, dashY - 0.16, dashZ - 0.168);
  root.add(glovebox);

  // 2. LIVE AMBER DIGITAL INSTRUMENT CLUSTER (CanvasTexture facing driver clearly!)
  const clusterCanvas = document.createElement('canvas');
  clusterCanvas.width = 512;
  clusterCanvas.height = 112;
  const clusterCtx = clusterCanvas.getContext('2d')!;
  const clusterTex = new THREE.CanvasTexture(clusterCanvas);
  clusterTex.colorSpace = THREE.SRGBColorSpace;

  const clusterMat = new THREE.MeshBasicMaterial({
    map: clusterTex,
  });
  const clusterScreen = new THREE.Mesh(new THREE.PlaneGeometry(0.58, 0.112), clusterMat);
  clusterScreen.position.set(driverX, dashY + 0.062, dashZ - 0.065);
  clusterScreen.rotation.y = Math.PI; // Facing driver (-Z)
  clusterScreen.rotation.x = 0.08;
  root.add(clusterScreen);

  // 3. Center Console HVAC Vents + Hazard Switch + Brushed Aluminum Control Panel
  const centerX = -0.22;
  const hvacHousing = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.105, 0.04), trimDarkMat);
  hvacHousing.position.set(centerX, dashY + 0.042, dashZ - 0.16);
  root.add(hvacHousing);

  for (let slat = -2; slat <= 2; slat++) {
    const louver = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.008, 0.045), brushedMetalMat);
    louver.position.set(centerX, dashY + 0.042 + slat * 0.017, dashZ - 0.165);
    root.add(louver);
  }

  // Red illuminated hazard switch
  const hazardBtn = new THREE.Mesh(
    new THREE.BoxGeometry(0.034, 0.028, 0.025),
    new THREE.MeshStandardMaterial({ color: 0x3a1414, emissive: 0xd9301c, emissiveIntensity: 0.8 }),
  );
  hazardBtn.position.set(centerX, dashY + 0.042, dashZ - 0.178);
  root.add(hazardBtn);

  // Brushed aluminum rotary control plate below vents
  const metalPlate = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.078, 0.02), brushedMetalMat);
  metalPlate.position.set(centerX, dashY - 0.058, dashZ - 0.172);
  root.add(metalPlate);

  for (const dx of [-0.09, 0.09]) {
    const dial = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.027, 0.026, 18), brushedMetalMat);
    dial.rotation.x = Math.PI / 2;
    dial.position.set(centerX + dx, dashY - 0.058, dashZ - 0.186);
    root.add(dial);
  }

  // 4. STEERING WHEEL + PADDLE SHIFTERS + ARTICULATED DRIVER HANDS
  const wheelPivot = new THREE.Group();
  wheelPivot.position.set(driverX, dashY - 0.03, dashZ - 0.28);
  wheelPivot.rotation.x = -0.26; // Ergonomic rake toward driver
  root.add(wheelPivot);

  // Steering column shaft
  const colShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.048, 0.2, 14), trimDarkMat);
  colShaft.rotation.x = Math.PI / 2;
  colShaft.position.set(0, 0, 0.1);
  wheelPivot.add(colShaft);

  // Steering wheel rim
  const rimRadius = 0.172;
  const rimGeo = new THREE.TorusGeometry(rimRadius, 0.017, 14, 42);
  const wheelRim = new THREE.Mesh(rimGeo, leatherMat);
  wheelPivot.add(wheelRim);

  // White 12-o'clock top-dead-center motorsport marker
  const topStripe = new THREE.Mesh(
    new THREE.TorusGeometry(rimRadius, 0.0182, 10, 8, 0.11),
    new THREE.MeshBasicMaterial({ color: 0xe7ebee }),
  );
  topStripe.rotation.z = Math.PI / 2 - 0.055;
  wheelPivot.add(topStripe);

  // 4 Brushed metal spokes (matching Kite 04 wheel in Frame 4 & 7!)
  const spokeAngles = [-0.22, -0.58, Math.PI + 0.22, Math.PI + 0.58, -Math.PI / 2];
  for (const a of spokeAngles) {
    const sp = new THREE.Mesh(new THREE.BoxGeometry(0.019, rimRadius * 0.9, 0.012), brushedMetalMat);
    sp.position.set(Math.cos(a) * rimRadius * 0.48, Math.sin(a) * rimRadius * 0.48, 0.004);
    sp.rotation.z = a - Math.PI / 2;
    wheelPivot.add(sp);
  }

  // Center horn pad with live vehicle nameplate canvas
  const hornPad = new THREE.Mesh(new THREE.BoxGeometry(0.115, 0.088, 0.038), leatherMat);
  hornPad.position.set(0, -0.008, -0.006);
  wheelPivot.add(hornPad);

  const hubCanvas = document.createElement('canvas');
  hubCanvas.width = 160;
  hubCanvas.height = 64;
  const hubCtx = hubCanvas.getContext('2d')!;
  const hubTex = new THREE.CanvasTexture(hubCanvas);
  hubTex.colorSpace = THREE.SRGBColorSpace;
  const hubLabelMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(0.088, 0.036),
    new THREE.MeshBasicMaterial({ map: hubTex, transparent: true }),
  );
  hubLabelMesh.rotation.y = Math.PI;
  hubLabelMesh.position.set(0, -0.008, -0.027);
  wheelPivot.add(hubLabelMesh);

  function setVehicleLabel(label: string): void {
    hubCtx.clearRect(0, 0, 160, 64);
    hubCtx.strokeStyle = 'rgba(200,208,212,0.45)';
    hubCtx.lineWidth = 2;
    hubCtx.strokeRect(8, 10, 144, 44);
    hubCtx.fillStyle = '#c8d0d4';
    hubCtx.font = '600 22px "JetBrains Mono", monospace';
    hubCtx.textAlign = 'center';
    hubCtx.textBaseline = 'middle';
    hubCtx.fillText(label.toUpperCase(), 80, 33);
    hubTex.needsUpdate = true;
  }
  setVehicleLabel('KITE 04');

  // Paddle shifters behind the spokes
  for (const sx of [-1, 1]) {
    const paddle = new THREE.Mesh(new THREE.BoxGeometry(0.038, 0.085, 0.008), trimDarkMat);
    paddle.position.set(sx * 0.11, 0.03, 0.032);
    wheelPivot.add(paddle);
  }

  // Articulated Driver Hands gripping the rim at 9 & 3 + Forearms tracking elbows!
  const gloveMat = new THREE.MeshStandardMaterial({
    color: 0x9aa4ac,
    metalness: 0.62,
    roughness: 0.3,
  });
  const sleeveMat = new THREE.MeshStandardMaterial({
    color: 0x262c32,
    roughness: 0.55,
    metalness: 0.25,
  });
  const knuckleMat = new THREE.MeshStandardMaterial({
    color: 0x23282c,
    metalness: 0.35,
    roughness: 0.5,
  });

  function buildGrippingHand(side: number): { handGroup: THREE.Group; wristAnchor: THREE.Object3D } {
    const handGroup = new THREE.Group();
    // Side +1 = left hand (at +X on rim), side -1 = right hand (at -X on rim)
    handGroup.position.set(side * rimRadius, -0.012, -0.01);
    handGroup.rotation.z = side * -0.18;

    // Palm shell
    const palm = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.082, 0.042), gloveMat);
    palm.position.set(side * 0.012, -0.01, -0.004);
    handGroup.add(palm);

    // 4 curved articulated cyber-fingers wrapping over front of wheel rim
    for (let f = 0; f < 4; f++) {
      const fy = 0.022 - f * 0.018;
      const prox = new THREE.Mesh(new THREE.CapsuleGeometry(0.0085, 0.024, 4, 8), gloveMat);
      prox.rotation.z = Math.PI / 2;
      prox.position.set(side * -0.006, fy, -0.02);
      handGroup.add(prox);

      const knuckle = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.014, 0.012), knuckleMat);
      knuckle.position.set(side * 0.012, fy, -0.024);
      handGroup.add(knuckle);

      const tip = new THREE.Mesh(new THREE.CapsuleGeometry(0.0075, 0.02, 4, 8), gloveMat);
      tip.rotation.x = Math.PI / 2;
      tip.position.set(side * -0.018, fy, 0.006);
      handGroup.add(tip);
    }

    // Thumb resting along inner rim spoke
    const thumb = new THREE.Mesh(new THREE.CapsuleGeometry(0.009, 0.032, 4, 8), gloveMat);
    thumb.rotation.z = side * 0.45;
    thumb.position.set(side * -0.024, 0.034, -0.018);
    handGroup.add(thumb);

    const wristAnchor = new THREE.Object3D();
    wristAnchor.position.set(side * 0.02, -0.055, -0.015);
    handGroup.add(wristAnchor);

    wheelPivot.add(handGroup);
    return { handGroup, wristAnchor };
  }

  const leftHand = buildGrippingHand(1);
  const rightHand = buildGrippingHand(-1);

  // Forearms solved every frame from wristAnchor -> stable shoulder/elbow pole!
  const leftForearm = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.044, 0.34, 12), sleeveMat);
  const rightForearm = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.044, 0.34, 12), sleeveMat);
  root.add(leftForearm, rightForearm);

  const leftShoulderPole = new THREE.Vector3(driverX + 0.24, dashY - 0.38, dashZ - 0.62);
  const rightShoulderPole = new THREE.Vector3(driverX - 0.24, dashY - 0.38, dashZ - 0.62);

  // 5. A-Pillars, Headliner Visor & Left Door Trim
  for (const sx of [-1, 1]) {
    const aPillar = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.72, 0.09), trimDarkMat);
    aPillar.position.set(sx * 0.72, dashY + 0.32, dashZ - 0.04);
    aPillar.rotation.x = -0.62;
    aPillar.rotation.z = sx * 0.22;
    root.add(aPillar);
  }
  const headliner = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.06, 0.35), trimDarkMat);
  headliner.position.set(0, dashY + 0.57, dashZ - 0.26);
  root.add(headliner);

  // Left interior door panel + door pull handle
  const doorCard = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.42, 0.85), leatherMat);
  doorCard.position.set(0.84, dashY - 0.14, dashZ - 0.32);
  root.add(doorCard);
  const doorHandle = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.025, 0.14), brushedMetalMat);
  doorHandle.position.set(0.79, dashY - 0.04, dashZ - 0.18);
  root.add(doorHandle);

  // 6. Animated Slim Windshield Wipers sweeping gracefully across the glass!
  const wiperPivots: THREE.Group[] = [];
  for (const wx of [0.56, 0.04]) {
    const wp = new THREE.Group();
    wp.position.set(wx, dashY + 0.05, dashZ + 0.24);
    wp.rotation.x = -0.58;
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.009, 0.44, 0.008), trimDarkMat);
    arm.position.set(0, 0.22, 0);
    wp.add(arm);
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.007, 0.34, 0.014), trimDarkMat);
    blade.position.set(-0.008, 0.34, -0.006);
    wp.add(blade);
    root.add(wp);
    wiperPivots.push(wp);
  }

  // 7. Interior Rearview Mirror + Exterior Left Side Mirror (both live-reflective!)
  const mirrorFrame = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.078, 0.024), trimDarkMat);
  mirrorFrame.position.set(-0.06, dashY + 0.43, dashZ - 0.06);
  root.add(mirrorFrame);

  const mirrorStalk = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.011, 0.12, 8), trimDarkMat);
  mirrorStalk.position.set(-0.06, dashY + 0.50, dashZ - 0.05);
  root.add(mirrorStalk);

  const mirrorScreenMat = new THREE.MeshBasicMaterial({ color: 0x62707a });
  const mirrorGlass = new THREE.Mesh(new THREE.PlaneGeometry(0.255, 0.062), mirrorScreenMat);
  mirrorGlass.position.set(-0.06, dashY + 0.43, dashZ - 0.074);
  mirrorGlass.rotation.y = Math.PI;
  mirrorGlass.scale.x = -1; // Real optical mirror reflection!
  root.add(mirrorGlass);

  // Left Exterior Wing Mirror visible through side glass
  const sideMirrorHousing = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.095, 0.06), trimDarkMat);
  sideMirrorHousing.position.set(0.95, dashY + 0.08, dashZ + 0.04);
  sideMirrorHousing.rotation.y = 0.28;
  root.add(sideMirrorHousing);

  const sideMirrorMat = new THREE.MeshBasicMaterial({ color: 0x5c6872 });
  const sideMirrorGlass = new THREE.Mesh(new THREE.PlaneGeometry(0.15, 0.074), sideMirrorMat);
  sideMirrorGlass.position.set(0.945, dashY + 0.08, dashZ + 0.008);
  sideMirrorGlass.rotation.y = Math.PI + 0.28;
  root.add(sideMirrorGlass);

  // Subtle amber ambient dash bounce inside cabin
  const dashGlow = new THREE.PointLight(0xff9b42, 0.55, 1.4, 2);
  dashGlow.position.set(driverX, dashY + 0.06, dashZ - 0.22);
  root.add(dashGlow);

  // Helper to update the live amber instrument cluster
  let lastDrawTime = -1;
  function drawCluster(speedKmh: number, rpmNorm: number, gear: string, boostNorm: number, headlightsOn: boolean) {
    const ctx = clusterCtx;
    ctx.fillStyle = '#0c0d0e';
    ctx.fillRect(0, 0, 512, 112);

    // Subtle glass grid border
    ctx.strokeStyle = 'rgba(255, 166, 76, 0.22)';
    ctx.lineWidth = 2;
    ctx.strokeRect(4, 4, 504, 104);

    // Left telltale lamps
    ctx.fillStyle = headlightsOn ? '#ffb85c' : '#3a2c1c';
    ctx.fillRect(16, 20, 26, 20);
    ctx.fillStyle = '#0c0d0e';
    ctx.font = '700 11px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText('HD', 29, 34);

    ctx.fillStyle = '#ffb85c';
    ctx.fillRect(16, 54, 26, 20);
    ctx.fillStyle = '#0c0d0e';
    ctx.fillText('WPR', 29, 68);

    // Digital Speed Readout
    ctx.fillStyle = '#ffd178';
    ctx.font = '700 48px "JetBrains Mono", monospace';
    ctx.textAlign = 'right';
    ctx.fillText(String(Math.round(speedKmh)).padStart(2, ' '), 124, 70);
    ctx.fillStyle = '#a8834d';
    ctx.font = '600 12px "JetBrains Mono", monospace';
    ctx.textAlign = 'left';
    ctx.fillText('km/h', 129, 68);

    // RPM x 1000 Segmented LED Bar
    ctx.fillStyle = '#997a4f';
    ctx.font = '600 10px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText('RPM × 1000', 256, 22);
    for (let n = 0; n <= 8; n++) {
      ctx.fillText(String(n), 178 + n * 19.5, 40);
    }
    const segs = 28;
    const activeSegs = Math.round(THREE.MathUtils.clamp(rpmNorm, 0, 1) * segs);
    for (let i = 0; i < segs; i++) {
      const lit = i < activeSegs;
      const redline = i >= 22;
      ctx.fillStyle = lit ? (redline ? '#ff4e28' : '#ffb84d') : '#241c14';
      ctx.fillRect(174 + i * 6.0, 48, 4.2, 22);
    }

    // Gear Box
    ctx.fillStyle = '#a8834d';
    ctx.font = '600 10px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText('GEAR', 376, 30);
    ctx.fillStyle = '#ffd888';
    ctx.font = '700 32px "JetBrains Mono", monospace';
    ctx.fillText(gear, 376, 68);

    // Boost Bar
    ctx.fillStyle = '#a8834d';
    ctx.font = '600 10px "JetBrains Mono", monospace';
    ctx.textAlign = 'left';
    ctx.fillText('BOOST', 406, 30);
    const bSegs = 8;
    const activeB = Math.round(THREE.MathUtils.clamp(boostNorm, 0, 1) * bSegs);
    for (let i = 0; i < bSegs; i++) {
      ctx.fillStyle = i < activeB ? '#ffc259' : '#261e15';
      ctx.fillRect(406 + i * 7.2, 46, 5.2, 18);
    }

    // Right status badges
    ctx.strokeStyle = '#a87138';
    ctx.strokeRect(472, 22, 24, 18);
    ctx.strokeRect(472, 52, 24, 18);
    ctx.fillStyle = '#ff9838';
    ctx.font = '700 10px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText('OIL', 484, 35);
    ctx.fillText('BAT', 484, 65);

    clusterTex.needsUpdate = true;
  }

  function setCrewStyle(crew: CrewMember): void {
    gloveMat.color.set(crew.gloveColor);
    sleeveMat.color.set(crew.jacketColor);
  }

  const tmpWrist = new THREE.Vector3();
  const tmpDir = new THREE.Vector3();
  const upAxis = new THREE.Vector3(0, 1, 0);
  let wiperPhase = 0;

  function update(params: {
    dt: number;
    time: number;
    steerAngle: number;
    speedKmh: number;
    rpmNorm: number;
    gear: string;
    boostNorm: number;
    headlightsOn: boolean;
    wipersActive: boolean;
    rainIntensity: number;
  }): void {
    // Rotate steering wheel with exact damped vehicle steer angle (turning left rotates top toward +X)
    wheelPivot.rotation.z = -params.steerAngle * 2.75;
    wheelPivot.updateMatrixWorld(true);

    // Solve left & right forearms from wheel wrist anchors to stable shoulder poles
    const updateArm = (anchor: THREE.Object3D, pole: THREE.Vector3, mesh: THREE.Mesh) => {
      anchor.getWorldPosition(tmpWrist);
      root.worldToLocal(tmpWrist);
      tmpDir.subVectors(tmpWrist, pole);
      const len = tmpDir.length();
      mesh.position.copy(pole).add(tmpWrist).multiplyScalar(0.5);
      mesh.scale.set(1, len / 0.34, 1);
      mesh.quaternion.setFromUnitVectors(upAxis, tmpDir.normalize());
    };
    updateArm(leftHand.wristAnchor, leftShoulderPole, leftForearm);
    updateArm(rightHand.wristAnchor, rightShoulderPole, rightForearm);

    // Windshield wiper sweep
    if (params.wipersActive && params.rainIntensity > 0.1) {
      wiperPhase += params.dt * (2.4 + params.rainIntensity * 1.4);
      const sweep = Math.sin(wiperPhase) * 0.5 + 0.5;
      const angle = THREE.MathUtils.lerp(-1.22, 0.22, sweep);
      wiperPivots[0].rotation.z = angle;
      wiperPivots[1].rotation.z = angle + 0.08;
    } else {
      wiperPivots[0].rotation.z = THREE.MathUtils.lerp(wiperPivots[0].rotation.z, -1.24, Math.min(1, params.dt * 5));
      wiperPivots[1].rotation.z = THREE.MathUtils.lerp(wiperPivots[1].rotation.z, -1.16, Math.min(1, params.dt * 5));
    }

    // Throttle instrument cluster canvas redraw to ~18Hz
    if (params.time - lastDrawTime > 0.055) {
      lastDrawTime = params.time;
      drawCluster(params.speedKmh, params.rpmNorm, params.gear, params.boostNorm, params.headlightsOn);
    }
  }

  return {
    root,
    cameraAnchor: new THREE.Vector3(driverX - 0.02, dashY + 0.17, dashZ - 0.86),
    cameraLookOffset: new THREE.Vector3(driverX - 0.08, dashY - 0.06, dashZ + 2.4),
    mirrorScreenMat,
    sideMirrorMat,
    setVehicleLabel,
    setCrewStyle,
    update,
    dispose: () => {
      clusterTex.dispose();
      hubTex.dispose();
      root.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.geometry.dispose();
          if (Array.isArray(o.material)) o.material.forEach((m) => m.dispose());
          else o.material.dispose();
        }
      });
    },
  };
}
