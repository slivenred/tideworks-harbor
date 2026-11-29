import * as THREE from 'three';

export interface RoadSample {
  point: THREE.Vector3;
  tangent: THREE.Vector3;
  right: THREE.Vector3; // Points outward/right relative to tangent
  t: number;
  width: number;
  district: string;
}

export interface HarborWaypoint {
  id: string;
  label: string;
  district: string;
  t: number;
  position: THREE.Vector3;
  tangent: THREE.Vector3;
  dispatchSender: string;
  dispatchText: string;
  replyText: string;
}

export interface HarborRoadNetwork {
  curve: THREE.CatmullRomCurve3;
  samples: RoadSample[];
  totalLength: number;
  roadWidth: number;
  waypoints: HarborWaypoint[];
  sampleAtT: (t: number) => RoadSample;
  projectPoint: (pos: THREE.Vector3) => {
    nearest: RoadSample;
    lateralOffset: number;
    distance: number;
  };
}

/**
 * Defines Tideworks' sweeping ~940m coastal industrial harbor loop:
 * South Lock Causeway -> Waterfront Quay Curve -> Berth 06 Plaza ->
 * Night Market Pier -> North Caisson Bridge -> East Container Freight Corridor -> back to South Lock!
 */
export function createHarborRoadNetwork(): HarborRoadNetwork {
  const controlPoints = [
    new THREE.Vector3(0, 0, 26),       // 0.00 - South Lock Causeway (start)
    new THREE.Vector3(44, 0, 12),      // Sweeping waterfront quay right
    new THREE.Vector3(96, 0, -24),     // Lower sill coastal bend
    new THREE.Vector3(132, 0, -82),    // Berth 06 Approach
    new THREE.Vector3(134, 0, -148),   // Berth 06 & Market Pier
    new THREE.Vector3(92, 0, -206),    // North Harbor Curve
    new THREE.Vector3(24, 0, -230),    // North Caisson Span
    new THREE.Vector3(-56, 0, -214),   // West Industrial Depot
    new THREE.Vector3(-118, 0, -162),  // Freight Corridor North
    new THREE.Vector3(-126, 0, -86),   // Container Yard Avenue
    new THREE.Vector3(-92, 0, -14),    // South Dock Approach
    new THREE.Vector3(-44, 0, 22),     // South Lock Entry
  ];

  const curve = new THREE.CatmullRomCurve3(controlPoints, true, 'catmullrom', 0.45);
  const totalLength = curve.getLength();
  const roadWidth = 14.0;
  const sampleCount = 360;
  const up = new THREE.Vector3(0, 1, 0);

  function districtForT(t: number): string {
    const u = ((t % 1) + 1) % 1;
    if (u < 0.14 || u > 0.9) return 'SOUTH LOCK';
    if (u < 0.34) return 'QUAYSIDE BERTHS';
    if (u < 0.48) return 'NIGHT MARKET PIER';
    if (u < 0.64) return 'NORTH CAISSON';
    if (u < 0.8) return 'CONTAINER YARD';
    return 'WEST FREIGHT WAY';
  }

  const samples: RoadSample[] = [];
  for (let i = 0; i < sampleCount; i++) {
    const t = i / sampleCount;
    const point = curve.getPointAt(t);
    const tangent = curve.getTangentAt(t).setY(0).normalize();
    // Right vector relative to driving forward along tangent: tangent x up
    const right = new THREE.Vector3().crossVectors(tangent, up).normalize();
    samples.push({
      point,
      tangent,
      right,
      t,
      width: roadWidth,
      district: districtForT(t),
    });
  }

  function sampleAtT(t: number): RoadSample {
    const u = ((t % 1) + 1) % 1;
    const point = curve.getPointAt(u);
    const tangent = curve.getTangentAt(u).setY(0).normalize();
    const right = new THREE.Vector3().crossVectors(tangent, up).normalize();
    return {
      point,
      tangent,
      right,
      t: u,
      width: roadWidth,
      district: districtForT(u),
    };
  }

  function projectPoint(pos: THREE.Vector3): {
    nearest: RoadSample;
    lateralOffset: number;
    distance: number;
  } {
    let bestIdx = 0;
    let bestD2 = Infinity;
    for (let i = 0; i < samples.length; i++) {
      const s = samples[i].point;
      const dx = pos.x - s.x;
      const dz = pos.z - s.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestD2) {
        bestD2 = d2;
        bestIdx = i;
      }
    }
    const nearest = samples[bestIdx];
    const dx = pos.x - nearest.point.x;
    const dz = pos.z - nearest.point.z;
    const lateralOffset = dx * nearest.right.x + dz * nearest.right.z;
    return {
      nearest,
      lateralOffset,
      distance: Math.sqrt(bestD2),
    };
  }

  const makeWp = (
    id: string,
    label: string,
    t: number,
    dispatchSender: string,
    dispatchText: string,
    replyText: string,
  ): HarborWaypoint => {
    const s = sampleAtT(t);
    return {
      id,
      label,
      district: s.district,
      t,
      position: s.point.clone().addScaledVector(s.right, 2.2),
      tangent: s.tangent.clone(),
      dispatchSender,
      dispatchText,
      replyText,
    };
  };

  const waypoints: HarborWaypoint[] = [
    makeWp(
      'berth-06',
      'Berth 06',
      0.27,
      'SOUTH LOCK / DISPATCH',
      'The two gauges at Berth 06 disagree by half a bar. Bring your calibrated rig before we open the sluice.',
      'Gauge is aboard. Keep the berth clear.',
    ),
    makeWp(
      'market-pier',
      'Market Awning 04',
      0.41,
      'MARA / DISPATCH',
      'Crew waiting at Market Pier under the awnings. Drop the seal kit before the squall hits.',
      'Copy, holding coastal lane. Passing the gantry now.',
    ),
    makeWp(
      'north-caisson',
      'North Caisson',
      0.56,
      'NORTH CAISSON / SIGNAL',
      'Road span is yours. Cross before the outbound barge takes the cut and deliver the relay key.',
      'Span clear. Approaching the north signal bridge.',
    ),
    makeWp(
      'container-yard',
      'Container Bay 11',
      0.77,
      'ADA / LOCK CONTROL',
      'You are inside the berth cordon. Patrol is turning back at the barrier. Pick up the ballast manifest.',
      'Manifest secured. Heading down the freight corridor.',
    ),
    makeWp(
      'south-lock',
      'South Lock',
      0.01,
      'REN / MAINTENANCE',
      'Spray is crossing the lower sill. Keep the tires inside the edge rail and return to South Lock.',
      'Pulling into South Lock now. Shift telemetry logged.',
    ),
  ];

  return {
    curve,
    samples,
    totalLength,
    roadWidth,
    waypoints,
    sampleAtT,
    projectPoint,
  };
}
