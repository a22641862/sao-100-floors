"""室內密度包 v1：產生 assets/goods/density-{shop,weapons,loft}.glb、共用圖集 density-atlas.jpg，並在 assets/goods/SOURCES.json 補記錄。
用法（repo 根目錄）：python3 docs/walk/tools/density-v1/build.py
需要 numpy、Pillow。幾何函式庫與多數圖集筆觸取自同目錄的 goods-v2/build.py；沒有使用生圖模型，只有木紋取自 repo 既有的 assets/street/timber.webp。

三間各一個檔：某一檔讀不到，只有那一間的密度增量退回。圖集是外部檔，三個 GLB 共用一次下載。
節點命名：<件>__<材質>[__tint]，規則同 goods-v2。材質：matte、glaze（陶釉、鐵、銅），都寫 metallicFactor: 0，全部不透明。
座標：公尺、Y 朝上、+Z 朝走道。檯面物件原點在底面中心；掛件（HANG）原點在掛點、往下垂、背面貼 z=0；刀劍原點在護手、刃朝 +y。"""
import hashlib, importlib.util, io, json, pathlib, struct, sys; sys.dont_write_bytecode = True
import numpy as np
from PIL import Image, __version__ as PILV
W = pathlib.Path(__file__).resolve().parents[2]; OUT = W / 'assets/goods'; SEED = 20270103; N = 1024
spec = importlib.util.spec_from_file_location('goods_v2', W / 'tools/goods-v2/build.py'); G = importlib.util.module_from_spec(spec); spec.loader.exec_module(G)
Mesh, merge, rot, uv, hexc, lin, mix, ss, fbm, grid = G.Mesh, G.merge, G.rot, G.uv, G.hexc, G.lin, G.mix, G.ss, G.fbm, G.grid
# 圖集：goods-v2 的版面去掉五種彩色瓶身，空出來的上半部改放這裡用的材質
for i in range(5): del G.AREA[f'glass{i}']
NEW = {'phial': (4, 4, 196, 472), 'steel': (208, 4, 200, 232), 'iron': (208, 244, 200, 232), 'wicker': (416, 4, 200, 232), 'herb': (416, 244, 200, 232), 'ore': (624, 4, 200, 232), 'script': (624, 244, 200, 232), 'china': (832, 4, 184, 112), 'fruit': (832, 124, 184, 112), 'screen': (832, 244, 184, 232)}
OLD = dict(G.AREA); G.AREA.update(NEW)
def metal(rng, w, h, a, b): u, v = grid(w, h); n = fbm(w, h, 5, 4, rng); s = fbm(w, h, 3, 40, rng); img = mix(hexc(a), hexc(b), np.clip(.25 + .5 * n + .3 * (s - .5) + .25 * np.exp(-((u - .35) / .12) ** 2), 0, 1)); return mix(img, hexc('#f4f6f4'), np.exp(-((u - .36) / .03) ** 2) * (.25 + .4 * n))
def wicker(rng, w, h): u, v = grid(w, h); x, y = u * 14, v * 18; r = np.floor(y); t = .5 + .5 * np.sin((x + r) * np.pi); k = np.sin((y % 1) * np.pi) ** .6; img = np.ones((h, w, 3)) * hexc('#d9b47a'); return img * (.42 + .5 * k * (.55 + .45 * t) + .2 * (fbm(w, h, 12, 9, rng) - .5))[..., None]
def herb(rng, w, h): u, v = grid(w, h); n = fbm(w, h, 26, 9, rng, 2); s = fbm(w, h, 9, 5, rng); return np.ones((h, w, 3)) * np.array([.95, 1, .86]) * np.clip(.42 + .75 * (n - .2) + .35 * (s - .5), .2, 1)[..., None]
def rock(rng, w, h): n = fbm(w, h, 9, 10, rng); f = fbm(w, h, 24, 26, rng, 2); img = np.ones((h, w, 3)) * (.50 + .55 * (n - .5) + .18 * (f - .5) + .2)[..., None]; return mix(img, np.array([1, .96, .9]), ss(.66, .74, f) * .5)
def script(rng, w, h):  # 手寫帳頁：只有筆畫，沒有可讀文字
    u, v = grid(w, h); img = np.ones((h, w, 3)) * hexc('#efe2c2') * (.93 + .12 * (fbm(w, h, 5, 5, rng) - .5))[..., None]; ink = hexc('#5b4434')
    for i in range(12): y = .90 - i * .07; e = rng.uniform(.62, .92); wob = .010 * np.sin(u * 150 + i * 2) * (fbm(w, h, 30, 1, rng, 1) > .42); img = mix(img, ink, np.exp(-((v - y - wob) / .0075) ** 2) * (u > .08) * (u < e) * .62)
    return mix(img, hexc('#9c4038'), np.exp(-((u - .80) / .006) ** 2) * .5)
def china(rng, w, h): u, v = grid(w, h); img = np.ones((h, w, 3)) * hexc('#f0eadc') * (.90 + .14 * (fbm(w, h, 5, 4, rng) - .5) + .06 * np.sin(u * 12.6))[..., None]; return mix(img, hexc('#54788a'), np.exp(-((v - .80) / .035) ** 2) * .75)
def fruit(rng, w, h): u, v = grid(w, h); n = fbm(w, h, 10, 3, rng); img = np.ones((h, w, 3)) * (.78 + .35 * (n - .5))[..., None]; return mix(img, np.ones(3), np.exp(-(((u * 2) % 1 - .4) / .10) ** 2 - ((v - .68) / .13) ** 2) * .6)
def screen(rng, w, h):  # 屏風與掛毯的織面：淡底、邊框與枝葉紋，灰階由引擎乘色
    u, v = grid(w, h); img = G.cloth(0, rng, w, h) * np.array([1, .985, .95]); e = np.minimum(np.minimum(u, 1 - u) * w, np.minimum(v, 1 - v) * h); img = mix(img, np.array([.50, .46, .44]), np.exp(-((e - 13) / 2.2) ** 2) * .8); img = mix(img, np.array([.62, .58, .54]), np.exp(-((e - 20) / 1.2) ** 2) * .7); X, Y = (u - .5) * w, v * h; stem = 15 * np.sin(Y / 26); ink = np.array([.50, .52, .48]); k = (Y > 34) * (Y < h - 34); img = mix(img, ink, np.exp(-((X - stem) / 1.8) ** 2) * k * .85)
    for i in range(9):
        y = 44 + i * (h - 92) / 8; s = 1 if i % 2 else -1; a, b = X - 15 * np.sin(y / 26) - s * 21, Y - y - 8; p, q = a * .86 + s * b * .5, -s * a * .5 + b * .86; img = mix(img, ink, ss(1.1, .85, np.sqrt((p / 19) ** 2 + (q / 7.5) ** 2)) * k * .8)
    return img
def atlas():
    T = np.asarray(Image.open(G.TIMBER).convert('RGB')).astype(float) / 255; A = np.ones((N, N, 3)) * .5
    make = {**{f'spine{k}': (lambda r, w, h, k=k: G.spine(k, r, w, h)) for k in range(3)}, **{f'cloth{k}': (lambda r, w, h, k=k: G.cloth(k, r, w, h)) for k in range(2)}, **{f'label{k}': (lambda r, w, h, k=k: G.label(k, r, w, h)) for k in range(2)}, **{n: getattr(G, n) for n in ('leather', 'pages', 'spiral', 'clothside', 'cork', 'twine', 'brass', 'glaze', 'linen')}, 'dark': lambda r, w, h: np.ones((h, w, 3)) * hexc('#2a1c14'), 'wood': lambda r, w, h: T[40:40 + h, 28:28 + w],
        'phial': lambda r, w, h: np.clip(G.glass('#c4c8c4', r, w, h) * 1.06, 0, 1), 'steel': lambda r, w, h: metal(r, w, h, '#555f69', '#98a2aa'), 'iron': lambda r, w, h: metal(r, w, h, '#3c3f46', '#7a7f88'), 'wicker': wicker, 'herb': herb, 'ore': rock, 'script': script, 'china': china, 'fruit': fruit, 'screen': screen}
    for i, (k, (x, y, w, h)) in enumerate(G.AREA.items()): t = make[k](np.random.default_rng([SEED, i]), w, h); A[y - 4:y + h + 4, x - 4:x + w + 4] = np.pad(np.clip(t, 0, 1), ((4, 4), (4, 4), (0, 0)), 'edge')
    b = io.BytesIO(); Image.fromarray((np.clip(A, 0, 1) * 255 + .5).astype(np.uint8)).save(b, 'JPEG', quality=88, subsampling=0, optimize=True); return b.getvalue()

# ---------------------------------------------------------------- 造型輔助
DK, MID, LT = G.DK, G.MID, G.LT; C = lambda h: lin(hexc(h)); ONE = (1, 1, 1); PI = np.pi
class K:  # 一件小物：m 布木紙、t 可染色的 m、g 釉與金屬、gt 可染色的 g
    def __init__(s): s.m, s.t, s.g, s.gt = Mesh(), Mesh(), Mesh(), Mesh()
    def out(s): return {n: q for n, q in (('matte', s.m), ('matte__tint', s.t), ('glaze', s.g), ('glaze__tint', s.gt)) if q.k}
    def put(s, o, R=np.eye(3), at=(0, 0, 0), sc=(1, 1, 1), tint=None):  # 併入另一件；tint 有給就把可染色部分定色
        for a, b in ((s.m, o.m), (s.g, o.g)):
            if b.k: merge(a, b, R, at, sc)
        for a, b, c in ((s.t, o.t, s.m), (s.gt, o.gt, s.g)):
            if b.k: merge(c if tint is not None else a, b, R, at, sc, C(tint) if tint is not None else ONE)
        return s
