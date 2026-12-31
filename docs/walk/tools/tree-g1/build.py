#!/usr/bin/env python3
"""樹木枝幹自然化（G1）生成器，資料驅動。樹種、骨架、seed、細節等級、樹皮與版本字串都在設定檔，程式裡沒有樹種常數。

用法：python3 docs/walk/tools/tree-g1/build.py <設定檔.json> <輸出目錄> [--lod full|lite] [--check]
      --check：和設定檔 expect 的 sha256 比對，不符就以 1 結束
需要 numpy、scipy、Pillow。輸入只有設定檔、骨架 JSON 與 docs/walk/models/ 的 GLB，不連網。

幾何規則
  中心線  主幹＋中央主枝（leader）是同一條三次樣條，側主枝、次枝各自一條；沒有逐環亂數
  拓樸    側主枝與次枝（L1）由母枝表面的洞口環長出來，共用頂點；L2／L3 是封底錐管，基部藏在母枝內
  收分    每個分岔處 A母前＝A母後＋A子（設計半徑）；兩個分岔之間以指數收細，係數由末端半徑反解
  葉片    枝梢釘在原位，葉柄位移＝所在枝條折線在該點的位移；葉片只平移，碰撞節點原封複製
"""
import argparse, hashlib, io, json, math, os, struct, sys
import numpy as np
from PIL import Image
from scipy.interpolate import CubicSpline
from scipy.optimize import minimize

HERE = os.path.dirname(os.path.abspath(__file__)); MODELS = os.path.normpath(os.path.join(HERE, '../../models')) + '/'
TAU = 2 * math.pi; UP = np.array([0., 1, 0]); BK = TW = LF = COL = None      # 節點名稱，由設定檔填入
TYPE = {1: 'SCALAR', 2: 'VEC2', 3: 'VEC3', 4: 'VEC4'}; COMP = {'uint32': 5125, 'float32': 5126, 'uint8': 5121}; DT = {5121: np.uint8, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
unit = lambda v: v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-12)
smooth = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))
sha = lambda b: hashlib.sha256(b).hexdigest()


def frame(d): u = np.cross(d, UP); u = unit(u if np.linalg.norm(u) > 1e-4 else np.cross(d, [1., 0, 0])); return u, unit(np.cross(d, u))


def read(f):
    """GLB → ({節點: {屬性: 陣列, index}}, [貼圖 bytes], glTF JSON)"""
    d = open(f, 'rb').read(); n = struct.unpack('<I', d[12:16])[0]; g = json.loads(d[20:20 + n]); b = d[28 + n:]; o = {}
    def acc(i): a = g['accessors'][i]; v = g['bufferViews'][a['bufferView']]; w = {v: k for k, v in TYPE.items()}[a['type']]; return np.frombuffer(b, DT[a['componentType']], a['count'] * w, v.get('byteOffset', 0) + a.get('byteOffset', 0)).reshape(a['count'], w).copy()
    for q in g['nodes']: p = g['meshes'][q['mesh']]['primitives'][0]; o[q['name']] = {**{k: acc(v) for k, v in p['attributes'].items()}, 'index': acc(p['indices'])}
    return o, [b[v.get('byteOffset', 0):v.get('byteOffset', 0) + v['byteLength']] for v in (g['bufferViews'][i['bufferView']] for i in g['images'])], g


# ---------------- 網格：頂點銲接、UV 掛在三角形角上 ----------------
class Mesh:
    def __init__(s): s.P, s.C, s.F, s.UV, s.part = [], [], [], [], []

    def add(s, P, c):
        a = len(s.P); s.P += [np.asarray(p, float) for p in P]; s.C += [np.asarray(c, float)] * len(P) if np.ndim(c) == 1 else list(c); return list(range(a, len(s.P)))

    def tri(s, a, b, c, ua, ub, uc, part): s.F.append((a, b, c)); s.UV.append((ua, ub, uc)); s.part.append(part)

    def strip(s, A, B, ua, ub, part, skip=()):
        """兩環之間補面；環為 (角度, 頂點編號)，長度可不同（貪婪拉鍊）。ua／ub：第 j 個角（含繞回的最後一個）的 UV"""
        n, m = len(A), len(B)
        if n == m:
            for j in range(n):
                if j in skip: continue
                k = (j + 1) % n; s.tri(A[j], A[k], B[k], ua[j], ua[j + 1], ub[j + 1], part); s.tri(A[j], B[k], B[j], ua[j], ub[j + 1], ub[j], part)
            return
        i = j = 0
        while i < n or j < m:
            if j == m or (i < n and (i + 1) / n <= (j + 1) / m + 1e-9): s.tri(A[i], A[(i + 1) % n], B[j % m], ua[i], ua[i + 1], ub[j], part); i += 1
            else: s.tri(A[i % n], B[(j + 1) % m], B[j], ua[i], ub[j + 1], ub[j], part); j += 1

    def normals(s):
        P, F = np.array(s.P), np.array(s.F); f = np.cross(P[F[:, 1]] - P[F[:, 0]], P[F[:, 2]] - P[F[:, 0]]); n = np.zeros_like(P)
        for i in range(3): np.add.at(n, F[:, i], f)
        return unit(n)


class Curve:
    """中心線：密取樣後以弧長查詢；截面標架用平行移動，不扭轉"""
    def __init__(s, pts):
        s.p = np.asarray(pts, float); d = np.linalg.norm(np.diff(s.p, axis=0), axis=1); s.s = np.concatenate([[0], np.cumsum(d)]); s.L = s.s[-1]; s.t = unit(np.gradient(s.p, s.s, axis=0))
        u = np.array([1., 0, 0]); u = u - s.t[0] * (u @ s.t[0]); u = u if np.linalg.norm(u) > .2 else np.cross(s.t[0], [0, 0, 1.]); U = []
        for t in s.t: u = unit(u - t * (u @ t)); U.append(u)
        s.u = np.array(U)

    def _at(s, a, q): return np.array([np.interp(q, s.s, a[:, i]) for i in range(3)])
    def pos(s, q): return s._at(s.p, q)
    def frame(s, q): t = unit(s._at(s.t, q)); u = s._at(s.u, q); u = unit(u - t * (u @ t)); return u, np.cross(t, u), t
    def angle(s, q, d): u, v, _ = s.frame(q); return math.atan2(d @ v, d @ u) % TAU


# ---------------- 收分：截面積守恆 ----------------
def taper(r0, s0, s1, r1, forks, hold=-9.):
    """forks＝[(弧長, 子枝半徑)]。分岔處 r²←r²−c²；其間 r←r·e^(−k·ds)（hold 之前不收）。二分反解 k 使末端＝r1。回傳 (k, 事件表)"""
    def run(k):
        r, s, ev = r0, s0, []; w = lambda x: max(x, hold)
        for q, c in forks: r *= math.exp(-k * (w(q) - w(s))); a = r * r - c * c; b = r; r = math.sqrt(max(a, 1e-8)); ev.append((q, b, r)); s = q
        return r * math.exp(-k * (w(s1) - w(s))), ev
    lo, hi = -.6, 3.
    for _ in range(60): k = (lo + hi) / 2; lo, hi = (k, hi) if run(k)[0] > r1 else (lo, k)
    return k, run(k)[1]


def radius(q, r0, s0, k, ev, side=0, hold=-9.):
    """side<0：分岔前、>0：分岔後"""
    r, s = r0, s0
    for f, b, a in ev:
        if q < f - 1e-9 or (abs(q - f) < 1e-9 and side < 0): break
        r, s = a, f
    return r * math.exp(-k * (max(q, hold) - max(s, hold)))


# ---------------- 圓環（多邊形面積＝πr²，所以守恆式可直接在網格上量） ----------------
def ring(C, q, ph, r, shape=None):
    n = len(ph); r = r * math.sqrt(TAU / np.sin(np.diff(np.append(ph, ph[0] + TAU))).sum()); u, v, _ = C.frame(q); k = r * (np.ones(len(ph)) if shape is None else shape); return C.pos(q) + (np.cos(ph) * k)[:, None] * u + (np.sin(ph) * k)[:, None] * v


def spread(ph, i0, i1, mid, half):
    """把第 i0..i1 欄攤成以 mid 為中心、半寬 half 的洞口，其餘欄等分剩下的角度。回傳不取餘數的遞增角"""
    n = len(ph); w = i1 - i0; o = np.empty(n)
    for j in range(n): k = (j - i0) % n; o[j] = mid - half + 2 * half * k / w if k <= w else mid + half + (TAU - 2 * half) * (k - w) / (n - w)
    return o


