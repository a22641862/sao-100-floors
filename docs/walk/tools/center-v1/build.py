"""室內中央填充 v1：產生 assets/goods/center-{shop,weapons,loft}.glb，並在 assets/goods/SOURCES.json 補記錄。
用法（repo 根目錄）：python3 docs/walk/tools/center-v1/build.py
需要 numpy、Pillow。幾何函式庫、匯出與圖集區域取自 density-v1/build.py；貼圖沿用既有的 density-atlas.jpg，本檔不產生貼圖、沒有使用生圖模型。

三間各一個檔：某一檔讀不到，只有那一間的中央組退回，密度增量與其他間不受影響。檯面上的小物沿用 density-*.glb 的件。
座標：公尺、Y 朝上、原點在底面中心、+Z 是正面。檯面高：島台 .76／上層 1.00、補貨台 .78、展示台 .52／上層 .80、長桌 .775、長凳 .47。"""
import hashlib, importlib.util, json, pathlib, struct, sys; sys.dont_write_bytecode = True
import numpy as np
W = pathlib.Path(__file__).resolve().parents[2]; OUT = W / 'assets/goods'; SEED = 20270104
spec = importlib.util.spec_from_file_location('density_v1', W / 'tools/density-v1/build.py'); D = importlib.util.module_from_spec(spec); spec.loader.exec_module(D)
K, box, tube, uv, merge, rot, Mesh, C, DK, MID, LT = D.K, D.box, D.tube, D.uv, D.merge, D.rot, D.Mesh, D.C, D.DK, D.MID, D.LT
rngs = lambda k: np.random.default_rng([SEED, k])

def planks(m, w, d, y, h, n, rng, c=LT):  # 幾片長板拼成的檯面，板與板留 4 mm 縫
    s = d / n
    for i in range(n): box(m, 0, y, -d / 2 + (i + .5) * s, w, h, s - .004, c * rng.uniform(.88, 1.08), bevel=.004, rng=rng)
def leg(m, x, z, h, r=.045):  # 車製桌腳：上下方塊，中段有兩道環
    box(m, x, 0, z, r * 2, .10, r * 2, MID); box(m, x, h - .14, z, r * 2, .14, r * 2, MID)
    m.lathe([(r * .80, .10), (r * .95, .13), (r * .62, .17), (r * .80, h * .45), (r * .88, h * .60), (r * .60, h - .20), (r * .92, h - .17), (r * .80, h - .14)], 10, 'wood', c=LT, at=(x, 0, z))
def table(w, d, H, tier=None, seed=1):
    """展示桌：拼板檯面、車製腳、下層條板。tier：(寬, 深, 頂面高)，中央再架高一層"""
    q = K(); r = rngs(seed); planks(q.m, w, d, H - .05, .05, 4, r); x, z = w / 2 - .10, d / 2 - .10
    for a in (-1, 1):
        box(q.m, 0, H - .15, a * z, w - .24, .10, .035, MID, rng=r); box(q.m, a * x, H - .15, 0, .035, .10, d - .24, MID, rng=r); box(q.m, 0, .13, a * z, w - .24, .05, .04, DK, rng=r)
        for b in (-1, 1): leg(q.m, a * x, b * z, H - .05)
    n = round((w - .24) / .15)
    for i in range(n): box(q.m, -(w - .24) / 2 + (i + .5) * (w - .24) / n, .18, 0, (w - .24) / n - .022, .018, d - .16, LT * r.uniform(.8, 1), rng=r)
    if tier:
        tw, td, th = tier; planks(q.m, tw, td, th - .03, .03, 2, r)
        for a in (-1, 1): box(q.m, a * (tw / 2 - .05), H, 0, .035, th - .03 - H, td - .05, MID, rng=r)
        box(q.m, 0, H, 0, tw - .10, th - .03 - H, .016, DK, rng=r)
    return q