def tube(m, pts, r, area, seg=6, c=ONE, v=6.):  # 沿折線的圓管；r 可以逐點給
    P = np.asarray(pts, float); r = np.broadcast_to(np.asarray(r, float), (len(P),)); d = np.gradient(P, axis=0); d /= np.linalg.norm(d, axis=1, keepdims=True); up = np.array([0, 0, 1.]) if abs(d[:, 2]).mean() < .8 else np.array([1., 0, 0]); a = np.linspace(0, 2 * PI, seg + 1); rows = []; L = np.r_[0, np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))]
    for p, t, q in zip(P, d, r): x = np.cross(t, up); x /= np.linalg.norm(x); y = np.cross(t, x); rows.append(p + q * (np.cos(a)[:, None] * x + np.sin(a)[:, None] * y))
    Q = np.array(rows); T = uv(area, np.repeat(np.linspace(0, 1, seg + 1)[None], len(P), 0), np.repeat(np.clip(L / max(L[-1], 1e-6) * min(1, L[-1] * v), 0, 1)[:, None], seg + 1, 1)); m.grid(Q, T, c)
    for k, s in ((0, -1), (-1, 1)):  # 兩端封口
        o = Q[k].mean(0)
        for i in range(seg): e = [o, Q[k][i], Q[k][i + 1]]; e = e if s > 0 else [e[0], e[2], e[1]]; m.quad([*e, e[2]], uv(area, [.5] * 4, [.5] * 4), c)
    return m
def plate(m, pts, z0, z1, area, c=ONE, bevel=0., su=None):  # 星形多邊形（xy 逆時針）擠出成板；bevel：正面往內縮出斜邊
    p = np.asarray(pts, float); o = p.mean(0); lo, hi = p.min(0), p.max(0); f = p + (o - p) * bevel; T = lambda q: uv(area, [np.clip((q[0] - lo[0]) / max(hi[0] - lo[0], 1e-6), 0, 1)], [np.clip((q[1] - lo[1]) / max(hi[1] - lo[1], 1e-6), 0, 1)])[0]; z = lambda q, h: [q[0], q[1], h]; n = len(p); zb = z1 - (z1 - z0) * (.5 if bevel else 0)
    for i in range(n):
        a, b = p[i], p[(i + 1) % n]; fa, fb = f[i], f[(i + 1) % n]; m.quad([z(o, z1), z(fa, z1), z(fb, z1), z(fb, z1)], [T(o), T(fa), T(fb), T(fb)], c); m.quad([z(o, z0), z(b, z0), z(a, z0), z(a, z0)], [T(o), T(b), T(a), T(a)], np.asarray(c) * .7)
        m.quad([z(a, z0), z(b, z0), z(b, zb), z(a, zb)], [T(a), T(b), T(b), T(a)], np.asarray(c) * .85)
        if bevel: m.quad([z(a, zb), z(b, zb), z(fb, z1), z(fa, z1)], [T(a), T(b), T(fb), T(fa)], np.asarray(c) * 1.12)
    return m
def ball(m, r, at, area, c=ONE, sq=1., seg=9, rings=5, rng=None, wob=0.):
    f = rng.uniform(0, 6.28, 3) if rng is not None else (0, 0, 0); q = np.linspace(-PI / 2, PI / 2, rings + 1); return m.lathe([(round(float(max(0, r * np.cos(a))), 6), float(r * sq * (1 + np.sin(a)))) for a in q], seg, area, c=c, at=at, wob=(lambda a, y: 1 + wob * (np.sin(a * 2 + f[0]) + .6 * np.sin(a * 3 + f[1] + y * 40))) if wob else None)
def fold(layers, w, d, lift, seed, area='cloth0'):  # 摺布：每層前緣圓角，左右看得到摺層；比 goods-v2 的省面
    rng = np.random.default_rng([SEED, 7, seed]); m = Mesh(); y = 0
    for _ in range(layers):
        h = lift * rng.uniform(.92, 1.08); x0, x1 = -w / 2 + rng.uniform(0, .008), w / 2 - rng.uniform(0, .008); D = d / 2 - rng.uniform(0, .010); r = h / 2; a = np.linspace(-PI / 2, PI / 2, 5); pr = [(D - r + r * np.cos(q), y + r + r * np.sin(q)) for q in a] + [(-D, y + h), (-D, y)]; pr.append(pr[0]); sg = np.linspace(0, 1, len(pr)); P = np.array([[[x, py, pz] for x in (x1, x0)] for pz, py in pr]); m.grid(P, uv(area, np.repeat([[.95, .05]], len(pr), 0), np.repeat(sg[:, None], 2, 1)), flip=True)
        for x, s in ((x1, 1), (x0, -1)):
            q = [[x, y, D - r], [x, y, -D], [x, y + h, -D], [x, y + h, D - r]]; q = q if s > 0 else q[::-1]; t = [(1, 0), (0, 0), (0, .25), (1, .25)]; m.quad(q, uv('clothside', *zip(*(t if s > 0 else t[::-1]))))
        y += h
    return m
def box(m, x, y, z, w, h, d, c=LT, area='wood', bevel=0, skip='', rng=None, scale=.55): return m.box([x - w / 2, y, z - d / 2], [x + w / 2, y + h, z + d / 2], area, c, bevel, rng, scale, skip)
def book(k, colour):
    q = K(); o = BOOK[k]; merge(q.m, o['matte__tint'], tint=C(colour)); merge(q.m, o['matte']); return q
BOOK = [G.book(k) for k in range(3)]; INK = ['#8a4a3c', '#46646a', '#a98448', '#5c6b44', '#6e4a62', '#3f566e']
LAY = np.array([[0, 1, 0], [1, 0, 0], [0, 0, 1]], float) * np.array([[1], [1], [-1]])  # 立著的書放平：書背仍朝 +Z

# ---------------------------------------------------------------- 雜貨與日用品
def ledge(): q = K(); box(q.m, 0, 0, -.005, 1, .014, .25, LT, skip='xX'); box(q.m, 0, -.012, .117, 1, .012, .012, MID, skip='xX'); return q  # 中層板，寬 1，由引擎縮放
def vial(): q = K(); prof = [(0, .001), (.021, 0), (.026, .006), (.026, .052), (.011, .070), (.011, .086), (.015, .088), (.014, .092)]; q.gt.lathe(prof, 9, 'phial', .02, .98); q.m.lathe([(.011, .088), (.0125, .106), (0, .108)], 7, 'cork'); return q
def bottle(): q = K(); q.gt.lathe([(0, .001), (.030, 0), (.036, .007), (.038, .085), (.014, .125), (.0135, .150), (.018, .152), (.017, .158)], 11, 'phial', .02, .98); q.m.lathe([(.013, .154), (.0145, .174), (0, .176)], 7, 'cork'); q.m.lathe([(.014, .128), (.0185, .133), (.014, .138)], 9, 'twine'); return q
def jug(): q = K(); q.gt.lathe([(0, .001), (.045, 0), (.052, .006), (.078, .065), (.074, .115), (.044, .165), (.046, .192), (.055, .205), (.047, .203), (.038, .165), (0, .13)], 14, 'glaze'); a = np.linspace(-1.2, 1.35, 7); tube(q.gt, [[.055 + .052 * np.cos(t), .125 + .055 * np.sin(t), 0] for t in a], .008, 'glaze', 6); return q
def pot(): q = K(); o = G.jar(); merge(q.gt, o['glaze__tint'], scale=(.72, .62, .72)); merge(q.m, o['matte'], scale=(.72, .62, .72)); return q
def tin(): q = K(); box(q.t, 0, 0, 0, .12, .085, .10, ONE, 'leather', .006); box(q.m, 0, .085, 0, .128, .018, .108, MID, bevel=.004); q.m.quad([[-.036, .018, .0508], [.036, .018, .0508], [.036, .070, .0508], [-.036, .070, .0508]], uv('label0', [0, 1, 1, 0], [.1, .1, .95, .95])); return q
def casket(): q = K(); box(q.m, 0, 0, 0, .23, .095, .155, LT, bevel=.005); box(q.m, 0, .095, 0, .24, .045, .165, MID, bevel=.010); [box(q.g, x, 0, .002, .018, .142, .168, ONE, 'brass', scale=3) for x in (-.085, .085)]; box(q.g, 0, .075, .080, .034, .042, .010, ONE, 'brass', scale=3); return q
def pouch(r=.058, h=.13, drop=0.):
    q = K(); f = lambda a, y: 1 + .05 * np.sin(a * 5) * ss(0, h * .7, y) + .04 * np.sin(a * 2 + 1); q.t.lathe([(0, .001), (r * .7, 0), (r, h * .22), (r * .92, h * .45), (r * .42, h * .74), (r * .36, h * .80), (r * .74, h), (r * .74, h), (r * .60, h * .985), (0, h * .86)], 16, 'leather', wob=f); q.m.lathe([(r * .36, h * .74), (r * .52, h * .775), (r * .36, h * .81)], 10, 'twine'); tube(q.m, [[.01, h * .77, r * .45], [.022, h * .60, r * .95], [.016, h * .40, r * 1.10]], .004, 'twine', 5); return q
def coins():
    q = K(); rng = np.random.default_rng([SEED, 20])
    for x, z, n in ((0, 0, 6), (.040, .012, 3), (-.036, .020, 4), (.012, -.038, 2), (.060, -.034, 1), (-.052, -.028, 1), (.030, .055, 1)):
        for i in range(n): merge(q.g, Mesh().lathe([(0, 0), (.0165, 0), (.0175, .0015), (.0165, .0042), (0, .0042)], 7, 'brass', .3, .9), at=(x + rng.uniform(-.002, .002), i * .0042, z + rng.uniform(-.002, .002)))
    return q
def ledger():
    """攤開的帳本：兩頁微拱"""
    q = K(); box(q.m, 0, 0, 0, .40, .012, .27, C('#8a4a3c'), 'leather', skip='y'); n = 7
    for s in (-1, 1):
        x = np.linspace(0, .185, n); y = .014 + .030 * np.sin(np.clip(x / .185, 0, 1) * (PI - .36) + .32) ** .8; P = np.array([[[s * a, b, z] for a, b in zip(x, y)] for z in ((.122, -.122) if s > 0 else (-.122, .122))]); u = x / .185; T = uv('script', np.repeat((u if s > 0 else 1 - u)[None], 2, 0), np.repeat(np.array([[0.], [1.]]) if s > 0 else np.array([[1.], [0.]]), n, 1)); q.m.grid(P, T)
        for z, e in ((.122, 1), (-.122, -1)):
            for i in range(n - 1): a = [[s * x[i], .012, z], [s * x[i + 1], .012, z], [s * x[i + 1], y[i + 1], z], [s * x[i], y[i], z]]; q.m.quad(a if s * e > 0 else a[::-1], uv('pages', [0, .3, .3, 0], [.3, .3, .6, .6]))
    return q