def child_uv(rows, mirror, asp, tile, rep, off, unwrap=False):
    """各環角點 UV（含繞回的最後一角）。整數圈：u＝rep·角度；縱向每塊長度＝當處周長÷圈數，不拉伸。鏡射：公尺制"""
    v = 0; out = []; prev = None; a0 = None
    for k in rows:
        A = k['ph']; n = len(A)
        if unwrap and not mirror:                                  # 洞口環的角度會多出整圈：先展開到名義欄角附近，整根枝共用一個原點
            a0 = A if a0 is None else a0; nom = a0 if len(a0) == n else a0[0] + TAU * np.arange(n) / n; A = nom + (A - nom + math.pi) % TAU - math.pi
        ph = np.append(A, A[0] + TAU) - (a0[0] if unwrap and not mirror else A[0]); s = np.append(k['s'], k['s'][0]); mean = float(np.mean(k['s'])) if prev is None else float(k['q'])
        size = tile if mirror else TAU * k['r'] / rep
        if prev is None: base = 0.; v = 0.
        else: v += (mean - prev[0]) / ((size + prev[1]) / 2) if prev[2] else mean / size
        vv = v + (s - (0 if prev is None else mean)) / size; uu = np.minimum(ph, TAU - ph) * mirror / tile if mirror else ph / TAU * rep
        prev = (mean if prev is not None else 0., size, True); out.append(np.stack([uu + off[0], -vv / asp + off[1]], 1))
    return out


# ---------------- UV 接點：在貼圖上找讓接點兩側顏色最接近的位移 ----------------
def lab(rgb):
    c = np.asarray(rgb, float) / 255; c = np.where(c <= .04045, c / 12.92, ((c + .055) / 1.055) ** 2.4) @ np.array([[.4124, .2126, .0193], [.3576, .7152, .1192], [.1805, .0722, .9505]]) / [.9505, 1, 1.089]
    f = np.where(c > .008856, np.cbrt(np.maximum(c, 1e-9)), 7.787 * c + 16 / 116); return np.stack([116 * f[..., 1] - 16, 500 * (f[..., 0] - f[..., 1]), 200 * (f[..., 1] - f[..., 2])], -1)


class Bark:
    def __init__(s, png, N=128): s.N = N; im = Image.open(io.BytesIO(png)).convert('RGB'); s.png = png; s.asp = im.height / im.width; s.lab = lab(np.asarray(im.resize((s.N, s.N), Image.BOX), float))
    def at(s, uv): i = np.floor(np.asarray(uv) * s.N).astype(int) % s.N; return s.lab[i[..., 1], i[..., 0]]

    def best(s, A, B):
        """A：母枝側 UV、B：子枝側 UV（同點對應）。回傳 (位移, 最佳平均色差, 全部位移的平均色差)"""
        a = s.at(A); g = np.arange(0, s.N, 2); i = np.floor(np.asarray(B) * s.N).astype(int); X = s.lab[(i[:, 1][:, None, None] + g[None, :, None]) % s.N, (i[:, 0][:, None, None] + g[None, None, :]) % s.N]
        e = np.linalg.norm(X - a[:, None, None], axis=-1).mean(0); k = np.unravel_index(e.argmin(), e.shape); return np.array([g[k[1]], g[k[0]]]) / s.N, float(e.min()), float(e.mean())


def match_uv(bark, A, rings, S=9):
    """次枝接點的位移：在 bark（較細的格）上找「最差一邊的平均色差＋整圈平均的一半」最小的位移、折線起點與鏡射方向。只平移與換起點，不增加變形。
    A：母枝在洞口環上的座標；rings：{起點: 次枝第 0 圈座標}。回傳 (位移, 起點, 方向, 各邊平均色差)"""
    n = len(A) - 1; f = (np.arange(S) + .5) / S; N = bark.N; T = bark.lab.astype(np.float32); cut = lambda R: (R[:-1, None] + (R[1:] - R[:-1])[:, None] * f[None, :, None]).reshape(-1, 2); a = bark.at(cut(np.asarray(A))).astype(np.float32)[:, None, None]
    def scan(p, sg, gx, gy):
        i = np.floor(cut(rings[p] * [sg, 1]) * N).astype(int); X = T[(i[:, 1][:, None, None] + gy[None, :, None]) % N, (i[:, 0][:, None, None] + gx[None, None, :]) % N]; m = np.sqrt(((X - a) ** 2).sum(-1)).reshape(n, S, len(gy), len(gx)).mean(1); sc = m.max(0) + .5 * m.mean(0); k = np.unravel_index(sc.argmin(), sc.shape); return float(sc[k]), p, sg, int(gx[k[1]]), int(gy[k[0]]), m[(slice(None),) + k]
    g = np.arange(0, N, 4); top = sorted((scan(p, sg, g, g) for p in rings for sg in (1, -1)), key=lambda x: x[:5])[:4]; w = np.arange(-4, 5); b = min((scan(p, sg, x + w, y + w) for _, p, sg, x, y, _ in top), key=lambda x: x[:5]); return np.array([b[3], b[4]]) / N, b[1], b[2], b[5]      # 先每 4 格掃，再細修前 4 名


def fold(n, p, sg, w): q = (np.arange(n + 1) - p) * TAU / n % TAU; return np.minimum(q, TAU - q) * w * sg      # 鏡射座標的 u：從第 p 欄起算，半圈折返


def weld_uv(P, tris, base, A, m, asp, tile, axis, w):
    """次枝接點：第 0 圈固定用母枝在洞口環上的座標 A（兩側取到同一個貼圖點，接縫依構造連續），第 m+1 圈起維持次枝自身座標（只准整體平移），
    中間各圈由最小化變形求得。P：頂點；tris：[(三個 (圈, 欄), 三個頂點編號)]，欄 n 與欄 0 是同一點；base：各圈自身座標；axis：每個三角形的枝軸；w：權重
    A 為 None：不接母枝，第 0..m 圈都放開（只收斂變形），平移不動。能量（面積加權）＝拉伸 (r＋1/r)/2−1，加 dir·sin²(紋理直向與枝軸夾角)，加 dens·ln²(貼圖密度比)；後兩項有界或成長慢，拉伸項擋住退化面。回傳各圈新座標"""
    sz = [len(b) - 1 for b in base[:m + 2]]; at = np.concatenate([[0], np.cumsum(sz)]); n = sz[0]; K = np.array([1, asp]); W = lambda uv: np.asarray(uv) * K * tile                              # 換成公尺，兩向同尺度
    ids = np.array([[at[i] + j % sz[i] for i, j in t] for t, _ in tris]); V = np.array([v for _, v in tris]); e1, e2 = P[V[:, 1]] - P[V[:, 0]], P[V[:, 2]] - P[V[:, 0]]; N = np.cross(e1, e2); ar = np.linalg.norm(N, axis=1) / 2; N = unit(N); ax = axis - N * (axis * N).sum(1)[:, None]; st = np.linalg.norm(ax, axis=1); ax = unit(ax); ar = ar / ar.sum()
    a11, a12, a22 = (e1 * e1).sum(1), (e1 * e2).sum(1), (e2 * e2).sum(1); x1, x2 = (e1 * ax).sum(1), (e2 * ax).sum(1)
    B0 = np.concatenate([W(b[:-1]) for b in base[:m + 2]]); r0 = n if A is not None else 0; free = at[m + 1] - r0
    if r0: B0[:n] = W(A[:n])
    def full(z): Z = np.broadcast_to(B0, z.shape[:-1] + B0.shape).copy(); o = z[..., None, :2] * (r0 > 0); Z[..., n:, :] += o; Z[..., r0:r0 + free, :] += z[..., 2:].reshape(z.shape[:-1] + (free, 2)); return Z
    def energy(z):
        T = full(z)[..., ids, :]; u, v = T[..., 1, :] - T[..., 0, :], T[..., 2, :] - T[..., 0, :]; D = u[..., 0] * v[..., 1] - u[..., 1] * v[..., 0]; D2 = D * D + 1e-14
        # ∂P/∂u＝(e1·v2 − e2·u2)/D、∂P/∂v＝(e2·u1 − e1·v1)/D
        a, b, c, d = v[..., 1], -u[..., 1], -v[..., 0], u[..., 0]; E = (a * a * a11 + 2 * a * b * a12 + b * b * a22) / D2; G = (c * c * a11 + 2 * c * d * a12 + d * d * a22) / D2; det = np.sqrt(np.maximum(a11 * a22 - a12 ** 2, 1e-20) / D2)
        cs = (c * x1 + d * x2) ** 2 / np.maximum(D2 * G, 1e-20); return (ar * ((E + G) / (2 * det) - 1 + w['dir'] * (1 - np.minimum(cs, 1)) * (st > .2) + w['dens'] * np.log(det) ** 2)).sum(-1)
    H = 1e-6
    def fg(z): S = np.eye(len(z)) * H; e = energy(np.concatenate([z + S, z - S])); return float(energy(z)), (e[:len(z)] - e[len(z):]) / (2 * H)
    o = W(A[:n]).mean(0) - W(base[0][:n]).mean(0) if r0 else 0; best = None
    for dv in w['start'] if r0 else [0]:                                                    # 整體平移的幾個起點；中間各圈由母枝座標線性過渡
        z = np.zeros(2 + 2 * free); z[:2] = o + np.array([0, dv * tile])
        for i in range(1, m + 1) if r0 else (): f = 1 - i / (m + 1); z[2 + 2 * n * (i - 1):2 + 2 * n * i] = (f * (B0[:n] - (W(base[0][:n]) + z[:2]))).ravel()
        q = minimize(fg, z, jac=True, method='L-BFGS-B', options=dict(maxiter=600, maxfun=1200)); best = q if best is None or q.fun < best.fun - 1e-9 else best
    Z = np.round(full(best.x) / (K * tile), 5); Z = [Z[at[i]:at[i + 1]] for i in range(m + 1)]; off = np.round(best.x[:2] / (K * tile), 5); return ([np.concatenate([A[:n], A[:1]])] if r0 else []) + [np.concatenate([Z[i], Z[i][:1]]) for i in range(1 if r0 else 0, m + 1)] + [b + off * (r0 > 0) for b in base[m + 1:]], float(best.fun)


