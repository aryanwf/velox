import { describe, expect, it } from 'vitest';
import { CardTimer, type TimerContext } from '../../src/benchmark/cardTimer';

const EXT = { TIME_ELAPSED_EXT: 1, GPU_DISJOINT_EXT: 2 };

interface Query {
  ms: number;
  ready: boolean;
}

/** A graphics card on which every stretch between two queries takes what `cost` says next. */
function card(costs: number[]) {
  const made: Query[] = [];
  const state = { disjoint: false, active: null as Query | null, deleted: 0 };
  const gl = {
    QUERY_RESULT: 10,
    QUERY_RESULT_AVAILABLE: 11,
    createQuery: () => {
      const query = { ms: 0, ready: false };
      made.push(query);
      return query;
    },
    beginQuery: (_: number, query: Query) => {
      expect(state.active, 'only one query can run').toBeNull();
      state.active = query;
      query.ready = false;
    },
    endQuery: () => {
      state.active!.ms = costs.shift() ?? 1;
      state.active!.ready = true;
      state.active = null;
    },
    deleteQuery: () => state.deleted++,
    getQueryParameter: (query: Query, what: number) => (what === 11 ? query.ready : query.ms * 1e6),
    getParameter: () => {
      const was = state.disjoint;
      state.disjoint = false;
      return was;
    },
  };
  return { gl: gl as unknown as TimerContext, made, state };
}

describe('the times of the graphics card', () => {
  it('adds up what belongs to a pass, without what runs inside it', () => {
    // other, mirror, haze in the mirror, mirror again, other, scene, other
    const { gl } = card([1, 2, 3, 4, 5, 6, 7]);
    const timer = new CardTimer(gl, EXT);
    timer.begin();
    timer.push('mirror');
    timer.push('haze in the mirror');
    timer.pop();
    timer.pop();
    timer.push('scene');
    timer.pop();
    timer.end();
    timer.collect();
    expect(timer.waiting).toBe(0);
    expect(timer.result()).toEqual({ frames: 1, median: 28, p95: 28, passes: { other: 13, mirror: 6, 'haze in the mirror': 3, scene: 6 } });
  });

  it('averages the passes over the frames, and uses its queries again', () => {
    const { gl, made, state } = card([1, 4, 1, 1, 2, 1]);
    const timer = new CardTimer(gl, EXT);
    for (let i = 0; i < 2; i++) {
      timer.begin();
      timer.push('scene');
      timer.pop();
      timer.end();
      timer.collect();
    }
    expect(made).toHaveLength(1 + 1 + 1);
    expect(timer.result().passes).toEqual({ other: 2, scene: 3 });
    expect(timer.result().median).toBe(5);
    timer.dispose();
    expect(state.deleted).toBe(made.length);
  });

  it('leaves out frames whose times the card says are worthless', () => {
    const { gl, state } = card([2, 3]);
    const timer = new CardTimer(gl, EXT);
    timer.begin();
    timer.end();
    state.disjoint = true;
    timer.collect();
    timer.begin();
    timer.end();
    timer.collect();
    expect(timer.result()).toMatchObject({ frames: 1, median: 3 });
  });

  it('times nothing between the frames', () => {
    const { gl, made } = card([]);
    const timer = new CardTimer(gl, EXT);
    timer.push('scene');
    timer.pop();
    expect(made).toHaveLength(0);
    expect(timer.result()).toMatchObject({ frames: 0 });
  });
});
