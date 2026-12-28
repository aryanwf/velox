import {
  DataArrayTexture,
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  NoColorSpace,
  RepeatWrapping,
  RGBAFormat,
  SRGBColorSpace,
  Texture,
} from 'three';
import { fileUrl } from '../core/download';
import { DEFAULT_TRACK, TRACKS } from '../core/tracks';
import asphaltAlbedoUrl from './assets/asphalt_albedo.webp';
import asphaltDetailUrl from './assets/asphalt_orm.webp';
import manholeAlbedoUrl from './assets/manhole_albedo.webp';
import manholeDetailUrl from './assets/manhole_orm.webp';
import pavementAlbedoUrl from './assets/pavement_albedo.webp';
import pavementDetailUrl from './assets/pavement_orm.webp';
import roadMaskUrl from './assets/road_mask.webp';
import roadOilUrl from './assets/road_oil.webp';
import concreteAlbedoUrl from './assets/wall0_concrete_albedo.webp';
import concreteDetailUrl from './assets/wall0_concrete_orm.webp';
import brickAlbedoUrl from './assets/wall1_brick_albedo.webp';
import brickDetailUrl from './assets/wall1_brick_orm.webp';
import plasterAlbedoUrl from './assets/wall2_plaster_albedo.webp';
import plasterDetailUrl from './assets/wall2_plaster_orm.webp';
import stoneAlbedoUrl from './assets/wall3_stone_albedo.webp';
import stoneDetailUrl from './assets/wall3_stone_orm.webp';
import paintedMetalAlbedoUrl from './assets/wall4_painted_metal_albedo.webp';
import paintedMetalDetailUrl from './assets/wall4_painted_metal_orm.webp';
import rustAlbedoUrl from './assets/wall5_rust_albedo.webp';
import rustDetailUrl from './assets/wall5_rust_orm.webp';
import corrugatedAlbedoUrl from './assets/wall6_corrugated_albedo.webp';
import corrugatedDetailUrl from './assets/wall6_corrugated_orm.webp';
import panelsAlbedoUrl from './assets/wall7_panels_albedo.webp';
import panelsDetailUrl from './assets/wall7_panels_orm.webp';

/** Layer indices of `wallAlbedo` and `wallDetail`. The order is fixed. */
export const WALL_LAYER = {
  CONCRETE: 0,
  BRICK: 1,
  PLASTER: 2,
  STONE: 3,
  PAINTED_METAL: 4,
  RUST: 5,
  CORRUGATED: 6,
  PANELS: 7,
} as const;

/** Metalness per wall layer. Paint, rust and dirt are not metallic, so only worn metal gets some. */
export const WALL_METALNESS: readonly number[] = [0, 0, 0, 0, 0.25, 0.1, 0.55, 0];

/** Recommended size of one tile in metres. Each divides ORIGIN_STEP (1024 m), so nothing jumps. */
export const WALL_TILE_METRES: readonly number[] = [4, 2, 4, 4, 2, 2, 2, 4];
export const ASPHALT_TILE_METRES = 4;
export const PAVEMENT_TILE_METRES = 2;
export const ROAD_MASK_TILE_METRES = 16;

/**
 * Orientation: v = 0 is the bottom edge of the picture and +V points up in it, for every texture
 * here. Map +V to world up on walls. Normals follow OpenGL: +X along +U, +Y along +V.
 *
 * `*Detail`: R = normal X, G = normal Y, B = roughness. Unpack with `xy = rg * 2 - 1`,
 * `z = sqrt(1 - dot(xy, xy))`. AO is already in the albedo.
 *
 * The pixels are freed after the first upload, so do not clone these textures: change the UVs
 * in the shader instead.
 */
export interface SurfaceTextures {
  /** sRGB, 8 layers, mean linear luminance about 0.5: multiply by a tint. */
  wallAlbedo: DataArrayTexture;
  wallDetail: DataArrayTexture;
  asphaltAlbedo: Texture;
  asphaltDetail: Texture;
  pavementAlbedo: Texture;
  pavementDetail: Texture;
  /**
   * R = cracks, G = tar (about 0.5 inside patches, up to 1 on seams), B = lane paint wear,
   * A = oil and tyre darkening. With u = x / 16 the tyre tracks line up with the lanes.
   */
  roadMask: Texture;
  /** The cover is the circle of radius 0.49 around (0.5, 0.5); cut the rest away in the mesh or shader. */
  manholeAlbedo: Texture;
  manholeDetail: Texture;
  metalness: readonly number[];
}

const WALL_SIZE = 1024;
const WALL_ALBEDO_URLS = [
  concreteAlbedoUrl, brickAlbedoUrl, plasterAlbedoUrl, stoneAlbedoUrl,
  paintedMetalAlbedoUrl, rustAlbedoUrl, corrugatedAlbedoUrl, panelsAlbedoUrl,
];
const WALL_DETAIL_URLS = [
  concreteDetailUrl, brickDetailUrl, plasterDetailUrl, stoneDetailUrl,
  paintedMetalDetailUrl, rustDetailUrl, corrugatedDetailUrl, panelsDetailUrl,
];
/** Every picture that loadSurfaceTextures() reads. */
const PICTURES = [
  ...WALL_ALBEDO_URLS, ...WALL_DETAIL_URLS, asphaltAlbedoUrl, asphaltDetailUrl, pavementAlbedoUrl, pavementDetailUrl,
  roadMaskUrl, roadOilUrl, manholeAlbedoUrl, manholeDetailUrl,
];