def inkwell():
    q = K(); q.g.lathe([(0, .001), (.030, 0), (.033, .006), (.030, .034), (.017, .042), (.018, .050), (.012, .049), (0, .040)], 12, 'iron'); tube(q.m, [[0, .03, 0], [.022, .10, -.01], [.052, .175, -.024]], [.002, .0025, .001], 'pages', 5)
    for s in (1, -1): q.m.quad([[.018, .085, -.008], [.040, .105, -.014], [.066, .200, -.030], [.034, .160, -.018]][::s], uv('cloth0', [0, 1, 1, 0], [0, 0, 1, 1]))
    return q
def books_flat(seed, n=3):
    q = K(); rng = np.random.default_rng([SEED, 30, seed]); y = 0
    for i in range(n): t, L, d = rng.uniform(.032, .050), rng.uniform(.20, .25), rng.uniform(.16, .19); q.put(book(int(rng.integers(3)), INK[int(rng.integers(6))]), rot('y', rng.uniform(-.14, .14)) @ LAY, (-L / 2, y + t / 2, 0), (t, L, d)); y += t
    return q
def books_row(seed, n=5):
    q = K(); rng = np.random.default_rng([SEED, 31, seed]); ts = rng.uniform(.030, .052, n); x = -ts.sum() / 2
    for i, t in enumerate(ts): h = rng.uniform(.19, .25); last = i == n - 1; q.put(book(int(rng.integers(3)), INK[int(rng.integers(6))]), rot('z', .12) if last else np.eye(3), (x + t / 2 + (.022 if last else 0), .004 if last else 0, 0), (t, h, .18)); x += t + .001
    return q
def scroll(m, L, r=.024, c='#f2e2bc', tie='#9c4038'): m.lathe([(r * .25, .004), (r * .96, 0), (r, .004), (r, L - .004), (r * .96, L), (r * .25, L - .004)], 9, 'pages', c=C(c) * 1.15); m.lathe([(r, L * .46), (r * 1.14, L * .47), (r * 1.14, L * .53), (r, L * .54)], 9, 'cloth0', c=C(tie)); return m
def scrolls():
    q = K(); rng = np.random.default_rng([SEED, 33])
    for x, y in ((-.050, .024), (0, .024), (.050, .024), (-.025, .066), (.025, .066), (0, .108)): merge(q.m, scroll(Mesh(), rng.uniform(.23, .27), tie=['#9c4038', '#46646a', '#a98448'][int(rng.integers(3))]), rot('y', rng.uniform(-.05, .05)) @ rot('x', PI / 2), (x, y, -.125))
    return q
def scroll_jar(): q = K(); merge(q.gt, Mesh().lathe([(0, .001), (.075, 0), (.085, .01), (.100, .12), (.088, .24), (.095, .262), (.084, .260), (.078, .24), (.085, .12), (0, .05)], 16, 'glaze')); [merge(q.m, scroll(Mesh(), L, .021), rot('z', a) @ rot('x', b), (x, .06, z)) for x, z, a, b, L in ((-.03, 0, .13, 0, .36), (.03, .01, -.15, .06, .33), (0, -.03, .03, -.12, .40), (.005, .035, -.04, .14, .30), (-.035, -.03, .2, -.1, .31))]; return q
def rope(): q = K(); rng = np.random.default_rng([SEED, 34]); a = np.linspace(0, 2 * PI * 3.6, 64); R = .088 + .008 * np.sin(a * .7); tube(q.m, np.c_[R * np.cos(a), .016 + a / a[-1] * .062, R * np.sin(a)], .016, 'twine', 6, v=20); return q
def basket(fill=None):
    q = K(); q.t.lathe([(0, .002), (.105, 0), (.118, .008), (.150, .125), (.158, .135), (.150, .145), (.140, .130), (.110, .03), (0, .025)], 18, 'wicker', turns=2); a = np.linspace(0, PI, 11); tube(q.t, [[.148 * np.cos(t), .13 + .135 * np.sin(t), 0] for t in a], .009, 'wicker', 6); rng = np.random.default_rng([SEED, 35])
    if fill == 'fruit':
        for i in range(11): r = .062 if i else 0; b = i * 2.4; ball(q.g, rng.uniform(.030, .036), (r * 1.4 * np.cos(b) * (.6 + .4 * (i % 2)), .075 + (.035 if i % 3 == 0 else 0), r * 1.4 * np.sin(b) * (.6 + .4 * (i % 2))), 'fruit', C(['#c8402e', '#d9a03a', '#8fa23e'][i % 3]), .92, 8, 5)
    if fill == 'bread':
        for x, z, t in ((-.045, 0, .2), (.045, .01, -.3), (0, -.03, 1.3)): merge(q.m, ball(Mesh(), .042, (0, 0, 0), 'cork', C('#f0b878'), .8, 9, 5), rot('y', t), (x, .09, z), (1, 1, 2.3))
    if fill == 'yarn':
        for i, (x, z) in enumerate(((-.05, .02), (.05, .03), (0, -.05), (.01, .02))): ball(q.m, .052, (x, .06 + (.04 if i == 3 else 0), z), 'twine', C(['#c86a5a', '#5f93a0', '#d9b45a', '#8aa05c'][i]), 1, 10, 6)
    return q
def dishes():
    q = K()
    for i in range(5): q.g.lathe([(0, .001), (.050, 0), (.094, .013), (.098, .018), (.092, .017), (.050, .006), (0, .005)], 18, 'china', at=(.001 * (i % 2), i * .0095, 0))
    for i in range(3): q.g.lathe([(0, .001), (.028, 0), (.060, .034), (.064, .046), (.058, .044), (.026, .008), (0, .007)], 16, 'china', at=(0, .050 + i * .017, 0))
    return q
def mug(): q = K(); q.gt.lathe([(0, .001), (.034, 0), (.038, .005), (.040, .085), (.034, .084), (.032, .012), (0, .010)], 12, 'glaze'); tube(q.gt, [[.038 + .026 * np.sin(t), .045 - .028 * np.cos(t), 0] for t in np.linspace(.15, PI - .15, 6)], .006, 'glaze', 5); return q
def bowl(): q = K(); q.m.lathe([(0, .001), (.040, 0), (.046, .008), (.098, .050), (.104, .068), (.096, .067), (.045, .018), (0, .015)], 16, 'wood', c=LT * 1.1); return q
def candle(): q = K(); q.g.lathe([(0, .001), (.055, 0), (.060, .010), (.052, .012), (.020, .008), (.018, .030), (.022, .034), (.014, .034), (0, .030)], 14, 'brass'); q.m.lathe([(0, .03), (.0135, .03), (.0130, .128), (.009, .134), (0, .130)], 9, 'pages', c=(1.15, 1.12, 1.05)); tube(q.g, [[.055 + .018 * np.sin(t), .012 + .018 * (1 - np.cos(t)), 0] for t in np.linspace(0, PI, 6)], .0035, 'brass', 5); tube(q.m, [[0, .130, 0], [.001, .145, 0]], .0016, 'dark', 5); return q
def lamp(): q = K(); q.g.lathe([(0, .001), (.056, 0), (.060, .010), (.026, .026), (.020, .045), (.048, .070), (.052, .092), (.036, .112), (.024, .118), (.024, .128), (.034, .130), (.033, .136), (0, .134)], 16, 'brass'); tube(q.g, [[.05 + .026 * np.sin(t), .080 - .026 * np.cos(t), 0] for t in np.linspace(0, PI, 7)], .0045, 'brass', 5); [tube(q.g, [[.032 * np.cos(a), .134, .032 * np.sin(a)], [.036 * np.cos(a), .175, .036 * np.sin(a)], [.020 * np.cos(a), .230, .020 * np.sin(a)]], .0024, 'brass', 4) for a in (.4, 2.5, 4.6)]; q.g.lathe([(.020, .228), (.026, .232), (.012, .250), (0, .254)], 10, 'brass'); return q  # 火苗由引擎用發光材質畫
def flowers(tall=False):  # 花盆：薰衣草或雛菊
    q = K(); rng = np.random.default_rng([SEED, 36, tall]); s = 1.0; q.g.lathe([(0, .001), (.070 * s, 0), (.095 * s, .12), (.108 * s, .125), (.108 * s, .150), (.096 * s, .150), (.090 * s, .125), (0, .122)], 14, 'glaze', c=C('#c9744a')); H = .34 if tall else .20
    for i in range(22 if tall else 18):
        a = i * 2.4; r = .075 * np.sqrt((i + .5) / 20); h = H * rng.uniform(.75, 1.1); e = [r * np.cos(a) * 2.1, .125 + h, r * np.sin(a) * 2.1]; b = [r * np.cos(a), .125, r * np.sin(a)]; tube(q.m, [b, [(b[0] + e[0]) / 2 * .9, .125 + h * .55, (b[2] + e[2]) / 2 * .9], e], [.004, .003, .002], 'herb', 4, C('#7f9a52'))
        if tall: merge(q.m, Mesh().lathe([(0, 0), (.011, .012), (.013, .035), (.007, .075), (0, .09)], 5, 'herb', c=C('#9a86d8') * 1.5), at=(e[0], e[1] - .04, e[2]))
        else: ball(q.m, .020, (e[0], e[1] - .01, e[2]), 'herb', C(['#e85a50', '#fff4e0', '#f0b848'][i % 3]) * 1.6, .7, 6, 3)
        if i % 2: ball(q.m, .034, (b[0] * 1.7, .135 + .03 * (i % 3), b[2] * 1.7), 'herb', C('#6f8f46'), .55, 5, 3)
    return q
