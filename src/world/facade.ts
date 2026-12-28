import type { SurfaceExtension } from '../core/types';
import { around, bindZones, bindMaterialLayers, CITY_HASH, CITY_NOISE, LAMP_LIGHT, MATERIAL_LAYERS } from './glsl';
import { WALL_METALNESS, type SurfaceTextures } from './surfaceTextures';
import { SIGN_COLORS } from './layout';
import { SHOP_LIGHT, SHOPS } from './shops';

/** Which look of the same facade: coloured blocks, untextured, or final. */
export type FacadeLook = 'flat' | 'clay' | 'pbr';

export const FACADE_ATTRIBUTES = ['aGrid', 'aLook', 'aSkin', 'aGlow', 'aWall'] as const;

const VERTEX = /* glsl */ `
attribute vec4 aGrid;
attribute vec4 aLook;
attribute vec4 aSkin;
attribute vec4 aGlow;
attribute vec4 aWall;
varying vec3 vBox;
flat varying vec3 vBoxSize;
flat varying vec3 vBoxNormal;
flat varying vec4 vGrid;
flat varying vec4 vLook;
flat varying vec4 vSkin;
flat varying vec4 vGlow;
flat varying vec2 vWall;
flat varying vec4 vHouse;
`;

const VERTEX_MAIN = /* glsl */ `
vBoxSize = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
vBox = vec3(position.x, position.y + 0.5, position.z) * vBoxSize;
vBoxNormal = normal;
vGrid = aGrid;
vLook = aLook;
vSkin = aSkin;
vGlow = aGlow;
vWall = aWall.xy;
// Rolls that hold for a whole front, made here once instead of for every pixel.
float houseSide = aLook.x + normal.x * 3.0 + normal.z * 7.0;
vHouse = vec4(cityHash(vec2(aLook.x, 71.0)), cityHash(vec2(aLook.x, 83.0)), cityHash(vec2(houseSide, 31.0)), cityHash(vec2(houseSide, 47.0)));
`;

const PALETTE = `const vec3 SIGN_COLORS[${SIGN_COLORS.length}] = vec3[](${SIGN_COLORS.map((c) => `vec3(${c.map((n) => n.toFixed(3)).join(',')})`).join(',')});`;

/**
 * The layout of one front, shared with its stand-in for the reflections: which cell of the wall a point is in, its
 * opening, and whether there is light behind it.
 */