/** Pictures that are decoded ahead of the city and not yet asked for. */
const ahead = new Map<string, Promise<ImageBitmap>>();

/**
 * For a start on a track through the city, before the game is loaded: decoding runs beside the main thread, so it can go
 * on while the cars are unpacked. Nothing else is made until loadSurfaceTextures().
 */
export function readAhead(search: string): void {
  const id = new URLSearchParams(search).get('track') ?? '';
  if ((TRACKS[id] ?? TRACKS[DEFAULT_TRACK]!).map !== 'city') return;
  for (const url of PICTURES) {
    const bitmap = decodeBitmap(url);
    // A failure is passed on to whoever asks for the picture; until then it is not an unhandled one.
    bitmap.catch(() => {});
    ahead.set(url, bitmap);
  }
}

/** Frees what was read ahead and never asked for, when the game could not start. */
export function dropAhead(): void {
  for (const picture of ahead.values()) void picture.then((bitmap) => bitmap.close(), () => {});
  ahead.clear();
}

export async function loadSurfaceTextures(): Promise<SurfaceTextures> {
  const readPixels = createPixelReader();
  const [
    wallAlbedo, wallDetail, asphaltAlbedo, asphaltDetail, pavementAlbedo, pavementDetail,
    roadMask, manholeAlbedo, manholeDetail,
  ] = await Promise.all([
    loadArray(WALL_ALBEDO_URLS, true, readPixels),
    loadArray(WALL_DETAIL_URLS, false, readPixels),
    loadTexture(asphaltAlbedoUrl, true),
    loadTexture(asphaltDetailUrl, false),
    loadTexture(pavementAlbedoUrl, true),
    loadTexture(pavementDetailUrl, false),
    loadRoadMask(readPixels),
    loadTexture(manholeAlbedoUrl, true),
    loadTexture(manholeDetailUrl, false),
  ]);
  return {
    wallAlbedo, wallDetail, asphaltAlbedo, asphaltDetail, pavementAlbedo, pavementDetail,
    roadMask, manholeAlbedo, manholeDetail, metalness: WALL_METALNESS,
  };
}

function loadBitmap(url: string): Promise<ImageBitmap> {
  const bitmap = ahead.get(url) ?? decodeBitmap(url);
  ahead.delete(url);
  return bitmap;
}

async function decodeBitmap(url: string): Promise<ImageBitmap> {
  const response = await fetch(fileUrl(url));
  if (!response.ok) throw new Error(`Texture ${url}: HTTP ${response.status}`);
  // WebGL ignores UNPACK_FLIP_Y for bitmaps, so flip here: the first row is then v = 0.
  return createImageBitmap(await response.blob(), {
    colorSpaceConversion: 'none',
    premultiplyAlpha: 'none',
    imageOrientation: 'flipY',
  });
}

type PixelReader = (bitmap: ImageBitmap) => Uint8ClampedArray;

/** Reads bitmaps back through one shared canvas and closes them. */
function createPixelReader(): PixelReader {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = WALL_SIZE;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('No 2D canvas for reading textures');
  return (bitmap) => {
    if (bitmap.width !== WALL_SIZE || bitmap.height !== WALL_SIZE) throw new Error('Texture is not 1024 x 1024');
    context.drawImage(bitmap, 0, 0);
    bitmap.close();
    return context.getImageData(0, 0, WALL_SIZE, WALL_SIZE).data;
  };
}

async function loadArray(urls: string[], srgb: boolean, readPixels: PixelReader): Promise<DataArrayTexture> {
  const layerBytes = WALL_SIZE * WALL_SIZE * 4;
  const data = new Uint8Array(layerBytes * urls.length);
  await Promise.all(urls.map(async (url, layer) => {
    data.set(readPixels(await loadBitmap(url)), layer * layerBytes);
  }));
  const texture = finish(new DataArrayTexture(data, WALL_SIZE, WALL_SIZE, urls.length), srgb);
  texture.onUpdate = () => {
    texture.image.data = null;
    texture.onUpdate = null;
  };
  return texture;
}

async function loadTexture(url: string, srgb: boolean): Promise<Texture> {
  const bitmap = await loadBitmap(url);
  const texture = finish(new Texture(bitmap), srgb);
  texture.onUpdate = () => {
    bitmap.close();
    texture.onUpdate = null;
  };
  return texture;
}

/** The fourth channel is a file of its own, because WebP and canvas damage RGB where alpha is low. */
async function loadRoadMask(readPixels: PixelReader): Promise<Texture> {
  const [maskBitmap, oilBitmap] = await Promise.all([loadBitmap(roadMaskUrl), loadBitmap(roadOilUrl)]);
  const data = new Uint8Array(readPixels(maskBitmap));
  const oil = readPixels(oilBitmap);
  for (let i = 3; i < data.length; i += 4) data[i] = oil[i - 3] as number;
  const texture = finish(new DataTexture(data, WALL_SIZE, WALL_SIZE), false);
  texture.onUpdate = () => {
    texture.image.data = null;
    texture.onUpdate = null;
  };
  return texture;
}

function finish<T extends Texture>(texture: T, srgb: boolean): T {
  texture.format = RGBAFormat;
  texture.colorSpace = srgb ? SRGBColorSpace : NoColorSpace;
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 8;
  texture.flipY = false;
  texture.needsUpdate = true;
  return texture;
}
