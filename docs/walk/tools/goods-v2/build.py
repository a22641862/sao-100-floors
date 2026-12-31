"""道具店小物與櫃台背面 v2：產生 assets/goods/shop-goods-v2.glb 與 assets/goods/SOURCES.json。
用法（repo 根目錄）：python3 docs/walk/tools/goods-v2/build.py [預覽圖集輸出路徑]
需要 numpy、Pillow。幾何與圖集都由參數計算，沒有使用生圖模型；只有木紋取自 repo 既有的手繪圖 assets/street/timber.webp。

節點命名：<件>__<材質>[__tint]。有 __tint 的由引擎乘上顏色（書皮、布、釉色），其餘照圖集原色。
材質：glass（玻璃感，不透明）、matte（木、布、皮、紙）、glaze（陶釉、銅件）。都寫 metallicFactor: 0。
座標：公尺、Y 朝上、+Z 是朝向客人／走道的一面；原點在底面中心。書是 1×1×1 的單位體，由引擎縮放成每本的厚、高、深。"""
import hashlib, io, json, pathlib, struct, sys
import numpy as np
from PIL import Image, __version__ as PILV
W = pathlib.Path(__file__).resolve().parents[2]; OUT = W / 'assets/goods'; TIMBER = W / 'assets/street/timber.webp'
SEED = 20270102; N = 1024
POTIONS = ['#b8283c', '#1f8f86', '#d0922c', '#7378b8', '#5f8a4a']  # 與 js/furniture.js 的 POTIONS 同序
hexc = lambda h: np.array([int(h[i:i + 2], 16) for i in (1, 3, 5)], float) / 255
lin = lambda c: np.where(np.asarray(c) <= .04045, np.asarray(c) / 12.92, ((np.asarray(c) + .055) / 1.055) ** 2.4)
ss = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))
mix = lambda a, b, t: a + (b - a) * (t[..., None] if np.ndim(t) else t)

# ---------------------------------------------------------------- 圖集
# 每一區：x, y, 寬, 高（像素）。區與區之間留 8 px，並把邊緣往外延伸，縮圖時不會滲色
AREA = {**{f'glass{i}': (4 + i * 204, 4, 196, 472) for i in range(5)},
        'spine0': (4, 492, 96, 248), 'spine1': (108, 492, 96, 248), 'spine2': (212, 492, 96, 248), 'leather': (316, 492, 116, 248), 'pages': (440, 492, 116, 248), 'wood': (564, 492, 456, 248),
        'cloth0': (4, 752, 200, 264), 'cloth1': (212, 752, 200, 264), 'spiral': (420, 752, 128, 128), 'clothside': (420, 888, 128, 128),
        'cork': (556, 752, 88, 80), 'twine': (556, 840, 88, 56), 'brass': (556, 904, 88, 112), 'label0': (652, 752, 88, 104), 'label1': (652, 864, 88, 104), 'dark': (652, 976, 88, 40), 'glaze': (748, 752, 176, 264), 'linen': (932, 752, 88, 264)}
def noise(w, h, px, py, rng, wrap=True):
    g = rng.random((py + 1, px + 1));
    if wrap: g[:, -1] = g[:, 0]
    x = np.linspace(0, px, w, endpoint=False); y = np.linspace(0, py, h, endpoint=False); xi, yi = x.astype(int), y.astype(int); fx, fy = ss(0, 1, x - xi), ss(0, 1, y - yi)[:, None]
    return (g[yi][:, xi] * (1 - fx) + g[yi][:, xi + 1] * fx) * (1 - fy) + (g[yi + 1][:, xi] * (1 - fx) + g[yi + 1][:, xi + 1] * fx) * fy
def fbm(w, h, px, py, rng, o=3): return sum(noise(w, h, px << i, py << i, rng) * .5 ** i for i in range(o)) / sum(.5 ** i for i in range(o))
def grid(w, h): return np.meshgrid((np.arange(w) + .5) / w, 1 - (np.arange(h) + .5) / h)  # u 向右、v 向上

LEVEL = .58  # 液面在瓶身貼圖的高度
def glass(c, rng, w, h):
    """瓶身：u 繞一圈、v 由底到瓶口。不透明，用畫的：厚玻璃底、液體透光、液面、空瓶頸、窗形高光。左右各重複一次，轉到哪個角度都看得到高光"""
    u, v = grid(w, h); c = hexc(c); brush = fbm(w, h, 6, 14, rng); a = (u * 2) % 1  # a：半圈
    deep, lit = c * .34, np.clip(c * 1.02 + .10, 0, 1); glow = np.clip(np.exp(-((a - .62) / .24) ** 2) * np.exp(-((v - .22) / .20) ** 2) + .32 * np.exp(-((v - .10) / .07) ** 2), 0, 1)
    img = mix(deep, c * .80, ss(.02, .5, v) * .55 + .25 + (brush - .5) * .35); img = mix(img, lit, glow * .85); img = mix(img, np.clip(c * .6 + .52, 0, 1), np.clip(glow - .72, 0, 1) * 1.6)
    air = np.array([.50, .60, .58]); up = mix(air * .62, air * 1.22, fbm(w, h, 4, 6, rng) * .5 + .35 * np.exp(-((a - .6) / .2) ** 2)); up = mix(up, c, .20); up = up * (1 - .35 * ss(.80, .72, v) * ss(LEVEL, LEVEL + .1, v))[..., None]
    img = mix(img, up, ss(LEVEL - .004, LEVEL + .004, v)); img = mix(img, np.clip(c * .7 + .42, 0, 1), np.exp(-((v - LEVEL + .012) / .011) ** 2) * .9); img = mix(img, c * .25, np.exp(-((v - LEVEL - .012) / .009) ** 2) * .55)
    for _ in range(9):  # 液面下的小氣泡
        bx, by, r = rng.random(), LEVEL - rng.uniform(.02, .16), rng.uniform(2.2, 4.4); d = np.hypot(((u - bx + .5) % 1 - .5) * w, (v - by) * h); img = mix(img, np.clip(c + .45, 0, 1), np.exp(-((d - r) / 1.1) ** 2) * .55)
    img = mix(img, np.array([.72, .84, .80]) * .9, np.exp(-((v - .018) / .012) ** 2) * .75); img = mix(img, c * .2, np.exp(-((v - .055) / .014) ** 2) * .45)  # 厚玻璃底：亮邊與折射暗線
    bend = a + .05 * np.sin(v * 5 + .4); pane = lambda x0, x1, y0, y1, e=.018: ss(x0 - e, x0 + e, bend) * ss(x1 + e, x1 - e, bend) * ss(y0 - .02, y0 + .02, v) * ss(y1 + .02, y1 - .02, v)
    win = pane(.20, .335, .26, .50) * (1 - .8 * np.exp(-((v - .385) / .009) ** 2)); img = mix(img, np.array([.97, .98, .94]), win * (.74 + .2 * brush)); img = mix(img, np.array([.94, .97, .95]), pane(.375, .395, .14, .70, .008) * .55)  # 窗形高光與細長反光
    img = mix(img, np.array([.95, .98, .96]), pane(.24, .31, .70, .97) * .62); img = mix(img, np.clip(c * .8 + .36, 0, 1), pane(.80, .845, .08, .5, .015) * .55); return mix(img, np.array([.80, .88, .85]), ss(.955, .985, v) * .6)
