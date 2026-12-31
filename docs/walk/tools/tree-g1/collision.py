#!/usr/bin/env python3
"""樹幹碰撞盒（COL_ 節點）擬合：讀一個既有 GLB，只換碰撞節點，另存新檔。可見網格、貼圖、材質的位元組原封搬過去。

用法：python3 docs/walk/tools/tree-g1/collision.py <設定檔.json> <輸出目錄> [--check]
      --check：和設定檔 expect 的 sha256 比對，不符就以 1 結束
只需要 numpy。樹種、來源檔、分段都在設定檔，程式裡沒有樹種常數。

作法
  引擎的碰撞體只有「繞 Y 軸旋轉的方盒」（js/models.js nodeBox()）。同一段放 sides/2 個轉了不同角度的方盒，聯集就是近似正多邊形的柱子；
  sides=4 時就是一個方盒。每段在 sides 個方向各有一個支撐距離 H，由該段的可見幹切面決定。
  相鄰兩段在每個方向只准內縮 0～maxShrink：
    不外凸 → 玩家貼著樹跳起時頭不會撞到上一段的底面
    內縮 <2 cm → 引擎的站立判定用半徑 −2 cm，所以玩家站不上下一段的頂緣（否則會貼著樹浮空）
"""
import argparse, hashlib, json, math, os, struct, sys
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__)); MODELS = os.path.normpath(os.path.join(HERE, '../../models')) + '/'
DT = {5121: np.uint8, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}; WIDTH = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}
sha = lambda b: hashlib.sha256(b).hexdigest()


# ---------------- GLB ----------------
def load(f):
    d = open(f, 'rb').read(); n = struct.unpack('<I', d[12:16])[0]; return json.loads(d[20:20 + n]), d[28 + n:]


def view(g, b, i): v = g['bufferViews'][i]; o = v.get('byteOffset', 0); return b[o:o + v['byteLength']]
def array(g, b, i): a = g['accessors'][i]; w = WIDTH[a['type']]; return np.frombuffer(view(g, b, a['bufferView']), DT[a['componentType']], a['count'] * w, a.get('byteOffset', 0)).reshape(a['count'], w)


def matrix(q):
    x, y, z, w = q.get('rotation', [0, 0, 0, 1]); R = np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)], [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)], [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]]); m = np.eye(4); m[:3, :3] = R * q.get('scale', [1, 1, 1]); m[:3, 3] = q.get('translation', [0, 0, 0]); return m


def node_box(P, m):
    """和 js/models.js 的 nodeBox() 相同：在節點的 yaw 框架內取包圍盒"""
    yaw = math.atan2(-m[2, 0], m[0, 0]); c, s = math.cos(yaw), math.sin(yaw); W = P @ m[:3, :3].T + m[:3, 3]; q = np.stack([W[:, 0] * c - W[:, 2] * s, W[:, 1], W[:, 0] * s + W[:, 2] * c], 1); lo, hi = q.min(0), q.max(0); mx, mz = (lo[0] + hi[0]) / 2, (lo[2] + hi[2]) / 2
    return dict(x=mx * c + mz * s, z=-mx * s + mz * c, hx=(hi[0] - lo[0]) / 2, hz=(hi[2] - lo[2]) / 2, yaw=yaw, y0=lo[1], y1=hi[1])


def boxes(g, b): return [node_box(array(g, b, g['meshes'][q['mesh']]['primitives'][0]['attributes']['POSITION']).astype(float), matrix(q)) for q in g['nodes'] if q['name'].upper().startswith('COL_')]
def triangles(g, b, name): p = g['meshes'][next(q for q in g['nodes'] if q['name'] == name)['mesh']]['primitives'][0]; return array(g, b, p['attributes']['POSITION']).astype(float)[array(g, b, p['indices']).ravel()].reshape(-1, 3, 3)


