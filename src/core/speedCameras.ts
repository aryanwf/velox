/**
 * Where speed cameras stand, in metres from the start line, in driving order. The mode measures there and the map puts
 * up a gantry there. Tracks that are not listed have none to see; the mode then spreads its own.
 */
const CAMERAS: Readonly<Record<string, readonly number[]>> = {
  // Clear of exit signs and ramps. The third comes after the river bridge, the last one at the far end of the tunnel.
  varnmoor: [1800, 3240, 5700, 7640, 9400],
};

export const speedCameras = (trackId: string): readonly number[] => CAMERAS[trackId] ?? [];
