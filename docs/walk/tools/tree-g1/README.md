# 樹木枝幹自然化（G1）生成器

由設定檔重建枝幹網格、葉片位置與枝群檔。程式裡沒有樹種常數；換樹種只換設定檔與骨架。

```bash
python3 docs/walk/tools/tree-g1/build.py docs/walk/tools/tree-g1/broadleaf-a-g1s2-deep.json <輸出目錄> --check
```

需要 Python 3、numpy、scipy、Pillow，不連網。`--check` 會比對設定檔 `expect` 的 sha256，不符就以 1 結束。同一份設定在同一組套件版本下，輸出逐位元相同。

| 檔案 | 內容 |
|---|---|
| `build.py` | 生成器 |
| `broadleaf-a-g1s2-deep.json` | 闊葉 a 接入候選（`?trunk=g1`）的全部參數 |
| `broadleaf-a-g1s2-deep-uvfix.json` | 同一候選的 UV 修正版（`?trunk=g1uv`），只差 `unwrapRings: true` 與輸出檔名；樹皮仍取自 `broadleaf-tree-a-g1s2-deep.glb`，那個檔不能刪 |
| `broadleaf-a-g1s2-deep-uvfix2.json` | 接縫修復候選（`?trunk=g1uv2`）：以 uvfix 為底，加 `uv.joints` 與 lite 的 `gapRings`、`collarSub` |
| `collision.py` | 碰撞版產生器：讀既有 GLB，只換 `COL_` 節點，另存新檔。用法見下方「碰撞版」 |
| `collision_measure.py` | 碰撞的幾何量測與門檻判定，見 STANDARDS.md 第 5 節 |
| `broadleaf-a-g1s2-deep-uvfix2c.json` | uvfix2 的碰撞版（`?trunk=g1uv2c`），給 `collision.py` 用 |
| `broadleaf-a.skeleton-full.json`、`-lite.json` | v4 的生長結果：枝的級別、枝群、端點，以及每片葉長在哪根枝的哪個位置。`source` 記錄對應的 v4 GLB 雜湊，GLB 換版就不能用 |

設定檔欄位：

| 欄位 | 意思 |
|---|---|
| `id`、`version`、`generatorTag` | 輸出檔名、版本字串、寫進 GLB 的 `asset.generator`（改了雜湊就會變） |
| `nodes` | GLB 裡樹皮、枝條、葉、碰撞節點的名稱 |
| `bark` | 樹皮貼圖：`glb`＋`image` 從既有 GLB 取出，或用 `file` 指到 PNG；兩者都要 `sha256` |
| `tree` | 主枝起點 `origin`；`limbs` 每根主枝的末端 x、y、z 與根部半徑；`leader` 是哪一根延續主幹；`l1PerLimb` 每根主枝的次枝數（最後一根是枝梢）；`trunkProfile` 第一分岔以下的 [高度, 半徑]；`twig` 細枝半徑與顏色 |
| `shape` | `rng` 是 seed；`yf` 第一分岔高；`order` 側枝由下往上的順序，`hole`、`open`、`half`、`forkRadius`、`lean` 都照這個順序各填一個；其餘是側偏、根稜與鼓起 |
| `uv` | `twigTile` 細枝貼圖一塊幾公尺；`trunkRepeat` 主幹一圈重複幾次；`unwrapRings` 見下 |
| `lods` | 各細節等級的檔名後綴、骨架與網格密度 |

枝群數＝主枝數 × `l1PerLimb`，和骨架不符會直接停止。

**`unwrapRings`**：候選 `g1s2-deep` 是用 `false` 做的，次枝洞口那一圈有一片面的圈向座標會跳整圈，貼圖被擠扁、紋理歪斜（主幹主枝面積約 12%，都在離地 4.8 m 以上）。改成 `true` 可修正，但輸出雜湊會變，等於新的候選，要重新驗收；`broadleaf-a-g1s2-deep-uvfix.json` 就是這樣做出來的。新樹種請一律用 `true`。

**`uv.joints`**（選填，不寫就和以前逐位元相同）：處理次枝接點的接縫。

- `relax`：先讓枝領的貼圖收斂到最小變形，再用「最差一邊」的色差挑位移、折線起點與方向。`dir`、`dens` 是紋理方向與貼圖密度的權重。
- `weld`：讓次枝第一圈直接用母枝在洞口環上的座標，兩側取到同一個貼圖點，在枝領內過渡回自己的座標。`always` 指定次枝編號；其他次枝在最差一邊的平均色差超過 `over` 時才用。接縫會消失，但枝領內的紋理要轉向，所以只用在看得出硬切的地方。
- 枝梢延續的接點只在一圈是偶數欄時收斂；奇數欄的鏡射折線有一欄寬 0，收斂會把旁邊的面擠扁。

**`mesh.gapRings`**（選填）：在指定次枝洞口之後補一圈一般環。兩個洞口之間沒有環時，斜拉的面會讓切面積偏離設計值。補一圈會影響下一個分岔的「母前」，要重量全部分岔。**`mesh.collarSub`**（選填）：`weld.always` 的次枝，枝領第一段依比例多切幾圈，外形不變。

量測標準與例外（含共環分岔例外條款）見 [STANDARDS.md](STANDARDS.md)。

## 碰撞版

`build.py` 會把 v4 的單一碰撞盒原樣複製過來，沒有配合新的幹形。`collision.py` 另外把它換成貼合樹幹的一組方盒：

```bash
python3 docs/walk/tools/tree-g1/collision.py docs/walk/tools/tree-g1/broadleaf-a-g1s2-deep-uvfix2c.json <輸出目錄> --check
```

只需要 numpy。可見網格、貼圖、材質的位元組照抄，寫完會逐項比對，有任何不同就以 1 結束；枝群檔也照抄。

| `fit` 欄位 | 意思 |
|---|---|
| `sides`、`phase` | 每段用幾邊形近似、起始角度。8 邊＝4 個轉了 0°、45°、90°、135° 的方盒疊在一起；4 就是單一方盒 |
| `centre` | 量支撐距離的原點 x、z |
| `bottom`、`tops` | 碰撞底，與由下往上各段的頂（公尺） |
| `fitFrom` | 最底段從哪個高度開始貼合。0.3 m 以下玩家會跨過去，貼太低會讓整根變粗 |
| `maxShrink` | 相鄰兩段每個方向最多內縮多少。理由見 STANDARDS.md 第 5 節 |

改了參數：重跑、把新雜湊填進 `expect`、跑 `collision_measure.py`，再重做引擎走測。

## 接進場景

做出新檔後：把 GLB 與 `.clusters.bin` 放進 `docs/walk/models/`，把程式印出的 `SUMS` 值填進 `js/leaf.js`，再到 `js/trunk.js` 指定。