const FRONT = /* glsl */ `  vec3 T = vec3(n.z, 0.0, -n.x);
  float width = abs(n.x) > 0.5 ? vBoxSize.z : vBoxSize.x;
  vec2 p = vec2(dot(vBox, T) + width * 0.5, vBox.y);
  if (abs(n.x) > 0.5) {
    // Metres along the wall as it is drawn: longer than laid out on the outside of a bend. See wall.ts.
    float laid = vBox.z;
    float drawn = vWall.x * (laid + width * 0.5) + 0.5 * vWall.y * (laid * laid - width * width * 0.25);
    width *= vWall.x;
    p.x = T.z > 0.0 ? drawn : width - drawn;
  }
  vec2 fw = fwidth(p);
  vec3 ray = -toEye;
  vec3 rd = vec3(dot(ray, T), ray.y, max(-dot(ray, n), 0.02));
  float sideSeed = seed + n.x * 3.0 + n.z * 7.0;
  float distant = smoothstep(0.12, 0.45, max(fw.x, fw.y));

  // Industrial buildings have loading doors where others have shops.
  bool works = vLook.z >= 2.0;
  float litShare = works ? vLook.z - 2.0 : vLook.z;

  // Which cell: a shop bay on the ground floor, a window bay above.
  bool isGround = p.y < groundH;
  vec2 cellSize;
  vec2 cell;
  vec2 halfSize;
  vec2 centre;
  float recess;
  bool shop = false;
  bool opening;
  float shutter = 0.0;
  vec4 h;
  if (isGround) {
    float count = max(1.0, floor(width / 4.0 + 0.5));
    cellSize = vec2(width / count, groundH);
    cell = vec2(floor(p.x / cellSize.x), 0.0);
    h = cityHash4(vec2(cell.x + 5.0, sideSeed));
    halfSize = vec2(cellSize.x * 0.5 - 0.35 - 0.5 * h.y * h.y, 1.38);
    centre = vec2((cell.x + 0.5) * cellSize.x, 1.95);
    recess = 0.35;
    shop = !works && h.x < 0.68;
    shutter = !shop && h.x < (works ? 0.6 : 0.84) ? 1.0 : 0.0;
    opening = shop || shutter > 0.5;
    if (h.x > 0.92) { opening = true; halfSize = vec2(0.6, 1.15); centre.y = 1.3; shutter = 2.0; }
  } else {
    float count = max(1.0, floor(width / vGrid.x + 0.5));
    cellSize = vec2(width / count, vGrid.y);
    float floors = floor((H - groundH - 0.8) / vGrid.y + 0.01);
    cell = floor((p - vec2(0.0, groundH)) / cellSize);
    h = cityHash4(vec2(cell.x + cell.y * 37.0, sideSeed));
    halfSize = cellSize * vGrid.zw * 0.5;
    centre = (cell + vec2(0.5, 0.54)) * cellSize + vec2(0.0, groundH);
    recess = kind == 2.0 ? 0.55 : kind == 4.0 ? 0.14 : 0.27;
    opening = cell.y < floors && h.w < presence;
  }
  vec2 q = p - centre;
  float cover = opening ? rectCover(q, halfSize, fw) : 0.0;
  // Arched shop windows in half of the houses, and arched windows in half of those of brick and plaster.
  float vaulted = vHouse.x;
  float arch = isGround ? (shop && vaulted < 0.5 ? 0.75 : 0.0) : (kind == 0.0 && vaulted > 0.35 && vaulted < 0.85 ? halfSize.x * 0.6 : 0.0);
  if (arch > 0.0) {
    float bow = q.x / halfSize.x;
    cover *= edge(halfSize.y - arch * bow * bow - q.y, fw.y + 2.0 * arch * abs(bow) / halfSize.x * fw.x);
  }

  // One shop fills two bays. Its neighbour is never of the same kind.
  float shopPair = floor(cell.x * 0.5);
  int shopKind = int(mod(floor(vHouse.z * 8.0) + shopPair * (1.0 + 2.0 * floor(vHouse.w * 3.0)), 8.0));
  float shopSeed = cityHash(vec2(shopPair + 3.0, sideSeed));

  // Lit windows come in clumps: neighbouring rooms, sometimes a whole floor.
  float group = floor((cell.x + cell.y * 1.7) / 3.0);
  vec4 g4 = cityHash4(vec2(group + 11.0, cell.y + sideSeed));
  bool wholeFloor = cityHash(vec2(cell.y + 3.0, sideSeed)) < litShare * 0.3;
  bool lit = shop ? h.z < 0.86 : wholeFloor || (g4.x < litShare * 1.15 ? h.z < 0.75 : h.z < litShare * 0.22);
`;

/**
 * A whole facade on a plain box. Window openings are recessed by tracing the view ray to the glass,
 * and lit rooms by tracing it on into a box behind the glass, so both show parallax at driving speed.
 */
