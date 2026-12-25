"""產生測試用 GLB：一座只有方塊的原創門架（寬 8、深 4、高 5 m），含 COL_ 碰撞節點。"""
import json, pathlib, struct
P, N, I = [], [], []
for a in range(3):
    for s in (-1, 1):
        u, v = (a + 1) % 3, (a + 2) % 3; i = len(P)
        for p, q in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
            c = [0, 0, 0]; c[a] = s * .5; c[u] = p * .5; c[v] = q * .5; n = [0, 0, 0]; n[a] = s; P.append(c); N.append(n)
        I += [i, i + 1, i + 2, i, i + 2, i + 3] if s > 0 else [i, i + 2, i + 1, i, i + 3, i + 2]
f = lambda R: b''.join(struct.pack('<3f', *r) for r in R)
B = f(P) + f(N) + struct.pack(f'<{len(I)}H', *I)
parts = [('pillar_l', -3, 2, 2, 4, 4, 0), ('pillar_r', 3, 2, 2, 4, 4, 0), ('lintel', 0, 4.5, 8, 1, 4, 1)]
nodes = [{'name': k + n, 'mesh': m, 'translation': [x, y, 0], 'scale': [w, h, d]} for k in ('', 'COL_') for n, x, y, w, h, d, m in parts]
prim = lambda m: {'primitives': [{'attributes': {'POSITION': 0, 'NORMAL': 1}, 'indices': 2, 'material': m}]}
G = {'asset': {'version': '2.0', 'generator': 'make_test_model.py'}, 'scene': 0, 'scenes': [{'nodes': list(range(len(nodes)))}], 'nodes': nodes, 'meshes': [prim(0), prim(1)],
     'materials': [{'pbrMetallicRoughness': {'baseColorFactor': [*c, 1], 'metallicFactor': 0, 'roughnessFactor': .9}} for c in ([.45, .42, .4], [.12, .32, .3])],
     'accessors': [{'bufferView': 0, 'componentType': 5126, 'count': 24, 'type': 'VEC3', 'min': [-.5] * 3, 'max': [.5] * 3}, {'bufferView': 1, 'componentType': 5126, 'count': 24, 'type': 'VEC3'}, {'bufferView': 2, 'componentType': 5123, 'count': 36, 'type': 'SCALAR'}],
     'bufferViews': [{'buffer': 0, 'byteOffset': 0, 'byteLength': 288}, {'buffer': 0, 'byteOffset': 288, 'byteLength': 288}, {'buffer': 0, 'byteOffset': 576, 'byteLength': 72}], 'buffers': [{'byteLength': len(B)}]}
j = json.dumps(G, separators=(',', ':')).encode(); j += b' ' * (-len(j) % 4)
out = pathlib.Path(__file__).resolve().parents[1] / 'models/_test-gate.glb'
out.write_bytes(struct.pack('<4sII', b'glTF', 2, 12 + 8 + len(j) + 8 + len(B)) + struct.pack('<I4s', len(j), b'JSON') + j + struct.pack('<I4s', len(B), b'BIN\0') + B)
