"""
Reads and writes small GLB files. Input is Z up in metres, the file is Y up: (x, y, z) -> (x, z, -y).

Attributes: POSITION float32 in metres, NORMAL int8, TEXCOORD_0 float32 (trees), and
  trees and boulders: COLOR_0 uint8 x4
  props:              COLOR_0 uint16 x3 (linear colour), _MASK uint8 x4
"""
import json
import os
import struct

import numpy as np

from layout import asset


def y_up(v):
    return np.stack([v[:, 0], v[:, 2], -v[:, 1]], 1)


def weld(m):
    """Merges identical vertices."""
    keys = [k for k in m if k != 'tri']
    rows = np.round(np.concatenate([m[k].reshape(len(m['pos']), -1) for k in keys], 1) * 8192).astype('i8')
    _, first, inverse = np.unique(rows, axis=0, return_index=True, return_inverse=True)
    order = np.argsort(first)
    rank = np.empty_like(order)
    rank[order] = np.arange(len(order))
    out = {k: m[k][first[order]] for k in keys}
    out['tri'] = rank[inverse.ravel()][m['tri']]
    return out


def write(name, meshes):
    """meshes: {node name: {pos, nor, tri, uv?, color?, rgb?, mask?}}"""
    blob, views, accessors, doc_meshes, nodes = bytearray(), [], [], [], []

    def view(data, target, stride=None):
        entry = {'buffer': 0, 'byteOffset': len(blob), 'byteLength': len(data), 'target': target}
        if stride:
            entry['byteStride'] = stride
        blob.extend(data)
        blob.extend(b'\0' * (-len(blob) % 4))
        views.append(entry)
        return len(views) - 1

    for key, m in meshes.items():
        fields, setters, attributes = [('p', '<f4', 3), ('n', 'i1', 4)], {}, []
        pos, nor = y_up(m['pos']).astype('f4'), y_up(m['nor'])
        nor = nor / np.maximum(np.linalg.norm(nor, axis=1, keepdims=True), 1e-9)
        setters['p'] = pos
        setters['n'] = np.concatenate([np.round(nor * 127), np.zeros((len(pos), 1))], 1).astype('i1')
        attributes += [('POSITION', 'p', 5126, 'VEC3', False), ('NORMAL', 'n', 5120, 'VEC3', True)]
        if 'uv' in m:
            fields.append(('t', '<f4', 2))
            setters['t'] = m['uv'].astype('f4')
            attributes.append(('TEXCOORD_0', 't', 5126, 'VEC2', False))
        if 'color' in m:
            fields.append(('c', 'u1', 4))
            setters['c'] = np.round(np.clip(m['color'], 0, 1) * 255).astype('u1')
            attributes.append(('COLOR_0', 'c', 5121, 'VEC4', True))
        if 'rgb' in m:
            fields.append(('r', '<u2', 4))
            setters['r'] = np.concatenate([np.round(np.clip(m['rgb'], 0, 1) * 65535), np.zeros((len(pos), 1))], 1).astype('u2')
            attributes.append(('COLOR_0', 'r', 5123, 'VEC3', True))
        if 'mask' in m:
            fields.append(('m', 'u1', 4))
            setters['m'] = np.round(np.clip(m['mask'], 0, 1) * 255).astype('u1')
            attributes.append(('_MASK', 'm', 5121, 'VEC4', True))
        buf = np.zeros(len(pos), dtype=fields)
        for f, value in setters.items():
            buf[f] = value
        v = view(buf.tobytes(), 34962, buf.dtype.itemsize)
        short = len(pos) < 65536
        i = view(m['tri'].astype('<u2' if short else '<u4').tobytes(), 34963)
        entry = {}
        for attribute, f, kind, shape, normalized in attributes:
            a = {'bufferView': v, 'byteOffset': buf.dtype.fields[f][1], 'componentType': kind, 'count': len(pos), 'type': shape}
            if normalized:
                a['normalized'] = True
            if attribute == 'POSITION':
                a['min'], a['max'] = pos.min(0).tolist(), pos.max(0).tolist()
            entry[attribute] = len(accessors)
            accessors.append(a)
        accessors.append({'bufferView': i, 'componentType': 5123 if short else 5125, 'count': m['tri'].size, 'type': 'SCALAR'})
        doc_meshes.append({'name': key, 'primitives': [{'attributes': entry, 'indices': len(accessors) - 1}]})
        nodes.append({'name': key, 'mesh': len(nodes)})
    doc = {
        'asset': {'version': '2.0', 'generator': 'tools/blender/snow'},
        'extensionsUsed': ['KHR_mesh_quantization'], 'extensionsRequired': ['KHR_mesh_quantization'],
        'scene': 0, 'scenes': [{'nodes': list(range(len(nodes)))}],
        'nodes': nodes, 'meshes': doc_meshes, 'accessors': accessors, 'bufferViews': views, 'buffers': [{'byteLength': len(blob)}],
    }
    text = json.dumps(doc, separators=(',', ':')).encode()
    text += b' ' * (-len(text) % 4)
    path = asset(name)
    with open(path, 'wb') as f:
        f.write(struct.pack('<III', 0x46546C67, 2, 28 + len(text) + len(blob)))
        f.write(struct.pack('<II', len(text), 0x4E4F534A) + text)
        f.write(struct.pack('<II', len(blob), 0x004E4942) + bytes(blob))
    print(f'{name}: {os.path.getsize(path) / 1024:.0f} KB', flush=True)


def read(name):
    """{node name: {POSITION, NORMAL, ..., tri}} as in the file: Y up, normalised values as floats."""
    with open(asset(name), 'rb') as f:
        data = f.read()
    size = struct.unpack_from('<I', data, 12)[0]
    doc, blob = json.loads(data[20:20 + size]), data[28 + size:]
    kinds = {5120: 'i1', 5121: 'u1', 5123: '<u2', 5125: '<u4', 5126: '<f4'}
    shapes = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}

    def array(index):
        a = doc['accessors'][index]
        v, kind, n = doc['bufferViews'][a['bufferView']], np.dtype(kinds[a['componentType']]), shapes[a['type']]
        stride = v.get('byteStride', kind.itemsize * n)
        raw = np.frombuffer(blob, 'u1', v['byteLength'], v['byteOffset']).reshape(-1, stride)
        at = a.get('byteOffset', 0)
        out = raw[:, at:at + kind.itemsize * n].copy().view(kind)
        return out / np.iinfo(kind).max if a.get('normalized') else out

    out = {}
    for node in doc['nodes']:
        primitive = doc['meshes'][node['mesh']]['primitives'][0]
        m = {k: array(i) for k, i in primitive['attributes'].items()}
        m['tri'] = array(primitive['indices']).reshape(-1, 3).astype('i4')
        out[node['name']] = m
    return out