def dais():
    """武器店展示台：兩階木台，鐵包角，深色絨布由上階垂到正反兩面"""
    q = K(); r = rngs(3); w, d, H, w2, d2, H2 = 1.5, .86, .52, .84, .46, .80
    box(q.m, 0, 0, 0, w, .07, d, DK, rng=r); box(q.m, 0, .07, 0, w - .08, H - .11, d - .08, MID, rng=r); planks(q.m, w, d, H - .04, .04, 4, r); box(q.m, 0, H, 0, w2, H2 - H, d2, MID, rng=r)
    for s in (-1, 1):
        for i in range(3): box(q.m, (i - 1) * .47, .12, s * (d / 2 - .034), .40, H - .21, .016, LT * r.uniform(.85, 1), rng=r)  # 嵌板
        for e in (-1, 1): box(q.g, s * (w / 2 - .02), .0, e * (d / 2 - .02), .060, .13, .060, D.ONE, 'iron', scale=2); box(q.g, s * (w / 2 - .025), H - .050, e * (d / 2 - .025), .064, .056, .064, D.ONE, 'brass', scale=2)
    c = C('#6e2f38'); hw = .30; prof = [(d / 2 + .010, .20), (d / 2 + .012, H + .004), (d2 / 2 + .010, H + .008), (d2 / 2 + .010, H2 + .006)]; prof = prof + [(-z, y) for z, y in prof[::-1]]  # 剖面 (z, y)
    for i in range(len(prof) - 1):
        (z0, y0), (z1, y1) = prof[i], prof[i + 1]; l = np.hypot(z1 - z0, y1 - y0); v = min(1, l * 1.1)
        for a, b, k in ((-hw, hw, c), (-hw - .035, -hw, C('#c99a4a')), (hw, hw + .035, C('#c99a4a'))): q.m.quad([[a, y0, z0], [b, y0, z0], [b, y1, z1], [a, y1, z1]], uv('cloth0', [(a + .34) / .68, (b + .34) / .68, (b + .34) / .68, (a + .34) / .68], [0, 0, v, v]), k)
    for s in (-1, 1):
        for i in range(13): x = -.32 + i * .0533; e = [[x - .010, .150, s * (d / 2 + .010)], [x + .010, .150, s * (d / 2 + .010)], [x + .013, .202, s * (d / 2 + .010)], [x - .013, .202, s * (d / 2 + .010)]]; q.m.quad(e if s > 0 else [e[1], e[0], e[3], e[2]], uv('twine', [0, 1, 1, 0], [0, 0, 1, 1]))
    return q
def armstand():
    """落地兵器架：兩端人字架，前後兩面都能靠放刀劍（各 6 位），下方木槽、上方橫木有鐵叉分隔"""
    q = K(); r = rngs(4); w = 1.56; H = 1.34
    for s in (-1, 1):
        x = s * (w / 2 - .03)
        for e in (-1, 1): tube(q.m, [[x, 0, e * .31], [x, H * .5, e * .155], [x, H, e * .012]], .030, 'wood', 6, MID)
        box(q.m, x, .30, 0, .045, .05, .46, DK, rng=r); D.ball(q.g, .034, (x, H - .005, 0), 'brass', seg=9); box(q.g, x, .0, .31, .075, .05, .075, D.ONE, 'iron', scale=2); box(q.g, x, .0, -.31, .075, .05, .075, D.ONE, 'iron', scale=2)
    box(q.m, 0, .83, 0, w - .06, .07, .075, LT, bevel=.006, rng=r); box(q.m, 0, H - .09, 0, w - .06, .055, .045, MID, rng=r); box(q.m, 0, .10, 0, w - .06, .045, .56, MID, rng=r)
    for e in (-1, 1):
        box(q.m, 0, .145, e * .27, w - .06, .05, .025, LT, rng=r)
        for i in range(7): x = -.69 + i * .23; tube(q.g, [[x, .860, e * .030], [x, .872, e * .100], [x, .902, e * .112]], .0065, 'iron', 5)
    return q