def plant():  # 大盆栽：落地用
    q = K(); rng = np.random.default_rng([SEED, 37]); q.g.lathe([(0, .002), (.13, 0), (.19, .26), (.215, .27), (.215, .32), (.19, .32), (.18, .27), (0, .265)], 18, 'glaze', c=C('#b9683f'))
    for i in range(30): a = i * 2.4; t = rng.uniform(.12, .95); L = rng.uniform(.55, .85); e = np.array([np.cos(a) * t * .36, .27 + L * (1 - .35 * t), np.sin(a) * t * .36]); b = np.array([np.cos(a) * .05, .27, np.sin(a) * .05]); n = np.array([-np.sin(a), 0, np.cos(a)]) * .045; md = (b + e) / 2 + [0, .08, 0]; [q.m.grid(np.array([[b - n * .2, b + n * .2], [md - n, md + n], [e - n * .1, e + n * .1]])[:, ::s], uv('herb', [[.3, .7]] * 3, [[0, 0], [.5, .5], [1, 1]]), C('#7fa04e') * rng.uniform(.8, 1.25)) for s in (1, -1)]
    return q
def herbs(seed):  # 倒掛的乾草束：麻繩紮口，莖葉往下散開
    q = K(); rng = np.random.default_rng([SEED, 38, seed]); tube(q.m, [[0, 0, .05], [0, -.07, .05]], .0035, 'twine', 5); q.m.lathe([(.016, -.105), (.024, -.095), (.024, -.075), (.014, -.066)], 9, 'twine', at=(0, 0, .05))
    for i in range(13): a = i * 2.4; t = np.sqrt((i + .5) / 13); L = rng.uniform(.24, .33); d = np.array([np.cos(a) * t * .085, 0, np.sin(a) * t * .055]); w = rng.uniform(.018, .026); P = np.array([.0, -.07, .05]); tube(q.t, [P + d * .12, P + d * .6 + [0, -L * .35, 0], P + d + [0, -L * .72, 0], P + d * 1.12 + [0, -L, 0]], [.004, w * .7, w, .003], 'herb', 5, ONE * np.array(rng.uniform(.75, 1.2)), v=4)
    return q
def garlic():
    q = K(); rng = np.random.default_rng([SEED, 39]); tube(q.m, [[0, 0, .05], [0, -.42, .05]], .007, 'twine', 5)
    for i in range(10): a = i * 2.3; ball(q.t, .030, (np.cos(a) * .035, -.10 - i * .035 - .03, .055 + np.sin(a) * .025), 'fruit', ONE * np.array(rng.uniform(.85, 1.1)), .95, 7, 4)
    return q
def rail(): q = K(); box(q.m, 0, -.045, .014, 1, .09, .028, MID, skip='xXz'); return q  # 掛物木條，寬 1，由引擎縮放；掛勾另放 peg
def peg(): q = K(); tube(q.g, [[0, .012, .02], [0, .006, .052], [0, .0, .062], [0, .014, .070]], .005, 'iron', 5); return q
def handle(q, y0, y1, r=.013, c=LT): q.m.lathe([(0, y0), (r * .9, y0), (r, y0 + .015), (r * .85, (y0 + y1) / 2), (r, y1)], 8, 'wood', c=c, at=(0, 0, .035)); return q
def sickle(): q = K(); handle(q, -.42, -.26); a = np.linspace(-.6, 2.35, 10); ce = np.array([.10, -.165]); o = np.array([[ce[0] - .115 * np.cos(t), ce[1] - .02 + .125 * np.sin(t)] for t in a]); w = np.linspace(.030, .004, 10)[:, None]; n = (ce - o) / np.linalg.norm(ce - o, axis=1)[:, None]; i = o + n * w; z = lambda p, h: np.c_[p, np.full(len(p), h)]; u = np.linspace(0, 1, 10); T = uv('steel', np.stack([u, u]), np.stack([u * 0, u * 0 + 1])); [q.g.grid(np.stack([z(o, h), z(i, h)])[::s], T) for h, s in ((.040, -1), (.034, 1))]; tube(q.m, [[0, 0, .03], [0, -.03, .035]], .003, 'twine', 4); return q
def hatchet(): q = K(); handle(q, -.46, -.02); plate(q.g, [[-.022, -.115], [.022, -.115], [.085, -.145], [.100, -.085], [.085, -.030], [.022, -.055], [-.022, -.055]], .018, .052, 'steel', bevel=.12); return q
def trowel(): q = K(); handle(q, -.16, -.03); tube(q.g, [[0, -.16, .035], [0, -.21, .030]], .005, 'iron', 5); plate(q.g, [[-.040, -.21], [0, -.355], [.040, -.21], [.022, -.195], [-.022, -.195]], .028, .034, 'steel'); return q
def ladle(): q = K(); tube(q.g, [[0, .0, .02], [0, -.02, .03], [0, -.30, .03]], [.004, .006, .005], 'iron', 6); q.g.lathe([(0, 0), (.030, .004), (.046, .030), (.042, .032), (.026, .010), (0, .007)], 12, 'steel', at=(0, -.335, .05)); return q
def pan(): q = K(); tube(q.g, [[0, 0, .02], [0, -.18, .022]], [.007, .010], 'iron', 6); merge(q.g, Mesh().lathe([(0, 0), (.095, 0), (.115, .030), (.110, .031), (.092, .008), (0, .007)], 18, 'iron'), rot('x', PI / 2), (0, -.285, .012)); return q
def shears(): q = K(); [merge(q.g, plate(Mesh(), [[-.010, 0], [.012, 0], [.006, .19], [0, .20]], 0, .006, 'steel'), rot('z', PI + s * .13), (0, -.13, .025 + .007 * (s > 0))) for s in (1, -1)]; [tube(q.g, [[s * .028 + .026 * np.cos(t), -.055 + .034 * np.sin(t), .03] for t in np.linspace(0, 2 * PI, 10)], .0055, 'iron', 5) for s in (1, -1)]; return q
def hammer(): q = K(); handle(q, -.36, -.05); box(q.g, 0, -.10, .035, .13, .05, .05, ONE, 'iron', .006); return q
def tongs(): q = K(); [tube(q.g, [[s * .030, -.02, .03], [s * .024, -.26, .03], [-s * .012, -.34, .03 + .004 * s], [-s * .028, -.40, .03], [-s * .004, -.48, .03]], .007, 'iron', 5) for s in (1, -1)]; return q
def saw(): q = K(); plate(q.g, [[-.035, -.48], [.028, -.50], [.050, -.14], [-.045, -.14]], .024, .030, 'steel'); plate(q.m, [[-.055, -.15], [.055, -.15], [.050, -.02], [.012, 0], [-.045, -.03]], .016, .038, 'wood', LT, .15); return q
def satchel(): q = K(); box(q.t, 0, 0, 0, .30, .21, .09, ONE, 'leather', .016, scale=2.2); box(q.t, 0, .105, .047, .305, .118, .014, np.array([.82] * 3), 'leather', .006, scale=2.2); box(q.g, 0, .088, .054, .034, .044, .010, ONE, 'brass', scale=3); tube(q.t, [[.08 * np.cos(t), .205 + .055 * np.sin(t), 0] for t in np.linspace(0, PI, 8)], .009, 'leather', 6, (.8, .8, .8)); return q
def rucksack(): q = K(); f = lambda a, y: 1 + .05 * np.sin(a * 2 + .6) + .03 * np.sin(a * 6); merge(q.t, Mesh().lathe([(0, .002), (.13, 0), (.165, .05), (.16, .26), (.12, .36), (.05, .40), (0, .405)], 16, 'leather', wob=f), scale=(1, 1, .75)); merge(q.m, Mesh().lathe([(0, 0), (.055, 0), (.058, .01), (.058, .33), (.055, .34), (0, .34)], 12, 'cloth1', c=C('#a8835a')), rot('z', PI / 2), (.17, .425, 0)); box(q.t, 0, .05, .115, .17, .14, .05, np.array([.85] * 3), 'leather', .012, scale=2); box(q.g, 0, .14, .14, .03, .035, .010, ONE, 'brass', scale=3); return q

# ---------------------------------------------------------------- 地面堆疊
def sack(openm=False):
    q = K(); f = lambda a, y: 1 + .045 * np.sin(a * 2 + .7) + .03 * np.sin(a * 5 + y * 9) + .05 * np.sin(a * 9) * ss(.30, .46, y)
    if openm: q.t.lathe([(0, .003), (.17, 0), (.22, .06), (.225, .22), (.19, .36), (.205, .40), (.215, .43), (.19, .44), (.17, .40), (.17, .36)], 20, 'linen', wob=f); q.m.lathe([(.18, .345), (.12, .375), (.05, .395), (0, .40)], 16, 'cork', c=C('#f0cf8a'), wob=f)
    else: q.t.lathe([(0, .003), (.17, 0), (.225, .07), (.22, .22), (.15, .38), (.060, .445), (.052, .462), (.105, .535), (.105, .535), (.085, .530), (0, .49)], 20, 'linen', wob=f); q.m.lathe([(.055, .438), (.072, .452), (.055, .468)], 12, 'twine')
    return q
