import { describe, expect, it } from 'vitest';
import { chipKind, chipName, type ChipKind } from '../../src/ui/chipKind';
import { slowChip } from '../../src/ui/chipNotice';

const d3d = (vendor: string, chip: string) => `ANGLE (${vendor}, ${chip} Direct3D11 vs_5_0 ps_5_0, D3D11)`;

const NAMES: Readonly<Record<ChipKind, readonly string[]>> = {
  software: [
    'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)',
    'Google SwiftShader',
    'llvmpipe (LLVM 15.0.7, 256 bits)',
    'ANGLE (Mesa, llvmpipe (LLVM 15.0.7 256 bits), OpenGL 4.5)',
    d3d('Microsoft', 'Microsoft Basic Render Driver (0x0000008C)'),
    // As Firefox words them.
    'llvmpipe, or similar',
    'ANGLE (Microsoft, Microsoft Basic Render Driver Direct3D11 vs_5_0 ps_5_0), or similar',
    'Apple Software Renderer',
  ],
  'built-in': [
    d3d('Intel', 'Intel(R) UHD Graphics (0x00009A60)'),
    d3d('Intel', 'Intel(R) UHD Graphics 630 (0x00003E9B)'),
    d3d('Intel', 'Intel(R) HD Graphics 520'),
    d3d('Intel', 'Intel(R) Iris(R) Xe Graphics (0x0000A7A0)'),
    d3d('Intel', 'Intel(R) Arc(TM) Graphics (0x00007D55)'),
    d3d('Intel', 'Intel(R) Arc(TM) 140V GPU (16GB) (0x000064A0)'),
    d3d('Intel', 'Intel(R) Graphics (0x00007D67)'),
    d3d('Intel', 'Intel(R) Arc(TM) B390 GPU'),
    'ANGLE (Intel, Mesa Intel(R) UHD Graphics 620 (KBL GT2), OpenGL 4.6)',
    'ANGLE (Intel, Mesa Intel(R) Xe Graphics (TGL GT2), OpenGL 4.6)',
    d3d('AMD', 'AMD Radeon(TM) Graphics (0x00001638)'),
    d3d('AMD', 'AMD Radeon(TM) Vega 8 Graphics (0x000015D8)'),
    d3d('AMD', 'Radeon Vega 8'),
    d3d('AMD', 'Radeon RX Vega 11 Graphics'),
    d3d('AMD', 'AMD Radeon 680M'),
    d3d('AMD', 'AMD Radeon 780M Graphics (0x000015BF)'),
    d3d('AMD', 'AMD Radeon(TM) 610M'),
    d3d('AMD', 'AMD Radeon(TM) R5 Graphics'),
    'ANGLE (AMD, AMD Radeon Graphics (radeonsi, renoir, LLVM 15.0.7, DRM 3.49), OpenGL 4.6)',
    'ANGLE (Intel, Intel(R) HD Graphics Direct3D11 vs_5_0 ps_5_0), or similar',
    'ANGLE (Apple, ANGLE Metal Renderer: Intel(R) Iris(TM) Plus Graphics 655, Unspecified Version)',
  ],
  separate: [
    d3d('NVIDIA', 'NVIDIA GeForce RTX 4070 Laptop GPU (0x00002820)'),
    d3d('NVIDIA', 'NVIDIA GeForce GTX 1650 (0x00001F99)'),
    'ANGLE (NVIDIA Corporation, NVIDIA GeForce RTX 3060/PCIe/SSE2, OpenGL 4.5.0)',
    d3d('AMD', 'AMD Radeon RX 6600 (0x000073FF)'),
    d3d('AMD', 'AMD Radeon RX 7600S'),
    d3d('AMD', 'AMD Radeon(TM) RX 6800M'),
    d3d('AMD', 'Radeon RX Vega'),
    d3d('AMD', 'Radeon RX 580 Series'),
    'ANGLE (Apple, ANGLE Metal Renderer: AMD Radeon Pro 5500M, Unspecified Version)',
    d3d('Intel', 'Intel(R) Arc(TM) A770 Graphics (0x000056A0)'),
    d3d('Intel', 'Intel(R) Arc(TM) A370M Graphics'),
    d3d('Intel', 'Intel(R) Arc(TM) B580 Graphics'),
    d3d('Intel', 'Intel(R) Iris(R) Xe MAX Graphics'),
  ],
  apple: ['ANGLE (Apple, ANGLE Metal Renderer: Apple M2, Unspecified Version)', 'Apple GPU'],
  unknown: [
    'WebKit WebGL',
    'Mozilla',
    'Generic Renderer',
    'Generic Renderer, or similar',
    '',
    d3d('Qualcomm', 'Qualcomm(R) Adreno(TM) X1-85 GPU'),
    d3d('AMD', 'AMD Radeon HD 7700 Series'),
    'Mali-G78',
  ],
};

describe('graphics chip', () => {
  for (const [kind, names] of Object.entries(NAMES)) {
    it.each(names)(`counts %s as ${kind}`, (renderer) => expect(chipKind(renderer)).toBe(kind));
  }

  it('reads the name out of what the browser wraps around it', () => {
    expect(chipName(d3d('Intel', 'Intel(R) UHD Graphics (0x00009A60)'))).toBe('Intel(R) UHD Graphics');
    expect(chipName('ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)')).toBe('SwiftShader Device (Subzero)');
    expect(chipName('ANGLE (NVIDIA Corporation, NVIDIA GeForce RTX 3060/PCIe/SSE2, OpenGL 4.5.0)')).toBe('NVIDIA GeForce RTX 3060');
    expect(chipName('ANGLE (NVIDIA, NVIDIA GeForce GTX 980 Direct3D11 vs_5_0 ps_5_0), or similar')).toBe('NVIDIA GeForce GTX 980, or similar');
    expect(chipName('Apple GPU')).toBe('Apple GPU');
    expect(chipName('WebKit WebGL')).toBe('');
  });

  it('warns about software and built-in graphics only', () => {
    for (const [kind, names] of Object.entries(NAMES)) {
      for (const renderer of names) expect(slowChip(renderer)?.kind ?? null).toBe(kind === 'software' || kind === 'built-in' ? kind : null);
    }
  });
});
