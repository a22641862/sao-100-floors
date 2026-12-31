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

量測標準與例外（含共環分岔例外條款）見 [STANDARDS.md](STANDARDS.md)。

做出新檔後：把 GLB 與 `.clusters.bin` 放進 `docs/walk/models/`，把程式印出的 `SUMS` 值填進 `js/leaf.js`，再到 `js/trunk.js` 指定。