def crate(s=.46, h=.34, fill=None):
    q = K(); rng = np.random.default_rng([SEED, 50]); t = .022
    for i in range(3):
        y = .012 + i * h / 3; H = h / 3 - .010; c = LT * rng.uniform(.82, 1.05); [box(q.m, 0, y, z * (s / 2 - t / 2), s - .01, H, t, c, rng=rng) for z in (1, -1)]; [box(q.m, x * (s / 2 - t / 2), y, 0, t, H, s - .05, c, rng=rng) for x in (1, -1)]
    [box(q.m, x * (s / 2 - .012), 0, z * (s / 2 - .012), .045, h + .012, .045, MID, rng=rng) for x in (1, -1) for z in (1, -1)]; box(q.m, 0, h * .55 if fill else h - .02, 0, s - .05, .02, s - .05, C('#c9ad74') if fill else LT, 'twine' if fill else 'wood', rng=rng, scale=2)
    if fill == 'fruit': [ball(q.g, .042, ((i % 5 - 2) * .078 + rng.uniform(-.01, .01), h * .60 + rng.uniform(0, .05), (i // 5 - 2) * .078), 'fruit', C(['#c8402e', '#d9843a', '#d9b03a'][(i * 7) % 3 if i % 4 else 0]), .92, 7, 4) for i in range(25)]
    if fill == 'bottles': [q.put(bottle(), at=((i % 4 - 1.5) * .098, h * .58, (i // 4 - 1) * .115), sc=(1.1, 1.1, 1.1), tint=['#b8283c', '#1f8f86', '#d0922c', '#5f8a4a', '#7378b8'][(i * 3) % 5]) for i in range(12)]
    if fill == 'coal': [ball(q.m, rng.uniform(.04, .055), ((i % 5 - 2) * .075, h * .55 + rng.uniform(0, .07), (i // 5 - 2) * .075), 'ore', C('#3c3a3e'), .8, 6, 3, rng, .10) for i in range(25)]
    if fill == 'ore': [ball(q.m, rng.uniform(.045, .065), ((i % 4 - 1.5) * .092, h * .55 + rng.uniform(0, .06), (i // 4 - 1.5) * .092), 'ore', C(['#a8705a', '#8c8a94', '#b08a5a'][i % 3]), .8, 6, 3, rng, .12) for i in range(16)]
    return q
def staves(r, h): q = K(); q.m.lathe([(0, .002), (r * .82, 0), (r * .97, h * .25), (r, h * .5), (r * .97, h * .75), (r * .84, h), (r * .75, h), (r * .75, h - .03), (0, h - .03)], 16, 'wood', c=LT, turns=3); [q.g.lathe([(r * k, y * h), (r * k + .007, y * h + .003), (r * k + .007, y * h + .030), (r * k, y * h + .033)], 16, 'iron') for y, k in ((.07, .875), (.30, .985), (.64, .985), (.87, .88))]; return q
def keg(): return staves(.21, .58)
def keg_side():  # 橫放的小酒桶，含木架與木栓
    q = K(); q.put(staves(.19, .50), rot('x', PI / 2), (0, .25, -.25)); [box(q.m, 0, 0, z, .36, .09, .06, MID) for z in (-.14, .14)]; merge(q.g, Mesh().lathe([(0, 0), (.014, 0), (.012, .05), (.018, .06), (0, .07)], 8, 'brass'), rot('x', PI / 2), (0, .15, .22)); return q
def bucket(): q = K(); q.m.lathe([(0, .002), (.115, 0), (.150, .26), (.138, .26), (.108, .03), (0, .03)], 16, 'wood', c=LT, turns=3); [q.g.lathe([(r, y), (r + .006, y + .003), (r + .007, y + .025), (r + .002, y + .027)], 16, 'iron') for y, r in ((.04, .121), (.19, .142))]; tube(q.g, [[.145 * np.cos(t), .245 + .13 * np.sin(t), .02] for t in np.linspace(0, PI, 9)], .005, 'iron', 5); return q
def broom(): q = K(); tube(q.m, [[0, .30, 0], [0, 1.38, 0]], .013, 'wood', 7, LT); q.t.lathe([(0, 0), (.095, .002), (.080, .16), (.030, .32), (.018, .36), (0, .365)], 12, 'twine'); q.m.lathe([(.033, .27), (.046, .285), (.030, .30)], 10, 'cloth0', c=C('#9c4038')); return q
def rollcloth(): q = K(); merge(q.t, Mesh().lathe([(0, 0), (.066, 0), (.070, .01), (.070, .84), (.066, .85), (0, .85)], 14, 'cloth1')); q.m.lathe([(.070, .40), (.075, .41), (.075, .43), (.070, .44)], 14, 'twine'); return q  # 立著的布匹

# ---------------------------------------------------------------- 武器與鍛冶
def hilt(q, style, grip, g='iron'):
    a = g; W2 = (.105, .125, .055, .085)[style]
    if style == 2: q.g.lathe([(.012, -.05), (.050, -.03), (.056, .0), (.046, .0), (.012, -.03)], 12, a)
    else: tube(q.g, [[-W2, .018 if style != 3 else -.03, 0], [-W2 * .6, 0, 0], [0, -.004, 0], [W2 * .6, 0, 0], [W2, .018 if style != 3 else .03, 0]], [.012, .010, .014, .010, .012], a, 6)
    q.m.lathe([(0, -.195), (.015, -.195), (.0175, -.12), (.014, -.02), (.014, -.01)], 8, 'leather', c=C(grip)); ball(q.g, .022, (0, -.235, 0), a, seg=8, rings=4)
def blade(kind):
    """0 長劍 1 闊劍 2 細劍 3 彎刀 4 短劍：刃面中央起脊、根部帶血槽色差"""
    q = K(); L, w = ((.80, .026), (.72, .044), (.86, .013), (.72, .030), (.34, .021))[kind]; n = 9; t = np.linspace(0, 1, n); hw = w * np.where(t < .86, 1 - .12 * t, np.clip((1 - t) / .14, 0, 1) ** .7 * .9); cx = (.10 * t ** 2 if kind == 3 else 0 * t); y = t * L; h = .0065 * np.where(t < .9, 1, (1 - t) / .1) + .0004
    for s in (1, -1):
        for e in (1, -1): A = np.stack([cx, y, s * h], -1); B = np.stack([cx + e * hw, y, 0 * y], -1); P = np.stack([A, B], 1); flip = (s * e) < 0; q.g.grid(P[:, ::-1] if flip else P, uv('steel', np.repeat([[.30, .9 if e > 0 else .05]], n, 0)[:, ::-1] if flip else np.repeat([[.30, .9 if e > 0 else .05]], n, 0), np.stack([t, t], 1)), np.array([1, 1, 1]) * (1.08 if e > 0 else .86))
    hilt(q, {4: 0}.get(kind, kind), ['#6a3f2c', '#34454c', '#5a2f33', '#7a5a34', '#4a5a3a'][kind], 'brass' if kind in (1, 2, 4) else 'iron'); return q
def sheathed(): q = K(); box(q.t, 0, 0, 0, .062, .74, .022, ONE, 'leather', .006, scale=1.3); box(q.g, 0, .0, .0, .068, .075, .028, ONE, 'brass', scale=2); box(q.g, 0, .68, .0, .068, .05, .028, ONE, 'brass', scale=2); o = K(); hilt(o, 0, '#34454c', 'brass'); q.put(o, rot('z', PI), (0, .75, 0)); return q  # 刀尖朝下、柄在上
def pole(q, L, c=MID): tube(q.m, [[0, 0, 0], [0, L * .5, 0], [0, L, 0]], .0165, 'wood', 8, c); q.g.lathe([(0, 0), (.018, .002), (.020, .05), (.0165, .055)], 8, 'iron'); return q
def spear(k=0): q = pole(K(), 1.62 + .1 * k, [MID, LT, DK][k]); H = 1.60 + .1 * k; q.g.lathe([(.018, H - .05), (.024, H - .03), (.018, H + .03)], 8, 'brass' if k else 'iron'); s = [(.034, .26), (.052, .22), (.026, .34)][k]; [merge(q.g, plate(Mesh(), [[-.010, 0], [.010, 0], [s[0], s[1] * .35], [0, s[1]], [-s[0], s[1] * .35]], 0, .008, 'steel', bevel=.3), rot('y', r), (0, H, 0)) for r in (0, PI)]; q.m.lathe([(.017, H - .16), (.030, H - .13), (.034, H - .08), (.018, H - .05)], 9, 'cloth0', c=C(['#9c4038', '#46646a', '#a98448'][k])); return q
def axe(): q = K(); tube(q.m, [[0, 0, 0], [0, .78, 0]], .016, 'wood', 8, MID); [plate(q.g, [[s * .012, .60], [s * .07, .56], [s * .155, .50], [s * .175, .65], [s * .155, .80], [s * .07, .73], [s * .012, .70]][::s], -.012, .012, 'steel', bevel=.06) for s in (1, -1)]; q.g.lathe([(.020, .57), (.026, .58), (.026, .73), (.014, .76), (0, .80)], 8, 'iron'); q.m.lathe([(.017, .05), (.021, .06), (.021, .24), (.017, .25)], 8, 'leather', c=C('#6a3f2c')); return q
def mace(): q = K(); tube(q.g, [[0, 0, 0], [0, .62, 0]], .012, 'iron', 8); q.m.lathe([(.013, .03), (.018, .04), (.018, .18), (.013, .19)], 8, 'leather', c=C('#34454c')); ball(q.g, .045, (0, .58, 0), 'steel', seg=8); [merge(q.g, plate(Mesh(), [[.02, -.055], [.075, -.02], [.075, .03], [.02, .06]], -.006, .006, 'steel'), rot('y', i * PI / 3), (0, .625, 0)) for i in range(6)]; return q
def shield(k):
    """掛盾：背面貼 z=0。0 圓木盾 1 鳶形 2 鐵圓盾"""
    q = K()
    if k == 1:
        p = [[.19, .20], [0, .235], [-.19, .20], [-.20, .02], [-.13, -.17], [0, -.32], [.13, -.17], [.20, .02]]; plate(q.g, [[x * 1.07, y * 1.06] for x, y in p], .01, .035, 'iron'); plate(q.t, p, .02, .062, 'screen', bevel=.25); ball(q.g, .030, (0, -.01, .045), 'brass'); return q
    o = K()
    if k == 0: o.t.lathe([(0, .0), (.27, 0), (.28, .012), (.20, .045), (.10, .058), (0, .060)][1:], 22, 'wood', turns=2); o.g.lathe([(.262, .012), (.29, .006), (.292, .028), (.262, .032)], 22, 'iron'); o.g.lathe([(.085, .052), (.075, .085), (.03, .110), (0, .114)], 14, 'brass'); [ball(o.g, .012, (.235 * np.cos(a), .020, .235 * np.sin(a)), 'brass', seg=6, rings=3) for a in np.arange(8) * PI / 4]
    else: o.g.lathe([(.20, 0), (.215, .006), (.20, .025), (.11, .060), (0, .070)], 20, 'steel'); o.g.lathe([(.055, .062), (.045, .095), (0, .108)], 12, 'brass')
    return q.put(o, rot('x', PI / 2), (0, 0, 0))
def helmet(): q = K(); q.g.lathe([(.105, 0), (.112, .005), (.116, .09), (.108, .16), (.075, .215), (.030, .238), (0, .242)], 18, 'steel', wob=lambda a, y: 1 + .10 * np.abs(np.sin(a))); q.g.lathe([(.126, .085), (.130, .090), (.130, .112), (.124, .117)], 18, 'brass', wob=lambda a, y: 1 + .08 * np.abs(np.sin(a))); box(q.g, 0, .012, .118, .020, .11, .014, ONE, 'brass', scale=2); [box(q.m, s * .045, .062, .112, .055, .014, .014, ONE, 'dark') for s in (1, -1)]; box(q.g, 0, .13, -.002, .016, .125, .17, np.array([.9] * 3), 'iron', .004, scale=2); return q
def gauntlets(): q = K(); [q.put(_gaunt(), rot('y', s * .22), (s * .075, 0, 0)) for s in (1, -1)]; return q
def _gaunt(): q = K(); merge(q.g, Mesh().lathe([(.060, 0), (.064, .004), (.046, .12), (.040, .14), (.040, .145), (.046, .165), (.042, .215), (.030, .245), (0, .25)], 12, 'steel'), scale=(1, 1, .8)); q.g.lathe([(.047, .118), (.052, .124), (.045, .134)], 12, 'brass'); q.m.lathe([(.055, .006), (.03, .012), (0, .012)], 10, 'dark'); return q
def cuirass(): q = K(); merge(q.g, Mesh().lathe([(.155, 0), (.165, .01), (.145, .10), (.175, .26), (.180, .36), (.150, .45), (.085, .485), (.080, .50), (.070, .49), (0, .44)], 20, 'steel'), scale=(1, 1, .68)); merge(q.g, Mesh().lathe([(.150, .085), (.160, .095), (.160, .118), (.148, .128)], 20, 'brass'), scale=(1, 1, .68)); [merge(q.g, Mesh().lathe([(.095, 0), (.090, .05), (.05, .09), (0, .10)], 12, 'iron'), rot('z', -s * .5), (s * .175, .36, 0), (1, 1, .9)) for s in (1, -1)]; tube(q.m, [[0, -.16, 0], [0, .02, 0]], .022, 'wood', 8, MID); box(q.m, 0, -.18, 0, .26, .025, .20, MID, bevel=.006); return {k: Mesh_shift(v, .18) for k, v in q.out().items()}
def Mesh_shift(m, dy): o = Mesh(); return merge(o, m, at=(0, dy, 0))
def ingots(k=0):
    q = K(); c = [ONE, C('#f0b070') * 1.2, np.array([.62] * 3)][k]; area = ['steel', 'brass', 'iron'][k]; rng = np.random.default_rng([SEED, 60])
    for y, xs in ((0, (-.075, 0, .075)), (.036, (-.037, .037)), (.072, (0,))):
        for x in xs: P = lambda w, d, h: [[-w, h, d], [w, h, d], [w, h, -d], [-w, h, -d]]; A, B = P(.034, .095, 0), P(.025, .083, .034); R = rot('y', rng.uniform(-.05, .05)); A, B = [np.array(v) @ R.T + [x, y, 0] for v in (A, B)]; [q.g.quad([A[i], A[(i + 1) % 4], B[(i + 1) % 4], B[i]], uv(area, [.1, .7, .7, .1], [.2, .2, .4, .4]), np.asarray(c) * (.9 if i % 2 else 1)) for i in range(4)]; q.g.quad(B, uv(area, [.1, .8, .8, .1], [.5, .5, .8, .8]), np.asarray(c) * 1.1)
    return q
def ore(k=0): q = K(); rng = np.random.default_rng([SEED, 61, k]); [ball(q.m, rng.uniform(.055, .095), (np.cos(i * 2.4) * .055 * np.sqrt(i), 0 if i < 8 else .085, np.sin(i * 2.4) * .050 * np.sqrt(i)) if i < 8 else (np.cos(i * 2.1) * .06, .08, np.sin(i * 2.1) * .06), 'ore', C([['#a8705a', '#8c6a5a', '#b88a6a'], ['#3c3a3e', '#4a474c', '#302e33'], ['#8c929c', '#a4a8ae', '#767c88']][k][i % 3]), .78, 7, 4, rng, .11) for i in range(11)]; return q
def billets(): q = K(); rng = np.random.default_rng([SEED, 62]); [box(q.g, (i % 4 - 1.5) * .034 + (i // 4) * .008, (i // 4) * .028, rng.uniform(-.02, .02), .026, .026, .62, np.array([1, .9, .84]) * rng.uniform(.8, 1.1), 'iron', scale=1.4, rng=rng) for i in range(9)]; [box(q.m, 0, -.0, z, .15, .060, .012, ONE, 'twine') for z in (-.17, .17)]; return q  # 鐵條捆（沿 z）
def blank(): q = K(); plate(q.g, [[-.022, 0], [.022, 0], [.026, .48], [0, .60], [-.026, .48]], 0, .010, 'iron', np.array([1.15, 1.0, .92]), .12); box(q.g, 0, -.13, .005, .018, .13, .008, np.array([.9, .8, .75]), 'iron', scale=2); return {k: merge(Mesh(), v, rot('x', -PI / 2), (0, 0, .24)) for k, v in q.out().items()}  # 未開鋒的劍坯，平放、尖朝 -z
def whetstone(): q = K(); box(q.m, 0, 0, 0, .09, .018, .24, MID); box(q.m, 0, .018, 0, .060, .030, .19, C('#b9b4a8') * 1.3, 'ore', .004, scale=2); return q
def straps(): q = K(); [merge(q.t, Mesh().lathe([(.010, 0), (r, 0), (r * 1.01, .018), (r, .036), (.010, .036)], 14, 'leather'), at=(x, 0, z)) for r, x, z in ((.046, -.05, 0), (.038, .042, .025), (.034, .030, -.052))]; merge(q.t, Mesh().lathe([(.010, 0), (.04, 0), (.04, .034), (.010, .034)], 14, 'leather', c=(.8, .8, .8)), at=(-.02, .036, .005)); return q
def chain(): q = K(); [merge(q.g, tube(Mesh(), [[.020 * np.cos(t), .032 * np.sin(t), 0] for t in np.linspace(0, 2 * PI, 9)], .0055, 'iron', 5), rot('y', PI / 2 * (i % 2)), (0, -.03 - i * .048, .035)) for i in range(9)]; return q
def tray(): q = K(); box(q.m, 0, 0, 0, .28, .010, .18, LT); [box(q.m, 0, .0, z, .28, .032, .010, MID) for z in (-.085, .085)]; [box(q.m, x, .0, 0, .010, .032, .18, MID) for x in (-.135, 0, .135)]; rng = np.random.default_rng([SEED, 63]); [ball(q.g, .010, (rng.uniform(-.12, -.015), .010, rng.uniform(-.07, .07)), 'brass', seg=5, rings=3) for _ in range(16)]; [box(q.g, rng.uniform(.03, .115), .011, rng.uniform(-.05, .05), .008, .007, .045, ONE, 'iron', scale=3) for _ in range(10)]; return q  # 鉚釘與鐵釘
def quiver(): q = K(); q.t.lathe([(0, .002), (.055, 0), (.062, .01), (.070, .44), (.060, .44), (.055, .30), (0, .28)], 12, 'leather'); q.g.lathe([(.070, .40), (.075, .405), (.075, .435), (.070, .44)], 12, 'brass'); rng = np.random.default_rng([SEED, 64]); [(tube(q.m, [[a, .25, b], [a * 1.5, .66, b * 1.5]], .004, 'wood', 4, LT), [q.m.quad([[a * 1.45 + s * .018, .58, b * 1.45], [a * 1.45 - s * .018, .58, b * 1.45], [a * 1.5 - s * .014, .66, b * 1.5], [a * 1.5 + s * .014, .66, b * 1.5]], uv('cloth0', [0, 1, 1, 0], [0, 0, 1, 1]), C('#c86a5a')) for s in (1, -1)]) for a, b in [(r * np.cos(i * 2.4), r * np.sin(i * 2.4)) for i, r in enumerate(np.linspace(.005, .042, 9))]]; return q
def hide(): q = K(); merge(q.t, Mesh().lathe([(.010, 0), (.062, 0), (.066, .02), (.066, .48), (.062, .50), (.010, .50)], 14, 'leather'), rot('x', PI / 2), (0, .066, -.25)); [merge(q.m, Mesh().lathe([(.066, 0), (.071, .004), (.071, .014), (.066, .018)], 12, 'twine'), rot('x', PI / 2), (0, .066, z)) for z in (-.14, .12)]; return q  # 皮革捲，軸沿 z
def oilcan(): q = K(); q.g.lathe([(0, .001), (.045, 0), (.050, .008), (.046, .060), (.012, .085), (.010, .10), (.006, .15), (0, .15)], 12, 'brass'); return q

# ---------------------------------------------------------------- 客房
def panel3():
    """三摺屏風：寬約 1.5、高 1.7，鋸齒站立。布面可染色，正反兩面都有"""
    q = K(); w = .52; a = .42; x = -1.5 * w * np.cos(a); H = 1.68
    for i in range(3):
        o = K(); s = 1 if i % 2 else -1; [box(o.m, e * (w / 2 - .018), .0, 0, .036, H, .030, MID, bevel=.004) for e in (1, -1)]; [box(o.m, 0, y, 0, w - .07, h, .026, MID) for y, h in ((.10, .045), (.52, .04), (H - .06, .05))]; box(o.m, 0, .145, 0, w - .07, .375, .012, LT)
        for e in (1, -1): X = (w / 2 - .034) * e; o.t.quad([[-X, .56, e * .004], [X, .56, e * .004], [X, H - .06, e * .004], [-X, H - .06, e * .004]], uv('screen', [0, 1, 1, 0], [0, 0, 1, 1]))
        q.put(o, rot('y', s * a), (x + w * np.cos(a) / 2, 0, 0)); x += w * np.cos(a)
    return q
def lowcase():
    """矮櫃：寬 1.2、高 .82、深 .38，兩面都看得到。上層格架放書與籃，下層兩扇門"""
    q = K(); w, d, H = 1.2, .38, .82; box(q.m, 0, 0, 0, w - .04, .06, d - .04, DK); [box(q.m, x, .06, 0, .035, H - .10, d, MID) for x in (-w / 2 + .018, 0, w / 2 - .018)]; box(q.m, 0, .06, 0, w - .06, .025, d - .01, MID); box(q.m, 0, .42, 0, w - .06, .025, d - .01, MID); box(q.m, 0, H - .04, 0, w + .05, .04, d + .05, LT, bevel=.008); box(q.m, 0, .08, -d / 2 + .012, w - .06, H - .12, .015, DK)
    for s in (-1, 1): X = s * w / 4; box(q.m, X, .09, d / 2 - .012, w / 2 - .05, .325, .020, LT, bevel=.010); merge(q.g, ball(Mesh(), .014, (0, 0, 0), 'brass', seg=8), at=(X - s * .20, .25, d / 2 + .008))
    q.put(books_row(7, 7), at=(-.36, .445, .03), sc=(1, 1.15, 1)); q.put(books_flat(3), at=(-.10, .445, .03), sc=(.8, 1, 1)); q.put(basket('yarn'), at=(.17, .445, .0), sc=(.9, .9, .9), tint='#ffffff'); q.put(casket(), at=(.43, .445, .03)); return q
def trunk(): q = K(); w, d = .78, .44; box(q.m, 0, .0, 0, w, .28, d, LT, bevel=.008); a = np.linspace(0, PI, 9); z, y = -np.cos(a) * d / 2, .28 + np.sin(a) * .14; P = np.array([[[x, b, c] for b, c in zip(y, z)] for x in (-w / 2, w / 2)]); s = a / PI; q.m.grid(P, uv('wood', np.repeat(np.array([[0.], [1.]]), 9, 1), np.repeat(s[None], 2, 0)), LT); [[q.m.quad(([[x, .28, 0], [x, y[i], z[i]], [x, y[i + 1], z[i + 1]], [x, y[i + 1], z[i + 1]]])[::(1 if x < 0 else -1)], uv('wood', [.4, .5, .6, .6], [.4, .6, .6, .6]), MID) for i in range(8)] for x in (-w / 2, w / 2)]; [(box(q.g, x, 0, 0, .035, .28, d + .012, ONE, 'iron', scale=2), q.g.grid(np.array([[[x + e, b + np.sin(t) * .006, c * 1.03] for b, c, t in zip(y, z, a)] for e in (-.0175, .0175)]), uv('iron', np.repeat(np.array([[.1], [.4]]), 9, 1), np.repeat(s[None], 2, 0)))) for x in (-.24, .24)]; box(q.g, 0, .215, d / 2, .07, .09, .016, ONE, 'brass', scale=2); return q  # 衣物箱
def cushion(): q = K(); u, v = np.meshgrid(np.linspace(0, 1, 11), np.linspace(0, 1, 7)); a, b = -u * 2 * PI, (v - .5) * PI; p = lambda c: np.sign(c) * np.abs(c) ** .5; r = np.clip(np.cos(b), 0, 1) ** .5; q.t.grid(np.stack([.20 * p(np.cos(a)) * r, .055 + .055 * np.sin(b), .20 * p(np.sin(a)) * r], -1), uv('cloth1', u, v)); return q
def cloak():  # 掛著的斗篷
    q = K(); n, k = 17, 7; u = np.linspace(-1, 1, n); v = np.linspace(0, 1, k); P = np.array([[[x * (.055 + .17 * t ** .7), -.02 - .88 * t + .015 * np.cos(x * 9) * t, .045 + (1 - x * x) * (.05 + .05 * t) + .020 * np.sin(x * 11 + t) * t] for x in u] for t in v]); q.t.grid(P, uv('cloth0', np.repeat(((u + 1) / 2)[None], k, 0), np.repeat(1 - v[:, None], n, 1)), flip=True); q.t.grid(P - [0, 0, .006], uv('cloth0', np.repeat(((u + 1) / 2)[None], k, 0), np.repeat(1 - v[:, None], n, 1)), (.6, .6, .6)); ball(q.g, .016, (0, -.075, .10), 'brass', seg=8); return q
def tapestry(): q = K(); tube(q.m, [[-.42, 0, .03], [.42, 0, .03]], .013, 'wood', 7, MID); [ball(q.g, .018, (x, -.018, .03), 'brass', seg=7, rings=4) for x in (-.43, .43)]; q.t.grid(np.array([[[x, y, .032 + .008 * np.sin(x * 16 + y * 3)] for x in np.linspace(-.37, .37, 11)] for y in (-1.10, -.55, .005)]), uv('screen', np.repeat(np.linspace(0, 1, 11)[None], 3, 0), np.repeat(np.array([[0], [.5], [1.]]), 11, 1))); [q.m.quad([[x - .012, -1.17, .034], [x + .012, -1.17, .034], [x + .016, -1.10, .034], [x - .016, -1.10, .034]], uv('twine', [0, 1, 1, 0], [0, 0, 1, 1])) for x in np.linspace(-.34, .34, 11)]; return q
def frame(): q = K(); box(q.m, 0, -.42, .010, .50, .38, .014, C('#b9c8b0') * .9, 'screen', scale=3); [box(q.m, 0, y, .016, .56, .045, .030, MID, bevel=.006) for y in (-.445, -.050)]; [box(q.m, x, -.41, .016, .045, .37, .030, MID, bevel=.006) for x in (-.257, .257)]; return q
def slippers(): q = K(); [merge(q.t, ball(Mesh(), .05, (0, 0, 0), 'leather', sq=.55, seg=10, rings=4), rot('y', s * .08), (s * .065, 0, 0), (.95, 1, 2.3)) for s in (1, -1)]; return q
def basin(): q = K(); q.g.lathe([(0, .001), (.07, 0), (.08, .012), (.145, .070), (.160, .078), (.145, .076), (.07, .018), (0, .015)], 20, 'china'); return q
def pitcher(): q = K(); q.g.lathe([(0, .001), (.050, 0), (.075, .05), (.070, .11), (.040, .17), (.046, .215), (.038, .214), (.034, .17), (0, .15)], 14, 'china'); tube(q.g, [[.045 + .050 * np.sin(t), .130 - .060 * np.cos(t), 0] for t in np.linspace(.2, PI - .2, 7)], .0065, 'china', 6); return q
def teaset(): q = K(); q.g.lathe([(0, .001), (.040, 0), (.066, .032), (.066, .062), (.040, .090), (.018, .097), (.014, .108), (0, .116)], 14, 'china'); tube(q.g, [[.055, .040, 0], [.090, .062, 0], [.105, .095, 0]], [.012, .009, .007], 'china', 6); tube(q.g, [[-.055 - .035 * np.sin(t), .052 - .030 * np.cos(t), 0] for t in np.linspace(.1, PI - .1, 6)], .006, 'china', 5); [q.g.lathe([(0, .001), (.020, 0), (.034, .045), (.034, .045), (.029, .044), (.018, .008), (0, .007)], 10, 'china', at=(x, 0, z)) for x, z in ((.10, .11), (-.06, .13), (.02, -.13))]; return q
def chess(): q = K(); box(q.m, 0, 0, 0, .36, .030, .36, MID, bevel=.005); [q.m.quad([[x, .0305, z + .038], [x + .038, .0305, z + .038], [x + .038, .0305, z], [x, .0305, z]], uv('pages' if (i + j) % 2 else 'dark', [.2, .8, .8, .2], [.3, .3, .7, .7])) for i in range(8) for j in range(8) for x, z in [(-.152 + i * .038, -.152 + j * .038)]]; rng = np.random.default_rng([SEED, 70]); [q.m.lathe([(0, 0), (.011, 0), (.012, .005), (.005, .012), (.006, .024 + .010 * (n % 3)), (.009, .032 + .010 * (n % 3)), (0, .040 + .010 * (n % 3))], 7, 'wood', c=[LT * 1.5, DK * .6][n % 2], at=(-.133 + int(rng.integers(8)) * .038, .0305, -.133 + (n % 8) * .038)) for n in range(14)]; return q

COLS = {'cloth': fold(4, .26, .28, .034, 1), 'cloth2': fold(2, .25, .27, .036, 2, 'cloth1'), 'cloth6': fold(6, .30, .28, .034, 3)}
def soft(k): q = K(); merge(q.t, COLS[k]); return q
def rolls(): q = K(); [merge(q.t, Mesh().lathe([(0, .004), (r * .96, 0), (r, .008), (r, L - .008), (r * .96, L), (0, L - .004)], 12, 'cloth1'), rot('x', PI / 2), (x, r, -L / 2)) for x, r, L in ((-.062, .057, .27), (.058, .053, .26))]; return q
ITEMS = {'ledge': ledge, 'vial': vial, 'bottle': bottle, 'jug': jug, 'pot': pot, 'tin': tin, 'casket': casket, 'pouch': pouch, 'coins': coins, 'ledger': ledger, 'inkwell': inkwell, **{f'books-flat-{i}': (lambda i=i: books_flat(i, 2 + i % 2)) for i in range(4)}, **{f'books-row-{i}': (lambda i=i: books_row(i)) for i in range(3)}, 'scrolls': scrolls, 'scroll-jar': scroll_jar, 'rope': rope, 'basket': basket, 'basket-fruit': lambda: basket('fruit'), 'basket-bread': lambda: basket('bread'), 'basket-yarn': lambda: basket('yarn'),
    'dishes': dishes, 'mug': mug, 'bowl': bowl, 'candle': candle, 'lamp': lamp, 'lavender': lambda: flowers(True), 'daisies': flowers, 'plant': plant, **{f'herb-{i}': (lambda i=i: herbs(i)) for i in range(3)}, 'garlic': garlic, 'rail': rail, 'peg': peg, 'sickle': sickle, 'hatchet': hatchet, 'trowel': trowel, 'ladle': ladle, 'pan': pan, 'shears': shears, 'hammer': hammer, 'tongs': tongs, 'saw': saw, 'satchel': satchel, 'rucksack': rucksack,
    'sack': sack, 'sack-open': lambda: sack(True), 'crate': crate, 'crate-fruit': lambda: crate(fill='fruit'), 'crate-bottles': lambda: crate(fill='bottles'), 'crate-coal': lambda: crate(fill='coal'), 'crate-ore': lambda: crate(fill='ore'), 'keg': keg, 'keg-side': keg_side, 'bucket': bucket, 'broom': broom, 'bolt': rollcloth, 'cloth': lambda: soft('cloth'), 'cloth2': lambda: soft('cloth2'), 'cloth6': lambda: soft('cloth6'), 'rolls': rolls,
    **{f'blade-{i}': (lambda i=i: blade(i)) for i in range(5)}, 'sheathed': sheathed, **{f'spear-{i}': (lambda i=i: spear(i)) for i in range(3)}, 'axe': axe, 'mace': mace, **{f'shield-{i}': (lambda i=i: shield(i)) for i in range(3)}, 'helmet': helmet, 'gauntlets': gauntlets, 'cuirass': cuirass, **{f'ingots-{i}': (lambda i=i: ingots(i)) for i in range(3)}, **{f'ore-{i}': (lambda i=i: ore(i)) for i in range(3)}, 'billets': billets, 'blank': blank, 'whetstone': whetstone, 'straps': straps, 'chain': chain, 'tray': tray, 'quiver': quiver, 'hide': hide, 'oilcan': oilcan,
    'screen': panel3, 'lowcase': lowcase, 'trunk': trunk, 'cushion': cushion, 'cloak': cloak, 'tapestry': tapestry, 'frame': frame, 'slippers': slippers, 'basin': basin, 'pitcher': pitcher, 'teaset': teaset, 'chess': chess}
COMMON = ['ledge', 'bottle', 'jug', 'pot', 'tin', 'casket', 'pouch', 'ledger', 'inkwell', 'candle', 'rail', 'peg', 'cloth', 'cloth2', 'rolls', 'mug', 'books-flat-0', 'books-flat-1', 'rope', 'sack', 'keg']
KITS = {'shop': COMMON + ['vial', 'coins', 'books-flat-2', 'books-flat-3', 'books-row-0', 'books-row-1', 'books-row-2', 'scrolls', 'scroll-jar', 'basket', 'basket-fruit', 'basket-bread', 'basket-yarn', 'dishes', 'bowl', 'lavender', 'herb-0', 'herb-1', 'herb-2', 'garlic', 'sickle', 'hatchet', 'trowel', 'ladle', 'pan', 'shears', 'saw', 'satchel', 'rucksack', 'sack-open', 'crate', 'crate-fruit', 'crate-bottles', 'keg-side', 'bucket', 'broom', 'bolt', 'cloth6', 'lamp'],
    'weapons': COMMON + ['coins', 'blade-0', 'blade-1', 'blade-2', 'blade-3', 'blade-4', 'sheathed', 'spear-0', 'spear-1', 'spear-2', 'axe', 'mace', 'shield-0', 'shield-1', 'shield-2', 'helmet', 'gauntlets', 'cuirass', 'ingots-0', 'ingots-1', 'ingots-2', 'ore-0', 'ore-1', 'ore-2', 'billets', 'blank', 'whetstone', 'straps', 'chain', 'tray', 'quiver', 'hide', 'oilcan', 'hammer', 'tongs', 'saw', 'hatchet', 'shears', 'bucket', 'crate', 'crate-coal', 'crate-ore', 'broom'],
    'loft': COMMON + ['books-flat-2', 'books-flat-3', 'books-row-0', 'books-row-1', 'books-row-2', 'basket', 'basket-fruit', 'basket-bread', 'basket-yarn', 'dishes', 'bowl', 'lamp', 'lavender', 'daisies', 'plant', 'satchel', 'rucksack', 'screen', 'lowcase', 'trunk', 'cushion', 'cloak', 'tapestry', 'frame', 'slippers', 'basin', 'pitcher', 'teaset', 'chess', 'scrolls', 'herb-0', 'herb-1', 'vial', 'cloth6']}

def write(names):
    mats = [('matte', .88), ('glaze', .38)]; J = {'asset': {'version': '2.0', 'generator': 'sao-100-floors density-v1'}, 'extensionsUsed': ['KHR_mesh_quantization'], 'extensionsRequired': ['KHR_mesh_quantization'], 'scene': 0, 'scenes': [{'nodes': []}], 'nodes': [], 'meshes': [], 'accessors': [], 'bufferViews': [], 'images': [{'uri': 'density-atlas.jpg', 'name': 'density-atlas'}], 'textures': [{'source': 0, 'sampler': 0}], 'samplers': [{'magFilter': 9729, 'minFilter': 9987, 'wrapS': 33071, 'wrapT': 33071}], 'materials': [{'name': n, 'pbrMetallicRoughness': {'baseColorTexture': {'index': 0}, 'metallicFactor': 0, 'roughnessFactor': r}} for n, r in mats]}; blob = bytearray(); idx = {n: i for i, (n, _) in enumerate(mats)}; rep = {}
    def acc(a, kind, comp, target, bounds=False, norm=False, stride=0):  # stride：補齊到 4 的倍數
        blob.extend(b'\0' * (-len(blob) % 4)); b = (np.c_[a, np.zeros((len(a), stride // a.itemsize - a.shape[1]), a.dtype)] if stride else a).tobytes(); J['bufferViews'].append({'buffer': 0, 'byteOffset': len(blob), 'byteLength': len(b), 'target': target, **({'byteStride': stride} if stride else {})}); blob.extend(b); J['accessors'].append({'bufferView': len(J['bufferViews']) - 1, 'componentType': comp, 'count': len(a), 'type': kind, **({'normalized': True} if norm else {}), **({'min': a.min(0).tolist(), 'max': a.max(0).tolist()} if bounds else {})}); return len(J['accessors']) - 1
    for name in names:
        o = ITEMS[name]()
        for tag, m in (o.out() if isinstance(o, K) else o).items():
            p, n, t, c, i = m.arr(); mid = (p.min(0) + p.max(0)) / 2; k = float(np.abs(p - mid).max()); p = np.round((p - mid) / k * 32767) / 32767 * k + mid; q = np.linalg.norm(np.cross(p[i[:, 1]] - p[i[:, 0]], p[i[:, 2]] - p[i[:, 0]]), axis=1) > 1e-10; i = i[q].astype(np.uint16); assert len(p) < 65536 and np.isfinite(p).all(); n = n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9); col = np.clip(np.c_[c, np.ones(len(c))] * 255 / 1.3 + .5, 0, 255).astype(np.uint8)
            pr = {'attributes': {'POSITION': acc(np.round((p - mid) / k * 32767).astype(np.int16), 'VEC3', 5122, 34962, True, True, 8), 'NORMAL': acc(np.round(n * 127).astype(np.int8), 'VEC3', 5120, 34962, False, True, 4), 'TEXCOORD_0': acc((np.clip(t, 0, 1) * 65535 + .5).astype(np.uint16), 'VEC2', 5123, 34962, norm=True), 'COLOR_0': acc(col, 'VEC4', 5121, 34962, norm=True)}, 'indices': acc(i.reshape(-1, 1), 'SCALAR', 5123, 34963), 'material': idx[tag.split('__')[0]]}
            J['meshes'].append({'primitives': [pr]}); J['nodes'].append({'name': f'{name}__{tag}', 'mesh': len(J['meshes']) - 1, 'translation': mid.tolist(), 'scale': [k] * 3}); J['scenes'][0]['nodes'].append(len(J['nodes']) - 1); rep[name] = rep.get(name, 0) + len(i)
    blob.extend(b'\0' * (-len(blob) % 4)); J['buffers'] = [{'byteLength': len(blob)}]; js = json.dumps(J, separators=(',', ':')).encode(); js += b' ' * (-len(js) % 4); return struct.pack('<III', 0x46546C67, 2, 28 + len(js) + len(blob)) + struct.pack('<II', len(js), 0x4E4F534A) + js + struct.pack('<II', len(blob), 0x004E4942) + bytes(blob), rep
if __name__ == '__main__':
    sha = lambda b: hashlib.sha256(b).hexdigest(); jpg = atlas(); (OUT / 'density-atlas.jpg').write_bytes(jpg); rec = json.loads((OUT / 'SOURCES.json').read_text('utf-8')); ver = {'python': sys.version.split()[0], 'numpy': np.__version__, 'PIL': PILV}
    rec['density-atlas.jpg'] = {'method': '程序化繪製：Python 3＋numpy＋PIL，逐區用筆觸函式畫成。沒有使用生圖模型', 'source': {'wood 區': 'assets/street/timber.webp 裁切（專案原創手繪圖，未改色）', '其餘各區': None}, 'design_prompt': '手繪動畫背景風的雜貨、鍛冶與客房小物材質：灰階玻璃瓶身、鋼、鐵、藤編、乾草、礦石、手寫帳頁（只有筆畫、不可讀）、白瓷藍邊、果皮、枝葉紋織布；其餘沿用 goods-v2 的皮革、書頁、布、麻繩、銅、釉。暖色、低彩度、不寫實。', 'prompt_note': '這段文字是定義外觀用的設計稿，由程式參數實作；沒有送進任何生圖模型', 'params': {'seed': SEED, 'size': [N, N], 'jpeg_quality': 88, 'areas': {k: list(v) for k, v in G.AREA.items()}}, 'tool': 'docs/walk/tools/density-v1/build.py', 'versions': ver, 'bytes': len(jpg), 'sha256': sha(jpg)}
    for k, names in KITS.items():
        assert len(set(names)) == len(names); b, rep = write(names); f = f'density-{k}.glb'; (OUT / f).write_bytes(b); rec[f] = {'method': '程序化建模：Python 3＋numpy。幾何由輪廓、剖面與折線參數算出，貼圖是外部檔 density-atlas.jpg。沒有使用生圖模型', 'source': None, 'note': '編排用的世界觀通用物，無原作出處', 'params': {'seed': SEED, 'roughness': {'matte': .88, 'glaze': .38}, 'metallicFactor': 0, 'color0_scale': '1/1.3', 'compression': 'KHR_mesh_quantization（座標 int16、法線 int8）'}, 'triangles': rep, 'tool': 'docs/walk/tools/density-v1/build.py', 'versions': ver, 'bytes': len(b), 'sha256': sha(b)}; print(f, len(b), 'tris', sum(rep.values()), rep)
    (OUT / 'SOURCES.json').write_text(json.dumps(rec, ensure_ascii=False, indent=1) + '\n', 'utf-8'); print('atlas', len(jpg))