def leather(rng, w, h): n = fbm(w, h, 10, 20, rng); s = fbm(w, h, 3, 5, rng); return np.repeat((.80 + (n - .5) * .26 + (s - .5) * .22)[..., None], 3, 2) * np.array([1, .985, .96])
def spine(k, rng, w, h):  # 書背：灰階皮革，壓線較暗、磨損的邊較亮；顏色由引擎乘上
    u, v = grid(w, h); img = leather(rng, w, h); edge = np.minimum(u, 1 - u); img = img * (.72 + .30 * ss(0, .22, edge))[..., None]; wear = ss(.10, .02, np.minimum(v, 1 - v)) * ss(.35, .75, fbm(w, h, 12, 6, rng)); img = mix(img, np.array([1., .97, .90]), wear * .55)
    for y in ([.16, .36, .64, .84], [.12, .88], [.25, .75])[k]:
        for d in (-.022, .022): img = img * (1 - .45 * np.exp(-((v - y - d) / .006) ** 2))[..., None]
    return img
def pages(rng, w, h):
    u, v = grid(w, h); L = np.repeat(rng.random((1, w // 2)), 2, 1); img = np.ones((h, w, 3)) * hexc('#e9dcbc'); img = img * (.84 + .2 * L + .08 * (fbm(w, h, 4, 4, rng) - .5))[..., None]; return mix(img, hexc('#b79a68'), ss(.16, 0, np.minimum(v, 1 - v)) * .4)
def cloth(k, rng, w, h):  # 布面：灰階織紋＋柔和折光；k=1 有織帶
    u, v = grid(w, h); weave = .5 + .5 * np.sin(u * w * np.pi / 2) * np.sin(v * h * np.pi / 2); soft = fbm(w, h, 3, 4, rng); img = np.ones((h, w, 3)) * np.array([.92, .91, .89]); img = img * (.86 + .06 * weave + .24 * (soft - .5) + .10 * (fbm(w, h, 26, 8, rng) - .5) + .06)[..., None]
    if k:
        for x in (.12, .88):
            img = mix(img, np.array([1, .96, .84]), np.exp(-((u - x) / .022) ** 4) * .85)
            for d in (-.04, .04): img = img * (1 - .38 * np.exp(-((u - x - d) / .006) ** 2))[..., None]
    return img
def spiral(rng, w, h):
    u, v = grid(w, h); x, y = u - .5, v - .5; r = np.hypot(x, y) * 2; t = (r * 7 - np.arctan2(y, x) / (2 * np.pi) + (fbm(w, h, 4, 4, rng, 2) - .5) * .5) % 1; img = np.ones((h, w, 3)) * .9 * (.62 + .42 * ss(0, .35, t) * ss(1, .8, t))[..., None]; return img * (1 - .5 * ss(.14, .04, r))[..., None]
def clothside(rng, w, h): u, v = grid(w, h); t = (v * 8 + (fbm(w, h, 4, 3, rng, 2) - .5) * .5) % 1; return np.ones((h, w, 3)) * .88 * (.58 + .44 * ss(0, .3, t) * ss(1, .75, t))[..., None]
def cork(rng, w, h): n = fbm(w, h, 14, 12, rng, 2); img = np.ones((h, w, 3)) * hexc('#c08a56') * (.80 + .42 * n)[..., None]; return mix(img, hexc('#7a5030'), ss(.62, .74, fbm(w, h, 11, 10, rng, 2)) * .55)
def twine(rng, w, h): u, v = grid(w, h); t = (u * 16 + v * 3) % 1; return np.ones((h, w, 3)) * hexc('#cfae72') * (.62 + .46 * np.sin(np.pi * t) ** .7)[..., None]
def brass(rng, w, h): u, v = grid(w, h); n = fbm(w, h, 5, 5, rng); img = mix(hexc('#7c5424'), hexc('#d8a850'), ss(.1, .75, v) * .8 + (n - .5) * .5); return mix(img, hexc('#fff0b8'), np.exp(-((v - .72) / .07) ** 2) * .75)
def label(k, rng, w, h):  # 紙標籤：只有圖案，沒有文字
    u, v = grid(w, h); img = np.ones((h, w, 3)) * hexc('#ecdcb6') * (.90 + .16 * (fbm(w, h, 5, 6, rng) - .5) + .04)[..., None]; e = np.minimum(np.minimum(u, 1 - u) * w, np.minimum(v, 1 - v) * h); img = mix(img, hexc('#a9824c'), ss(4, 0, e) * .8); img = mix(img, hexc('#6b4a2c'), np.exp(-((e - 8.5) / 1.1) ** 2) * .7); x, y = (u - .5) * w / h, v - .5; ink = hexc('#5a3a2a')
    if k == 0: t = np.clip((y + .04) / .26, 0, 1); hw = np.where(y < -.04, .12 * np.sqrt(np.clip(1 - ((y + .04) / .12) ** 2, 0, 1)), .12 * (1 - t) ** 1.25 * (1 + .9 * t)); m = ss(.008, -.008, np.abs(x) - hw) * (hw > 0)  # 水滴
    else: m = np.maximum(ss(.012, -.004, np.abs(x) - .11 * np.sqrt(np.clip(1 - (y / .22) ** 2, 0, 1))) * (np.abs(y) < .22) * (1 - .9 * np.exp(-(x / .008) ** 2)), np.exp(-(x / .008) ** 2) * (y < -.15) * (y > -.32))  # 葉
    img = mix(img, ink, m * .82)
    for y0 in (.13, .19): img = mix(img, ink, np.exp(-((v - y0) / .008) ** 2) * (np.abs(u - .5) < .26) * .5)
    return img
def glaze(rng, w, h):  # 陶罐：上半釉、下半露胎，交界有垂流；灰階，由引擎乘上釉色
    u, v = grid(w, h); drip = .34 + .07 * (np.interp((u * 13) % 13, np.arange(14), np.r_[(q := rng.random(13)), q[0]]) - .5) * 2; img = np.ones((h, w, 3)) * (.80 + .22 * (fbm(w, h, 8, 5, rng) - .5) + .10 * np.sin(v * 70) * .3)[..., None]; clay = np.ones((h, w, 3)) * np.array([.92, .74, .60]) * (.78 + .2 * fbm(w, h, 30, 12, rng))[..., None]
    img = mix(clay, img, ss(drip - .006, drip + .006, v)); img = img * (1 - .4 * np.exp(-((v - drip + .012) / .012) ** 2))[..., None]; a = (u * 2) % 1; return mix(img, np.ones(3), np.exp(-((a - .3) / .05) ** 2) * np.exp(-((v - .68) / .14) ** 2) * .6)
def linen(rng, w, h): return cloth(0, rng, w, h) * np.array([1., .93, .78])
def atlas():
    A = np.ones((N, N, 3)) * .5; T = np.asarray(Image.open(TIMBER).convert('RGB')).astype(float) / 255; make = {**{f'glass{i}': (lambda r, w, h, c=c: glass(c, r, w, h)) for i, c in enumerate(POTIONS)}, **{f'spine{k}': (lambda r, w, h, k=k: spine(k, r, w, h)) for k in range(3)}, **{f'cloth{k}': (lambda r, w, h, k=k: cloth(k, r, w, h)) for k in range(2)}, **{f'label{k}': (lambda r, w, h, k=k: label(k, r, w, h)) for k in range(2)},
        'leather': leather, 'pages': pages, 'spiral': spiral, 'clothside': clothside, 'cork': cork, 'twine': twine, 'brass': brass, 'glaze': glaze, 'linen': linen, 'dark': lambda r, w, h: np.ones((h, w, 3)) * hexc('#2a1c14'), 'wood': lambda r, w, h: T[40:40 + h, 28:28 + w]}
    for i, (k, (x, y, w, h)) in enumerate(AREA.items()): t = make[k](np.random.default_rng([SEED, i]), w, h); A[y - 4:y + h + 4, x - 4:x + w + 4] = np.pad(np.clip(t, 0, 1), ((4, 4), (4, 4), (0, 0)), 'edge')
    b = io.BytesIO(); Image.fromarray((np.clip(A, 0, 1) * 255 + .5).astype(np.uint8)).save(b, 'JPEG', quality=90, subsampling=0, optimize=True); return b.getvalue()
def uv(area, u, v):  # 區內比例（v 向上）→ glTF 貼圖座標（v 向下）；往內縮半個像素
    x, y, w, h = AREA[area]; return np.stack([(x + .5 + np.asarray(u) * (w - 1)) / N, (y + .5 + (1 - np.asarray(v)) * (h - 1)) / N], -1)

# ---------------------------------------------------------------- 幾何
class Mesh:
    def __init__(s): s.p, s.n, s.t, s.c, s.i, s.k = [], [], [], [], [], 0
    def add(s, p, n, t, i, c=(1, 1, 1)):
        p = np.asarray(p, float).reshape(-1, 3); n = np.asarray(n, float).reshape(-1, 3); n = n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9); s.p.append(p); s.n.append(n); s.t.append(np.asarray(t, float).reshape(-1, 2)); s.c.append(np.broadcast_to(np.asarray(c, float), (len(p), 3)).copy()); s.i.append(np.asarray(i).reshape(-1, 3) + s.k); s.k += len(p); return s
    def grid(s, P, T, c=(1, 1, 1), flip=False):
        """P：[行, 列, 3] 的曲面，法線由相鄰點算（平滑）；(列方向 × 行方向) 朝外"""
        P = np.asarray(P, float); R, C = P.shape[:2]; du, dv = np.gradient(P, axis=1), np.gradient(P, axis=0); loop = np.allclose(P[:, 0], P[:, -1])
        if loop: e = (P[:, 1] - P[:, -2]) / 2; du[:, 0] = du[:, -1] = e
        n = np.cross(du, dv); z = np.linalg.norm(n, axis=2) < 1e-12
        for r in range(R):
            if z[r].any(): n[r] = n[min(max(r + (1 if r < R / 2 else -1), 0), R - 1)]
        a = np.arange(R * C).reshape(R, C); q = np.stack([a[:-1, :-1], a[:-1, 1:], a[1:, 1:], a[:-1, :-1], a[1:, 1:], a[1:, :-1]], -1).reshape(-1, 3); c = np.asarray(c, float); c = c.reshape(-1, 3) if c.ndim > 1 else c
        if flip: n, q = -n, q[:, ::-1]
        keep = np.linalg.norm(np.cross(P.reshape(-1, 3)[q[:, 1]] - P.reshape(-1, 3)[q[:, 0]], P.reshape(-1, 3)[q[:, 2]] - P.reshape(-1, 3)[q[:, 0]]), axis=1) > 1e-11; return s.add(P, n, T, q[keep], c)
    def lathe(s, prof, seg, area, v0=0, v1=1, c=(1, 1, 1), at=(0, 0, 0), turns=1, wob=None, flat=False, vs=None):
        """旋轉體：prof 是 [(半徑, 高)] 由下而上；同一點寫兩次是硬邊。u=.25 朝 +Z"""
        runs, cur = [], [prof[0]]
        for q in prof[1:]:
            if q == cur[-1]: runs.append(cur); cur = [q]
            else: cur.append(q)
        runs.append(cur); ys = [q[1] for q in prof]; y0, y1 = min(ys), max(ys)
        for run in runs:
            if len(run) < 2: continue
            r, y = np.array(run, float).T; u = np.linspace(0, 1, seg + 1); a = -u * 2 * np.pi + np.pi; k = 1 if wob is None else wob(a, y[:, None]); P = np.stack([np.cos(a) * r[:, None] * k + at[0], np.repeat(y[:, None], seg + 1, 1) + at[1], np.sin(a) * r[:, None] * k + at[2]], -1)
            vv = (y - y0) / max(y1 - y0, 1e-9) if vs is None else np.array([vs(q) for q in y]); T = uv(area, np.repeat(((u * turns) % 1.0000001)[None], len(run), 0), np.repeat((v0 + (v1 - v0) * vv)[:, None], seg + 1, 1))
            if not flat: s.grid(P, T, c); continue
            for j in range(seg):
                Q, U = P[:, j:j + 2], T[:, j:j + 2]
                for m in range(len(run) - 1): s.quad([Q[m, 0], Q[m, 1], Q[m + 1, 1], Q[m + 1, 0]], [U[m, 0], U[m, 1], U[m + 1, 1], U[m + 1, 0]], c)
        return s
    def quad(s, p, t, c=(1, 1, 1)):
        p = np.asarray(p, float); n = np.cross(p[1] - p[0], p[2] - p[0]); n = n if np.linalg.norm(n) > 1e-12 else np.cross(p[2] - p[0], p[3] - p[0]); i = [f for f in ([0, 1, 2], [0, 2, 3]) if np.linalg.norm(np.cross(p[f[1]] - p[f[0]], p[f[2]] - p[f[0]])) > 1e-11]; return s.add(p, np.repeat(n[None], 4, 0), t, i, c) if i else s
    def box(s, lo, hi, area='wood', c=(1, 1, 1), bevel=0, rng=None, scale=.55, skip=''):
        """方塊；木紋沿各面的長邊，每面取圖集裡不同的一段。bevel：+Z 面四周倒角。skip：不畫的面（xXyYzZ）"""
        lo, hi = np.asarray(lo, float), np.asarray(hi, float); rng = rng or np.random.default_rng(7)
        def face(o, a, b, tag, c=c):
            if tag in skip: return
            o, a, b = map(lambda q: np.asarray(q, float), (o, a, b)); la, lb = np.linalg.norm(a), np.linalg.norm(b); swap = lb > la; U, V = (lb, la) if swap else (la, lb); du, dv = min(1, U * scale), min(1, V * scale * AREA[area][2] / AREA[area][3]); u0, v0 = rng.uniform(0, 1 - du), rng.uniform(0, 1 - dv); q = [(0, 0), (1, 0), (1, 1), (0, 1)]; t = uv(area, [u0 + (y if swap else x) * du for x, y in q], [v0 + (x if swap else y) * dv for x, y in q]); s.quad([o, o + a, o + a + b, o + b], t, c)
        (x, y, z), (X, Y, Z) = lo, hi; e = bevel; face([x, y, z], [0, 0, Z - e - z], [0, Y - y, 0], 'x'); face([X, y, Z - e], [0, 0, z - Z + e], [0, Y - y, 0], 'X'); face([x, y, z], [X - x, 0, 0], [0, 0, Z - e - z], 'y'); face([x, Y, Z - e], [X - x, 0, 0], [0, 0, z - Z + e], 'Y'); face([X, y, z], [x - X, 0, 0], [0, Y - y, 0], 'z'); face([x + e, y + e, Z], [X - x - 2 * e, 0, 0], [0, Y - y - 2 * e, 0], 'Z')
        if e:
            A = [[x, y, Z - e], [X, y, Z - e], [X, Y, Z - e], [x, Y, Z - e]]; B = [[x + e, y + e, Z], [X - e, y + e, Z], [X - e, Y - e, Z], [x + e, Y - e, Z]]; m = uv(area, [.3, .5, .5, .3], [.4, .4, .44, .44])
            for i, k in enumerate((.82, .9, 1.15, .95)): j = (i + 1) % 4; s.quad([A[i], A[j], B[j], B[i]], m, np.asarray(c) * k)
        return s
    def arr(s): return [np.concatenate(q) for q in (s.p, s.n, s.t, s.c, s.i)]
def merge(m, o, R=np.eye(3), at=(0, 0, 0), scale=(1, 1, 1), tint=(1, 1, 1)):
    p, n, t, c, i = o.arr(); return m.add(p * np.asarray(scale) @ np.asarray(R).T + np.asarray(at), n / np.asarray(scale) @ np.asarray(R).T, t, i, c * np.asarray(tint))
def rot(ax, a): c, s = np.cos(a), np.sin(a); return np.array({'x': [[1, 0, 0], [0, c, -s], [0, s, c]], 'y': [[c, 0, s], [0, 1, 0], [-s, 0, c]], 'z': [[c, -s, 0], [s, c, 0], [0, 0, 1]]}[ax])
def arc(r0, y0, r1, y1, n, bulge):  # 兩點間的圓弧輪廓，bulge 是中段往外鼓的量
    t = np.linspace(0, 1, n + 1); d = np.array([r1 - r0, y1 - y0]); l = np.hypot(*d); nrm = np.array([d[1], -d[0]]) / l; return [tuple(np.round(np.array([r0, y0]) + d * k + nrm * bulge * 4 * k * (1 - k), 5)) for k in t]

def flask(k, colour):
    g, m = Mesh(), Mesh(); area = f'glass{colour}'
    if k == 0:  # 圓肚
        r = .077; a = np.linspace(-1.10, 1.27, 11); body = [(.0, .002), (.026, .0), (.0295, .0045)] + [(round(r * np.cos(q), 5), round(.0755 + r * np.sin(q), 5)) for q in a]; neck = [(.0215, .160), (.021, .180), (.0225, .1835), (.0225, .1835), (.031, .1845), (.0325, .190), (.031, .1955), (.0235, .1965)]; H, yl, rn = .1965, .098, .0235; prof = body + neck; seg, flat = 18, False
    elif k == 1:  # 長身、收腰肩
        prof = [(0, .002), (.038, 0), (.043, .004)] + arc(.044, .008, .057, .118, 5, .003)[1:] + arc(.057, .118, .021, .188, 5, .010)[1:] + [(.0185, .214), (.0195, .2255), (.0195, .2255), (.028, .2265), (.0295, .232), (.028, .2375), (.021, .2385)]; H, yl, rn, seg, flat = .2385, .138, .021, 16, False
    else:  # 切面方肩
        prof = [(0, .002), (.066, 0), (.074, .008), (.079, .020), (.079, .094), (.070, .110), (.034, .124), (.027, .130), (.026, .152), (.037, .154), (.039, .160), (.036, .166), (.028, .167)]; H, yl, rn, seg, flat = .167, .084, .028, 8, True
    g.lathe(prof, seg, area, vs=lambda y: LEVEL * y / yl if y < yl else LEVEL + (1 - LEVEL) * (y - yl) / (H - yl), flat=flat)
    if k == 2:  # 玻璃瓶塞：切面水滴
        g.lathe([(.020, .166), (.022, .172), (.036, .190), (.034, .206), (.016, .222), (0, .226)], 8, area, .64, .98, flat=True)
    else: m.lathe([(rn * .93, H - .004), (rn * 1.02, H + .018), (rn * 1.02, H + .018), (rn * .86, H + .022), (0, H + .023)], 10, 'cork')
    if k == 0:  # 瓶頸繞兩圈細繩，垂一張小吊牌
        for y in (.158, .1635): m.lathe([(.0215, y), (.0258, y + .0028), (.0215, y + .0056)], 12, 'twine')
        a = np.linspace(0, 1, 4); P = np.array([[[x, .148 - .044 * q, .030 + .052 * np.sin(q * 1.15) + .003] for x in (-.0155, .0155)] for q in 1 - a]); T = uv('label0', np.array([[0, 1]] * 4), np.array([[q, q] for q in a])); m.grid(P, T); m.grid(P - [0, 0, .0016], T, (.6, .55, .5), flip=True)
    if k == 1: patch(m, 'label1', .0588, .042, .105, .62, lambda y: .0455 + (y - .008) * .1182 + .0032 * 4 * ((y - .008) / .11) * (1 - (y - .008) / .11) + .0012)
    if k == 2:  # 前後切面各貼一張標籤；瓶頸纏麻線
        for q in (1, -1):
            f = .079 * np.cos(np.pi / 8) + .0012; X, y0, y1 = .024, .028, .084; p = np.array([[-X, y0, f], [X, y0, f], [X, y1, f], [-X, y1, f]]) @ rot('y', 0 if q > 0 else np.pi).T; m.quad(p @ rot('y', np.pi / 8).T, uv('label0', [0, 1, 1, 0], [0, 0, 1, 1]))
        for y in (.134, .140): m.lathe([(.0262, y), (.0305, y + .003), (.0262, y + .006)], 8, 'twine')
    return {'glass': g, 'matte': m}
def patch(m, area, r, y0, y1, half, rad):  # 貼在瓶身弧面上的標籤，朝 +Z
    a = np.linspace(-half, half, 7); y = np.linspace(y0, y1, 4); P = np.array([[[np.sin(q) * rad(h), h, np.cos(q) * rad(h)] for q in a] for h in y]); m.grid(P, uv(area, np.repeat(np.linspace(0, 1, 7)[None], 4, 0), np.repeat(np.linspace(0, 1, 4)[:, None], 7, 1)))

def book(k):
    """單位書：x 厚、y 高、z 深；圓背朝 +Z，書皮四周比書頁大一圈"""
    t, p = Mesh(), Mesh(); n = 7; a = np.linspace(-1, 1, n); zs = lambda q: .5 - .09 * q * q; ring = np.array([[q * .5, zs(q)] for q in a]); T = lambda v0, v1, R: uv(f'spine{k}', np.repeat(((a + 1) / 2)[None], R, 0), np.repeat(np.linspace(v0, v1, R)[:, None], n, 1))
    t.grid([[[x, y, z] for x, z in ring] for y in (0, 1)], T(0, 1, 2))
    for y in ([.18, .38, .62, .82], [], [.28, .72])[k]:  # 書背的竹節
        P = [[[x * (1 + e * .9), y + d, z + e * .32] for x, z in ring] for d, e in ((-.022, 0), (-.012, .09), (.012, .09), (.022, 0))]; t.grid(P, T(y - .02, y + .02, 4), (1.12, 1.12, 1.12))
    L = lambda b: uv('leather', *zip(*b)); w = .10; sq = [(0, 0), (1, 0), (1, 1), (0, 1)]
    for s in (-1, 1):  # 兩片硬書皮：外面、內面、頂、底、書口側
        x0, x1 = s * .5, s * (.5 - w); f = .41; o = lambda q: q if s > 0 else q[::-1]; t.quad(o([[x0, 0, f], [x0, 0, -.5], [x0, 1, -.5], [x0, 1, f]]), L(o(sq))); t.quad(o([[x1, 0, -.5], [x1, 0, f], [x1, 1, f], [x1, 1, -.5]]), L(o(sq)), (.7, .7, .7)); t.quad(o([[x0, 1, f], [x0, 1, -.5], [x1, 1, -.5], [x1, 1, f]]), L(o([(0, 0), (1, 0), (1, .06), (0, .06)])), (1.1, 1.1, 1.1)); t.quad(o([[x0, 0, -.5], [x0, 0, f], [x1, 0, f], [x1, 0, -.5]]), L(o([(0, 0), (1, 0), (1, .06), (0, .06)])), (.6, .6, .6)); t.quad(o([[x0, 0, -.5], [x1, 0, -.5], [x1, 1, -.5], [x0, 1, -.5]]), L(o([(0, 0), (.08, 0), (.08, 1), (0, 1)])))
    for y, s in ((1, 1), (0, -1)):  # 書背頂底的收口
        c = [0, y, .41]
        for i in range(n - 1): q = [c, [*[ring[i + 1][0]], y, ring[i + 1][1]], [ring[i][0], y, ring[i][1]]]; q = q if s > 0 else q[::-1]; t.quad([*q, q[2]], L([(.5, .5), (.55, .5), (.5, .55), (.5, .55)]), (.75, .75, .75))
    x, y0, y1, z0, z1 = .5 - w, .03, .955, -.455, .42; g = lambda b: uv('pages', *zip(*b))
    p.quad([[-x, y1, z1], [x, y1, z1], [x, y1, z0], [-x, y1, z0]], g(sq)); p.quad([[x, y0, z0], [-x, y0, z0], [-x, y1, z0], [x, y1, z0]], g(sq)); p.quad([[-x, y0, z0], [x, y0, z0], [x, y0, z1], [-x, y0, z1]], g(sq), (.5, .5, .5))
    gold = lambda y, h, e=.012: p.grid([[[q[0] * (1 + e), y + d, q[1] + e] for q in ring] for d in (0, h)], uv('brass', np.repeat(((a + 1) / 2)[None], 2, 0), [[.55] * n, [.75] * n]))
    for y in ([.10, .885], [.07, .10, .885, .915], [.12, .865])[k]: gold(y, .014)
    if k != 1: y0, y1 = ((.44, .57), (.40, .60))[k // 2]; p.grid([[[q[0] * .80, y, .5 - .09 * (q[0] * 1.6) ** 2 + .016] for q in ring] for y in (y0, y1)], uv('label1' if k else 'label0', np.repeat(((a + 1) / 2)[None], 2, 0), [[.36] * n, [.92] * n]))
    return {'matte__tint': t, 'matte': p}

def cloth_fold(layers, w, d, lift, seed, area, tie=False):
    """一疊摺好的布：每層是對摺的布片，前後緣是兩道圓摺邊；層與層錯開，表面微微起伏"""
    rng = np.random.default_rng([SEED, 77, seed]); m, tw = Mesh(), Mesh(); y = 0
    for l in range(layers):
        h = lift * rng.uniform(.94, 1.06); ox, oz, ww, dd = rng.uniform(-.005, .005), rng.uniform(-.006, .004), w * rng.uniform(.95, 1) / 2, d * rng.uniform(.96, 1) / 2; r = h / 4; th = np.linspace(-np.pi / 2, np.pi / 2, 6); loop = []  # 剖面（z, y）：底面 → 前緣兩道圓邊 → 頂面 → 後緣
        for yc in (r, 3 * r): loop += [(dd - r + r * np.cos(q) * 1.25, yc + r * np.sin(q)) for q in th]
        top = [(z, h) for z in np.linspace(dd - r, -dd + r, 6)[1:-1]]; back = [(-q[0], q[1]) for q in loop[::-1]]; bot = [(z, 0) for z in np.linspace(-dd + r, dd - r, 4)[1:-1]]; prof = loop + top + back + bot + [loop[0]]; z, yy = np.array(prof).T; xs = np.linspace(-ww, ww, 9); f1, f2, f3 = rng.uniform(0, 6.28, 3)
        P = np.zeros((len(prof), 9, 3)); T = np.zeros((len(prof), 9, 2)); C = np.zeros((len(prof), 9, 3)); s = np.r_[0, np.cumsum(np.hypot(np.diff(z), np.diff(yy)))]; s /= s[-1]
        for j, x in enumerate(xs):
            e = np.clip((abs(x) - ww * .82) / (ww * .18), 0, 1); wave = .0022 * np.sin(x * 46 + f1 + z * 14) + .0016 * np.sin(x * 90 + f2 - z * 31); hi = (yy / h) ** 2; P[:, j] = np.stack([np.full(len(z), x) + ox + .003 * np.sin(z * 24 + f3) * (abs(x) / ww), y + yy + wave * hi - .004 * e * hi * (l == layers - 1), z + oz + .003 * np.sin(x * 38 + f1) * np.sign(z)], -1)
            T[:, j] = uv(area, np.full(len(z), j / 8), s); notch = np.exp(-((yy - h / 2) / (h * .13)) ** 2) * (np.abs(z) > dd - 2 * r); C[:, j] = ((.62 + .38 * ss(0, h * .32, yy)) * (1 - .45 * notch) * (1 + .10 * np.sin(x * 46 + f1 + z * 14) * hi))[:, None]
        m.grid(P, T, C)
        for j, s_ in ((0, -1), (8, 1)):  # 兩側露出的布層
            q = P[:-1, j]; cen = q.mean(0) + [s_ * .001, 0, 0]
            for i in range(len(q)): a, b = q[i], q[(i + 1) % len(q)]; tri = [cen, a, b] if s_ < 0 else [cen, b, a]; g = lambda v: uv('clothside', np.clip((v[2] / d) + .5, 0, 1), np.clip((v[1] - y) / h * .5 + (l % 2) * .5, 0, 1)); m.quad([*tri, tri[2]], [g(v) for v in tri] + [g(tri[2])], (.86, .86, .86))
        y += h * .985
    if tie:  # 十字綁繩
        for ax in ('x', 'z'):
            e = .0045; X, Z = w / 2 + .003, d / 2 + .004; Y = y + .003
            if ax == 'x': tw.box([-.006, 0, -Z], [.006, Y, Z], 'twine', skip='yz' if 0 else 'y')
            else: tw.box([-X, 0, -.006], [X, Y, .006], 'twine', skip='y')
        for q in (-1, 1): merge(tw, Mesh().lathe([(0, -.004), (.013, -.002), (.016, .003), (.010, .007), (0, .008)], 10, 'twine'), rot('z', q * .5), (q * .014, Y + .004, 0), (1.2, 1, .7))
    return {'matte__tint': m, 'matte': tw} if tie else {'matte__tint': m}
def cloth_rolls():
    """並排兩捲布，軸朝 +Z，看得到捲心"""
    m, t = Mesh(), Mesh(); rng = np.random.default_rng([SEED, 90])
    for x, r, L in ((-.062, .058, .285), (.060, .054, .27)):
        o = Mesh(); f = rng.uniform(0, 6); wob = lambda a, y: 1 + .012 * np.sin(a * 3 + f) + .010 * np.sin(y * 60 + f) + .05 * np.exp(-((((a - f + np.pi) % (2 * np.pi)) - np.pi) / .16) ** 2); prof = [(r * .97, 0), (r, .008), (r, L * .33), (r * .985, L * .5), (r, L * .67), (r, L - .008), (r * .97, L)]; o.lathe(prof, 18, 'cloth1', wob=wob)
        a = np.linspace(0, 2 * np.pi, 19)
        for y, s in ((0, -1), (L, 1)):
            for i in range(18): p = [np.array([0, y, 0])] + [np.array([np.cos(q) * r * .97 * wob(q, y), y, np.sin(q) * r * .97 * wob(q, y)]) for q in (a[i + 1], a[i])]; p = p if s > 0 else [p[0], p[2], p[1]]; g = lambda v: uv('spiral', .5 + v[0] / r * .49, .5 + v[2] / r * .49); o.quad([*p, p[2]], [g(v) for v in p] + [g(p[2])])
        merge(m, o, rot('x', np.pi / 2), (x, r * 1.0, -L / 2)); b = Mesh().lathe([(r * 1.0, L * .47), (r * 1.045, L * .48), (r * 1.045, L * .52), (r * 1.0, L * .53)], 18, 'twine', turns=1); merge(t, b, rot('x', np.pi / 2), (x, r, -L / 2))
    return {'matte__tint': m, 'matte': t}
def jar():
    g, m = Mesh(), Mesh(); g.lathe([(0, .001), (.066, 0), (.071, .005), (.088, .035), (.101, .080), (.103, .115), (.095, .150), (.079, .176), (.074, .188), (.080, .196)], 20, 'glaze'); a = lambda q, y: 1 + .055 * np.sin(q * 9) * np.clip((.196 - y) / .03, 0, 1)
    m.lathe([(.102, .163), (.092, .176), (.083, .190), (.083, .199), (.070, .211), (.035, .218), (0, .2195)], 36, 'linen', wob=a); m.lathe([(.088, .163), (.102, .163)], 36, 'linen', wob=a, c=(.5, .5, .5)); m.lathe([(.082, .186), (.0885, .1895), (.082, .193)], 18, 'twine'); merge(m, Mesh().lathe([(0, -.004), (.012, -.002), (.015, .003), (0, .008)], 8, 'twine'), rot('x', np.pi / 2), (0, .189, .088)); return {'glaze__tint': g, 'matte': m}

DK = lin(hexc('#a08c78')) * lin(hexc('#dcdcda')); MID = lin(hexc('#c4ab92')) * lin(hexc('#dcdcda')); LT = lin(hexc('#e2c8a8')) * lin(hexc('#dcdcda'))  # 和引擎的 in-timber×DK 同一套底色
def counter():
    """櫃台背面，寬 3.6：四格，上排八個小抽屉，下層是 2×2 格架與大抽屉交錯。建模時朝 +Z，最後轉到 -Z（店員那一側）。外緣不超過 v1 檯面"""
    m, g = Mesh(), Mesh(); rng = np.random.default_rng([SEED, 5]); F = .315; B = lambda lo, hi, c, **k: m.box(lo, hi, c=np.asarray(c) * rng.uniform(.92, 1.08), rng=rng, **k)
    B([-1.80, 0, 0], [1.80, .985, .02], DK * .55, skip='xXyYz'); B([-1.80, 0, .02], [1.80, .07, F - .035], DK * .8, skip='xXyz'); B([-1.80, .07, .02], [1.80, .10, F], DK, skip='xXz'); B([-1.80, .945, .02], [1.80, .985, F], DK, skip='xXYz'); B([-1.80, .695, .02], [1.80, .72, F - .002], DK, skip='xXz')
    for i in range(5): x = -1.80 + i * .9; a, b = max(-1.80, x - .035), min(1.80, x + .035); B([a, .0, .02], [b, .985, F + .012], MID, bevel=.006, skip='yYz')
    def drawer(x0, x1, y0, y1, pulls, tag=False):
        B([x0, y0, .10], [x1, y1, F - .012], LT, bevel=.007, skip='z'); fr = .032
        for lo, hi in (([x0 + .004, y0 + .004], [x1 - .004, y0 + fr]), ([x0 + .004, y1 - fr], [x1 - .004, y1 - .004]), ([x0 + .004, y0 + fr], [x0 + fr, y1 - fr]), ([x1 - fr, y0 + fr], [x1 - .004, y1 - fr])): B([*lo, F - .013], [*hi, F + .002], MID, bevel=.004, skip='z', scale=.8)
        for q in pulls:
            x, y = (x0 + x1) / 2 + q, (y0 + y1) / 2 - (.022 if tag else 0); k = Mesh().lathe([(.016, 0), (.017, .003), (.007, .006), (.006, .016), (.015, .022), (.017, .029), (.012, .035), (0, .037)], 12, 'brass'); merge(g, k, rot('x', np.pi / 2), (x, y, F - .012))
        if tag: x, y = (x0 + x1) / 2, (y0 + y1) / 2 + .034; m.box([x - .042, y - .017, F - .012], [x + .042, y + .017, F - .006], 'brass', scale=2, rng=rng, skip='z'); m.quad([[x - .034, y - .011, F - .0055], [x + .034, y - .011, F - .0055], [x + .034, y + .011, F - .0055], [x - .034, y + .011, F - .0055]], uv('label0', [.25, .75, .75, .25], [.85, .85, .92, .92]))
    for i in range(4):
        a, b = -1.80 + i * .9 + .035, -1.80 + (i + 1) * .9 - .035; mid = (a + b) / 2; B([mid - .016, .72, .02], [mid + .016, .945, F - .002], MID, skip='yYz')
        for u, v in ((a, mid - .016), (mid + .016, b)): drawer(u + .006, v - .006, .727, .938, [0], True)
        if i % 2: B([a, .385, .02], [b, .407, F - .002], MID, skip='xXz'); drawer(a + .006, b - .006, .107, .378, [-.2, .2]); drawer(a + .006, b - .006, .414, .688, [-.2, .2])
        else:  # 格架：十字隔板，裡面放帳冊、布捲、小木盒
            B([mid - .012, .10, .02], [mid + .012, .695, F - .006], MID, skip='yYz'); B([a, .388, .02], [mid - .012, .408, F - .006], MID, skip='xXz'); B([mid + .012, .388, .02], [b, .408, F - .006], MID, skip='xXz'); cells = [(a, mid - .012, .10), (mid + .012, b, .10), (a, mid - .012, .408), (mid + .012, b, .408)]
            for j, (u, v, y) in enumerate(cells):
                q = (j + i) % 4; c = (u + v) / 2
                if q == 0:  # 直立帳冊
                    x = u + .025
                    for _ in range(6): t, h = rng.uniform(.034, .055), rng.uniform(.19, .245); k = int(rng.integers(3)); col = lin(hexc(['#8a4a3c', '#46646a', '#a98448', '#5c6b44', '#6e4a62'][int(rng.integers(5))])); [merge(m, o, at=(x + t / 2, y, .165), scale=(t, h, .20), tint=col if 'tint' in n else (1, 1, 1)) for n, o in BOOK[k].items()]; x += t + .004
                elif q == 1:  # 兩捲布與捲軸
                    o = cloth_rolls(); merge(m, o['matte__tint'], at=(c, y, .16), scale=(1.15, 1.15, .95), tint=lin(hexc('#c9b48c'))); merge(m, o['matte'], at=(c, y, .16), scale=(1.15, 1.15, .95))
                elif q == 2:  # 木盒，銅釦
                    B([c - .13, y, .05], [c + .13, y + .13, .27], LT, bevel=.006, skip='yz'); B([c - .137, y + .13, .045], [c + .137, y + .165, .277], MID, bevel=.006, skip='z'); g.box([c - .016, y + .105, .27], [c + .016, y + .145, .283], 'brass', scale=2, rng=rng, skip='z')
                else:  # 疊好的包裝布
                    merge(m, FOLD['matte__tint'], at=(c, y, .16), scale=(1.05, 1, .85), tint=lin(hexc('#8f7a58')))
    R = rot('y', np.pi); a, b = Mesh(), Mesh(); return {'matte': merge(a, m, R), 'glaze': merge(b, g, R)}
BOOK = [book(k) for k in range(3)]; FOLD = cloth_fold(4, .26, .30, .0375, 1, 'cloth0')
PARTS = {**{f'flask-{k}-{c}': (lambda k=k, c=c: flask(k, c)) for k in range(3) for c in range(5)}, **{f'book-{k}': (lambda k=k: BOOK[k]) for k in range(3)}, 'cloth-a': lambda: FOLD, 'cloth-b': lambda: cloth_fold(3, .24, .28, .038, 2, 'cloth1', True), 'cloth-roll': cloth_rolls, 'jar': jar, 'counter-back': counter}

# ---------------------------------------------------------------- GLB
def write(jpg):
    mats = [('glass', .10), ('matte', .88), ('glaze', .36)]; J = {'asset': {'version': '2.0', 'generator': 'sao-100-floors goods-v2'}, 'scene': 0, 'scenes': [{'nodes': []}], 'nodes': [], 'meshes': [], 'accessors': [], 'bufferViews': [], 'images': [], 'textures': [{'source': 0, 'sampler': 0}], 'samplers': [{'magFilter': 9729, 'minFilter': 9987, 'wrapS': 33071, 'wrapT': 33071}],
        'materials': [{'name': n, 'pbrMetallicRoughness': {'baseColorTexture': {'index': 0}, 'metallicFactor': 0, 'roughnessFactor': r}} for n, r in mats]}; blob = bytearray(); seen = {}; idx = {n: i for i, (n, _) in enumerate(mats)}
    def view(b, target=None): blob.extend(b'\0' * (-len(blob) % 4)); J['bufferViews'].append({'buffer': 0, 'byteOffset': len(blob), 'byteLength': len(b), **({'target': target} if target else {})}); blob.extend(b); return len(J['bufferViews']) - 1
    def acc(a, kind, comp, target, bounds=False, norm=False):  # 內容相同的資料只存一份：五種顏色的瓶子共用形狀
        b = a.tobytes(); h = (hashlib.sha256(b).digest(), kind, comp)
        if h not in seen: J['accessors'].append({'bufferView': view(b, target), 'componentType': comp, 'count': len(a), 'type': kind, **({'normalized': True} if norm else {}), **({'min': a.min(0).tolist(), 'max': a.max(0).tolist()} if bounds else {})}); seen[h] = len(J['accessors']) - 1
        return seen[h]
    rep = {}
    for name, f in PARTS.items():
        for tag, m in f().items():
            p, n, t, c, i = m.arr(); i = i.astype(np.uint16) if len(p) < 65536 else i.astype(np.uint32); col = np.clip(np.c_[c, np.ones(len(c))] * 255 / 1.3 + .5, 0, 255).astype(np.uint8); mat = tag.split('__')[0]  # 顏色存 1/1.3，引擎讀入時乘回來，才放得下比 1 亮的邊
            pr = {'attributes': {'POSITION': acc(p.astype(np.float32), 'VEC3', 5126, 34962, True), 'NORMAL': acc(n.astype(np.float32), 'VEC3', 5126, 34962), 'TEXCOORD_0': acc((np.clip(t, 0, 1) * 65535 + .5).astype(np.uint16), 'VEC2', 5123, 34962, norm=True), 'COLOR_0': acc(col, 'VEC4', 5121, 34962, norm=True)}, 'indices': acc(i.reshape(-1, 1), 'SCALAR', 5123 if i.dtype == np.uint16 else 5125, 34963), 'material': idx[mat]}
            J['meshes'].append({'primitives': [pr]}); J['nodes'].append({'name': f'{name}__{tag}', 'mesh': len(J['meshes']) - 1}); J['scenes'][0]['nodes'].append(len(J['nodes']) - 1); rep.setdefault(name, 0); rep[name] += len(i)
    J['images'].append({'bufferView': view(jpg), 'mimeType': 'image/jpeg', 'name': 'shop-goods-v2'}); blob.extend(b'\0' * (-len(blob) % 4)); J['buffers'] = [{'byteLength': len(blob)}]; js = json.dumps(J, separators=(',', ':')).encode(); js += b' ' * (-len(js) % 4)
    return struct.pack('<III', 0x46546C67, 2, 28 + len(js) + len(blob)) + struct.pack('<II', len(js), 0x4E4F534A) + js + struct.pack('<II', len(blob), 0x004E4942) + bytes(blob), rep
if __name__ == '__main__':
    jpg = atlas(); glb, rep = write(jpg); OUT.mkdir(parents=True, exist_ok=True); (OUT / 'shop-goods-v2.glb').write_bytes(glb); sha = lambda b: hashlib.sha256(b).hexdigest()
    if len(sys.argv) > 1: pathlib.Path(sys.argv[1]).write_bytes(jpg)
    rec = {'shop-goods-v2.glb': {'method': '程序化建模與繪製：Python 3＋numpy＋PIL。幾何由輪廓、剖面與格線參數算出，圖集逐區用筆觸函式畫成。沒有使用生圖模型',
        'source': {'wood 區': 'assets/street/timber.webp 裁切（專案原創手繪圖，未改色）', '其餘 21 區': None},
        'design_prompt': '手繪動畫背景風的雜貨店小物。三種藥水瓶（圓肚、長身、切面方肩），玻璃感靠畫出來：厚瓶底、透光的液體、明亮的液面線、窗形高光，全部不透明；軟木塞、麻線、只有圖案的紙標籤。書有圓背、竹節、書口與燙金線。布是摺好的布疊與布捲，看得到圓摺邊、層次與捲心。陶罐半截釉、布蓋綁繩。櫃台背面有八個小抽屉、四個大抽屉與兩組格架，銅鈕、標籤框。暖色、低彩度、不寫實。', 'prompt_note': '這段文字是定義外觀用的設計稿，由程式參數實作；沒有送進任何生圖模型',
        'params': {'seed': SEED, 'potion_colors': POTIONS, 'liquid_level': LEVEL, 'atlas': [N, N], 'atlas_jpeg_quality': 90, 'roughness': {'glass': .10, 'matte': .88, 'glaze': .36}, 'metallicFactor': 0, 'color0_scale': '1/1.3', 'compression': '無（檔案小，未用 gltfpack）'},
        'triangles': rep, 'tool': 'docs/walk/tools/goods-v2/build.py', 'versions': {'python': sys.version.split()[0], 'numpy': np.__version__, 'PIL': PILV}, 'bytes': len(glb), 'sha256': sha(glb), 'texture': {'embedded': 'image/jpeg', 'size': f'{N}x{N}', 'bytes': len(jpg), 'sha256': sha(jpg)}}}
    (OUT / 'SOURCES.json').write_text(json.dumps(rec, ensure_ascii=False, indent=1) + '\n', 'utf-8'); print('glb', len(glb), 'jpg', len(jpg), 'tris', sum(rep.values()), rep)
