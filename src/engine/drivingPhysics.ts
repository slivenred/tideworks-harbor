import * as THREE from 'three';
import type { HarborRoadNetwork } from '../world/harborRoad';
import type { TrafficCar } from '../world/traffic';
import type { FleetCatalogEntry } from '../vehicles/fleetBuilder';

export interface DriveControls {
  throttle: number; // 0..1
  brake: number;    // 0..1
  steerInput: number; // -1 (right) .. +1 (left)
  handbrake: boolean;
  nitro: boolean;
}

export interface DrivingState {
  position: THREE.Vector3;
  yaw: number;
  speedMs: number;        // Signed forward speed in m/s
  lateralSpeedMs: number; // Sideways drift velocity in m/s
  speedKmh: number;
  steerAngle: number;     // Shared damped steering value (-0.52 .. +0.52 rad)
  steerVel: number;
  pitch: number;          // Chassis suspension pitch (nose dive/squat)
  roll: number;           // Chassis body lean in corners
  rpmNorm: number;        // 0..1
  gear: string;           // 'R', '1'..'6'
  nitroCharge: number;    // 0..1
  nitroActive: number;    // 0..1
  brakingVisual: boolean;
  district: string;
  roadT: number;
  impactImpulse: number;  // >0 on frame of bump
}

export function createDrivingState(road: HarborRoadNetwork): DrivingState {
  const start = road.sampleAtT(0.02);
  const startPos = start.point.clone().addScaledVector(start.right, 3.1);
  const yaw = Math.atan2(start.tangent.x, start.tangent.z);
  return {
    position: startPos,
    yaw,
    speedMs: 0,
    lateralSpeedMs: 0,
    speedKmh: 0,
    steerAngle: 0,
    steerVel: 0,
    pitch: 0,
    roll: 0,
    rpmNorm: 0.14,
    gear: '1',
    nitroCharge: 1.0,
    nitroActive: 0,
    brakingVisual: false,
    district: start.district,
    roadT: start.t,
    impactImpulse: 0,
  };
}

export function resetVehicleToRoad(state: DrivingState, road: HarborRoadNetwork, t = 0.02): void {
  const s = road.sampleAtT(t);
  state.position.copy(s.point).addScaledVector(s.right, 3.1);
  state.position.y = 0.02;
  state.yaw = Math.atan2(s.tangent.x, s.tangent.z);
  state.speedMs = 0;
  state.lateralSpeedMs = 0;
  state.speedKmh = 0;
  state.steerAngle = 0;
  state.steerVel = 0;
  state.pitch = 0;
  state.roll = 0;
  state.district = s.district;
  state.roadT = s.t;
}