const FRAGMENT = /* glsl */ `
uniform float uNight;
varying vec3 vBox;
flat varying vec3 vBoxSize;
flat varying vec3 vBoxNormal;
flat varying vec4 vGrid;
flat varying vec4 vLook;
flat varying vec4 vSkin;
flat varying vec4 vGlow;
flat varying vec2 vWall;
flat varying vec4 vHouse;
${PALETTE}
const vec3 TOY[4] = vec3[](vec3(0.49, 0.2, 0.045), vec3(0.29, 0.082, 0.055), vec3(0.023, 0.133, 0.162), vec3(0.077, 0.1, 0.283));

vec3 facAlbedo;
vec3 facNormal;
vec3 facEmissive;
float facRough;
float facMetal;

float edge(float d, float w) { return clamp(d / max(w, 1e-4) + 0.5, 0.0, 1.0); }
float rectCover(vec2 q, vec2 h, vec2 w) { return edge(h.x - abs(q.x), w.x) * edge(h.y - abs(q.y), w.y); }

${SHOPS}
/** Light arriving from a room. g: point on the glass, from the room's lower left corner. d: ray, z into the room. */
vec3 room(vec2 g, vec3 d, vec2 size, float depth, vec4 h) {
  vec3 warm = h.x < 0.66 ? vec3(1.0, 0.61, 0.25) : h.x < 0.93 ? vec3(1.0, 0.8, 0.52) : vec3(0.62, 0.8, 1.0);
  vec2 wall = (mix(vec2(0.0), size, step(0.0, d.xy)) - g) / (abs(d.xy) + 1e-4) * sign(d.xy + 1e-6);
  float tBack = depth / d.z;
  float t = min(tBack, min(wall.x, wall.y));
  vec3 p = vec3(g, 0.0) + d * t;
  vec3 paint = mix(vec3(0.62, 0.55, 0.44), vec3(0.4, 0.43, 0.42), h.y);
  vec3 c;
  if (t == tBack) {
    c = paint;
    vec2 q = p.xy / size;
    float picture = step(abs(q.x - 0.25 - 0.5 * h.z), 0.12) * step(abs(q.y - 0.55), 0.12);
    float door = step(abs(q.x - 0.8 * h.w), 0.13) * step(q.y, 0.72);
    c *= 1.0 - 0.65 * max(picture, door);
  } else if (wall.y < wall.x) {
    c = d.y > 0.0 ? vec3(0.8) : vec3(0.16, 0.11, 0.075);
    if (d.y > 0.0) c += 3.0 * step(abs(p.x - size.x * 0.5), 0.13) * step(abs(fract(p.z * 0.55) - 0.5), 0.36);
  } else {
    c = paint * 0.7;
  }
  vec3 lamp = vec3(size.x * 0.5, size.y - 0.3, depth * 0.5) - p;
  c *= 0.25 + 2.2 / (1.0 + dot(lamp, lamp));

  // Things standing in the room, as flat layers in front of the back wall.
  float z = 0.5 + h.w;
  vec2 q = g + d.xy / d.z * z;
  float x = (q.x / size.x - 0.2 - 0.5 * h.y) * 4.0;
  float shape = step(abs(x), 1.0) * step(q.y, 0.75 + 0.8 * cityHash(vec2(floor(x * 2.0), h.z * 57.0)));
  if (z < t * d.z) c = mix(c, vec3(0.045, 0.03, 0.02), shape);
  return c * warm;
}

void facade(vec3 toEye) {
  vec3 n = vBoxNormal;
  float H = vBoxSize.y;
  float seed = vLook.x;
  float kind = floor(vLook.y);
  float presence = fract(vLook.y) * 2.0;
  float groundH = vLook.w;
  vec3 skin = vSkin.rgb;
  facNormal = n;
  facEmissive = vec3(0.0);
  facRough = 0.88;
  facMetal = 0.0;
  #ifdef FACADE_FLAT
    skin = TOY[int(mod(seed, 4.0))];
  #elif defined(FACADE_CLAY)
    vec3 toy = TOY[int(mod(seed, 4.0))];
    skin = mix(toy, vec3(dot(toy, vec3(0.333))), 0.25) * 1.7 + 0.03;
  #endif
  facAlbedo = skin;
  if (abs(n.y) > 0.5) {
    facAlbedo = vec3(0.05);
    return;
  }

${FRONT}
  // ---- wall ----
  vec3 wallColor = skin;
  vec3 wallNormal = n;
  #ifndef FACADE_FLAT
    float grime = 1.0;
    #ifdef FACADE_PBR
      vec2 w = p + seed * 1.7;
      float streaks = cityNoise(vec2(w.x * 2.6, w.y * 0.09)) * 0.6 + cityNoise(vec2(w.x * 7.0, w.y * 0.23)) * 0.4;
      float blotch = cityNoise(w * 0.35);
      grime = mix(1.0, 0.45 + 0.9 * streaks, 0.6) * mix(0.75, 1.15, blotch);
      vec2 bump;
      vec4 wallTexture = cityWall(vSkin.a, p + floor(vec2(seed * 0.37, seed * 0.11)), bump);
      wallColor *= wallTexture.rgb;
      // Repaired and repainted areas, and long water stains, at sizes that do not match the texture.
      vec2 repair = vec2(floor(p.x / 3.7 + seed * 0.13), floor(p.y / 2.9 + seed * 0.29));
      wallColor *= mix(0.86, 1.14, cityHash(repair + sideSeed));
      float stain = smoothstep(0.62, 0.8, cityNoise(vec2(w.x * 0.8, w.y * 0.045 + 3.0)));
      wallColor *= 1.0 - 0.45 * stain * (0.6 + 0.4 * streaks);
      wallNormal = normalize(n + (T * bump.x + vec3(0.0, bump.y, 0.0)) * 1.2);
      // Dirt runs down from the sills.
      float under = opening && !isGround ? smoothstep(1.4, 0.0, -halfSize.y - q.y) * step(q.y, -halfSize.y) * edge(halfSize.x - abs(q.x), 0.2) : 0.0;
      grime *= 1.0 - 0.4 * under * cityNoise(vec2(w.x * 9.0, w.y * 0.4));
      facRough = wallTexture.a * mix(0.85, 1.05, blotch);
      facMetal = CITY_METAL[int(vSkin.a)];
    #endif
    float ao = mix(0.55, 1.0, smoothstep(0.0, 1.4, p.y)) * mix(0.55, 1.0, smoothstep(0.0, 0.9, abs(p.y - groundH + (isGround ? 0.0 : -0.1))));
    ao *= mix(0.6, 1.0, smoothstep(0.3, 1.8, H - p.y));
    wallColor *= grime * ao;
    // Joints between floors and panels.
    if (!isGround && kind != 0.0) {
      float joint = 1.0 - edge(abs(fract((p.y - groundH) / cellSize.y + 0.5) - 0.5) * cellSize.y - 0.02, fw.y * 1.5);
      wallColor *= 1.0 - 0.45 * joint * (1.0 - distant);
    }
  #endif
  #ifdef FACADE_PBR
    // Glazed tiles on the ground floor of every third house, with a band of another colour under the cornice.
    float glazed = vHouse.y;
    if (isGround && !works && glazed < 0.36 && abs(n.x) > 0.5) {
      vec2 tile = vec2(p.x + 0.15 * mod(floor(p.y / 0.15), 2.0), p.y) / vec2(0.3, 0.15);
      vec2 joint = (0.5 - abs(fract(tile) - 0.5)) * vec2(0.3, 0.15);
      float near = 1.0 - smoothstep(0.01, 0.05, max(fw.x, fw.y));
      vec3 glaze = glazed < 0.12 ? vec3(0.035, 0.125, 0.12) : glazed < 0.24 ? vec3(0.15, 0.035, 0.025) : vec3(0.03, 0.06, 0.17);
      vec3 band = glazed < 0.12 ? vec3(0.3, 0.27, 0.21) : glazed < 0.24 ? vec3(0.3, 0.27, 0.21) : vec3(0.3, 0.15, 0.02);
      glaze = mix(glaze, band, step(abs(p.y - groundH + 0.78), 0.075) + step(abs(p.y - 0.6), 0.075));
      glaze *= mix(1.0, (0.8 + 0.4 * cityHash(floor(tile) + sideSeed)) * mix(0.4, 1.0, smoothstep(0.003, 0.009, min(joint.x, joint.y))), near);
      wallColor = glaze * grime * ao;
      wallNormal = n;
      facRough = 0.28;
      facMetal = 0.0;
    }
    // Old posters on blank ground-floor walls.
    if (isGround && !opening && !works && h.y > 0.35) {
      vec2 sheet = vec2((p.x - cell.x * cellSize.x) / 0.82, (p.y - 0.9) / 1.15);
      vec2 id = floor(sheet);
      vec4 roll = cityHash4(id + vec2(cell.x * 5.0, sideSeed));
      vec2 uv = fract(sheet);
      if (id.y >= 0.0 && id.y < 2.0 && id.x >= 0.0 && roll.x < 0.75) {
        float torn = step(0.05 + 0.1 * cityNoise(sheet * 6.0), min(min(uv.x, 1.0 - uv.x), min(uv.y, 1.0 - uv.y) * 1.4));
        torn *= step(0.28, cityNoise(sheet * 2.3 + roll.y * 20.0));
        vec3 paper = mix(vec3(0.3, 0.27, 0.21), mix(vec3(0.32, 0.08, 0.04), vec3(0.05, 0.16, 0.19), step(0.5, roll.z)), step(0.55, roll.y));
        float print = step(0.5, cityNoise(floor(uv * vec2(5.0, 9.0)) + roll.zw * 50.0)) * step(0.35, uv.y);
        print = max(print, step(uv.y, 0.3) * step(0.4, fract(uv.y * 12.0)) * step(0.12, uv.y));
        paper = mix(paper, paper * 0.25, print * (1.0 - distant));
        wallColor = mix(wallColor, paper * (0.6 + 0.5 * streaks), torn);
      }
    }
  #endif
  facAlbedo = wallColor;
  facNormal = wallNormal;

  if (cover > 0.0) {
    vec3 col;
    vec3 emit = vec3(0.0);
    float rough = 0.12;
    vec3 nor = n;
    #ifdef FACADE_FLAT
      col = shop || h.z < 0.6 ? vec3(0.75, 0.4, 0.12) : skin * 0.45;
      rough = 0.9;
    #else
      // Down into the reveal.
      vec2 side = (halfSize * sign(rd.xy) - q) / (rd.xy + 1e-5 * sign(rd.xy) + 1e-7);
      float tGlass = recess / rd.z;
      float tSide = min(side.x, side.y);
      bool reveal = tSide < tGlass && distant < 1.0;
      vec2 at = q + rd.xy * min(tGlass, tSide);
      if (reveal) {
        nor = side.x < side.y ? -sign(rd.x) * T : vec3(0.0, -sign(rd.y), 0.0);
        col = wallColor * mix(1.0, 0.45, tSide * rd.z / recess);
        rough = 0.85;
      } else if (shutter > 0.5) {
        float ridge = shutter > 1.5 ? 0.5 : fract(at.y * 9.0);
        nor = normalize(n + vec3(0.0, (ridge - 0.5) * 1.1 * (1.0 - distant), 0.0));
        col = mix(vec3(0.07, 0.075, 0.075), vec3(0.12, 0.07, 0.04), h.y) * (shutter > 1.5 ? 0.6 : 1.0);
        #ifdef FACADE_PBR
          col *= 0.6 + 0.8 * cityNoise(vec2(at.x * 5.0 + seed, at.y * 0.8));
        #endif
        if (shutter < 1.5 && h.w > (works ? 0.55 : 0.25)) col = mix(col, graffiti(col, vec2(p.x, p.y), fract(h.w * 9.0 + shopSeed)), 1.0 - 0.6 * distant);
        rough = 0.55;
      } else {
        // Frame and glazing bars.
        vec2 panes = isGround ? vec2(3.0, 1.0) : kind == 4.0 ? vec2(2.0, 2.0) : kind == 3.0 ? vec2(3.0, 1.0) : kind == 2.0 ? vec2(3.0, 2.0) : vec2(2.0, 2.0 + step(0.5, fract(seed * 0.37)));
        vec2 paneSize = 2.0 * halfSize / panes;
        vec2 inPane = abs(fract((at + halfSize) / paneSize) - 0.5) * paneSize;
        vec2 bar = paneSize * 0.5 - inPane;
        float frame = 1.0 - edge(bar.x - 0.035, fw.x * 1.5) * edge(bar.y - 0.035, fw.y * 1.5);
        vec2 rim = halfSize - abs(at);
        frame = max(frame, 1.0 - edge(rim.x - 0.07, fw.x) * edge(rim.y - 0.07, fw.y));
        vec3 frameColor = fract(seed * 0.71) < 0.3 ? vec3(0.22, 0.21, 0.19) : vec3(0.025);
        #ifdef FACADE_CLAY
          col = vec3(0.012, 0.035, 0.09);
          frameColor = vec3(0.02, 0.04, 0.08);
          rough = 0.6;
        #else
          col = vec3(0.012, 0.016, 0.02);
          float dim = shop ? 1.0 : 0.45 + 0.75 * h.y;
          vec2 fromCorner = at + cellSize * 0.5;
          if (isGround) fromCorner.y = at.y + centre.y;
          float curtain = fract(h.y * 7.3);
          // Blinds and curtains hang just behind the glass.
          float drop = shop ? 0.0 : curtain < 0.35 ? 0.25 + 0.6 * h.x : curtain < 0.5 ? 1.0 : 0.0;
          float blind = step((halfSize.y - at.y) / (2.0 * halfSize.y), drop);
          if (lit) {
            vec4 rh = vec4(g4.y, h.yx, fract(h.w * 13.7));
            vec3 average = shop ? SHOP_LIGHT[shopKind] * 0.6 : vec3(0.75, 0.52, 0.28) * (g4.y > 0.86 ? vec3(0.6, 1.1, 2.4) : vec3(1.0));
            // Far away only the average is left, so the room need not be traced.
            vec3 inside = average;
            if (distant < 1.0) inside = mix(shop ? shopRoom(shopKind, fromCorner, rd, cellSize, shopSeed) : room(fromCorner, rd, cellSize, 3.8, rh), average, distant);
            vec3 cloth = average * mix(0.35, 0.95, curtain < 0.35 ? edge(abs(fract(at.y * 14.0) - 0.5) - 0.12, fw.y * 14.0) : 0.6 + 0.4 * sin(at.x * 38.0) * (1.0 - distant));
            inside = mix(inside, cloth, blind);
            col = inside * 0.5;
            // Emissive light is almost switched off at dusk, but rooms with the lights on still show.
            emit = inside * dim * (shop ? 1.4 : 1.25) * mix(6.0, 1.0, uNight);
          } else {
            col = mix(col, vec3(0.07, 0.068, 0.06), blind * 0.7 * (curtain < 0.35 ? 0.5 + 0.5 * step(0.3, fract(at.y * 14.0)) : 1.0));
            // A little street light always finds its way in.
            emit = uNight * vec3(0.006, 0.0055, 0.0045) * (1.0 + 3.0 * h.x);
          }
          // Glass mirrors the opposite side of the street: haze above, lamps below.
          float grazing = 1.0 - clamp(dot(toEye, n), 0.0, 1.0);
          float fresnel = 0.04 + 0.5 * pow(grazing, 5.0);
          float wave = cityNoise(vec2(at.x * 0.7 + h.x * 30.0, at.y * 1.3 + p.y));
          emit += uNight * fresnel * wave * mix(vec3(0.2, 0.245, 0.31), vec3(0.045, 0.06, 0.095), smoothstep(4.0, 26.0, p.y));
          col += (1.0 - uNight) * fresnel * wave * vec3(0.3, 0.38, 0.46);
        #endif
        float keepFrame = frame * mix(1.0, 0.35, distant);
        col = mix(col, frameColor, keepFrame);
        emit *= 1.0 - keepFrame;
        rough = mix(rough, 0.5, keepFrame);
      }
    #endif
    facAlbedo = mix(facAlbedo, col, cover);
    facEmissive = emit * cover;
    facRough = mix(facRough, rough, cover);
    facNormal = normalize(mix(wallNormal, nor, cover));
    facMetal *= 1.0 - cover;
  }

  #ifdef FACADE_PBR
    // The nearest large sign tints the wall around it.
    if (vGlow.w > 0.0 && abs(n.x) > 0.5) {
      vec2 away = vec2(vBox.z - vGlow.x, (vBox.y - vGlow.y) * 0.45);
      float r2 = dot(away, away);
      facEmissive += facAlbedo * (1.0 - 0.8 * cover) * SIGN_COLORS[int(vGlow.z)] * vGlow.w * uNight * 5.0 / (1.6 + r2);
    }
    facEmissive += facAlbedo * cityLampLight(vNsrStraight, facNormal, distance(vNsrWorld, cameraPosition));
    // Light from the street rises along the walls and the overcast sky returns a little, so the upper floors keep their shape.
    float rise = exp(-max(p.y - groundH, 0.0) / 13.0);
    facEmissive += facAlbedo * (1.0 - cover) * uNight * (vec3(0.135, 0.165, 0.21) * rise * (0.55 + 0.45 * abs(n.x)) + vec3(0.026, 0.036, 0.056));
    // A lit window catches its own reveal, sill and the wall next to it.
    if (opening && lit && !isGround && kind != 3.0) {
      vec2 outside = max(abs(q) - halfSize, 0.0);
      facEmissive += facAlbedo * (1.0 - cover) * uNight * vec3(0.9, 0.58, 0.28) * exp(-length(outside) * 3.2) * (1.0 - 0.6 * distant);
    }
    // Shop light spilling back onto the piers and the cornice.
    if (isGround && !works) facEmissive += facAlbedo * uNight * vec3(0.5, 0.32, 0.16) * (0.35 + 0.65 * cityNoise(vec2(p.x * 0.35 + seed, 0.0))) * (1.0 - cover);
  #endif
}
`;

