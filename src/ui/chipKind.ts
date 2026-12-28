/** What kind of graphics chip the browser says it draws with, going by the renderer name of WebGL. */

export type ChipKind = 'software' | 'built-in' | 'separate' | 'apple' | 'unknown';

/** Names that browsers give out instead of the real one. */
const MASKED = /^(webkit webgl|mozilla|generic renderer|webgl)?$/i;

/** Splits at the commas that are not inside brackets. */
function fields(text: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let from = 0;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '(') depth++;
    else if (text[i] === ')') depth--;
    else if (text[i] === ',' && depth === 0) {
      out.push(text.slice(from, i));
      from = i + 1;
    }
  }
  out.push(text.slice(from));
  return out.map((field) => field.trim());
}

/** The name of the chip without what the browser wraps around it, or '' when it is not told. */
export function chipName(renderer: string): string {
  const similar = renderer.endsWith(', or similar') ? ', or similar' : '';
  let name = renderer.slice(0, renderer.length - similar.length).trim();
  const wrapped = /^ANGLE \((.*)\)$/.exec(name);
  // Vendor, chip and programming interface.
  if (wrapped) name = fields(wrapped[1]!)[1] ?? wrapped[1]!;
  name = name
    .replace(/^Vulkan [\d.]+ \((.*)\)$/, '$1')
    .replace(/^ANGLE Metal Renderer: /, '')
    .replace(/\s*\(0x[0-9a-f]+\)/gi, '')
    .replace(/(\s+(Direct3D|OpenGL|vs_\d)|\/PCIe).*$/, '')
    .trim();
  return MASKED.test(name) ? '' : name + similar;
}

export function chipKind(renderer: string): ChipKind {
  if (/swiftshader|llvmpipe|softpipe|swrast|basic render|software (adapter|rasterizer|renderer)/i.test(renderer)) return 'software';
  const name = chipName(renderer);
  if (/nvidia|geforce|quadro/i.test(name)) return 'separate';
  if (/intel/i.test(name)) {
    // Cards are A310 to A770 and B50 to B580. The built-in "Arc" has no such number, or one such as B390.
    if (/arc(\(tm\))? (pro )?(a\d{2}|b[5-9]\d)|xe max/i.test(name)) return 'separate';
    return /\bu?hd\b|\biris\b|\barc\b|\bxe graphics\b|intel(\(r\))? graphics/i.test(name) ? 'built-in' : 'unknown';
  }
  if (/\bamd\b|\bati\b|radeon/i.test(name)) {
    // The small Vega numbers are in processors; 56 and 64 are cards.
    if (/vega(\(tm\))? ?(3|6|7|8|9|10|11)\b/i.test(name)) return 'built-in';
    if (/\brx ?(vega|\d{3,4})|radeon (pro|vii)\b/i.test(name)) return 'separate';
    return /radeon(\(tm\))?( r\d)? graphics|radeon(\(tm\))? ([6-9]\d0m|80\d0s)\b/i.test(name) ? 'built-in' : 'unknown';
  }
  return /\bapple (m\d|a\d|gpu)/i.test(name) ? 'apple' : 'unknown';
}