def trestle(w=2.2, d=.80, H=.775):
    """共用長桌：兩組叉腳、縱向橫檔與木楔"""
    q = K(); r = rngs(5); planks(q.m, w, d, H - .055, .055, 5, r)
    for s in (-1, 1):
        box(q.m, s * (w / 2 - .035), H - .085, 0, .07, .030, d - .06, MID, rng=r); x = s * (w / 2 - .36); box(q.m, x, 0, 0, .11, .07, d - .10, DK, bevel=.01, rng=r); box(q.m, x, H - .125, 0, .10, .07, d - .14, MID, rng=r); box(q.m, x, .07, 0, .07, H - .195, .20, MID, rng=r)
        for e in (-1, 1): tube(q.m, [[x, .07, e * .27], [x, .36, e * .14], [x, H - .125, e * .25]], .026, 'wood', 6, MID)
        box(q.m, s * (w / 2 - .28), .30, 0, .025, .16, .045, LT, rng=r)
    box(q.m, 0, .33, 0, w - .46, .09, .040, LT, rng=r); return q
def bench(w=1.60):
    q = K(); r = rngs(6); planks(q.m, w, .32, .425, .045, 2, r)
    for s in (-1, 1): box(q.m, s * (w / 2 - .22), 0, 0, .055, .425, .26, MID, rng=r); box(q.m, s * (w / 2 - .22), .0, 0, .075, .05, .32, DK, rng=r)
    box(q.m, 0, .20, 0, w - .48, .07, .030, LT, rng=r); return q
def runner(w=2.2, d=.30):  # 長桌的桌旗：兩端垂下，繡線收邊
    q = K(); c, g = C('#3f5e68'), C('#d8b878'); x = w / 2 + .006; pr = [(-x, -.20), (-x, .003), (x, .003), (x, -.20)]
    for i in range(3):
        (x0, y0), (x1, y1) = pr[i], pr[i + 1]; l = np.hypot(x1 - x0, y1 - y0)
        for a, b, k in ((-d / 2, -d / 2 + .03, g), (-d / 2 + .03, d / 2 - .03, c), (d / 2 - .03, d / 2, g)): q.m.quad([[x0, y0, b], [x1, y1, b], [x1, y1, a], [x0, y0, a]], uv('cloth0', [0, min(1, l), min(1, l), 0], [b / d + .5, b / d + .5, a / d + .5, a / d + .5]), k)
    return q
def kilim(w, d, pal, cells=3, s=.05):
    """平織地毯：5 cm 一格的階梯菱形紋，正面同色的格併成一片。pal：[邊, 淡線, 帶, 地, 菱外, 菱內]。高 14 mm，兩端有流蘇"""
    q = K(); P = [C(h) for h in pal]; n, m = round(w / s), round(d / s); w, d = n * s, m * s; h = .014; r = rngs(7)
    def at(i, j):
        a, b = min(i, n - 1 - i), min(j, m - 1 - j); e = min(a, b)
        if e < 1: return 0
        if e == 1 or e == 5: return 1
        if e < 5: t = (i if b <= a else j) % 6; return 4 if abs(t - 2.5) < e - 1.4 else 2  # 鋸齒帶
        pitch = (w - .60) / cells; x = (i + .5) * s - w / 2; z = abs((j + .5) * s - d / 2); u = abs((x + w) % pitch - pitch / 2) if cells % 2 == 0 else abs((x + pitch / 2 + w * 0 + pitch * 50) % pitch - pitch / 2); g = (u / pitch + z / (d - .60)) * 2
        return 5 if g < .30 else 1 if g < .44 else 4 if g < .74 else 1 if g < .84 else 3
    for j in range(m):
        i = 0
        while i < n:
            k = at(i, j); i1 = i + 1
            while i1 < n and at(i1, j) == k: i1 += 1
            x0, x1, z0, z1 = i * s - w / 2, i1 * s - w / 2, j * s - d / 2, (j + 1) * s - d / 2; f = lambda x, z: (x / w + .5, z / d + .5); t = [f(x0, z1), f(x1, z1), f(x1, z0), f(x0, z0)]; q.m.quad([[x0, h, z1], [x1, h, z1], [x1, h, z0], [x0, h, z0]], uv('cloth0', *zip(*t)), P[k] * r.uniform(.95, 1.05)); i = i1
    e = P[0] * .7; X, Z = w / 2, d / 2; T = uv('cloth0', [0, 1, 1, 0], [0, 0, .05, .05])
    for p in ([[-X, 0, Z], [X, 0, Z], [X, h, Z], [-X, h, Z]], [[X, 0, -Z], [-X, 0, -Z], [-X, h, -Z], [X, h, -Z]], [[X, 0, Z], [X, 0, -Z], [X, h, -Z], [X, h, Z]], [[-X, 0, -Z], [-X, 0, Z], [-X, h, Z], [-X, h, -Z]]): q.m.quad(p, T, e)
    for a in (-1, 1):  # 流蘇
        for j in range(m): z = (j + .5) * s - Z; l = r.uniform(.055, .075); x0, x1 = sorted((a * X, a * (X + l))); q.m.quad([[x0, .008, z + .012], [x1, .006, z + .012], [x1, .006, z - .012], [x0, .008, z - .012]], uv('twine', [0, 1, 1, 0], [0, 0, 1, 1]), C('#f0e0bc'))
    return q