# ---------------- 水平切面 ----------------
def section(T, y):
    """三角形與高度 y 的交線 (n,2,2)，座標是 x、z"""
    d = T[:, :, 1] - y; k = (d > 0).any(1) & (d <= 0).any(1); o = []
    for t, e in zip(T[k], d[k]):
        q = [t[i] + (t[j] - t[i]) * e[i] / (e[i] - e[j]) for i, j in ((0, 1), (1, 2), (2, 0)) if (e[i] > 0) != (e[j] > 0)]; o.append([q[0][[0, 2]], q[1][[0, 2]]])
    return np.array(o)


def rays(S, c, n):
    """由 c 往外 n 條射線，切面最外緣的點"""
    a = np.arange(n) * 2 * math.pi / n; D = np.stack([np.sin(a), np.cos(a)], 1); p, e = S[:, 0] - c, S[:, 1] - S[:, 0]; den = D[:, :1] * e[:, 1] - D[:, 1:] * e[:, 0]
    with np.errstate(divide='ignore', invalid='ignore'): r = (p[:, 0] * e[:, 1] - p[:, 1] * e[:, 0]) / den; u = (p[:, 0] * D[:, 1:] - p[:, 1] * D[:, :1]) / den
    r = np.where((np.abs(den) > 1e-12) & (u >= -1e-9) & (u <= 1 + 1e-9) & (r > 0), r, 0).max(1); return D * r[:, None] + c


# ---------------- 擬合 ----------------
def fit(T, f):
    """回傳各段在各方向的支撐距離（公釐整數）"""
    n = f['sides']; c = np.array(f['centre']); ps = [f.get('phase', 0) * math.pi / 180 + 2 * math.pi * j / n for j in range(n)]; D = np.array([[math.cos(p), -math.sin(p)] for p in ps]); lim = round(f['maxShrink'] * 1000); lo, hi = [], []
    for y0, y1 in zip([f['fitFrom']] + f['tops'][:-1], f['tops']):
        V = np.concatenate([(rays(section(T, y), c, 360) - c) @ D.T for y in np.linspace(y0, y1, max(2, round((y1 - y0) / .05) + 1))]); j = V.argmax(1); lo.append([V[j == k, k].min() for k in range(n)]); hi.append([V[j == k, k].max() for k in range(n)])
    lo, hi = np.array(lo) * 1000, np.array(hi) * 1000; H = np.zeros((len(lo), n), int); w = f.get('weights', [1] * len(lo))
    for k in range(n):                                                 # 每個方向各自做動態規劃：偏差的四次方和最小，相鄰段只准內縮 0～maxShrink
        g = np.arange(int(lo[:, k].min()) - 20, int(hi[:, k].max()) + 21); cost = [w[i] * np.maximum(hi[i, k] - g, g - lo[i, k]) ** 4 for i in range(len(lo))]; best = cost[0]; back = []
        for x in cost[1:]:
            m = min(lim, len(g) - 1); o = np.full((m + 1, len(g)), np.inf)
            for s in range(m + 1): o[s, :len(g) - s] = best[s:]
            i = o.argmin(0); back.append(i); best = o.min(0) + x
        q = int(best.argmin()); r = [q]
        for i in back[::-1]: q += int(i[q]); r.append(q)
        H[:, k] = g[r[::-1]]
    return ps, H