export function facadeExtension(look: FacadeLook, textures: SurfaceTextures): SurfaceExtension {
  return {
    key: `city-facade-${look}`,
    patch(shader) {
      shader.vertexShader = CITY_HASH + VERTEX + around(shader.vertexShader, 'begin_vertex', '', VERTEX_MAIN);
      if (look === 'pbr') {
        bindMaterialLayers(shader, textures);
        bindZones(shader);
      }
      let fragment = shader.fragmentShader;
      fragment = around(
        fragment,
        'map_fragment',
        /* glsl */ `facade(nsrStraighten(normalize(cameraPosition - vNsrWorld)));
        diffuseColor.rgb = facAlbedo;`,
      );
      fragment = around(fragment, 'roughnessmap_fragment', '', '');
      fragment = around(fragment, 'metalnessmap_fragment', '', 'roughnessFactor *= facRough; metalnessFactor = facMetal;');
      fragment = around(fragment, 'normal_fragment_maps', '', 'normal = normalize((viewMatrix * vec4(nsrAlongRoad(facNormal), 0.0)).xyz);');
      fragment = around(fragment, 'emissivemap_fragment', 'totalEmissiveRadiance = facEmissive;');
      shader.fragmentShader = `#define FACADE_${look.toUpperCase()}\n${CITY_NOISE}\n${look === 'pbr' ? MATERIAL_LAYERS : ''}\n${FRAGMENT.replace('uniform float uNight;', () => `uniform float uNight;\n${LAMP_LIGHT}`)}\n${fragment}`;
    },
  };
}

