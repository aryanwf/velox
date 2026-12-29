import { describe, expect, it } from 'vitest';
import { bakeLines, keepLines } from '../src/core/bakedLines';
import { LAP_CAR, RACE_CLEARANCE, RacingLine } from '../src/core/racingLine';
import { Track } from '../src/core/track';
import { TRACKS } from '../src/core/tracks';

const bytes = (line: RacingLine) =>
  [line.offsets, line.curvatures, line.speeds, new Float64Array([line.time])].map((values) => Buffer.from(values.buffer, values.byteOffset, values.byteLength).toString('base64'));

describe('racing lines made by the build', () => {
  // A circuit and a route with two ends.
  it.each(['copperyard', 'whitepine'])('are bit for bit what %s would find at the start', (id) => {
    const found = new Track(TRACKS[id]!);
    const loaded = new Track(TRACKS[id]!);
    const file = bakeLines(new Track(TRACKS[id]!)).buffer as ArrayBuffer;
    expect(keepLines(loaded, file)).toBe(true);
    for (const clearance of [LAP_CAR.clearance, RACE_CLEARANCE]) {
      const car = { ...LAP_CAR, clearance };
      const line = new RacingLine(loaded, car);
      // From the file, not found again.
      expect(line.offsets.buffer).toBe(file);
      expect(bytes(line)).toEqual(bytes(new RacingLine(found, car)));
    }
  });

  it('are left alone if the file does not fit the track', () => {
    const track = new Track(TRACKS['copperyard']!);
    const file = bakeLines(track).buffer as ArrayBuffer;
    expect(keepLines(track, file.slice(4))).toBe(false);
    expect(new RacingLine(track).offsets.buffer).not.toBe(file);
  });
});