def edge_uv(uv, n=5): f = np.arange(n) / n; return np.concatenate([uv[i] + (uv[i + 1] - uv[i]) * f[:, None] for i in range(len(uv) - 1)])


# ---------------- 整棵樹 ----------------
class Tree:
    def __init__(s, cfg, Q, twigs):
        s.cfg, s.S, s.Q, s.twigs = cfg, cfg['shape'], Q, twigs; t = cfg['tree']; s.LIMBS, s.B0, s.lead, s.K, s.TW = t['limbs'], np.array(t['origin'], float), t['leader'], t['l1PerLimb'], t['twig']; s.nl = len(s.LIMBS); s.G = s.nl * s.K; s.sides = [k for k in range(s.nl) if k != s.lead]; s.prof = list(zip(*t['trunkProfile'])); s.BA = np.array(t['barkColour'], float)
        assert sorted(s.S['order']) == s.sides and all(len(s.S[k]) == len(s.sides) for k in ('hole', 'open', 'half', 'forkRadius', 'lean'))
        s.rng = np.random.RandomState(s.S['rng']); s.M = Mesh(); s.joins = []; s.rep = dict(area=[]); s.strips = []; s.poly = {}; s.tube = {}
        s.span = s.LIMBS[s.lead][1] - s.B0[1]; s.plan(); s.skeleton(); s.build()

    # 亂數一律先抽完、以枝為鍵，full 與 lite 用同一組骨架
    def plan(s):
        r = s.rng; s.off = {k: [(r.uniform(.03, .13) * r.choice([-1, 1], p=[.25, .75]), r.uniform(.05, .14) * g) for g in ((1, -1, 1) if r.rand() < .5 else (-1, 1, -1))] for k in range(s.nl)}
        s.l1jit = r.uniform(-.022, .022, (s.nl, s.K)); s.l1jit[:, 0] = np.abs(s.l1jit[:, 0]); s.l1bow = r.uniform(.03, .065, (s.nl, s.K)); s.l1ang = r.uniform(0, TAU, (s.nl, s.K)); s.l1r = r.uniform(.9, 1.1, (s.nl, s.K)); s.root = np.sort((np.arange(s.S['roots']) + r.uniform(-.28, .28, s.S['roots'])) * TAU / s.S['roots'] + r.uniform(0, TAU)); s.rootA = r.uniform(.11, .22, s.S['roots']); s.lob = r.uniform(0, TAU, 4)
        s.r2 = np.random.RandomState(s.S['rng'] + 7)

    def skeleton(s):
        S = s.S; s.order = tuple(S['order']); s.yf = [S['yf']]
        for p, q in zip(S['hole'], S['hole'][1:]): s.yf.append(s.yf[-1] + p + q)                  # 相鄰兩個分岔共用一環
        y1, ye = s.yf[0], s.yf[-1]; LIMBS, B0, top = s.LIMBS, s.B0, s.LIMBS[s.lead]
        hd = lambda k: unit(np.array([LIMBS[k][0], 0, LIMBS[k][2]])); L = lambda k, t: B0 + (np.array(LIMBS[k][:3]) - B0) * t
        # 主幹＋中央主枝：分岔後中心線偏離側枝一側（受側枝牽動），上段回到 v4 中央主枝線並疊低頻側偏，梢點釘在 v4
        (x1, z1), (x2, z2), (x3, z3) = S['sway']; o = s.off[s.lead]; K = [(-.25, np.array([0, 0, 0.])), (0, np.zeros(3)), (S['swayY'][0], np.array([x1, 0, z1])), (S['swayY'][1], np.array([x2, 0, z2])), (y1, np.array([x3, 0, z3]))]
        c = np.array([x3, 0, z3]) * .5
        for k, w in zip(s.order, S['lean']): c = c - hd(k) * w
        K.append((ye + .25, c + S['leanBias']))
        for t, (p, q) in zip((.28, .52, .76), o): c = L(s.lead, t); K.append((c[1], np.array([c[0] + p * .8, 0, c[2] + q * .8])))
        K.append((top[1], np.array([top[0], 0, top[2]]))); y = np.array([k[0] for k in K]); X = np.array([k[1] for k in K]); X[:, 1] = y; f = CubicSpline(y, X, bc_type=((1, [0, 1, 0]), (1, (lambda e: e / e[1])(s.tipdir(s.lead))))); s.trunk_y = f; g = np.linspace(-.25, top[1], 700); s.CT = [f(g)]
        s.limb = {}
        for i, (k, yf) in enumerate(zip(s.order, s.yf)):
            A = f(yf); t0 = unit(f(yf, 1)); h = hd(k); h = unit(h - t0 * (h @ t0)); side = np.cross(UP, hd(k)); r = S['forkRadius'][i] or np.interp(yf, *s.prof); H = A + h * r; d = unit(t0 * math.cos(S['open'][i]) + h * math.sin(S['open'][i]))
            ts = [.20, .42, .68]; P = [H] + [L(k, t) + hd(k) * (p + (.10 if j == 0 else 0)) + side * q for j, (t, (p, q)) in enumerate(zip(ts, s.off[k]))] + [L(k, 1.)]; tk = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))]); c = CubicSpline(tk, P, bc_type=((1, d), (1, s.tipdir(k)))); s.limb[k] = dict(H=H, c=c, tk=tk, tv=np.array([0] + ts + [1.]), h=h, yf=yf)

    def tipdir(s, k): one = [t for t in s.twigs if t['level'] == 1][k * s.K + s.K - 1]; return unit(unit(np.array(s.LIMBS[k][:3]) - s.B0) + one['dir'])

    def limb_at(s, k, t):                                        # v4 主枝參數 t → 新中心線上的點
        if k == s.lead: return s.trunk_y(s.B0[1] + s.span * t)
        q = s.limb[k]; return q['c'](np.interp(t, q['tv'], q['tk']))

    # ---- 次枝與細枝的折線 ----
    def twig_curves(s):
        tw, LIMBS, B0 = s.twigs, s.LIMBS, s.B0; ones = [t for t in tw if t['level'] == 1]; s.ones = ones; assert len(ones) == s.G, (len(ones), s.G); s.info = {}; kids = {}
        for t in tw:
            if t['level'] == 2: kids.setdefault(t['g'], []).append(t)
        for t in tw:
            if t['level'] == 3:
                p = min(kids[t['g']], key=lambda q: np.linalg.norm(np.cross(t['p0'] - q['p0'], q['dir'])) + (0 if -1e-6 < (t['p0'] - q['p0']) @ q['dir'] < np.linalg.norm(q['p1'] - q['p0']) + 1e-6 else 9)); t['par'] = p; t['u'] = float((t['p0'] - p['p0']) @ p['dir'] / np.linalg.norm(p['p1'] - p['p0'])); assert np.linalg.norm(p['p0'] + (p['p1'] - p['p0']) * t['u'] - t['p0']) < 1e-6
        for g, one in enumerate(ones):
            li, k = divmod(g, s.K); L = np.linalg.norm(one['p1'] - one['p0']); E = np.array(LIMBS[li][:3]); t4 = float((one['p0'] - B0) @ (E - B0) / ((E - B0) @ (E - B0))); ks = kids[g]
            r2 = []
            for t in ks: l = np.linalg.norm(t['p1'] - t['p0']); t['L'] = l; t['u'] = float((t['p0'] - one['p0']) @ one['dir'] / L); t['r'] = s.TW['l2Radius'] * (l / s.TW['l2RefLength']) ** .8 * s.r2.uniform(.92, 1.08); r2.append(t['r'])
            base = 1.07 * math.sqrt(sum(r * r for r in r2)) * (s.l1r[li, k] * .5 + .5); s.info[g] = dict(li=li, k=k, L=L, t4=t4, kids=ks, r=base)

    def build(s):
        s.twig_curves(); M, Q, S = s.M, s.Q, s.S; LIMBS = s.LIMBS; CT = Curve(s.CT[0]); s.CTc = CT; sy = lambda y: float(np.interp(y, CT.p[:, 1], CT.s)); s.sy = sy; y1 = s.yf[0]
        rl = {k: LIMBS[k][3] for k in s.sides}
        # 中央主枝上的次枝位置
        tl = {k: s.limb_curve(k) for k in s.sides}; TC = {s.lead: CT, **tl}; s.TC = TC; pl = {}
        for li in range(s.nl):
            C = TC[li]; q4 = lambda t: sy(s.B0[1] + s.span * t) if li == s.lead else float(np.interp(np.interp(t, s.limb[li]['tv'], s.limb[li]['tk']), s.limb[li]['cs'], C.s)); it = []
            for k in range(s.K - 1): g = li * s.K + k; it.append([q4(s.info[g]['t4'] + s.l1jit[li, k]), g])
            s.qend = getattr(s, 'qend', {}); s.qend[li] = q4(1.); pl[li] = it
        # 主幹半徑：第一分岔前照表；分岔起守恆
        def solve(li, r0, s0, extra, hold=-9.):
            it = pl[li]; one8 = s.info[li * s.K + s.K - 1]; fk = sorted(extra + [(q, s.info[g]['r']) for q, g in it]); k, ev = taper(r0, s0, s.qend[li], one8['r'] * 1.02, fk, hold); s.rep['area'] += [dict(limb=li, s=round(q, 3), before=b_, after=a_, child=c) for (q, b_, a_), (_, c) in zip(ev, fk)]; s.rep.setdefault('k', {})[li] = round(k, 4); return lambda q, side=0: radius(q, r0, s0, k, ev, side, hold)
        sf = [sy(y) for y in s.yf]; s1 = sf[0]; r1 = float(np.interp(y1, *s.prof)); up = solve(s.lead, r1, s1, [(q, rl[k]) for q, k in zip(sf, s.order)], sf[-1] + .3); s.Rt = lambda q, side=0: float(np.interp(np.interp(q, CT.s, CT.p[:, 1]), *s.prof)) if q < s1 - 1e-9 or (abs(q - s1) < 1e-9 and side < 0) else up(q, side)
        s.Rl = {}
        for k in s.sides: s.Rl[k] = solve(k, rl[k], .34, [])
        s.avoid()
        # 次枝洞口沿枝位置：往梢端移到枝軸穿出母枝表面處；不讓相鄰洞口重疊
        s.holes = {}
        for li in range(s.nl):
            C = TC[li]; R = s.Rt if li == s.lead else s.Rl[li]; hs = []
            for q, g in pl[li]: d = s.ones[g]['dir']; r = R(q); t = C.frame(q)[2]; cb = float(np.clip(d @ t, .2, .92)); sb = math.sqrt(1 - cb * cb); rc = s.info[g]['r']; hs.append([q + min(r * cb / sb, .16), min(1.25 * rc / sb, .085), g, q])
            for i in range(1, s.K - 1):
                gap = hs[i - 1][1] + hs[i][1] + .025; hs[i][0] = max(hs[i][0], hs[i - 1][0] + gap)
            lim = s.qend[li] - .10
            for i in range(s.K - 2, -1, -1):
                hs[i][0] = min(hs[i][0], lim - hs[i][1]); lim = hs[i][0] - hs[i][1] - .025
            s.holes[li] = hs
        s.do_trunk(CT); [s.do_limb(k) for k in s.order]; s.do_twigs()

    def limb_curve(s, k): q = s.limb[k]; g = np.linspace(0, q['tk'][-1], 500); C = Curve(q['c'](g)); q['cs'] = g; return C

    def shade(s, q, L): return 1 - .21 * float(smooth(0, 1, q / L))

    def lobes(s, y, ph):
        """主幹截面：低階諧波＋根稜；都隨高度緩變"""
        far = float(smooth(*s.S['lobeFade'][0], y)) * (1 - .6 * float(smooth(*s.S['lobeFade'][1], y))); o = 1 + far * (.026 * np.cos(2 * ph + .55 * y + s.lob[0]) + .020 * np.cos(3 * ph - .7 * y + s.lob[1])); y = max(y, 0)
        o = o + .15 * math.exp(-y / .32)
        for a, w in zip(s.root, s.rootA): d = (ph - a - .25 * y + math.pi) % TAU - math.pi; o = o + w * np.exp(-(d / .42) ** 2) * math.exp(-y / .46)
        return o

    def rows_with_holes(s, C, R, qs, seg, ph0, holes, hw, colr, part, shape=None, rep=1, asp=None, lead_rows=None, seam_v=None):
        """一段連續枝：qs＝一般環，holes＝[(q, 半高, 角度中心, 角度半寬, 名稱, 中間環?)]。回傳 rows、洞口環"""
        M = s.M; plan = [(q, None, 0) for q in qs]
        for h in holes: plan += [(h['q'] - h['h'], h, -1), (h['q'] + h['h'], h, 1)] + ([(h['q'], h, 0)] if h['mid'] else [])
        plan.sort(key=lambda p: p[0]); rows = []
        # 太靠近洞口環的一般環刪掉
        hq = [p[0] for p in plan if p[1]]; plan = [p for p in plan if p[1] or all(abs(p[0] - x) > .045 for x in hq)]
        merged = []
        for p in plan:
            if merged and abs(p[0] - merged[-1][0]) < 1e-6 and p[1]: merged[-1][1].append((p[1], p[2])); continue
            merged.append([p[0], [(p[1], p[2])] if p[1] else []])
        for q, hh in merged:
            ph = ph0.copy(); n = len(ph)
            for h, w in hh:
                if h['warp']: ph = spread(ph, h['i0'], h['i1'], h['ang'], h['half'])
            side = 0; r = R(q, 0) if not hh else (R(q, 0) if hh[0][1] else (R(q, -1) + R(q, 1)) / 2); X = ring(C, q, ph, r, None if shape is None else shape(q, ph)); ids = M.add(X, colr(q))
            rows.append(dict(ids=ids, ph=ph, s=np.full(n, q), r=r, q=q, holes=hh))
        return rows

    def loops(s, rows, holes, seg):
        for h in holes:
            ra = next(r for r in rows if any(x is h and w == -1 for x, w in r['holes'])); rb = next(r for r in rows if any(x is h and w == 1 for x, w in r['holes'])); rm = [r for r in rows if any(x is h and w == 0 for x, w in r['holes'])]; w = h['i1'] - h['i0']; J = [(h['i0'] + j) % seg for j in range(w + 1)]
            seq = [(ra, j, h['i0'] + n) for n, j in enumerate(J)] + [(r, J[-1], h['i1']) for r in rm] + [(rb, j, h['i1'] - n) for n, j in enumerate(J[::-1])] + [(r, J[0], h['i0']) for r in rm[::-1]]
            h['loop'] = [r['ids'][j] for r, j, _ in seq]; h['seq'] = seq; h['skip'] = set(J[:-1]); h['span'] = (ra['q'], rb['q'])
            # 枝領：洞口周圍順著子枝方向鼓起
            c = np.mean([s.M.P[i] for i in h['loop']], 0)
            for i in h['loop']: s.M.P[i] = s.M.P[i] + h['dir'] * h['bulge']
            h['H'] = np.mean([s.M.P[i] for i in h['loop']], 0)

    def emit(s, rows, uv, seg, holes, part, node):
        s.strips.append(dict(rows=rows, uv=uv, holes=holes, part=part, node=node))

    def do_trunk(s, CT):
        Q, S, sy = s.Q, s.S, s.sy; seg = Q['tseg']; y1 = s.yf[0]; h1 = S['hole'][0]; w, mid = Q['lhole'][0], Q['lhole'][1] == 2; C = CT; half = S['half']
        # 欄位固定一組角度：各洞口攤成所需寬度，其餘均分 → 主幹 UV 不扭轉
        az = [C.angle(sy(y), s.limb[k]['h']) for k, y in zip(s.order, s.yf)]; A = [az[0] + (z - az[0]) % TAU if i else az[0] for i, z in enumerate(az)]; J = [round(((z - az[0]) % TAU) / TAU * seg) if i else 0 for i, z in enumerate(az)]; ph = np.empty(seg); go = sorted(range(len(az)), key=lambda i: J[i])
        for i, n in zip(go, go[1:] + [None]):
            j0, j1, e, b = J[i], seg if n is None else J[n], A[i] + half[i], A[0] - half[0] + TAU if n is None else A[n] - half[n]; assert j1 - j0 > w, '側枝方位太近，主幹一圈的欄數不夠'
            for j in range(j0, j1): ph[j] = A[i] - half[i] + 2 * half[i] * (j - j0) / w if j <= j0 + w else e + (b - e) * (j - j0 - w) / (j1 - j0 - w)
        H = [dict(q=sy(y), h=(sy(y + h) - sy(y - h)) / 2, ang=0, half=hf, warp=False, mid=mid, i0=i, i1=i + w, name=('limb', k), bulge=S['limbBulge'], dir=s.TC[k].t[0]) for k, y, h, i, hf in zip(s.order, s.yf, S['hole'], J, half)]
        for i in range(len(H) - 1): shared = sy(s.yf[i] + S['hole'][i]) if i == 0 else H[i]['q'] + H[i]['h']; H[i + 1]['h'] = H[i + 1]['q'] - shared; H[i]['h'] = shared - H[i]['q']
        shape = lambda q, p: s.lobes(float(np.interp(q, CT.s, CT.p[:, 1])), p); qs = [sy(y) for y in Q['trings'] if y < y1 - h1 - .10]
        rows = s.rows_with_holes(C, s.Rt, qs, seg, ph, H, None, lambda q: np.full(3, 255.), 'trunk', shape); s.loops(rows, H, seg)
        # 根部：y=0 環恰在地面（中心線可能微傾，逐點壓平），其下一環埋入地面
        for r, yy in zip(rows[:2], Q['trings'][:2]):
            for i in r['ids']: s.M.P[i][1] = yy
        # 中央主枝：環數減半後續行，同一條中心線、同一組 UV（圈向 2 次不變）
        seg2_ = Q['lead']; ph2 = ph[0] + TAU * np.arange(seg2_) / seg2_; top = rows[-1]['q']; hs = s.l1_holes(s.lead, seg2_, ph2); lim = [h['q'] - h['h'] for h in hs]; ql = [top + .28, top + .75] + [q for q in np.arange(top + 1.35, s.qend[s.lead] - .1, .62)]; ql = [q for q in ql if all(not (h['q'] - h['h'] - .05 < q < h['q'] + h['h'] + .05) for h in hs)]
        if Q['lite']: ql = [q for q in ql if q < min(lim)][::2]
        gap = set(Q.get('gapRings', [])); at = Q.get('gapAt', 1.); ql = ql + [min(a['q'] + a['h'] + at * s.Rt(a['q'] + a['h'] + .01), (a['q'] + a['h'] + b['q'] - b['h']) / 2) for a, b in zip(hs, hs[1:]) if a['name'][1] in gap]     # 指定的次枝洞口上緣外 gapAt 倍半徑（枝領結束處）補一圈一般環，最遠到兩洞口正中
        up = s.rows_with_holes(C, s.Rt, ql, seg2_, ph2, hs, None, lambda q: np.full(3, 255 * s.shade(q - top, s.qend[s.lead] - top)), 'lead', lambda q, p: s.lobes(float(np.interp(q, CT.s, CT.p[:, 1])), p)); s.loops(up, hs, seg2_)
        rr = rows + up; s.emit(rr, dict(rep=s.cfg['uv']['trunkRepeat'], mirror=0), None, H + hs, 'trunk', BK); s.terminal(s.lead, rr[-1])
        s.base_ids = rows[0]['ids']

    def l1_holes(s, li, seg, ph):
        C, R, w = s.TC[li], (s.Rt if li == s.lead else s.Rl[li]), s.Q['h1']; out = []
        for q, h, g, q0 in s.holes[li]:
            d = s.ones[g]['dir']; a = C.angle(q, d); step = TAU / seg; r = R(q); rc = s.info[g]['r']; half = math.asin(min(.90, 1.22 * rc / r)); cs = [(((ph[0] + step * (j + w / 2)) - a + math.pi) % TAU - math.pi) for j in range(seg)]; j = int(np.argmin(np.abs(cs))); mid = a + cs[j]
            t = C.frame(q)[2]; n = unit(d - t * (d @ t)); out.append(dict(q=q, h=h, ang=ph[0] + step * (j + w / 2) - cs[j] * .8, half=half, warp=True, mid=False, i0=j, i1=j + w, name=('l1', g), bulge=.012, dir=unit(n + d), nrm=n, ratio=rc / r))
        return out

    def do_limb(s, k):
        Q = s.Q; C = s.TC[k]; hole = next(h for st in s.strips for h in st['holes'] if h['name'] == ('limb', k)); H, loop = hole['H'], hole['loop']; R = s.Rl[k]; m = len(loop); seg = Q['lseg']; assert m == seg
        C.p = C.p + (H - C.p[0]) * (1 - smooth(0, .8, C.s))[:, None]                       # 洞口中心＝中心線起點
        P = np.array([s.M.P[i] for i in loop]) - H; u, v, t = C.frame(0); a = np.unwrap(np.arctan2(P @ v, P @ u)); ph0 = np.mean(a - TAU / m * np.arange(m)); ph = ph0 + TAU / m * np.arange(m); ax = P @ t; rows = [dict(ids=loop, ph=ph, s=ax, r=R(.34), q=0., holes=[])]
        cq = ((.11, .28, 1.20), (.25, .66, 1.10), (.45, 1., 1.0)) if not Q['lite'] else ((.16, .40, 1.15), (.42, 1., 1.))
        for q, w, fl in cq:
            X = (1 - w) * (C.pos(q) + P) + w * ring(C, q, ph, R(max(q, .34)) * fl); rows.append(dict(ids=s.M.add(X, np.full(3, 255 * s.shade(q, C.L))), ph=ph, s=q + (1 - w) * ax, r=R(max(q, .34)) * fl, q=q, holes=[]))
        hs = s.l1_holes(k, seg, ph); lo = min(h['q'] - h['h'] for h in hs); ql = [q for q in ((.72, 1.12, 1.55, 2.0) if not Q['lite'] else (1.0,)) if q < lo - .12]; b = 2 * k + 1
        wob = lambda q, p: 1 + .045 * np.cos(2 * p + .8 * q + s.lob[b]) * float(smooth(.4, .9, q)); up = s.rows_with_holes(C, R, ql, seg, ph, hs, None, lambda q: np.full(3, 255 * s.shade(q, C.L)), k, wob); s.loops(up, hs, seg); rows += up
        s.emit(rows, dict(rep=1, mirror=0, hole=hole), None, hs, ('limb', k), BK); s.terminal(k, rows[-1])

    def l1_line(s, g):
        """次枝路徑：Q(u)＝v4 直線＋off(u)。off(0)＝母枝中心線的位移、off(1)＝0，中間加一個弓形"""
        I = s.info[g]; t = s.ones[g]; li, k = I['li'], I['k']; A = s.limb_at(li, float(np.clip(I['t4'] + (s.l1jit[li, k] if k < s.K - 1 else 0), 0, 1))); d = t['dir']; x, y = frame(d); side = unit(x * math.cos(s.l1ang[li, k]) + y * math.sin(s.l1ang[li, k])); off0 = A - t['p0']; amp = s.l1bow[li, k] * I['L']
        ps = s.push.get(g, []); bump = lambda u: sum((p * (math.exp(-((u - c) / .16) ** 2) * float(smooth(0, .12, u)) * float(smooth(0, .15, 1 - u))) for c, p in ps), np.zeros(3))
        return lambda u: bump(u) + t['p0'] + d * (I['L'] * u) + off0 * (1 - u) ** 1.6 + side * (amp * 2.6 * u * (1 - u) ** 1.3)

    def avoid(s):
        """不同枝靠太近（中心距 < 兩半徑和＋6 cm）就依各自可動程度分攤：在最近點附近加一個平滑鼓包，枝基與枝梢不動"""
        s.push = {}; u = np.linspace(.0, 1, 81); r = lambda g: s.info[g]['r'] * (1.05 - .6 * u); moved = 0; mob = lambda x: float(smooth(0, .12, x)) * float(smooth(0, .15, 1 - x)) + 1e-3
        lq = np.linspace(.12, 1, 120); LY = [np.array([s.limb_at(li, x) for x in lq]) for li in range(s.nl)]; G, K = s.G, s.K; LR = [np.array([(s.Rt if li == s.lead else s.Rl[li])(float(s.TC[li].s[np.linalg.norm(s.TC[li].p - y, axis=1).argmin()])) for y in LY[li]]) for li in range(s.nl)]
        for it in range(30):
            X = {g: np.array([s.l1_line(g)(x) for x in u]) for g in range(G)}; n = 0
            for a in range(G):
                for b in range(a + 1, G + s.nl):
                    if b < G: Y, rb, vb = X[b], r(b), u
                    else: Y, rb, vb = LY[b - G], LR[b - G], None
                    D = np.linalg.norm(X[a][:, None] - Y[None], axis=2) - r(a)[:, None] - rb[None]; same = (b < G and a // K == b // K) or b - G == a // K; D[:4 if not same else 10] = 9
                    if b < G: D[:, :4 if not same else 0 if b % K == K - 1 else 10] = 9
                    i, j = np.unravel_index(D.argmin(), D.shape)
                    if D[i, j] >= .06: continue
                    n += 1; d = X[a][i] - Y[j]; d = unit(d) if np.linalg.norm(d) > 1e-5 else unit(np.cross(s.ones[a]['dir'], UP)); ma, mb = mob(u[i]), mob(u[j]) if b < G else 0; g = min((.07 - D[i, j]) / (ma * ma + mb * mb), .15); s.push.setdefault(a, []).append((u[i], d * g * ma))
                    if b < G: s.push.setdefault(b, []).append((u[j], -d * g * mb))
            moved = max(moved, n)
            if not n: break
        s.rep['avoid'] = dict(iterations=it, pairs=moved, left=n, maxPush=round(max([float(np.linalg.norm(np.sum([p for _, p in v], 0))) for v in s.push.values()] or [0]), 3))

    def terminal(s, li, last):
        """主枝梢直接延續成該枝的末端次枝（k=8），銲接、減邊"""
        g = li * s.K + s.K - 1; I = s.info[g]; Qf = s.l1_line(g); C = s.TC[li]; qe = last['q']; p0 = C.pos(qe); u0 = .26; us = np.concatenate([[u0], np.array(s.Q['l1u'])]); t0 = C.frame(qe)[2]
        a, b = p0, Qf(u0); h = np.linalg.norm(b - a); tb = unit(Qf(u0 + .01) - Qf(u0)); g1 = np.linspace(0, 1, 40)[:, None]; seg1 = (2 * g1 ** 3 - 3 * g1 ** 2 + 1) * a + (g1 ** 3 - 2 * g1 ** 2 + g1) * h * t0 + (-2 * g1 ** 3 + 3 * g1 ** 2) * b + (g1 ** 3 - g1 ** 2) * h * tb; u = np.linspace(u0, 1, 120)[1:]
        s.l1_tube(g, np.concatenate([seg1, [Qf(x) for x in u]]), np.concatenate([np.linspace(0, u0, 40), u]), last, None, li)

    def l1_tube(s, g, pts, uu, last, hole, li):
        """建一根次枝。last：延續用的母環；hole：洞口（兩者擇一）"""
        I = s.info[g]; Q = s.Q; C = Curve(pts); s.tube[g] = C; qu = lambda u: float(np.interp(u, uu, C.s)); kids = sorted(I['kids'], key=lambda t: t['u']); jit = s.r2.uniform(-.028, .028, len(kids)); un = [min(.965, max(.16, t['u'] + j)) if t['u'] < .999 else 1. for t, j in zip(kids, jit)]; s0 = .10 if hole else 0.
        rend = kids[-1]['r']; k, ev = taper(I['r'], s0, C.L, rend, [(qu(u), t['r']) for u, t in zip(un[:-1], kids[:-1])]); R = lambda q, side=0: radius(max(q, s0), I['r'], s0, k, ev, side); s.rep['area'] += [dict(l1=g, s=round(q, 3), before=b_, after=a_, child=t['r']) for (q, b_, a_), t in zip(ev, kids)]
        seg = Q['s1'] if hole else Q['term']; clr = np.array(s.TW['colours'][0], float) / s.BA * 255; r255 = np.clip(clr + s.r2.uniform(-6, 6), 0, 255); part = ('l1', g)
        if hole:
            H, loop = hole['H'], hole['loop']; m = len(loop); P = np.array([s.M.P[i] for i in loop]) - H; u, v, t = C.frame(0); a = np.unwrap(np.arctan2(P @ v, P @ u)); ph = np.mean(a - TAU / m * np.arange(m)) + TAU / m * np.arange(m); ax = P @ t; assert m == seg; rows = [dict(ids=loop, ph=ph, s=ax, r=I['r'], q=0., holes=[])]
            n = hole['nrm']; sb = float(np.clip(t @ n, .35, 1)); q1 = max(.045, 1.15 * I['r'] * math.sqrt(1 - sb * sb) / sb + .02); e = float(smooth(.5, .9, hole['ratio'])); cq = ((q1 * (.55 + .1 * e), .42 - .1 * e, 1.25 - .2 * e), (q1 + .035 + .03 * e, 1., 1.06 - .04 * e)) if not Q['lite'] else ((q1 + .03, 1., 1.08),)
            for q, w, fl in cq: X = (1 - w) * (C.pos(q) + P) + w * ring(C, q, ph, R(q) * fl); rows.append(dict(ids=s.M.add(X, r255), ph=ph, s=q + (1 - w) * ax, r=R(q), q=q, holes=[]))
            sub = Q.get('collarSub', []) if g in s.cfg['uv'].get('joints', {}).get('weld', {}).get('always', []) else []                                     # 指定要接母枝座標的次枝，枝領第一段依比例多切幾圈：頂點落在原本的面上，外形不變，只讓貼圖有地方過渡
            if sub: a, b = rows[0], rows[1]; rows[1:1] = [dict(ids=s.M.add([s.M.P[i] * (1 - f) + s.M.P[j] * f for i, j in zip(a['ids'], b['ids'])], r255), ph=ph, s=a['s'] * (1 - f) + b['s'] * f, r=a['r'] * (1 - f) + b['r'] * f, q=b['q'] * f, holes=[]) for f in sub]
            qs = [qu(u) for u in Q['l1u']]
        else:
            ph = last['ph'][0] + TAU * np.arange(seg) / seg; u, v, t = C.frame(0); uo, vo, _ = s.TC[li].frame(last['q']); d = math.cos(ph[0]) * uo + math.sin(ph[0]) * vo; ph = math.atan2(d @ v, d @ u) + TAU * np.arange(seg) / seg; rows = [dict(ids=last['ids'], ph=last['ph'], s=np.zeros(len(last['ids'])), r=last['r'], q=0., holes=[])]; qs = [qu(u) for u in ((.10,) if Q['lite'] else (.05, .13, .24)) + tuple(Q['l1u'])]
        for q in qs: rows.append(dict(ids=s.M.add(ring(C, q, ph, R(q)), r255), ph=ph, s=np.full(seg, q), r=R(q), q=q, holes=[]))
        q = C.L; rows.append(dict(ids=s.M.add(ring(C, q, ph, rend), r255), ph=ph, s=np.full(seg, q), r=rend, q=q, holes=[])); tip = s.M.add([C.pos(q) + C.t[-1] * .012], r255)[0]
        s.emit(rows, dict(mirror=1, hole=hole, cont=last), None, [], part, TW); s.strips[-1].update(tip=(tip, rend), sub=len(sub) if hole else 0, collar=len(cq) + len(sub) if hole else 0)
        # 網格是折線：葉與下一級枝以同一條折線為準
        pq = np.array([r['q'] for r in rows]); pu = np.interp(pq, C.s, uu); pc = np.array([C.pos(q) for q in pq]); t1 = s.ones[g]; s.poly[g] = (pu, pc - (t1['p0'] + np.outer(pu * I['L'], t1['dir'])), np.array([r['r'] for r in rows])); I['un'] = dict((id(t), u) for t, u in zip(kids, un))

    def do_twigs(s):
        M = s.M
        for st in [x for x in s.strips]:
            for h in st['holes']:
                if h['name'][0] != 'l1': continue
                g = h['name'][1]; I = s.info[g]; Qf = s.l1_line(g); H = h['H']; d = s.ones[g]['dir']; us = float(np.clip((H - s.ones[g]['p0'] - (s.limb_at(I['li'], I['t4'] + s.l1jit[I['li'], I['k']]) - s.ones[g]['p0'])) @ d / I['L'], .01, .14)); ub = us + .15; u = np.linspace(us, 1, 160); c = H - Qf(us); s.l1_tube(g, np.array([Qf(x) + c * (1 - smooth(us, ub, x)) for x in u]), u, None, h, I['li'])
        # L2／L3：基部封底、藏在母枝軸心；基部放粗當枝領。末端 L3 併進 L2 的梢
        s.line = {}; l3 = {}
        for t in s.twigs:
            if t['level'] == 3: l3.setdefault(id(t['par']), []).append(t)
        def cone(P, r, col, par, rmax):
            """折線錐管：P 各環中心、最後一點是尖端。封底"""
            n = 3; off = s.r2.uniform(0, 1, 2); ph = s.r2.uniform(0, TAU) + TAU * np.arange(n) / n; rows = []; q = 0
            uu = None
            for i in range(len(P) - 1):
                t = unit(P[i + 1] - P[max(i - 1, 0)]); u = frame(t)[0] if uu is None else unit(uu - t * (uu @ t)); uu = u; v = np.cross(t, u); q += np.linalg.norm(P[i] - P[i - 1]) if i else 0; rows.append(dict(ids=M.add(P[i] + r[i] * (np.cos(ph)[:, None] * u + np.sin(ph)[:, None] * v), col), ph=ph, s=np.full(n, q), r=r[i], q=q, holes=[]))
            tip = M.add([P[-1]], col)[0]; s.emit(rows, dict(mirror=1, off=off), None, [], par, TW); s.strips[-1]['tip'] = (tip, np.linalg.norm(P[-1] - P[-2])); s.strips[-1]['base'] = True
        for g, one in enumerate(s.ones):
            for t in s.info[g]['kids']:
                u = s.info[g]['un'][id(t)]; pu, po, pr = s.poly[g]; L1 = s.info[g]['L']; A = one['p0'] + one['dir'] * (L1 * u) + np.array([np.interp(u, pu, po[:, i]) for i in range(3)]); rp = float(np.interp(u, pu, pr)); off0 = A - t['p0']; d = t['dir']; x, y = frame(d); f = s.r2.uniform(0, TAU); side = x * math.cos(f) + y * math.sin(f); bow = side * s.r2.uniform(.025, .055) * t['L']
                mid = not s.Q['lite']; us = np.array([0, .46, 1.] if mid else [0, 1.]); of = np.array([off0, off0 * .42 + bow, off0 * 0] if mid else [off0, off0 * 0]); s.line[id(t)] = (us, of); c = t['p0'] + np.outer(us * t['L'], d) + of; ks = sorted(l3.get(id(t), []), key=lambda k: k['u']); term = [k for k in ks if k['u'] > .999]; col = np.clip((np.array(s.TW['colours'][1], float) + s.r2.uniform(-5, 5)) / s.BA * 255, 0, 255); r3 = s.TW['l3Radius']
                rt = s.TW['tipRadius']; a2 = lambda n: math.sqrt(rt ** 2 + n * r3 ** 2); n_in = len(ks) - len(term); rm = max(a2(n_in), .0075); r = [min(1.25 * t['r'], .92 * rp), min(rm * 1.05, t['r'] * .9), rt]; r = r if mid else r[::2]
                if term: tt = term[0]; l = np.linalg.norm(tt['p1'] - tt['p0']); s.line[id(tt)] = (np.array([0, 1.]), np.zeros((2, 3))); cone(np.concatenate([c, [tt['p1']]]), r, col, ('l2', g), rp)
                else: cone(c, r[:-1], col, ('l2', g), rp)
                for k in ks:
                    if term and k is term[0]: continue
                    uu = min(.93, k['u'] + s.r2.uniform(-.05, .05)); B = t['p0'] + d * (t['L'] * uu) + np.array([np.interp(uu, us, of[:, i]) for i in range(3)]); o = B - k['p0']; s.line[id(k)] = (np.array([0, 1.]), np.array([o, o * 0])); cone(np.array([B, k['p1']]), [min(r3 * 1.2, .9 * float(np.interp(uu, us, r)))], np.clip((np.array(s.TW['colours'][2], float) + s.r2.uniform(-5, 5)) / s.BA * 255, 0, 255), ('l3', g), 0)

    # ---- 組面＋UV（依樹皮圖而異：接點位移對各圖最佳化） ----
    def cuts(s):
        """每個銲接分岔的三個切面（母前、母後、子枝領口之上）：點與法向，給獨立驗證器量網格截面積"""
        o = []; at = lambda C, q: dict(p=C.pos(q).tolist(), n=C.frame(q)[2].tolist())
        for st in s.strips:
            li = s.lead if st['part'] == 'trunk' else st['part'][1]; hs = sorted(st['holes'], key=lambda h: h['span'][0])
            for i, h in enumerate(hs):
                C = s.TC[li]; kind, c = h['name']; K = s.TC[c] if kind == 'limb' else s.tube[c]; q = min(.47 if kind == 'limb' else .17, K.L * .5); pre = h['span'][0] - (hs[i - 1]['span'][1] if i else -9); nxt = (hs[i + 1]['span'][0] if i + 1 < len(hs) else 99) - h['span'][1]
                lo = h['span'][0] - min(.05, pre / 2) if pre > 1e-6 else h['span'][0] + .05; hi = h['span'][1] + (min(.05, nxt / 2) if nxt > 1e-6 else .05)      # 主幹兩分岔共用一環：前者的「母後」與後者的「母前」是同一切面
                o.append(dict(level='主幹→主枝' if kind == 'limb' else '主枝→次枝', parent=li, child=c, y=float(h['H'][1]), before=at(C, lo), after=at(C, hi), kid=at(K, q)))
        return o

    def collar(s, st, m):
        """一根次枝第 0..m+1 圈之間的三角形（和 strip 的切法相同）：(頂點, [((圈, 欄)×3, 頂點×3)], 各三角形的枝軸)"""
        q = Mesh(); R = st['rows']; C = s.tube[st['part'][1]]; P = np.array(s.M.P)
        for i in range(m + 1): a, b = R[i]['ids'], R[i + 1]['ids']; q.strip(a, b, [(i, j) for j in range(len(a) + 1)], [(i + 1, j) for j in range(len(b) + 1)], 0)
        return P, list(zip(q.UV, q.F)), np.array([C.t[np.linalg.norm(C.p - P[list(v)].mean(0), axis=1).argmin()] for v in q.F])

    def faces(s, bark):
        M = s.M; M.F, M.UV, M.part = [], [], []; node = []; rep = dict(limb=[], l1=[], cont=[]); holeuv = {}; s.tile = s.cfg['uv']['twigTile']
        for st in s.strips:
            rows, cfg = st['rows'], st['uv']; mir = cfg['mirror']; off = np.zeros(2)
            meanr = np.mean([r['r'] for r in rows]) if mir else 0; uv = child_uv(rows, meanr, bark.asp, s.tile, 1 if mir else cfg.get('rep', 1), off, s.cfg['uv']['unwrapRings'])
            jo = s.cfg['uv'].get('joints') if cfg.get('hole') and cfg['hole']['name'][0] == 'l1' else None
            if jo:                                                           # 次枝洞口三步：1) 枝領貼圖形狀收斂到最小變形 2) 用最差一邊挑位移、折線起點與方向 3) 殘差仍超過 weldOver 的，或指定的，第一圈改接母枝座標、枝領內過渡
                A = holeuv[cfg['hole']['name']]; m = st['collar']; g_ = st['part'][1]; n = len(A) - 1; s.fine = getattr(s, 'fine', None) or Bark(bark.png, 256); P, T, axis = s.collar(st, m); cand = {p: weld_uv(P, T, [np.stack([fold(n, p, 1, meanr / s.tile), u[:, 1]], 1) for u in uv], None, m, bark.asp, s.tile, axis, jo['relax'])[0] for p in range(n)}
                o, p, sg, em = match_uv(s.fine, A, {p: c[0] for p, c in cand.items()}); uv = [u * [sg, 1] + o for u in cand[p]]; w = jo['weld']; hot = g_ in w['always'] or em.max() > w['over']; s.jointlog = getattr(s, 'jointlog', {}); s.jointlog[g_] = dict(edges=[round(float(x), 2) for x in em], start=p, sign=sg, weld=bool(hot)); rep['l1'].append((float(em.max()), float(em.mean())))
                if hot:                                                      # 接母枝座標時，折線起點與方向取變形最小的一組
                    Z = [weld_uv(P, T, [np.stack([fold(n, p, g, meanr / s.tile), u[:, 1]], 1) for u in cand[p]], A, m, bark.asp, s.tile, axis, w) for p in range(n) for g in (1, -1)]; k = min(range(len(Z)), key=lambda i: round(Z[i][1], 6)); uv, e = Z[k]; s.jointlog[g_].update(energy=round(e, 4), start=k // 2, sign=1 - k % 2 * 2)
            elif jo: pass
            elif cfg.get('hole'): h = cfg['hole']; A = holeuv[h['name']]; o, best, avg = bark.best(edge_uv(A), edge_uv(uv[0])); rep['limb' if h['name'][0] == 'limb' else 'l1'].append((best, avg)); off = o
            elif cfg.get('cont') is not None and s.cfg['uv'].get('joints') and len(rows[1]['ids']) % 2 == 0:    # 主枝梢延續成末端次枝：只放開第 0 圈，收斂到最小變形，再用最差一邊挑位移。次枝一圈是奇數欄時，鏡射折線必有一欄寬 0，收斂會把旁邊的面擠扁，所以照舊只平移
                A = holeuv[('end', st['part'][1] // s.K)]; s.fine = getattr(s, 'fine', None) or Bark(bark.png, 256); P, T, axis = s.collar(st, 0); c = weld_uv(P, T, uv, None, 0, bark.asp, s.tile, axis, s.cfg['uv']['joints']['relax'])[0]
                o, _, sg, em = match_uv(s.fine, A, {0: c[0]}); uv = [u * [sg, 1] + o for u in c]; rep['cont'].append((float(em.max()), float(em.mean()))); s.jointlog = getattr(s, 'jointlog', {}); s.jointlog[st['part'][1]] = dict(edges=[round(float(x), 2) for x in em], cont=True)
            elif cfg.get('cont') is not None: A = holeuv[('end', st['part'][1] // s.K)]; o, best, avg = bark.best(edge_uv(A), edge_uv(uv[0])); rep['cont'].append((best, avg)); off = o
            elif 'off' in cfg: off = cfg['off']
            uv = [u + off for u in uv]; n0 = len(M.F)
            for h in st['holes']:
                sq = h['seq']; ii = {id(r): i for i, r in enumerate(rows)}; q = []
                for r, j, jj in sq: u = uv[ii[id(r)]][j].copy(); n = len(r['ids']); u[0] += (jj - j) / n * cfg.get('rep', 1) if abs(jj - j) >= n else 0; q.append(u)
                holeuv[h['name']] = np.array(q + [q[0]])
            for i in range(len(rows) - 1):
                sk = set()
                for h in st['holes']:
                    if h['span'][0] - 1e-9 <= rows[i]['q'] and rows[i + 1]['q'] <= h['span'][1] + 1e-9: sk |= h['skip']
                M.strip(rows[i]['ids'], rows[i + 1]['ids'], uv[i], uv[i + 1], st['part'], sk)
            holeuv[('end', st['part'][1] if st['part'] != 'trunk' else s.lead)] = uv[-1] if st['node'] == BK else holeuv.get(('end', st['part'][1]))
            if 'tip' in st:
                e, l = st['tip']; a = rows[-1]['ids']; u = uv[-1]; n = len(a); size = s.tile
                for j in range(n): m = (u[j] + u[j + 1]) / 2 + [0, -l / size / bark.asp]; M.tri(a[j], a[(j + 1) % n], e, u[j], u[j + 1], m, st['part'])
            if st.get('base'): a = rows[0]['ids']; M.tri(a[0], a[2], a[1], uv[0][0], uv[0][2], uv[0][1], st['part'])
            if st['part'] == 'trunk':                                  # 埋在地下的底面
                if not hasattr(s, 'cap'): s.cap = M.add([np.mean([M.P[i] for i in rows[0]['ids']], 0)], np.full(3, 255.))[0]
                a = rows[0]['ids']; pl = lambda i: M.P[i][[0, 2]] / 1.3
                for j in range(len(a)): k = (j + 1) % len(a); M.tri(s.cap, a[k], a[j], pl(s.cap), pl(a[k]), pl(a[j]), 'cap')
            node += [st['node']] * (len(M.F) - n0)
        s.node = np.array(node); s.partF = list(M.part); return rep

    def nodes(s, bark):
        """依節點拆開；法線在整棵銲接網格上算，所以跨節點接點仍平滑"""
        jr = s.faces(bark); M = s.M; N = M.normals(); P = np.array(M.P); C = np.array(M.C); F = np.array(M.F); UV = np.array(M.UV); out = {}
        for nd in (BK, TW):
            f = F[s.node == nd].ravel(); u = UV[s.node == nd].reshape(-1, 2).astype(np.float32); key = np.concatenate([f[:, None].astype(np.float64), np.round(u, 6)], 1); _, i, inv = np.unique(key, axis=0, return_index=True, return_inverse=True); v = f[i]; c = np.full((len(v), 4), 255, np.uint8); c[:, :3] = np.clip(np.round(C[v]), 0, 255)
            out[nd] = dict(POSITION=P[v].astype(np.float32), TEXCOORD_0=u[i], NORMAL=N[v].astype(np.float32), COLOR_0=c, index=inv.reshape(-1, 1).astype(np.uint32))
        return out, jr


def write(f, nodes, bark_png, leaf_png, ref, tag):
    b = bytearray(); views, accs, meshes, ns = [], [], [], []
    def view(d):
        while len(b) % 4: b.append(0)
        views.append(dict(buffer=0, byteOffset=len(b), byteLength=len(d))); b.extend(d); return len(views) - 1
    def acc(x, norm=False): a = dict(bufferView=view(x.tobytes()), componentType=COMP[x.dtype.name], count=len(x), type=TYPE[x.shape[1]], min=x.min(0).tolist(), max=x.max(0).tolist()); a.update(dict(normalized=True) if norm else {}); accs.append(a); return len(accs) - 1
    for name, n in nodes.items():
        p = dict(attributes={k: acc(v, k == 'COLOR_0') for k, v in n.items() if k != 'index'}, indices=acc(n['index']), mode=4); m = 0 if name in (BK, TW) else 1 if name == LF else None
        if m is not None: p['material'] = m
        meshes.append(dict(name=name, primitives=[p])); ns.append(dict(name=name, mesh=len(meshes) - 1))
    mats = json.loads(json.dumps(ref['materials'])); assert [m['name'] for m in mats] == ['bark', 'leaf_single'] and all(m['pbrMetallicRoughness']['metallicFactor'] == 0 for m in mats)
    images = [dict(bufferView=view(d), mimeType='image/png') for d in (bark_png, leaf_png)]
    while len(b) % 4: b.append(0)
    g = dict(asset=dict(version='2.0', generator=tag), scene=0, scenes=[dict(nodes=list(range(len(ns))))], nodes=ns, meshes=meshes, materials=mats, textures=ref['textures'], images=images, samplers=ref['samplers'], accessors=accs, bufferViews=views, buffers=[dict(byteLength=len(b))])
    j = json.dumps(g, separators=(',', ':')).encode(); j += b' ' * (-len(j) % 4)
    open(f, 'wb').write(struct.pack('<III', 0x46546C67, 2, 28 + len(j) + len(b)) + struct.pack('<II', len(j), 0x4E4F534A) + j + struct.pack('<II', len(b), 0x4E4942) + b)


# ---------------- 枝群檔（SLC1，格式見 js/leaf.js） ----------------
def sidecar(P, G, ng):
    def octa(d): d = d / np.abs(d).sum(1, keepdims=True); x, y, z = d.T; f = y < 0; sx, sz = np.where(x >= 0, 1, -1), np.where(z >= 0, 1, -1); return np.stack([np.where(f, (1 - np.abs(z)) * sx, x), np.where(f, (1 - np.abs(x)) * sz, z)], 1)
    cen = P.reshape(-1, 4, 3).mean(1).astype(float); crown = cen.mean(0); gc = np.array([cen[G == k].mean(0) if (G == k).any() else crown for k in range(ng)]); D = np.round(np.concatenate([octa(unit(cen - gc[G])), octa(unit(gc[G] - crown))], 1) * 127).astype(np.int8)
    return struct.pack('<4sIII', b'SLC1', len(D), fnv(np.frombuffer(P.astype('<f4').tobytes(), '<u4')), ng) + D.tobytes()


def fnv(a):
    h = 0x811c9dc5
    for v in a.tolist(): h = ((h ^ v) * 0x01000193) & 0xffffffff
    return h


def build(cfg, lod, out):
    """做一個細節等級，回傳 {檔名: sha256}"""
    global BK, TW, LF, COL
    BK, TW, LF, COL = (cfg['nodes'][k] for k in ('bark', 'twigs', 'leaves', 'collision')); L = cfg['lods'][lod]; sk = json.load(open(os.path.join(HERE, L['skeleton']), encoding='utf-8')); src = MODELS + sk['source']['glb']
    assert sha(open(src, 'rb').read()) == sk['source']['sha256'], f'{src} 與骨架不是同一版'
    ref, (_, leaf_png), g = read(src); b = cfg['bark']; png = open(os.path.join(HERE, b['file']), 'rb').read() if 'file' in b else read(MODELS + b['glb'])[1][b['image']]; assert sha(png) == b['sha256'], '樹皮貼圖雜湊不符'; bark = Bark(png)
    twigs = [dict(level=l, g=q, p0=np.array(p0), p1=np.array(p1), dir=np.array(d)) for l, q, p0, p1, d in sk['twigs']]; t = Tree(cfg, L['mesh'], twigs); assert t.G == sk['groups'], f"枝群數 {sk['groups']} ≠ 主枝 × l1PerLimb {t.G}"
    for i, one in enumerate(t.ones): t.line[id(one)] = t.poly[i][:2]
    mv = []
    for k, u in zip(sk['leafTwig'], sk['leafU']): us, of = t.line[id(twigs[k])]; mv.append([np.interp(u, us, of[:, i]) for i in range(3)])
    nd, _ = t.nodes(bark); leaf = dict(ref[LF], POSITION=(ref[LF]['POSITION'].astype(float) + np.repeat(mv, 4, 0)).astype(np.float32)); name = cfg['id'] + L['suffix']; f = os.path.join(out, name)
    write(f + '.glb', {**nd, LF: leaf, COL: ref[COL]}, png, leaf_png, g, cfg['generatorTag']); sc = sidecar(leaf['POSITION'], np.array([twigs[k]['g'] for k in sk['leafTwig']]), sk['groups']); open(f + '.clusters.bin', 'wb').write(sc)
    print(f"{name}：主幹主枝 {len(nd[BK]['index']) // 3}＋枝條 {len(nd[TW]['index']) // 3} 三角形，葉 {len(mv)}，枝群 {sk['groups']}；js/leaf.js 的 SUMS 填 0x{fnv(np.frombuffer(sc, np.uint8)):08x}")
    if hasattr(t, 'jointlog'): print('  次枝接點（各邊平均色差是接母枝座標前的殘差）：'); [print(f'   {g:3}', json.dumps(j)) for g, j in sorted(t.jointlog.items())]
    return {name + e: sha(open(f + e, 'rb').read()) for e in ('.glb', '.clusters.bin')}


def main():
    a = argparse.ArgumentParser(); a.add_argument('config'); a.add_argument('out'); a.add_argument('--lod'); a.add_argument('--check', action='store_true'); a = a.parse_args(); cfg = json.load(open(a.config, encoding='utf-8')); os.makedirs(a.out, exist_ok=True); bad = 0; print(cfg['id'], '版本', cfg['version'], 'seed', cfg['shape']['rng'])
    for lod in [a.lod] if a.lod else cfg['lods']:
        for n, h in build(cfg, lod, a.out).items(): e = cfg.get('expect', {}).get(n); same = e == h; bad += a.check and not same; print(f"  {n} {h} {'與設定檔相符' if same else '設定檔沒有記錄' if e is None else '與設定檔不符'}")
    sys.exit(1 if bad else 0)


if __name__ == '__main__': main()
