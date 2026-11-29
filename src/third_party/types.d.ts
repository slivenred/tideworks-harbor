import type * as THREE from 'three';

declare module './fleet-dimensions.js' {
  export interface CabinSpec {
    back: number;
    front: number;
    rearTop: number;
    frontTop: number;
    roof: number;
    width: number;
    crown: number;
    belt: number;
    topBack: number;
    topFront: number;
    pillar: number;
    quarter: number;
  }

  export interface VehicleDesign {
    id: 'kite' | 'latch' | 'mica' | 'parcel' | string;
    plate: string;
    length: number;
    beam: number;
    paint: string;
    trim: string;
    axles: number[][];
    body: number[][];
    cabin: CabinSpec;
    rim: number;
    survey?: boolean;
    finishId?: string;
    rearLampRise?: number;
  }

  export interface WheelMount {
    x: number;
    y: number;
    z: number;
    r: number;
    width: number;
    rim: number;
    survey: boolean;
    side: number;
  }

  export const designs: VehicleDesign[];
  export const soundingCourier: VehicleDesign;
  export function wheelMounts(d: VehicleDesign): WheelMount[];
}

declare module './body-sections.js' {
  import type { VehicleDesign } from './fleet-dimensions.js';

  export interface BodySectionSample {
    z: number;
    halfWidth: number;
    deck: number;
    shoulder: number;
    rocker: number;
    wheelOpening: number;
  }

  export function bodySections(
    design: VehicleDesign,
    archClearance: number,
  ): (z: number) => BodySectionSample;

  export const fleetSections: ((z: number) => BodySectionSample)[];
}

export interface HarbourWaterLight {
  position: THREE.Vector3;
  color: number;
  power: number;
  radius?: number;
}

export interface HarbourWaterInstance {
  mesh: THREE.Mesh;
  heightAt(x: number, z: number): number;
  setTime(time: number): void;
  setWeather(wind: number, rain: number): void;
  setLights(list: HarbourWaterLight[]): void;
  trackStern(x: number, z: number): void;
  clearWake(): void;
  dispose(): void;
}

declare global {
  var HarbourWater: {
    create(
      T: typeof import('three'),
      Reflector: unknown,
      options?: {
        size?: number;
        segments?: number;
        mirrorWidth?: number;
        mirrorHeight?: number;
        level?: number;
        body?: number;
        sky?: number;
      },
    ): HarbourWaterInstance;
  };
}
