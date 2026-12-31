#!/usr/bin/env python3
"""樹幹碰撞盒的幾何量測。只讀 GLB，同檔重跑結果相同。行為量測（玩家實際停在哪裡）要開引擎跑，不在這裡。

用法：python3 docs/walk/tools/tree-g1/collision_measure.py <標籤=GLB 路徑>... [--scale 1.35] [--yaw 40] [--json 輸出.json] [--limits 標籤] [--baseline 標籤]
      --limits：指定的檔（可重複）用 STANDARDS.md 第 5 節的門檻判定；--baseline：指定的檔在 a、b 各帶也不得劣於這一檔。任一不過就以 1 結束

單位公尺。正值才是問題，負值代表另一側有餘裕。高度帶以世界高度計（縮放後再切帶）。
  a  碰撞面在可見幹外多遠：碰撞盒聯集的外緣 → 同高度可見幹面的最短水平距離（隱形牆方向）
  b  可見幹在碰撞外多遠：可見幹外緣 → 同高度碰撞盒聯集的最短水平距離（穿入方向）
  c  盒角到可見幹面的距離：純幾何，藏在聯集裡面的角也算
  e  碰撞底、可見底相對模型原點的高度
  舊 trunk2 的「盒超出」：從樹軸放射、五個高度取最大，只供對照
"""
import argparse, json, math, sys
import numpy as np
from collision import load, boxes, triangles, section, rays

BANDS = {'根頸 0–0.5': (.02, .5), '中段 0.5–1': (.52, .98), '遊玩 1–2': (1., 2.), '2 以上': (2.02, 9.)}; LIMIT = {'根頸 0–0.5': .20, '遊玩 1–2': .10}; AZ = 16; N = 720; STEP = .04


def seg_dist(X, S): a, b = S[:, 0], S[:, 1] - S[:, 0]; k = np.clip(((X[:, None] - a) * b).sum(2) / np.maximum((b * b).sum(1), 1e-18), 0, 1); return np.linalg.norm(X[:, None] - a - k[..., None] * b, axis=2).min(1)


def inside(X, S):
    a, b = S[:, 0], S[:, 1]; h = (a[:, 1] > X[:, None, 1]) != (b[:, 1] > X[:, None, 1]); d = b[:, 1] - a[:, 1]; x = a[:, 0] + (X[:, None, 1] - a[:, 1]) / np.where(d == 0, 1, d) * (b[:, 0] - a[:, 0]); return (h & (X[:, None, 0] < x)).sum(1) % 2 == 1


def to_vis(X, S): return np.where(inside(X, S), -1, 1) * seg_dist(X, S)


def to_box(X, B):
    """到方盒聯集的水平距離；在裡面時是負值（到最深那個盒的邊）"""
    o = np.full(len(X), np.inf)
    for b in B: c, s = math.cos(b['yaw']), math.sin(b['yaw']); d = X - [b['x'], b['z']]; q = np.abs(np.stack([d[:, 0] * c - d[:, 1] * s, d[:, 0] * s + d[:, 1] * c], 1)) - [b['hx'], b['hz']]; o = np.minimum(o, np.linalg.norm(np.maximum(q, 0), axis=1) + np.minimum(q.max(1), 0))
    return o


def corners(b): c, s = math.cos(b['yaw']), math.sin(b['yaw']); return np.array([[b['x'] + p * c + q * s, b['z'] - p * s + q * c] for p, q in ((i * b['hx'], j * b['hz']) for i in (1, -1) for j in (1, -1))])


def edge(B, c):
    """由 c 往外 N 條射線，方盒聯集的外緣"""
    a = np.arange(N) * 2 * math.pi / N; D = np.stack([np.sin(a), np.cos(a)], 1); r = np.zeros(N)
    for b in B:
        k, s = math.cos(b['yaw']), math.sin(b['yaw']); L = lambda v: np.stack([v[..., 0] * k - v[..., 1] * s, v[..., 0] * s + v[..., 1] * k], -1); o, d, h = L(np.asarray(c) - [b['x'], b['z']]), L(D), np.array([b['hx'], b['hz']]);
        if (np.abs(o) > h).any(): continue                               # 不含中心的盒不參與外緣（擬合出來的盒都含中心）
        with np.errstate(divide='ignore'): r = np.maximum(r, np.where(np.abs(d) < 1e-12, np.inf, (np.sign(d) * h - o) / np.where(d == 0, 1, d)).min(1))
    return D * r[:, None] + c


stat = lambda v: dict(max=round(float(np.max(v)), 3), p95=round(float(np.percentile(v, 95)), 3))