WARM, COOL, GREEN = ['#5a2a26', '#e6d2a4', '#9c4038', '#b8573f', '#3f6a72', '#d9a850'], ['#2c343e', '#d8c8a0', '#4a5560', '#5f4048', '#8a3a38', '#c99a4a'], ['#33463c', '#e6d8b0', '#4f6a5a', '#8a5a44', '#46646a', '#d8b060']
D.ITEMS.update({'island': lambda: table(1.7, .90, .76, (1.10, .36, 1.00), 1), 'stock-table': lambda: table(1.3, .70, .78, None, 2), 'kilim-shop': lambda: kilim(2.9, 2.1, WARM), 'mat-shop': lambda: kilim(2.1, 1.5, GREEN, 2),
    'dais': dais, 'armstand': armstand, 'kilim-arms': lambda: kilim(2.6, 1.9, COOL), 'mat-arms': lambda: kilim(2.2, 1.4, COOL, 2),
    'long-table': trestle, 'long-bench': bench, 'runner': runner, 'kilim-loft': lambda: kilim(2.7, 2.5, GREEN)})
KITS = {'shop': ['island', 'stock-table', 'kilim-shop', 'mat-shop'], 'weapons': ['dais', 'armstand', 'kilim-arms', 'mat-arms'], 'loft': ['long-table', 'long-bench', 'runner', 'kilim-loft']}

def relabel(b):  # density-v1 的匯出器寫死了產生器名稱，換成本檔的
    n = struct.unpack('<I', b[12:16])[0]; J = json.loads(b[20:20 + n]); J['asset']['generator'] = 'sao-100-floors center-v1'; js = json.dumps(J, separators=(',', ':')).encode(); js += b' ' * (-len(js) % 4); rest = b[20 + n:]
    return struct.pack('<III', 0x46546C67, 2, 20 + len(js) + len(rest)) + struct.pack('<II', len(js), 0x4E4F534A) + js + rest
if __name__ == '__main__':
    sha = lambda b: hashlib.sha256(b).hexdigest(); rec = json.loads((OUT / 'SOURCES.json').read_text('utf-8')); ver = {'python': sys.version.split()[0], 'numpy': np.__version__}
    for k, names in KITS.items():
        assert not set(names) & {n for v in D.KITS.values() for n in v}, '件名不可與 density-v1 重複'; b, rep = D.write(names); b = relabel(b); f = f'center-{k}.glb'; (OUT / f).write_bytes(b)
        rec[f] = {'method': '程序化建模：Python 3＋numpy。幾何由輪廓、剖面與折線參數算出，地毯花紋是頂點色，貼圖沿用外部檔 density-atlas.jpg。沒有使用生圖模型', 'source': None, 'note': '編排用的世界觀通用物，無原作出處', 'params': {'seed': SEED, 'roughness': {'matte': .88, 'glaze': .38}, 'metallicFactor': 0, 'color0_scale': '1/1.3', 'compression': 'KHR_mesh_quantization（座標 int16、法線 int8）'}, 'triangles': rep, 'tool': 'docs/walk/tools/center-v1/build.py', 'versions': ver, 'bytes': len(b), 'sha256': sha(b)}; print(f, len(b), 'tris', sum(rep.values()), rep)
    (OUT / 'SOURCES.json').write_text(json.dumps(rec, ensure_ascii=False, indent=1) + '\n', 'utf-8')