/**
 * The same front for the blurred pictures of the mirror and the street cube: the same windows lit in the same colours,
 * but no textures, no rooms behind the glass and no frames. Constants stand for what those come to on average.
 */
const PLAIN_FRAGMENT = /* glsl */ `
uniform float uNight;
varying vec3 vBox;
flat varying vec3 vBoxSize;
flat varying vec3 vBoxNormal;
flat varying vec4 vGrid;
flat varying vec4 vLook;
flat varying vec4 vSkin;
flat varying vec4 vGlow;
flat varying vec2 vWall;
flat varying vec4 vHouse;
${PALETTE}
const float METAL[8] = float[](${WALL_METALNESS.map((n) => n.toFixed(3)).join(', ')});
${LAMP_LIGHT}
${SHOP_LIGHT}
/** Mean of what shopRoom() gives for each kind of shop, measured over many views and seeds. */
const vec3 SHOP_MEAN[8] = vec3[](
  vec3(0.205, 0.152, 0.086), vec3(0.263, 0.066, 0.017), vec3(0.105, 0.089, 0.064), vec3(0.253, 0.319, 0.272),
  vec3(0.202, 0.183, 0.191), vec3(0.197, 0.134, 0.091), vec3(0.266, 0.323, 0.349), vec3(0.134, 0.058, 0.022));
vec3 facAlbedo;
vec3 facEmissive;

float edge(float d, float w) { return clamp(d / max(w, 1e-4) + 0.5, 0.0, 1.0); }
float rectCover(vec2 q, vec2 h, vec2 w) { return edge(h.x - abs(q.x), w.x) * edge(h.y - abs(q.y), w.y); }

void facade(vec3 toEye) {
  vec3 n = vBoxNormal;
  float H = vBoxSize.y;
  float seed = vLook.x;
  float kind = floor(vLook.y);
  float presence = fract(vLook.y) * 2.0;
  float groundH = vLook.w;
  facEmissive = vec3(0.0);
  if (abs(n.y) > 0.5) {
    facAlbedo = vec3(0.05);
    return;
  }
${FRONT}
  float ao = mix(0.55, 1.0, smoothstep(0.0, 1.4, p.y)) * mix(0.55, 1.0, smoothstep(0.0, 0.9, abs(p.y - groundH + (isGround ? 0.0 : -0.1))));
  ao *= mix(0.6, 1.0, smoothstep(0.3, 1.8, H - p.y));
  // Grime and stains take about this much.
  vec3 wall = vSkin.rgb * 0.85;
  float glazed = vHouse.y;
  if (isGround && !works && glazed < 0.36 && abs(n.x) > 0.5) wall = 0.9 * (glazed < 0.12 ? vec3(0.035, 0.125, 0.12) : glazed < 0.24 ? vec3(0.15, 0.035, 0.025) : vec3(0.03, 0.06, 0.17));
  wall *= ao;
  // Metal gives back less light than this kind of surface can show.
  facAlbedo = wall * (1.0 - 0.5 * METAL[int(vSkin.a)]);

  if (cover > 0.0) {
    vec2 side = (halfSize * sign(rd.xy) - q) / (rd.xy + 1e-5 * sign(rd.xy) + 1e-7);
    float tGlass = recess / rd.z;
    float tSide = min(side.x, side.y);
    vec2 at = q + rd.xy * min(tGlass, tSide);
    vec3 col;
    vec3 emit = vec3(0.0);
    if (tSide < tGlass && distant < 1.0) {
      col = facAlbedo * mix(1.0, 0.45, tSide * rd.z / recess);
    } else if (shutter > 0.5) {
      col = mix(vec3(0.07, 0.075, 0.075), vec3(0.12, 0.07, 0.04), h.y) * (shutter > 1.5 ? 0.6 : 1.0);
    } else {
      col = vec3(0.012, 0.016, 0.02);
      if (lit) {
        vec3 average = shop ? SHOP_LIGHT[shopKind] * 0.6 : vec3(0.75, 0.52, 0.28) * (g4.y > 0.86 ? vec3(0.6, 1.1, 2.4) : vec3(1.0));
        // Near by, the mean of the room that the full shader traces; far away, the same colour as there.
        vec3 warm = g4.y < 0.66 ? vec3(1.0, 0.61, 0.25) : g4.y < 0.93 ? vec3(1.0, 0.8, 0.52) : vec3(0.62, 0.8, 1.0);
        vec3 inside = mix(shop ? SHOP_MEAN[shopKind] : warm * vec3(0.455, 0.443, 0.413), average, distant);
        float curtain = fract(h.y * 7.3);
        float drop = shop ? 0.0 : curtain < 0.35 ? 0.25 + 0.6 * h.x : curtain < 0.5 ? 1.0 : 0.0;
        inside = mix(inside, average * 0.68, step((halfSize.y - at.y) / (2.0 * halfSize.y), drop));
        col = inside * 0.5;
        emit = inside * (shop ? 1.4 : 1.25 * (0.45 + 0.75 * h.y)) * mix(6.0, 1.0, uNight);
      } else {
        emit = uNight * vec3(0.006, 0.0055, 0.0045) * (1.0 + 3.0 * h.x);
      }
      float fresnel = 0.04 + 0.5 * pow(1.0 - clamp(dot(toEye, n), 0.0, 1.0), 5.0);
      emit += uNight * fresnel * 0.5 * mix(vec3(0.2, 0.245, 0.31), vec3(0.045, 0.06, 0.095), smoothstep(4.0, 26.0, p.y));
      col += (1.0 - uNight) * fresnel * 0.5 * vec3(0.3, 0.38, 0.46);
      // The share of frame and bars.
      col = mix(col, vec3(0.025), 0.15);
      emit *= 0.85;
    }
    facAlbedo = mix(facAlbedo, col, cover);
    facEmissive = emit * cover;
  }

  if (vGlow.w > 0.0 && abs(n.x) > 0.5) {
    vec2 away = vec2(vBox.z - vGlow.x, (vBox.y - vGlow.y) * 0.45);
    facEmissive += facAlbedo * (1.0 - 0.8 * cover) * SIGN_COLORS[int(vGlow.z)] * vGlow.w * uNight * 5.0 / (1.6 + dot(away, away));
  }
  facEmissive += facAlbedo * cityLampLight(vNsrStraight, n, distance(vNsrWorld, cameraPosition));
  float rise = exp(-max(p.y - groundH, 0.0) / 13.0);
  facEmissive += facAlbedo * (1.0 - cover) * uNight * (vec3(0.135, 0.165, 0.21) * rise * (0.55 + 0.45 * abs(n.x)) + vec3(0.026, 0.036, 0.056));
  if (opening && lit && !isGround && kind != 3.0) {
    vec2 outside = max(abs(q) - halfSize, 0.0);
    facEmissive += facAlbedo * (1.0 - cover) * uNight * vec3(0.9, 0.58, 0.28) * exp(-length(outside) * 3.2) * (1.0 - 0.6 * distant);
  }
  if (isGround && !works) facEmissive += facAlbedo * uNight * vec3(0.34, 0.22, 0.11) * (1.0 - cover);
}
`;

export function plainFacadeExtension(): SurfaceExtension {
  return {
    key: 'city-facade-plain',
    patch(shader) {
      shader.vertexShader = CITY_HASH + VERTEX + around(shader.vertexShader, 'begin_vertex', '', VERTEX_MAIN);
      bindZones(shader);
      let fragment = around(
        shader.fragmentShader,
        'map_fragment',
        /* glsl */ `facade(nsrStraighten(normalize(cameraPosition - vNsrWorld)));
        diffuseColor.rgb = facAlbedo;`,
      );
      fragment = around(fragment, 'emissivemap_fragment', 'totalEmissiveRadiance = facEmissive;');
      shader.fragmentShader = `${CITY_NOISE}\n${PLAIN_FRAGMENT}\n${fragment}`;
    },
  };
}