def rects(ps, H, f):
    """支撐距離 → 每段 sides/2 個方盒（[中心, 半寬, yaw, 底, 頂]）。每個方盒是一對平行邊之間的帶子，切向範圍取兩邊都在多邊形內的部分，和下一段的同一個盒相比同樣只准內縮 0～maxShrink"""
    n = len(ps); a = 2 * math.pi / n; c, s = math.cos(a), math.sin(a); out = []; bot = [f['bottom']] + f['tops'][:-1]; prev = {}
    for h, y0, y1 in zip(H / 1000, bot, f['tops']):
        for j in range(n // 2 if n > 4 else 1):
            k = j + n // 2; e = lambda i: h[i % n]; t1 = min((e(j - 1) - e(j) * c) / s, (e(k + 1) - e(k) * c) / s); t0 = -min((e(j + 1) - e(j) * c) / s, (e(k - 1) - e(k) * c) / s); p0, p1 = prev.get(j, (t0, t1)); m = f['maxShrink']; t0, t1 = prev[j] = min(max(t0, p0), p0 + m), max(min(t1, p1), p1 - m); u = np.array([math.cos(ps[j]), -math.sin(ps[j])]); v = np.array([math.sin(ps[j]), math.cos(ps[j])]); m = np.array(f['centre']) + u * (h[j] - h[k]) / 2 + v * (t0 + t1) / 2
            out.append(dict(translation=[round(float(m[0]), 5), round((y0 + y1) / 2, 5), round(float(m[1]), 5)], rotation=[0, round(math.sin(ps[j] / 2), 7), 0, round(math.cos(ps[j] / 2), 7)], scale=[round(float(h[j] + h[k]), 5), round(y1 - y0, 5), round(float(t1 - t0), 5)]))
    return out


# ---------------- 寫檔：只換碰撞節點 ----------------
def cube():
    P, N, I = [], [], []
    for ax in range(3):
        for s in (1, -1): n = np.zeros(3); n[ax] = s; u = np.roll(n, 1) * s; v = np.cross(n, u); k = len(P); P += [(n + a * u + b * v) / 2 for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))]; N += [n] * 4; I += [k, k + 1, k + 2, k, k + 2, k + 3]
    return np.array(P, np.float32), np.array(N, np.float32) + 0, np.array(I, np.uint16).reshape(-1, 1)


def swap(g, b, name, trs, note):
    """拿掉 COL_ 節點與只有它們用到的資料，其餘 bufferView 逐位元組照抄，再加一個共用的單位方塊與新的碰撞節點"""
    g = json.loads(json.dumps(g)); old = [q for q in g['nodes'] if q['name'].upper().startswith('COL_')]; keep = [q for q in g['nodes'] if q not in old]; assert old and not any('children' in q for q in g['nodes']), '只支援沒有階層的節點'
    ms = sorted({q['mesh'] for q in keep}); acc = lambda m: [i for p in g['meshes'][m]['primitives'] for i in [*p['attributes'].values(), p['indices']]]; use = sorted({i for m in ms for i in acc(m)}); vs = sorted({g['accessors'][i]['bufferView'] for i in use} | {i['bufferView'] for i in g['images']}); out = bytearray(); V = []
    def put(d):
        while len(out) % 4: out.append(0)
        V.append(dict(buffer=0, byteOffset=len(out), byteLength=len(d))); out.extend(d); return len(V) - 1
    vm = {}
    for i in vs: vm[i] = put(view(g, b, i)); V[-1].update({k: x for k, x in g['bufferViews'][i].items() if k not in ('buffer', 'byteOffset', 'byteLength')})
    A = [dict(g['accessors'][i], bufferView=vm[g['accessors'][i]['bufferView']]) for i in use]; am = {i: k for k, i in enumerate(use)}; M = []
    for m in ms:
        q = g['meshes'][m]
        for p in q['primitives']: p['attributes'] = {k: am[i] for k, i in p['attributes'].items()}; p['indices'] = am[p['indices']]
        M.append(q)
    for q in keep: q['mesh'] = ms.index(q['mesh'])
    for i in g['images']: i['bufferView'] = vm[i['bufferView']]
    def add(x): A.append(dict(bufferView=put(x.tobytes()), componentType={'float32': 5126, 'uint16': 5123}[x.dtype.name], count=len(x), type={1: 'SCALAR', 3: 'VEC3'}[x.shape[1]], min=x.min(0).tolist(), max=x.max(0).tolist())); return len(A) - 1
    P, N, I = cube(); M.append(dict(name=name, primitives=[dict(attributes=dict(POSITION=add(P), NORMAL=add(N)), indices=add(I), mode=4)])); keep += [dict(name=f'{name}_{i:02d}', mesh=len(M) - 1, **t) for i, t in enumerate(trs)]
    while len(out) % 4: out.append(0)
    g.update(nodes=keep, meshes=M, accessors=A, bufferViews=V, buffers=[dict(byteLength=len(out))], scenes=[dict(nodes=list(range(len(keep))))]); g['asset']['extras'] = dict(collision=note); j = json.dumps(g, separators=(',', ':')).encode(); j += b' ' * (-len(j) % 4)
    return struct.pack('<III', 0x46546C67, 2, 28 + len(j) + len(out)) + struct.pack('<II', len(j), 0x4E4F534A) + j + struct.pack('<II', len(out), 0x4E4942) + bytes(out)


