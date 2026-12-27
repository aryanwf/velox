import type { PassTimer } from '../core/types';

/**
 * Puts `timer` about every later call of `target[method]`. A function may name the pass call by call, or leave the call
 * alone with null. The method is only replaced here, so a run that nobody times is the same as ever.
 */
export function timed(target: object, method: string, timer: PassTimer, name: string | (() => string | null)): void {
  const methods = target as Record<string, (...args: unknown[]) => unknown>;
  const original = methods[method]!;
  methods[method] = function (this: unknown, ...args: unknown[]) {
    const pass = typeof name === 'string' ? name : name();
    if (pass === null) return original.apply(this, args);
    timer.push(pass);
    try {
      return original.apply(this, args);
    } finally {
      timer.pop();
    }
  };
}