def measure(T, B):
    """T：可見幹三角形，B：方盒，同一座標系、樹在原點"""
    out = {}; top = max(b['y1'] for b in B); old = []
    for name, (y0, y1) in BANDS.items():
        ys = np.arange(y0, min(y1, top - .01) + 1e-9, STEP)
        if not len(ys): continue
        a, b, c, az = [], [], [], []
        for y in ys:
            S = section(T, y); C = [q for q in B if q['y0'] <= y <= q['y1']]; m = S.reshape(-1, 2); m = (m.min(0) + m.max(0)) / 2; a.append(to_vis(edge(C, m), S)); b.append(to_box(rays(S, m, N), C)); c.append(to_vis(np.concatenate([corners(q) for q in C]), S).max())
        a, b = np.array(a), np.array(b); w = np.arange(N) * AZ // N; r = dict(heights=[round(float(ys[0]), 2), round(float(ys[-1]), 2)], a=stat(a), b=stat(b), c=dict(max=round(float(max(c)), 3)), azimuth=[dict(deg=k * 360 / AZ, a=stat(a[:, w == k]), b=stat(b[:, w == k])) for k in range(AZ)]); out[name] = r
    for y in (1., 1.25, 1.5, 1.75, 2.):
        C = [q for q in B if q['y0'] <= y <= q['y1']]; o = np.zeros(2); r = np.linalg.norm(edge(C, o), axis=1) - np.linalg.norm(rays(section(T, y), o, N), axis=1); old.append(r.max())
    return dict(bands=out, old=round(float(max(old)), 3), bottom=dict(col=round(min(b['y0'] for b in B), 3), visible=round(float(T[:, :, 1].min()), 3), colTop=round(top, 3)), boxes=len(B))


def ledge(B, r=.3):
    """玩家貼著上段時，中心到下一段的距離再扣掉站立判定半徑（r−2 cm）。>0 才站不上去；另回傳上段比下段外凸多少"""
    tops = sorted({round(b['y1'], 4) for b in B}); gap, over = 9., 0.
    for lo, hi in zip(tops, tops[1:]):
        L, U = ([b for b in B if abs(b['y1'] - t) < 1e-3] for t in (lo, hi)); c = [np.mean([b['x'] for b in U]), np.mean([b['z'] for b in U])]; E = edge(U, c); d = E - c; q = c + d / np.linalg.norm(d, axis=1)[:, None] * (np.linalg.norm(d, axis=1)[:, None] + r * 1.3)
        for _ in range(40):                                              # 沿放射方向二分，找出離上段正好 r 的位置
            k = to_box(q, U) - r; n = (q - c) / np.linalg.norm(q - c, axis=1)[:, None]; q = q - n * k[:, None]
        gap = min(gap, float(to_box(q, L).min()) - (r - .02)); over = max(over, float(to_box(E, L).max()))
    return dict(standGap=round(gap, 4) if gap < 9 else None, overhang=round(over, 4))


def placed(T, B, scale, yaw):
    c, s = math.cos(yaw), math.sin(yaw); R = np.array([[c, 0, s], [0, 1, 0], [-s, 0, c]]) * scale
    return T @ R.T, [dict(x=scale * (b['x'] * c + b['z'] * s), z=scale * (-b['x'] * s + b['z'] * c), hx=b['hx'] * scale, hz=b['hz'] * scale, yaw=b['yaw'] + yaw, y0=b['y0'] * scale, y1=b['y1'] * scale) for b in B]


def main():
    p = argparse.ArgumentParser(); p.add_argument('files', nargs='+'); p.add_argument('--scale', type=float, default=1); p.add_argument('--yaw', type=float, default=0); p.add_argument('--bark', default='broadleaf_bark_a'); p.add_argument('--json'); p.add_argument('--limits', action='append', default=[]); p.add_argument('--baseline'); p = p.parse_args(); R = {}; bad = 0
    print(f'縮放 {p.scale}、yaw {p.yaw}°。格式：最大／p95\n\n| 檔 | 盒數 | 高度帶 | a 碰撞在幹外 | b 幹在碰撞外 | c 盒角 | 門檻 | 判定（a、b） |\n|---|--:|---|--:|--:|--:|--:|---|')
    for f in p.files:
        k, f = f.split('=', 1); g, b = load(f); T, B = placed(triangles(g, b, p.bark), boxes(g, b), p.scale, math.radians(p.yaw)); r = R[k] = measure(T, B) | ledge(B)
        for n, q in r['bands'].items(): l = LIMIT.get(n); no = l is not None and max(q['a']['max'], q['b']['max']) > l; bad += no and k in p.limits; print(f"| {k} | {r['boxes']} | {n} | {q['a']['max']:.3f}／{q['a']['p95']:.3f} | {q['b']['max']:.3f}／{q['b']['p95']:.3f} | {q['c']['max']:.3f} | {'—' if l is None else f'{l:.2f}'} | {'—' if l is None else '**超標**' if no else '達標'} |")
    print('\n| 檔 | 舊「盒超出」 | 碰撞底 | 可見底 | 碰撞頂 | 站立餘裕（>0 站不上盒頂） | 上段外凸 |\n|---|--:|--:|--:|--:|--:|--:|'); [print(f"| {k} | {r['old']:.3f} | {r['bottom']['col']} | {r['bottom']['visible']} | {r['bottom']['colTop']} | {r['standGap'] if r['standGap'] is not None else '單段'} | {r['overhang']} |") for k, r in R.items()]
    if p.baseline:
        z = R[p.baseline]['bands']; print(f'\n| 檔 | 和 {p.baseline} 比，a、b 較差的帶 |\n|---|---|')
        for k, r in R.items():
            if k == p.baseline: continue
            w = [f"{x} {n} {z[n][x]['max']:.3f}→{q[x]['max']:.3f}" for n, q in r['bands'].items() for x in 'ab' if q[x]['max'] > z[n][x]['max'] + 5e-4]; bad += bool(w) and k in p.limits; print(f"| {k} | {'、'.join(w) or '無'} |")
    if p.json: open(p.json, 'w', encoding='utf-8').write(json.dumps(R, ensure_ascii=False, indent=1))
    sys.exit(1 if bad else 0)


if __name__ == '__main__': main()