export function stepDrivingPhysics(
  state: DrivingState,
  controls: DriveControls,
  entry: FleetCatalogEntry,
  road: HarborRoadNetwork,
  traffic: TrafficCar[],
  dt: number,
): void {
  state.impactImpulse = 0;
  const maxSpeedMs = (entry.maxSpeedKmh / 3.6);
  const speedAbs = Math.abs(state.speedMs);

  // 1. Damped steering angle & angular velocity through release & reversal (MengTo skill rule!)
  const maxSteer = THREE.MathUtils.lerp(0.52, 0.21, Math.min(1, speedAbs / 34));
  const targetSteer = controls.steerInput * maxSteer;
  const steerStiffness = controls.steerInput !== 0 ? 52 : 68;
  const steerDamp = 12.5;
  const steerAcc = (targetSteer - state.steerAngle) * steerStiffness - state.steerVel * steerDamp;
  state.steerVel += steerAcc * dt;
  state.steerAngle = THREE.MathUtils.clamp(state.steerAngle + state.steerVel * dt, -0.56, 0.56);

  // 2. Nitro boost management
  const usingNitro = controls.nitro && state.nitroCharge > 0.04 && state.speedMs > 2.5 && controls.throttle > 0.1;
  if (usingNitro) {
    state.nitroCharge = Math.max(0, state.nitroCharge - dt * 0.26);
    state.nitroActive = THREE.MathUtils.lerp(state.nitroActive, 1, dt * 10);
  } else {
    state.nitroCharge = Math.min(1, state.nitroCharge + dt * 0.095);
    state.nitroActive = THREE.MathUtils.lerp(state.nitroActive, 0, dt * 8);
  }

  // 3. Longitudinal acceleration, braking & reverse
  const prevSpeed = state.speedMs;
  const accelPower = entry.accel * (1 + state.nitroActive * 0.45);
  const effectiveMaxMs = maxSpeedMs * (1 + state.nitroActive * 0.2);

  state.brakingVisual = false;
  if (controls.throttle > 0) {
    const torqueFade = Math.max(0.18, 1 - Math.max(0, state.speedMs) / (effectiveMaxMs * 1.15));
    state.speedMs += controls.throttle * accelPower * torqueFade * dt;
  }

  if (controls.brake > 0) {
    if (state.speedMs > 0.8) {
      state.speedMs = Math.max(0, state.speedMs - controls.brake * 24.5 * dt);
      state.brakingVisual = true;
    } else {
      // Smooth reverse gear
      state.speedMs = Math.max(-12.5, state.speedMs - controls.brake * 10.5 * dt);
      state.brakingVisual = true;
    }
  }

  if (controls.handbrake) {
    state.speedMs *= Math.max(0, 1 - 3.6 * dt);
    state.brakingVisual = true;
  }

  // Natural rolling resistance + quadratic aero drag
  const drag = (0.34 + 0.0085 * speedAbs) * state.speedMs;
  state.speedMs -= drag * dt;
  if (Math.abs(state.speedMs) < 0.08 && controls.throttle === 0 && controls.brake === 0) {
    state.speedMs = 0;
  }
  state.speedMs = THREE.MathUtils.clamp(state.speedMs, -12.5, effectiveMaxMs);

  // 4. Bicycle kinematics + wet harbor lateral drift grip
  const wheelbase = Math.max(2.2, entry.design.axles[1][0] - entry.design.axles[0][0]);
  const turnFactor = Math.min(1, speedAbs / 1.4);
  const angularVel = (state.speedMs / wheelbase) * Math.tan(state.steerAngle) * turnFactor * 1.18;
  state.yaw += angularVel * dt;

  // Lateral slip during brisk cornering or handbrake drift
  const lateralGrip = (controls.handbrake ? 2.1 : 7.8) * entry.grip;
  const centrifugal = -angularVel * state.speedMs * 0.16;
  state.lateralSpeedMs += centrifugal * dt;
  state.lateralSpeedMs *= Math.max(0, 1 - lateralGrip * dt);
  state.lateralSpeedMs = THREE.MathUtils.clamp(state.lateralSpeedMs, -9.5, 9.5);

  const sinY = Math.sin(state.yaw);
  const cosY = Math.cos(state.yaw);
  const vx = sinY * state.speedMs + cosY * state.lateralSpeedMs;
  const vz = cosY * state.speedMs - sinY * state.lateralSpeedMs;

  state.position.x += vx * dt;
  state.position.z += vz * dt;
  state.position.y = 0.02;

  // 5. Harbor Quay Rail & Road Corridor Containment (smooth wall slide — never falls in ocean!)
  const proj = road.projectPoint(state.position);
  state.district = proj.nearest.district;
  state.roadT = proj.nearest.t;

  const maxLateral = road.roadWidth * 0.5 + 1.45;
  if (Math.abs(proj.lateralOffset) > maxLateral) {
    const clampedOffset = Math.sign(proj.lateralOffset) * maxLateral;
    const corrected = proj.nearest.point.clone().addScaledVector(proj.nearest.right, clampedOffset);
    state.position.x = corrected.x;
    state.position.z = corrected.z;

    // Gentle speed scrub & redirect along tangent so scraping guardrails feels natural
    if (speedAbs > 3.5) {
      state.impactImpulse = Math.min(1, speedAbs / 24);
    }
    state.speedMs *= 0.94;
    state.lateralSpeedMs *= -0.25;
  }

  // 6. Soft Traffic Vehicle Collisions
  const myRadius = Math.max(1.8, entry.design.length * 0.42);
  for (const tc of traffic) {
    const dx = state.position.x - tc.position.x;
    const dz = state.position.z - tc.position.z;
    const minDist = myRadius + tc.radius;
    const d2 = dx * dx + dz * dz;
    if (d2 < minDist * minDist && d2 > 0.0001) {
      const d = Math.sqrt(d2);
      const nx = dx / d;
      const nz = dz / d;
      const overlap = minDist - d;
      state.position.x += nx * overlap * 0.95;
      state.position.z += nz * overlap * 0.95;
      state.speedMs *= 0.65;
      state.impactImpulse = Math.max(state.impactImpulse, Math.min(1, speedAbs / 18));
    }
  }

  // 7. Suspension Pitch / Roll & 6-Speed Automatic Gearbox Telemetry
  const longAccel = (state.speedMs - prevSpeed) / Math.max(0.001, dt);
  const targetPitch = THREE.MathUtils.clamp(-longAccel * 0.0032, -0.045, 0.045);
  const targetRoll = THREE.MathUtils.clamp(angularVel * state.speedMs * 0.0045, -0.055, 0.055);
  state.pitch = THREE.MathUtils.lerp(state.pitch, targetPitch, Math.min(1, dt * 8.5));
  state.roll = THREE.MathUtils.lerp(state.roll, targetRoll, Math.min(1, dt * 8.5));

  state.speedKmh = Math.abs(state.speedMs) * 3.6;
  if (state.speedMs < -0.4) {
    state.gear = 'R';
    state.rpmNorm = THREE.MathUtils.clamp(0.2 + (state.speedKmh / 48) * 0.65, 0.15, 0.9);
  } else {
    const gearMax = [0, 28, 52, 82, 114, 146, 195];
    let g = 1;
    for (let i = 1; i <= 6; i++) {
      if (state.speedKmh <= gearMax[i] || i === 6) {
        g = i;
        break;
      }
    }
    state.gear = String(g);
    const low = gearMax[g - 1] * 0.62;
    const high = gearMax[g];
    const ratio = (state.speedKmh - low) / Math.max(10, high - low);
    state.rpmNorm = THREE.MathUtils.clamp(0.16 + ratio * 0.78 + controls.throttle * 0.05, 0.14, 0.98);
  }
}
