export interface ShipRouteSpec {
  readonly id: string;
  readonly points: readonly (readonly [number, number])[];
  readonly durationSec: number;
  readonly initialPhase: number;
  readonly scale: number;
}

export interface PlaneRouteSpec {
  readonly id: string;
  readonly points: readonly (readonly [number, number])[];
  readonly altitude: number;
  readonly durationSec: number;
  readonly initialPhase: number;
  readonly scale: number;
}

// Purely decorative open-ocean shipping lanes (world [x, z] coordinates, clear of all 42 territories).
export const SHIP_ROUTES: readonly ShipRouteSpec[] = [
  {
    id: 'north-atlantic',
    points: [
      [-21.2, -10.8],
      [-14.2, -12.6],
      [-11.6, -8.4],
      [-12.4, -3.2],
      [-18.6, -2.8],
      [-22.4, -6.2],
    ],
    durationSec: 46,
    initialPhase: 0.08,
    scale: 1.0,
  },
  {
    id: 'south-atlantic',
    points: [
      [-14.0, 8.6],
      [-6.2, 7.6],
      [-4.2, 14.5],
      [-6.4, 21.4],
      [-15.2, 21.8],
      [-14.8, 14.8],
    ],
    durationSec: 54,
    initialPhase: 0.34,
    scale: 1.06,
  },
  {
    id: 'indian-ocean',
    points: [
      [15.2, 6.4],
      [23.2, 6.6],
      [27.2, 11.8],
      [25.8, 20.8],
      [17.2, 21.8],
      [14.8, 13.8],
    ],
    durationSec: 50,
    initialPhase: 0.62,
    scale: 1.02,
  },
  {
    id: 'east-pacific',
    points: [
      [-50.5, -9.2],
      [-44.8, -8.2],
      [-43.8, 1.4],
      [-35.8, 8.2],
      [-34.8, 19.2],
      [-44.6, 20.8],
      [-51.8, 10.2],
      [-52.0, -1.2],
    ],
    durationSec: 68,
    initialPhase: 0.18,
    scale: 1.04,
  },
  {
    id: 'west-pacific',
    points: [
      [44.6, -13.8],
      [52.8, -12.8],
      [53.2, -3.4],
      [48.8, 1.8],
      [42.2, -1.2],
      [41.8, -8.2],
    ],
    durationSec: 48,
    initialPhase: 0.77,
    scale: 0.98,
  },
  {
    id: 'southern-cape',
    points: [
      [-1.8, 21.2],
      [5.4, 20.9],
      [12.0, 21.4],
      [12.2, 24.8],
      [5.0, 25.3],
      [-2.0, 24.6],
    ],
    durationSec: 42,
    initialPhase: 0.49,
    scale: 0.95,
  },
];

// Purely decorative global aircraft corridors flying well above territories and army tokens.
export const PLANE_ROUTES: readonly PlaneRouteSpec[] = [
  {
    id: 'transatlantic',
    points: [
      [-36, -12],
      [-14, -17],
      [4, -12],
      [-1, -2],
      [-20, 6],
      [-31, -4],
    ],
    altitude: 6.2,
    durationSec: 34,
    initialPhase: 0.12,
    scale: 1.0,
  },
  {
    id: 'eurasia',
    points: [
      [-6, -15],
      [16, -20],
      [37, -11],
      [30, -3],
      [19, -5],
      [6, -9],
    ],
    altitude: 6.8,
    durationSec: 38,
    initialPhase: 0.46,
    scale: 1.04,
  },
  {
    id: 'indo-pacific',
    points: [
      [40, 14],
      [44, 2],
      [38, -10],
      [28, -9],
      [21, 0],
      [24, 15],
    ],
    altitude: 5.8,
    durationSec: 32,
    initialPhase: 0.71,
    scale: 0.96,
  },
  {
    id: 'americas-patrol',
    points: [
      [-43, -19],
      [-37, -10],
      [-35, 1],
      [-22, 10],
      [-25, 20],
      [-44, 12],
      [-46, -4],
    ],
    altitude: 5.4,
    durationSec: 36,
    initialPhase: 0.29,
    scale: 0.95,
  },
  {
    id: 'southern-crossing',
    points: [
      [-26, 17],
      [-4, 15],
      [10, 12],
      [29, 17],
      [40, 18],
      [14, 25],
      [-12, 24],
    ],
    altitude: 7.2,
    durationSec: 44,
    initialPhase: 0.85,
    scale: 1.08,
  },
];