def same(ga, ba, gb, bb):
    """逐項比對可見內容。回傳 {項目: 是否相同}"""
    vis = lambda g: [q for q in g['nodes'] if not q['name'].upper().startswith('COL_')]; A, B = vis(ga), vis(gb); r = {'可見節點名稱與順序': [q['name'] for q in A] == [q['name'] for q in B], '節點變換': [{k: v for k, v in q.items() if k != 'mesh'} for q in A] == [{k: v for k, v in q.items() if k != 'mesh'} for q in B]}
    for p, q in zip(A, B):
        x, y = (g['meshes'][n['mesh']]['primitives'] for g, n in ((ga, p), (gb, q))); r[f"{p['name']} 圖元數與材質"] = [(k.get('material'), k.get('mode'), sorted(k['attributes'])) for k in x] == [(k.get('material'), k.get('mode'), sorted(k['attributes'])) for k in y]
        for u, v in zip(x, y):
            for k in [*u['attributes'], 'index']: i, j = (e['indices'] if k == 'index' else e['attributes'][k] for e in (u, v)); m, n = array(ga, ba, i), array(gb, bb, j); r[f"{p['name']} {k}（{len(m)}）"] = m.dtype == n.dtype and m.shape == n.shape and m.tobytes() == n.tobytes() and ga['accessors'][i].get('normalized') == gb['accessors'][j].get('normalized')
    r['材質定義'] = ga['materials'] == gb['materials']; r['貼圖與取樣器定義'] = (ga['textures'], ga['samplers']) == (gb['textures'], gb['samplers']); r['貼圖位元組'] = [view(ga, ba, i['bufferView']) for i in ga['images']] == [view(gb, bb, i['bufferView']) for i in gb['images']]; return r


def build(cfg, lod):
    L = cfg['lods'][lod]; f = MODELS + L['source']; raw = open(f, 'rb').read(); assert sha(raw) == L['sha256'], f'{f} 和設定檔記錄的不是同一版'
    g, b = load(f); T = triangles(g, b, cfg['bark']); ps, H = fit(T, cfg['fit']); return swap(g, b, cfg['node'], rects(ps, H, cfg['fit']), f"{cfg['id']} {cfg['version']}"), H


def main():
    a = argparse.ArgumentParser(); a.add_argument('config'); a.add_argument('out'); a.add_argument('--check', action='store_true'); a = a.parse_args(); cfg = json.load(open(a.config, encoding='utf-8')); os.makedirs(a.out, exist_ok=True); bad = 0
    for lod, L in cfg['lods'].items():
        d, H = build(cfg, lod); name = cfg['id'] + L['suffix']; f = os.path.join(a.out, name + '.glb'); open(f, 'wb').write(d); src = MODELS + L['source']; r = same(*load(src), *load(f)); side = open(src[:-4] + '.clusters.bin', 'rb').read(); open(f[:-4] + '.clusters.bin', 'wb').write(side); print(f"{name}：碰撞盒 {len(boxes(*load(f)))} 個；各段各方向支撐距離（mm）"); [print('   頂', t, h.tolist()) for t, h in zip(cfg['fit']['tops'], H)]
        print(f"  可見內容比對 {sum(r.values())}/{len(r)} 項相同" + ''.join(f'\n    不同：{k}' for k, v in r.items() if not v)); bad += not all(r.values())
        for n, h in ((name + '.glb', sha(d)), (name + '.clusters.bin', sha(side))): e = cfg.get('expect', {}).get(n); bad += a.check and e != h; print(f"  {n} {h} {'與設定檔相符' if e == h else '設定檔沒有記錄' if e is None else '與設定檔不符'}")
    sys.exit(1 if bad else 0)


if __name__ == '__main__': main()
