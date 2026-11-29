import * as THREE from 'three';
import { FLEET_CATALOG, buildProceduralVehicle, type BuiltVehicle } from '../vehicles/fleetBuilder';
import type { HarborRoadNetwork } from './harborRoad';
import type { TextureBank } from '../engine/textures';

export interface TrafficCar {
  vehicle: BuiltVehicle;
  t: number;
  direction: 1 | -1;
  laneOffset: number;
  cruiseSpeed: number;
  currentSpeed: number;
  position: THREE.Vector3;
  radius: number;
}

export interface TrafficSystem {
  cars: TrafficCar[];
  update: (dt: number, playerPos: THREE.Vector3, nightFactor: number) => void;
  dispose: () => void;
}

export function createTrafficSystem(
  scene: THREE.Scene,
  road: HarborRoadNetwork,
  textures: TextureBank,
): TrafficSystem {
  const cars: TrafficCar[] = [];

  // 8 varied harbor fleet vehicles circulating smoothly in both lanes
  const spawnSpecs: { fleetIdx: number; outfitIdx: number; t: number; dir: 1 | -1; speed: number }[] = [
    { fleetIdx: 3, outfitIdx: 0, t: 0.14, dir: 1, speed: 12.5 },  // Parcel 09 ochre van (just like Frame 12!)
    { fleetIdx: 2, outfitIdx: 0, t: 0.32, dir: -1, speed: 13.5 }, // Mica 02 seafoam oncoming
    { fleetIdx: 1, outfitIdx: 0, t: 0.48, dir: 1, speed: 11.8 },  // Latch 12 oxide patrol
    { fleetIdx: 2, outfitIdx: 1, t: 0.62, dir: -1, speed: 14.2 }, // Mica 02 silver
    { fleetIdx: 3, outfitIdx: 1, t: 0.75, dir: 1, speed: 11.2 },  // Parcel 09 salt chalk
    { fleetIdx: 0, outfitIdx: 1, t: 0.86, dir: -1, speed: 15.0 }, // Kite 04 sandstone courier
    { fleetIdx: 1, outfitIdx: 1, t: 0.22, dir: -1, speed: 12.0 }, // Latch 12 basalt
    { fleetIdx: 2, outfitIdx: 2, t: 0.93, dir: 1, speed: 13.0 },  // Mica 02 navy
  ];

  for (const spec of spawnSpecs) {
    const entry = FLEET_CATALOG[spec.fleetIdx];
    const vehicle = buildProceduralVehicle(entry, textures, {
      isTraffic: true,
      outfitIndex: spec.outfitIdx,
    });
    scene.add(vehicle.root);

    const laneOffset = spec.dir === 1 ? 3.2 : -3.2;
    const s = road.sampleAtT(spec.t);
    const pos = s.point.clone().addScaledVector(s.right, laneOffset);
    vehicle.root.position.set(pos.x, 0.02, pos.z);

    cars.push({
      vehicle,
      t: spec.t,
      direction: spec.dir,
      laneOffset,
      cruiseSpeed: spec.speed,
      currentSpeed: spec.speed,
      position: pos,
      radius: Math.max(1.8, entry.design.length * 0.42),
    });
  }

  const fwd = new THREE.Vector3();
  const toPlayer = new THREE.Vector3();

  function update(dt: number, playerPos: THREE.Vector3, nightFactor: number): void {
    const invLen = 1 / road.totalLength;

    for (const c of cars) {
      const s = road.sampleAtT(c.t);
      fwd.copy(s.tangent).multiplyScalar(c.direction);

      // Gently slow down if player car is directly ahead in the same lane
      toPlayer.subVectors(playerPos, c.position);
      const dist = toPlayer.length();
      let targetSpeed = c.cruiseSpeed;
      let braking = false;
      if (dist < 18 && dist > 0.1) {
        const aheadDot = toPlayer.dot(fwd) / dist;
        if (aheadDot > 0.72) {
          targetSpeed = dist < 8 ? 0 : c.cruiseSpeed * ((dist - 8) / 10);
          braking = true;
        }
      }

      c.currentSpeed = THREE.MathUtils.lerp(c.currentSpeed, targetSpeed, Math.min(1, dt * 4.5));
      const travel = c.currentSpeed * dt;
      c.t = (c.t + c.direction * travel * invLen + 1) % 1;

      const ns = road.sampleAtT(c.t);
      c.position.copy(ns.point).addScaledVector(ns.right, c.laneOffset);
      c.vehicle.root.position.set(c.position.x, 0.02, c.position.z);

      const yaw = Math.atan2(ns.tangent.x * c.direction, ns.tangent.z * c.direction);
      c.vehicle.root.rotation.y = yaw;

      // Spin traffic wheels proportionally to distance traveled
      for (let i = 0; i < c.vehicle.wheelSpins.length; i++) {
        c.vehicle.wheelSpins[i].rotation.x += travel / c.vehicle.wheelRadii[i];
      }

      c.vehicle.setLightsState({
        braking,
        headlights: 0.7 + nightFactor * 0.5,
        nightFactor,
        nitro: 0,
      });
    }
  }

  return {
    cars,
    update,
    dispose: () => {
      cars.forEach((c) => {
        scene.remove(c.vehicle.root);
        c.vehicle.dispose();
      });
    },
  };
}
