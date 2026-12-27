/** Whether a page of this origin may open a room. `allowed` is a comma-separated list; `:*` stands for any port. */
export function originAllowed(origin: string | null, allowed: string): boolean {
  if (!origin) return false;
  return allowed.split(',').some((entry) => {
    const rule = entry.trim();
    if (!rule.endsWith(':*')) return origin === rule;
    const base = rule.slice(0, -2);
    return origin === base || (origin.startsWith(`${base}:`) && /^\d{1,5}$/.test(origin.slice(base.length + 1)));
  });
}
