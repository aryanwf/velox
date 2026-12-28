/**
 * Eight kinds of shop, each a small scene in GLSL: what hangs on its walls and what stands near the window.
 * All sizes are metres. A shop fills two window bays, so its kind comes from the pair of cells.
 */
export const SHOP_KINDS = ['grocery', 'noodles', 'repair', 'pharmacy', 'arcade', 'clothes', 'laundry', 'cafe'] as const;

/** The colour of the light of each kind of shop. */
export const SHOP_LIGHT = /* glsl */ `const vec3 SHOP_LIGHT[8] = vec3[](
  vec3(1.0, 0.78, 0.46), vec3(1.0, 0.42, 0.14), vec3(1.0, 0.86, 0.62), vec3(0.9, 0.98, 0.9),
  vec3(0.22, 0.34, 0.62), vec3(1.0, 0.82, 0.62), vec3(0.8, 0.9, 1.0), vec3(1.0, 0.62, 0.28));
`;

export const SHOPS = /* glsl */ `
/** Rows of goods on a unit against a wall; q is metres along it and up. */
vec3 shelves(vec3 c, vec2 q, float seed) {
  if (q.y < 0.0 || q.y > 2.5) return c;
  float pitch = 0.4;
  float shelf = floor(q.y / pitch);
  float up = fract(q.y / pitch) * pitch;
  float cell = q.x * (4.0 + 3.0 * fract(seed)) + shelf * 0.37;
  vec4 item = cityHash4(vec2(floor(cell), shelf + seed * 91.0));
  float goods = step(up, 0.1 + 0.24 * item.x) * step(abs(fract(cell) - 0.5), 0.3 + 0.17 * item.y) * step(0.14, item.z);
  vec3 good = mix(vec3(0.75, 0.62, 0.42), mix(vec3(0.6, 0.16, 0.08), vec3(0.16, 0.3, 0.3), item.w), step(0.62, item.y));
  c = mix(c * 0.55, good * (0.35 + item.w * 0.9), goods);
  c = mix(c, vec3(0.07, 0.045, 0.03), step(pitch - 0.045, up));
  return mix(c, vec3(0.05, 0.035, 0.025), step(abs(mod(q.x, 1.15) - 0.575), 0.022));
}

${SHOP_LIGHT}
float shopBox(vec2 p, vec2 centre, vec2 half_) {
  vec2 d = step(abs(p - centre), half_);
  return d.x * d.y;
}

/** The back and side walls. */
vec3 shopWall(int kind, vec2 q, float seed) {
  float s = seed * 37.0;
  if (kind == 0) return shelves(vec3(0.6, 0.54, 0.44), q, seed);
  if (kind == 1) {
    // Dark boards with a row of lit menu cards.
    vec3 c = vec3(0.2, 0.075, 0.04) * (0.75 + 0.35 * step(0.06, fract(q.x * 2.2)));
    vec2 card = vec2(fract(q.x / 0.52) - 0.5, (q.y - 2.05) / 0.62);
    float on = step(abs(card.x), 0.4) * step(abs(card.y), 0.5);
    float ink = step(0.45, cityHash(vec2(floor(q.x * 11.0), floor(q.y * 13.0) + s))) * step(abs(card.x), 0.26);
    c = mix(c, mix(vec3(1.5, 1.15, 0.7), vec3(0.3, 0.08, 0.03), ink), on);
    return mix(c, vec3(0.5, 0.42, 0.3) * (0.4 + cityHash(vec2(floor(q.x * 9.0), s))), step(q.y, 1.5) * step(1.15, q.y));
  }
  if (kind == 2) {
    // Pegboard with tools over a row of drawers.
    vec3 c = vec3(0.1, 0.095, 0.075) * (0.8 + 0.4 * cityNoise(q * 3.0 + s));
    vec2 cell = vec2(q.x / 0.15, (q.y - 1.25) / 0.34);
    vec4 tool = cityHash4(floor(cell) + s);
    vec2 f = fract(cell) - 0.5;
    float shaft = step(abs(f.x), 0.05 + 0.08 * tool.x) * step(abs(f.y), 0.25 + 0.18 * tool.y);
    float head = step(length((f - vec2(0.0, 0.25)) * vec2(1.0, 1.9)), 0.12 + 0.22 * tool.z);
    if (q.y > 1.25 && q.y < 2.6) c = mix(c, mix(vec3(0.035), tool.x < 0.5 ? vec3(0.42, 0.43, 0.42) : vec3(0.4, 0.12, 0.04), step(0.55, tool.w)), max(shaft, head) * step(0.2, tool.w));
    if (q.y < 1.0) c = mix(vec3(0.42, 0.07, 0.04), vec3(0.03), step(0.86, max(fract(q.y / 0.25), fract(q.x / 0.7))));
    return c;
  }
  if (kind == 3) {
    // White shelves with small bright boxes, and a green cross.
    vec3 c = vec3(0.6);
    vec2 cell = vec2(q.x / 0.13, q.y / 0.3);
    vec4 box = cityHash4(floor(cell) + s);
    vec2 f = fract(cell);
    vec3 pack = mix(vec3(0.9), mix(vec3(0.15, 0.55, 0.5), vec3(0.85, 0.3, 0.2), step(0.75, box.y)), step(0.45, box.x));
    c = mix(c * 0.6, pack, step(f.y, 0.35 + 0.4 * box.z) * step(0.1, f.x));
    if (q.y > 2.05) {
      vec2 at = vec2(mod(q.x, 2.4) - 1.2, q.y - 2.5);
      float cross_ = max(shopBox(at, vec2(0.0), vec2(0.27, 0.09)), shopBox(at, vec2(0.0), vec2(0.09, 0.27)));
      c = mix(vec3(0.8), vec3(0.15, 3.2, 1.3), cross_);
    }
    return c;
  }
  if (kind == 4) {
    // A dark hall with light tubes.
    vec3 c = vec3(0.05, 0.06, 0.07);
    c += vec3(0.2, 2.6, 3.4) * smoothstep(0.05, 0.01, abs(q.y - 2.35));
    c += vec3(3.4, 0.5, 0.2) * smoothstep(0.05, 0.01, abs(q.y - 2.55 - 0.12 * step(0.5, fract(q.x * 0.6))));
    return c;
  }
  if (kind == 5) {
    // Two rails of clothes on a pale wall.
    vec3 c = vec3(0.46, 0.42, 0.37);
    float row = step(1.5, q.y);
    float up = q.y - (row > 0.5 ? 1.6 : 0.25);
    vec4 cloth = cityHash4(vec2(floor(q.x / 0.065), row * 7.0 + s));
    vec3 dye = mix(mix(vec3(0.08, 0.09, 0.12), vec3(0.5, 0.45, 0.38), step(0.5, cloth.x)), mix(vec3(0.3, 0.05, 0.04), vec3(0.06, 0.16, 0.2), step(0.5, cloth.z)), step(0.68, cloth.y));
    float hangs = step(up, 0.98) * step(0.98 - 0.45 - 0.45 * cloth.w, up) * step(0.18, fract(q.x / 2.6));
    c = mix(c, dye * (0.7 + 0.5 * fract(q.x / 0.065)), hangs);
    return mix(c, vec3(0.03), step(abs(up - 1.0), 0.015));
  }
  if (kind == 6) return vec3(0.7, 0.76, 0.78) * (0.85 + 0.15 * step(0.04, min(fract(q.x / 0.3), fract(q.y / 0.3))));
  // Café: brick-coloured wall, pictures and a shelf of bottles.
  vec3 c = vec3(0.36, 0.2, 0.13);
  vec2 frame = vec2(fract(q.x / 1.1 + seed) - 0.5, (q.y - 2.0) / 0.7);
  c = mix(c, mix(vec3(0.7, 0.6, 0.42), vec3(0.12, 0.2, 0.2), step(0.5, cityNoise(q * 5.0 + s))), step(abs(frame.x), 0.28) * step(abs(frame.y), 0.42));
  float bottle = step(abs(fract(q.x * 8.0) - 0.5), 0.26) * step(1.15, q.y) * step(q.y, 1.3 + 0.18 * cityHash(vec2(floor(q.x * 8.0), s)));
  return mix(c, mix(vec3(0.1, 0.3, 0.12), vec3(0.7, 0.3, 0.06), cityHash(vec2(floor(q.x * 8.0), s + 3.0))), bottle);
}

/** What stands between the window and the walls. rgb, and a: how much of the view it covers. */
vec4 shopFront(int kind, vec2 q, float seed) {
  float s = seed * 53.0;
  if (kind == 1) {
    // Paper lanterns, guests on stools, and a counter with a light under its edge.
    vec2 lantern = vec2((fract(q.x / 0.78) - 0.5) * 0.78, q.y - 2.62);
    float body = smoothstep(1.0, 0.85, length(lantern / vec2(0.19, 0.24)));
    if (body > 0.0) return vec4(mix(vec3(2.6, 0.55, 0.12), vec3(3.4, 1.7, 0.6), smoothstep(0.2, 0.0, abs(lantern.x))) * (0.75 + 0.25 * step(0.25, fract(lantern.y * 16.0))), body);
    vec4 guest = cityHash4(vec2(floor(q.x / 0.7), s));
    vec2 at = vec2((fract(q.x / 0.7) - 0.35 - 0.3 * guest.x) * 0.7, q.y);
    float person = max(step(length((at - vec2(0.0, 1.62)) / vec2(0.1, 0.13)), 1.0), step(abs(at.x), 0.2 - 0.1 * smoothstep(1.25, 1.5, q.y)) * step(q.y, 1.5));
    if (person * step(0.35, guest.y) > 0.0) return vec4(mix(vec3(0.03), vec3(0.12, 0.05, 0.03), guest.z), 1.0);
    if (q.y < 1.06) return vec4(q.y > 0.98 ? vec3(0.55, 0.3, 0.12) : vec3(0.14, 0.05, 0.025) + vec3(0.8, 0.28, 0.06) * smoothstep(0.7, 0.97, q.y), 1.0);
  } else if (kind == 2) {
    // A wheel on the balancer, and tyres stacked at the side.
    vec2 wheel = q - vec2(1.5, 1.32);
    float r = length(wheel);
    if (r < 0.42) return vec4(r < 0.12 ? vec3(0.3) : mix(vec3(0.04), vec3(0.18), step(0.5, fract(atan(wheel.y, wheel.x) * 0.8))) + vec3(0.35) * smoothstep(0.03, 0.0, abs(r - 0.3)), 1.0);
    if (q.y < 0.9) return vec4(q.y > 0.82 ? vec3(0.3, 0.22, 0.13) : q.x > 2.6 ? vec3(0.03) + 0.06 * step(0.75, fract(q.y / 0.22)) : vec3(0.05), q.y > 0.82 || q.x > 2.6 ? 1.0 : step(abs(fract(q.x) - 0.5), 0.05));
    if (q.x > 2.7 && q.x < 3.5 && q.y < 1.55) return vec4(vec3(0.03) + 0.07 * step(0.75, fract(q.y / 0.22)), 1.0);
  } else if (kind == 3) {
    if (q.y < 1.0) return vec4(q.y > 0.9 ? vec3(0.9, 1.6, 1.3) : vec3(0.62, 0.68, 0.66), 1.0);
  } else if (kind == 4) {
    // Cabinets with flickering screens.
    vec2 cell = vec2(q.x / 0.82, q.y);
    vec4 game = cityHash4(vec2(floor(cell.x), s));
    float x = (fract(cell.x) - 0.5) * 0.82;
    if (abs(x) < 0.34 && q.y < 1.85) {
      vec3 hue = game.x < 0.35 ? vec3(0.2, 1.5, 2.2) : game.x < 0.65 ? vec3(2.3, 1.2, 0.25) : game.x < 0.85 ? vec3(2.4, 0.35, 0.2) : vec3(1.7, 1.8, 1.7);
      if (q.y > 1.62) return vec4(hue * 1.5, 1.0);
      if (abs(q.y - 1.28) < 0.2 && abs(x) < 0.27) {
        float beat = cityHash(vec2(floor(uTime * (3.0 + 5.0 * game.y)), game.z * 60.0));
        float image = cityNoise(vec2(x * 16.0, q.y * 14.0) + floor(uTime * 4.0) * 3.7 + game.w * 30.0);
        return vec4(hue.brg * 0.25 + hue * (0.3 + 1.3 * image) * (0.7 + 0.5 * beat), 1.0);
      }
      return vec4(hue * 0.05 + vec3(0.012), 1.0);
    }
  } else if (kind == 5) {
    // Mannequins.
    vec4 who = cityHash4(vec2(floor(q.x / 1.05), s));
    vec2 at = vec2((fract(q.x / 1.05) - 0.5) * 1.05, q.y - 0.18);
    float head = step(length((at - vec2(0.0, 1.62)) / vec2(0.09, 0.12)), 1.0);
    float torso = step(abs(at.x), mix(0.16, 0.23, smoothstep(0.95, 1.4, at.y))) * step(0.85, at.y) * step(at.y, 1.46);
    float skirt = step(abs(at.x), 0.17 + 0.16 * who.x * (0.9 - at.y)) * step(0.45, at.y) * step(at.y, 0.86);
    float legs = step(abs(abs(at.x) - 0.08), 0.045) * step(0.0, at.y) * step(at.y, 0.5);
    vec3 dye = who.y < 0.4 ? vec3(0.55, 0.08, 0.05) : who.y < 0.7 ? vec3(0.06, 0.07, 0.1) : vec3(0.75, 0.55, 0.2);
    if (max(torso, skirt) > 0.0) return vec4(dye * (0.8 + 0.3 * cityNoise(at * 14.0)), 1.0);
    if (max(head, legs) > 0.0) return vec4(vec3(0.8, 0.74, 0.66), 1.0);
    if (q.y < 0.18) return vec4(vec3(0.5, 0.46, 0.4), 1.0);
  } else if (kind == 6) {
    // Two rows of washing machines.
    if (q.y < 2.0) {
      vec2 id = floor(vec2(q.x / 0.72, q.y));
      vec2 at = vec2((fract(q.x / 0.72) - 0.5) * 0.72, fract(q.y) - 0.45);
      vec4 m = cityHash4(id + s);
      float r = length(at);
      vec3 c = vec3(0.75, 0.78, 0.78) * (abs(at.x) > 0.345 || at.y > 0.53 ? 0.25 : 1.0);
      if (r < 0.27) c = vec3(0.35);
      if (r < 0.225) {
        float turn = atan(at.y, at.x) + uTime * 5.0 * step(0.4, m.x);
        c = mix(vec3(0.03, 0.05, 0.06), mix(vec3(0.25, 0.5, 0.65), vec3(0.6, 0.2, 0.12), step(0.6, m.y)), step(0.4, m.x) * step(0.1, sin(turn * 2.0 + r * 18.0)));
      }
      if (at.y > 0.36 && at.y < 0.46 && at.x > 0.1) c = m.x > 0.4 ? vec3(0.2, 2.2, 1.0) : vec3(0.1);
      return vec4(c, 1.0);
    }
  } else if (kind == 7) {
    // Tables, guests and pendant lamps.
    vec4 seat = cityHash4(vec2(floor(q.x / 1.3), s));
    vec2 at = vec2((fract(q.x / 1.3) - 0.5) * 1.3, q.y);
    if (length((at - vec2(0.0, 2.25)) / vec2(0.2, 0.13)) < 1.0) return vec4(at.y < 2.2 ? vec3(4.2, 2.6, 1.1) : vec3(0.05), 1.0);
    if (abs(at.x) < 0.008 && q.y > 2.3) return vec4(vec3(0.02), 1.0);
    for (int i = 0; i < 2; i++) {
      float side = i == 0 ? -0.4 : 0.4;
      if ((i == 0 ? seat.x : seat.y) < 0.35) continue;
      float person = max(step(length((at - vec2(side, 1.3)) / vec2(0.095, 0.125)), 1.0), step(abs(at.x - side), 0.19 - 0.08 * smoothstep(0.95, 1.18, q.y)) * step(q.y, 1.18));
      if (person > 0.0) return vec4(mix(vec3(0.035, 0.03, 0.03), vec3(0.16, 0.06, 0.04), seat.z), 1.0);
    }
    if (abs(at.x) < 0.3 && abs(q.y - 0.76) < 0.025) return vec4(vec3(0.3, 0.17, 0.08), 1.0);
    if (abs(at.x) < 0.03 && q.y < 0.76) return vec4(vec3(0.03), 1.0);
  }
  return vec4(0.0);
}

/** Light arriving from a shop. g: point on the glass from the lower left corner. d: ray, z into the room. */
vec3 shopRoom(int kind, vec2 g, vec3 d, vec2 size, float seed) {
  float depth = kind == 5 ? 2.6 : 3.4;
  vec2 wall = (mix(vec2(0.0), size, step(0.0, d.xy)) - g) / (abs(d.xy) + 1e-4) * sign(d.xy + 1e-6);
  float tBack = depth / d.z;
  float t = min(tBack, min(wall.x, wall.y));
  vec3 p = vec3(g, 0.0) + d * t;
  vec3 c;
  if (t == tBack) c = shopWall(kind, p.xy, seed);
  else if (wall.y < wall.x) {
    c = d.y > 0.0 ? vec3(0.55) : vec3(0.2, 0.16, 0.12);
    bool tubes = kind == 0 || kind == 2 || kind == 3 || kind == 6;
    if (kind == 4 || kind == 1 || kind == 7) c *= 0.3;
    if (d.y > 0.0 && tubes) c += 4.0 * step(abs(fract(p.x * 0.7) - 0.5), 0.07) * step(abs(fract(p.z * 0.6) - 0.5), 0.4);
    if (d.y < 0.0 && kind == 6) c = mix(vec3(0.5), vec3(0.12), mod(floor(p.x * 3.0) + floor(p.z * 3.0), 2.0));
  } else c = shopWall(kind, p.zy, seed + 0.3) * 0.8;
  // Corners and the lower part of a room are always darker.
  c *= 0.55 + 0.45 * smoothstep(0.0, 0.6, min(min(p.x, size.x - p.x) + step(t, wall.x) * step(wall.x, t), depth - p.z + step(tBack, t))) * smoothstep(-0.8, 1.6, p.y);
  c *= (1.0 - 0.6 * smoothstep(2.3, 3.6, p.y) * (1.0 - step(tBack, t) * float(kind == 4))) * (0.72 + 0.5 * cityNoise(p.xy * 1.3 + p.z + seed * 20.0));
  vec3 lamp = vec3(size.x * 0.5, size.y - 0.4, depth * 0.45) - p;
  c *= 0.3 + 2.1 / (1.0 + dot(lamp, lamp));
  float z = kind == 5 ? 0.45 : kind == 7 ? 1.0 : 1.25;
  if (z < t * d.z) {
    vec4 front = shopFront(kind, g + d.xy / d.z * z, seed);
    c = mix(c, front.rgb, front.a);
  }
  return c * mix(SHOP_LIGHT[kind], vec3(1.0), kind == 4 ? 0.75 : 0.12);
}

/** Sprayed letters on a closed shutter: fat outlined shapes over an older, faded layer. */
vec3 graffiti(vec3 base, vec2 q, float seed) {
  vec3 c = mix(base, mix(vec3(0.05, 0.16, 0.2), vec3(0.26, 0.1, 0.04), step(0.5, fract(seed * 7.1))), 0.6 * smoothstep(0.5, 0.62, cityNoise(q * vec2(1.6, 2.4) + seed * 40.0)));
  vec3 fill = fract(seed * 3.7) < 0.3 ? vec3(0.05, 0.42, 0.5) : fract(seed * 3.7) < 0.6 ? vec3(0.6, 0.24, 0.03) : fract(seed * 3.7) < 0.8 ? vec3(0.5, 0.05, 0.03) : vec3(0.55, 0.55, 0.5);
  q.x += 0.16 * (q.y - 1.3);
  float at = q.x / 0.68;
  vec4 k = cityHash4(vec2(floor(at), seed * 83.0));
  vec2 f = vec2((fract(at) - 0.5) * 0.68, q.y - 1.35 - 0.16 * (k.w - 0.5));
  f += 0.045 * vec2(sin(f.y * 9.0 + k.x * 6.0), sin(f.x * 11.0 + k.y * 6.0));
  float ring = abs(length(f * vec2(1.25, 0.85)) - 0.27);
  float bar = max(abs(f.x + (k.y - 0.5) * 0.3), abs(f.y) - 0.42);
  float arm = max(abs(f.y - (k.z - 0.5) * 0.6), abs(f.x) - 0.27);
  float d = (k.x < 0.45 ? min(ring, k.y < 0.5 ? bar : arm) : min(bar, min(arm, max(abs(f.y + 0.36), abs(f.x) - 0.25)))) - 0.085;
  c = mix(c, vec3(0.5, 0.5, 0.47), smoothstep(0.075, 0.06, d));
  c = mix(c, vec3(0.012), smoothstep(0.05, 0.035, d));
  c = mix(c, fill * (0.6 + 0.9 * smoothstep(-0.4, 0.4, f.y)), smoothstep(0.012, 0.0, d));
  return c;
}
`;
