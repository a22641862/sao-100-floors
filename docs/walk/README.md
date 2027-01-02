# 可走街區引擎（P1）

瀏覽器直接開 `docs/walk/index.html`（需經由網頁伺服器），電腦和手機共用同一份。three.js 已放在 `vendor/`，不需建置。

`layouts/dawnbell-row.json` 是**原創的測試街區「霧砧鎮・曉鐘街」**，名稱、造型、配色都是自創，**非正典**，不屬於 `floors/` 的內容，只用來驗證引擎。材質全部由程式生成（AI 協作撰寫）。

## 本機執行

```bash
cd docs && python3 -m http.server 8000   # 開 http://localhost:8000/walk/
python3 docs/walk/tests/acceptance.py    # 驗收測試，在 repo 根目錄執行
```

## 填自己的建築資料

1. 複製 `layouts/_template.json` 成 `layouts/你的檔名.json`。
2. 填 `buildings`。支援 JSON Schema 的編輯器會依 `layout.schema.json` 提示欄位和錯誤。
3. 開 `/walk/?layout=你的檔名`。資料有錯會在畫面上指出是哪一棟、哪個欄位。

座標：單位公尺，x 向東、z 向南；`position` 是佔地中心。`rotation` 是度數，0 正面朝 +z，90 朝 +x，-90 朝 -x。

### 建築欄位

| 欄位 | 說明 |
| :--- | :--- |
| `id`、`name` | 唯一代號、顯示名稱 |
| `position`、`rotation`、`size` | 位置、朝向、[面寬, 進深] |
| `storeys`、`storeyHeight`、`upperHeight`、`jetty` | 樓數、一樓層高（至少 3）、樓上層高（預設 3）、外挑 |
| `fitCeiling` | 填 `true`：吊燈、煙道、吊繩接到這棟的天花，樓上窗簾跟著窗抬高 |
| `bandHeight` | 選填，不可進入的樓上外觀帶高度（2.4～6）。不填就跟 `upperHeight` 一樣；開放的二樓永遠用 `upperHeight`，不受影響 |
| `windows` | 選填，`{ "樓層": "窗戶類型" }`，類型定義在頂層 `windowTypes`。不填就照舊公式，見「窗戶類型」 |
| `variants` | 選填，候選資料，只有網址寫了對應的開關才套用，見「建築候選」 |
| `materials` | `ground`、`upper`、`roof`、`floor` 填材質代號；`frame` 是 `timber` 或 `stone` |
| `colors` | 乘在材質上的色調，如 `"wall": "#f3e6cf"` |
| `roof` | `type`：`gable` 山牆朝街、`eaves` 屋簷朝街、`stepped` 階梯山牆；`pitch` 斜度；`dormers` 老虎窗位置（限 `eaves`） |
| `door`、`shopWindows`、`backWindows` | 離牆面中心的公尺數；門高固定 2.1 |
| `enterable`、`furniture` | 可否進入、使用哪個 `furnitureSets` |
| `sign`、`awning`、`note` | 招牌、遮陽棚、互動文字 |

傢俱的 `at` 是室內比例座標（-1 到 1，z = 1 是臨街面），改建築尺寸時傢俱會跟著走；`dx`、`dz` 是額外的公尺偏移。擋到門口的傢俱會自動略過。可用的 `type` 見 `js/furniture.js`。

### 窗戶類型

頂層 `windowTypes` 定義類型，`sill` 是窗台高、`head` 是窗楣高，都是離該層地板的公尺數；建築再用 `windows` 指定哪一層用哪一種：

```json
"windowTypes": { "view": { "sill": 1.15, "head": 2.95 } },
"buildings": [{ "windows": { "2": "view" } }]
```

- 沒指定的樓層照舊公式：窗台＝該層高 × 0.36 ＋ 0.1、窗高 1.25。適合高窗、閣樓、儲藏室。
- 外框、窗台、窗台下的橫木與花台、窗簾都跟著同一組數字。窗的位置與寬度不變。
- 指定在開放的二樓時，外牆與內牆會真的開洞、裝透明玻璃，看得到外面；碰撞也照同一份牆洞切開，但窗仍是整面牆厚的實心，人過不去，也站不上窗台。沒指定時，二樓的窗只是貼在牆兩面的外觀。
- 開放的二樓窗台至少 1.1 m（高過腰板與 1.0 m 的跳高），其他樓層至少 0.3 m；窗高至少 0.6 m，窗楣至少低於層高 0.4 m。不合會報錯並指名。

### 掛自己的貼圖

頂層 `materials` 可自訂代號，路徑相對於 layout 檔：

```json
"materials": {
  "wall-a": { "base": "plaster", "map": "../assets/wall-a.jpg", "normalMap": "../assets/wall-a-n.jpg", "metres": 3 }
}
```

之後在建築寫 `"upper": "wall-a"`。`metres` 是貼圖一格代表幾公尺；圖片建議 1024 或 2048 見方、可無縫拼接。

### 街道材質

`street.materials` 可換三種地面，沒填的用預設：

```json
"street": { "centre": [0, -64], "length": 128, "road": 11, "sidewalk": 3, "zone": 44,
  "materials": { "road": "setts", "sidewalk": "ashlar", "ground": "grass" } }
```

`ground` 是人行道外側的整片地面，包含房屋之間的小巷；目前不能只換單一條小巷。

### 廣場與水池

```json
"plazas": [
  { "centre": [0, -220], "size": [60, 50], "material": "soda-cobble",
    "water": { "centre": [0, -205], "size": [14, 10] } }
]
```

- `shape` 不填或填 `"rect"` 用 `centre`＋`size`；填 `"circle"` 用 `centre`＋`radius`（公尺），例如 `{ "shape": "circle", "centre": [0, -260], "radius": 20, "material": "soda-stone" }`。
- 圓形要接到矩形廣場或街道時，請讓兩者**重疊**一點。只有相切的話，接點兩側會留下草地和路緣石。
- 廣場與路面齊平，比人行道和建築地板低 0.14 m。壓到街道時，該段路面和人行道會換成廣場鋪面。
- `water` 是石框水池，`size` 是**含石框**的外緣，必須在廣場內。石框頂高 0.58 m，走路會擋住，跳得進去；裡面是可以走的淺水區，也跳得出來。
- 草地和圍牆會自動沿「街道＋廣場」的外框延伸，廣場外多留 3 m 草地；緊鄰廣場的建築也會一起圈進來。
- 建築不能壓在廣場上，要放在外緣。廣場蓋到 `terrace` 時要先移動平台，否則會報錯。沒有平台的那一側會由圍牆封住。
- `props` 的 `fountain` 是直徑 6 m 的圓形噴泉，可放在廣場上。
- `props` 的 `noticeboard` 可加 `"note": "文字"`（1～120 字），直接顯示在牌面，正反兩面同文，自動換行與縮放。不填就是裝飾用的空白紙張。

範例：`/walk/?layout=_plaza-test`

### 城門：圍牆開口與城外地面

```json
"perimeter": { "height": 4.6, "x": 21.5, "gate": false,
  "openings": [ { "side": "south", "at": 0, "width": 17 } ] },
"plazas": [
  { "centre": [0, 5], "size": [24, 10], "material": "setts", "wall": false },
  { "centre": [0, 19], "size": [9, 20], "material": "setts", "wall": false, "margin": 12 }
],
"buildings": [
  { "id": "gatehouse", "name": "城門", "position": [0, -0.5], "rotation": 0, "size": [18, 9], "height": 11.25, "wall": false,
    "model": { "src": "../models/gatehouse.glb", "onPlaza": true, "collision": "boxes", "boxes": [] } }
]
```

| 欄位 | 說明 |
|---|---|
| `perimeter.style` | 外觀。`stone` 石牆（預設）；`fence` 木柵欄，`pier` 也改成木造。高度仍看 `height`，碰撞和開口完全相同；內建南門本體維持石造 |
| `perimeter.gate` | `false` 不生成內建南門（圓拱、木門、兩座尖塔），南側改成一般圍牆。省略就是 `true` |
| `perimeter.openings[].side` | `south`、`north`、`east`、`west`，哪一側的牆 |
| `perimeter.openings[].at` | 開口中心。南北牆填 x，東西牆填 z |
| `perimeter.openings[].width` | 開口全寬，至少 2 m。範圍內沒有牆、牆垛和碰撞 |
| `perimeter.openings[].ends` | 收邊。`plain` 切齊（預設）；`pier` 在開口外側各加一根 1.2 m 寬、比牆高 0.9 m 的方柱 |
| `plazas[].wall` | `false`：只鋪地面，不圈進圍牆 |
| `plazas[].margin` | 外圍草地寬度，0～40 m，預設 3。只能搭配 `wall: false` |
| `buildings[].wall` | `false`：不影響圍牆外框。跨在牆上的門樓、牆外的建築都要標 |

- 牆的中心線在街區邊緣往內 `zone ÷ 2 − perimeter.x`，厚 0.9 m。門樓的 `position` 對準這條線最好看。
- 門樓蓋住開口時，`width` 填**門樓寬度減 1 m**，兩端的牆各插進門樓 0.5 m，不會露縫。
- 同一側有好幾段牆時，開口會開在最外面、放得下的那段；兩端離牆角、離另一個開口至少 1 m。
- 開口外一定要接 `wall: false` 的廣場。標了 `wall: false` 的建築，佔地必須完全在地面上。
- 城外地面的外緣是看不見的邊界，走到底會停住，不會掉下去。`platforms`、`stairs`、`ramps` 不能放在城外。
- 有內建城門時不能在同一面牆開口，要先填 `gate: false`。

範例：`/walk/?layout=_gate-test`

### 下沉式圓形階梯（`plazas[].sunken`）

圓形廣場加上 `sunken`，就會變成一圈圈往下的階梯，中心是平台。

```json
{ "shape": "circle", "centre": [0, -62], "radius": 16, "material": "setts",
  "sunken": { "innerRadius": 3, "depth": 1.5, "steps": 6, "stepMaterial": "ashlar" } }
```

| 欄位 | 必填 | 說明 |
|---|---|---|
| `innerRadius` | 是 | 中心平台半徑，至少 1 m，小於 `radius` |
| `depth` | 是 | 總下沉深度（正數），不超過 10 m |
| `steps` | 是 | 階數，正整數；`depth ÷ steps` 不能大於 0.25 m |
| `stepMaterial` | 否 | 立面與踏面收邊的材質，省略就和 `material` 相同 |

- **最外圈與地面齊平（高度 0）**，往內每圈低一階：第 k 圈（從 0 起算）高度是 `-k × 每階高`，中心平台是 `-depth`。
- 踏面寬 = `(radius − innerRadius) ÷ steps`，至少 0.35 m。
- 整圈都能走、能站，不用跳。
- 壓到街道、人行道、草地或其他廣場時，**圓內一律以階梯為準**，和 `plazas` 的順序無關；圓外不受影響。
- 圓內不能有建築、`platforms`、`stairs`、`ramps`、水池或另一座 `sunken`，載入時會報錯。
- 圓內的 `props` 會自動放在中心點所在那一階的高度。佔地超過一階的物件會有一側懸空，請避開。

範例：`/walk/?layout=_bowl-test`

### 扇形下沉（`sunken.arc`）

`sunken` 加上 `arc`，座席就只佔一段弧，例如半圓劇場。

```json
{ "shape": "circle", "centre": [0, -52], "radius": 15, "material": "setts",
  "sunken": { "innerRadius": 4, "depth": 3, "steps": 12, "stepMaterial": "ashlar",
    "arc": { "from": 90, "to": 270 },
    "floor": [{ "centre": [0, -56], "size": [18, 8] }],
    "aisles": [150, 210] } }
```

| 欄位 | 必填 | 說明 |
|---|---|---|
| `arc.from`、`arc.to` | 是 | 度。慣例和 `yaw` 相同：0 北、90 西、180 南、270 東。由 `from` 往數字變大的方向到 `to`，相差 30～330。南半圓是 90→270 |
| `floor` | 否 | 底部平面的矩形（世界座標，邊與座標軸平行），和中心圓盤同高。要在 `arc` 以外、`radius` 以內 |
| `aisles` | 否 | 放射狀通道的角度。通道和座席同高，只換材質 |
| `aisleWidth`、`aisleMaterial` | 否 | 預設 1.2 m；材質省略就和 `stepMaterial` 相同 |

- 底部 = 半徑 `innerRadius` 的整個圓盤 + `floor`，高度都是 `-depth`。
- **沒挖的地方保持原本的地面**（草地、街道照舊），交界自動長出擋土牆與壓頂石。可以從上面跳下去，要從座席走上來。
- 草地外框、圍牆、重疊檢查都只看**實際挖掉的範圍**，不看整個圓。
- 街道帶會照常通過沒挖的部分。

**站在底部的模型**：`buildings` 的模型加上 `"inSunken": true`，基座高度就是底部。佔地必須完全落在底部平面，否則載入時報錯。整圓的 `sunken` 也適用。

範例：`/walk/?layout=_arc-test`

### 平台、台階、坡道

高度一律從路面（0）算起，單位公尺：

```json
"platforms": [
  { "centre": [0, -68], "size": [32, 24], "height": 2.4, "material": "ashlar", "trim": "rubble" }
],
"stairs": [
  { "centre": [-6, -53.5], "size": [8, 5], "rotation": 0, "from": 0, "to": 2.4, "steps": 14, "material": "ashlar" }
],
"ramps": [
  { "centre": [9, -50], "size": [4, 12], "rotation": 0, "from": 0, "to": 2.4, "material": "setts" }
]
```

| 欄位 | 說明 |
| :--- | :--- |
| `centre` | 中心 [x, z] |
| `size` | 平台是 [寬, 深]；台階與坡道是 [寬, 水平長度] |
| `rotation` | 度，預設 0。台階與坡道：0 腳朝南、往北上；90 腳朝東、往西上；180 腳朝北、往南上；-90 腳朝西、往東上 |
| `height` | 平台頂面高度，0.2～40 |
| `from`、`to` | 台階與坡道的底端、頂端高度；`from` 預設 0 |
| `steps` | 階數，選填；不填時每階約 0.17 m，每階不可高於 0.25 m |
| `material`、`trim` | 踩踏面、側面與收邊的材質代號；`trim` 預設 `ashlar` |

- **要接得上**：台階與坡道的頂端必須緊貼高度相同的平台，底端接到 `from` 的高度，差超過 0.3 m 會報錯。
- **坡度**：台階的升高不可超過長度的 0.8 倍，坡道不可超過 0.5 倍。
- **疊高**：平台可以疊平台，重疊處取最高的。第二層台階的 `from` 填第一層的高度。
- **放東西**：建築、模型、`props` 會自動站到平台頂面。建築要整棟在平台上，不能只壓到一部分。
- **邊緣**：平台沒有欄杆，走出去或跳出去會落到下面，不會受傷。
- **跳躍**：可以直接跳上約 1.2 m 以下的平台或台階側面。更高的要走台階或坡道。
- **平台是實心的**，底下不能走。要能從下方通過，用下一節的 `decks`。
- 模型內部的台階要另外填 `stairs`。

範例：`/walk/?layout=_height-test`

### 多層高度：樓板與二樓

同一個位置可以有好幾層地面。角色會記住自己在哪一層，掉落時落在腳下最近的一層。

**懸空樓板 `decks`**：橋、空中走道、夾層用，上下都能走。

```json
"decks": [
  { "centre": [0, -44], "size": [16, 3], "rotation": 0, "height": 3.1, "thickness": 0.4,
    "material": "setts", "trim": "ashlar", "rails": ["front", "back"] }
]
```

| 欄位 | 說明 |
| :--- | :--- |
| `centre`、`size`、`rotation` | 中心 [x, z]、[寬, 深]、旋轉角度，和平台相同 |
| `height` | 頂面高度，從路面算起，0.4～60 |
| `thickness` | 厚度，往下算，0.1～1，預設 0.3 |
| `material`、`trim` | 踩踏面、側面與底面的材質代號；`trim` 預設 `ashlar` |
| `rails` | 選填，哪幾邊有護欄：`front`（南）、`back`（北）、`left`（西）、`right`（東），隨 `rotation` 一起轉。頂高 1.05 m，跳不過 |

**打開二樓 `upstairs`**：寫在 `buildings` 的建築裡，室內樓梯、樓板開口、護欄都自動產生。

```json
"storeys": 2, "storeyHeight": 3.2, "enterable": true,
"upstairs": { "side": "right", "furniture": "loft", "balcony": { "offset": 0, "width": 3.4, "depth": 1.7 } }
```

| 欄位 | 說明 |
| :--- | :--- |
| `side` | 樓梯沿後牆往哪一側上去：`left` 或 `right`（預設）。以 `rotation` 0、正面朝南為準，`right` 是東側 |
| `furniture` | 選填，二樓的傢俱組，格式和一樓相同 |
| `rail` | 樓梯口護欄，預設 `true` |
| `balcony` | 選填，正面陽台與自動門。`offset` 左右位移（預設 0）、`width` 寬（預設 3.2）、`depth` 深（預設 1.6） |

**`props` 的 `level`**：選填，指定東西放在哪一層，填那一層的高度。不填就放最上層。橋下的木桶要寫 `"level": 0`。

- **淨空**：樓板底面離下方地面至少要 1.8 m 才走得進去，也就是 `height` − `thickness` − 下方地面高度 ≥ 1.8。人行道、草地和室內地面高 0.14 m，要算進去。
- **上橋**：`stairs`、`ramps` 的頂端可以接 `decks`，高度差不可超過 0.3 m。
- **橋墩**：用 `platforms` 做，高度填到樓板底面。
- **建築**：`decks` 不能壓到建築，要貼在牆外。室內二樓請用 `upstairs`。
- **二樓的尺寸**：`storeys` 至少 2、`enterable` 為 `true`，面寬至少 `storeyHeight` ÷ 0.72 ＋ 2.9 m（層高 3.2 m 時是 7.4 m），進深至少 4.7 m。不夠會報錯。
- **樓梯佔位**：樓梯沿後牆，擋到樓梯的傢俱會自動略過，一樓和二樓都是。陽台門前的二樓傢俱也會略過。
- **只開第二層**：三樓以上仍是外觀。`model` 建築不支援 `upstairs`。

範例：`/walk/?layout=_level-test`

### 高度場地形（`heightfields`）

自然起伏的地面：丘陵、低地、溪谷、水岸。每張地圖最多一塊；沒有 `heightfields` 的配置完全不受影響。

```json
"plazas": [ { "centre": [0, 0], "size": [460, 460], "material": "grass" } ],
"heightfields": [{
  "id": "ne-marsh", "centre": [0, 0], "size": [440, 440], "cell": 2, "material": "grass", "base": 0.3,
  "edge": { "blend": 12 },
  "noise": { "seed": 20261229, "amplitude": 0.15, "wavelength": 40 },
  "features": [
    { "type": "hill",   "centre": [90, -70], "radius": [40, 30], "height": 4 },
    { "type": "basin",  "centre": [-60, 40], "radius": [55, 38], "depth": 0.9 },
    { "type": "valley", "points": [[10, 0], [120, 60]], "width": 10, "bank": 14, "depth": 0.9 },
    { "type": "path",   "points": [[0, 200], [-5, 90], [20, -200]], "width": 5, "tint": "#8a6f4d" },
    { "type": "pad",    "centre": [0, 180], "radius": 6, "height": 0.3 }
  ],
  "waters": [ { "centre": [-60, 40], "size": [120, 90], "level": -0.1 } ],
  "blend": { "water": { "mud": "#3a2b1c" }, "slope": { "from": 25, "to": 45 }, "path": { "feather": 4 } }
}]
```

| 欄位 | 必填 | 說明 |
|---|---|---|
| `id`、`centre`、`size`、`material` | 是 | 代號、中心、`[寬, 深]`、材質代號。必須整塊落在一座矩形廣場（基底）裡 |
| `cell` | 是 | 網格邊長，只能是 1、2、4 m，`size` 要能整除。一般用 2 |
| `base` | 否 | 基準高度，預設 0 |
| `edge.blend` | 否 | 最外圈平滑回到 0 的寬度，預設 12 m |
| `noise` | 否 | 細部起伏：`seed` 整數、`amplitude` 最大 ± 公尺、`wavelength` 波長（至少 2 格） |
| `features` | 否 | 特徵清單，**依序套用**；`path` 與 `pad` 一定放最後 |
| `waters` | 否 | 水面：`centre`、`size`、`level`（水位）。範圍內低於水位的地方就是水，不需要石框 |
| `blend` | 否 | 材質混合：依水位與坡度染色，見下方。不寫就維持原本的染色 |
| `cover` | 否 | 森林地被候選的遮罩與參數，只有網址寫 `ground=forest` 或 `ground=forest-paint` 才作用，見「森林樣板 preview」 |

| 特徵 | 欄位 | 效果 |
|---|---|---|
| `hill`、`basin` | `centre`、`radius`（數字或 `[x, z]`）、`height`／`depth` | 隆起／下凹，疊加在現有地形上。最陡處的 tan 值約是 1.57 × 高度 ÷ 半徑 |
| `valley` | `points`、`width`（谷底）、`bank`（單側邊坡）、`depth` | 沿折線下挖。最陡處的 tan 值約是 1.5 × 深度 ÷ `bank` |
| `path` | `points`、`width`、`tint`（選填） | 橫向整平、縱向跟著地形走，前後 6 m 平均 |
| `pad` | `centre`、`radius`、`height`（絕對高度） | 圓形整平，`radius` 以內全平 |

**材質混合（`blend`）**

依水位和坡度替地面染色。只影響畫面，高度、碰撞、坡度規則都不變；頂點顏色在載入時算一次，不加貼圖檔；著色器每個像素多一次貼圖取樣（`tile.mix` 是 0 就沒有）、一次內積與內插。沒有 `blend` 的配置和原本完全相同；寫 `"blend": {}` 就全用預設值。

| 欄位 | 預設 | 說明 |
|---|---|---|
| `water.mud` | `#4a3826` | 泥色：水位以下，以及水位以上 `band` 公尺內 |
| `water.wet` | `#4d4a2c` | 濕土色：泥色之上，用 `rise` 公尺的高差漸變回原色 |
| `water.band` | 0.15 | 泥帶高差，公尺 |
| `water.rise` | 0.35 | 濕土漸變帶高差，公尺 |
| `water.reach` | 24 | 影響範圍：離實際水面多少公尺內，後半段淡出。避免遠處的低地也變濕 |
| `slope.rock` | `#857d72` | 岩色 |
| `slope.from`、`slope.to` | 25、45 | 開始混入岩色、全岩色的坡度（度） |
| `path.soil` | `#6b4e33` | 土色。只作用在有 `tint` 的 `path`；有 `blend` 時取代 `tint` 的顏色，`tint` 只當開關 |
| `path.feather` | 4 | 土色在路緣外淡出的距離，公尺 |
| `tile.scale` | 2.7 | 同一張貼圖第二次取樣時，圖案放大成幾倍。避開整數倍，兩層才不會對齊 |
| `tile.mix` | 0.5 | 第二次取樣佔的比例，0～1；0 是關閉，不會多取樣 |
| `tile.turn` | 37 | 第二次取樣旋轉的角度（度） |

- 沒有 `waters` 時，水邊的部分自然不作用。
- `tile` 用來打散草地貼圖每 3 m 重複一次的格紋，只要有 `blend` 就預設開啟。
- 套用順序是水邊 → 路面土色 → 岩色，所以路面不會被泥色蓋掉。
- 岩、泥、路面土色的部分會去掉貼圖本身的色相，只留明暗，否則綠色草地貼圖會把岩石染成青綠和紫色。
- 坡度取自頂點，一格的邊緣會和鄰格平均，所以比實際三角形略緩。
- 現行設定：`ne-marsh` 用較深的泥色，`rise` 0.3、`reach` 18；`north-canyon` 用 22°～40°，走不上去的坡大致就是全岩色。兩張的路面土色都用彩度較低的 `#5f4d3a`。`west-fields` 把 `water.mud`、`water.wet` 都設成沙色，`reach` 18，當作湖岸沙地；石框是 4 塊 `onTerrain` 薄平台，水面範圍剛好等於石框內緣。

**地表安全回退**

`blend` 只影響外觀，所以它出問題不會擋住進場：參數寫錯、著色器找不到唯一的插入點、編譯失敗、地表貼圖讀不到（或等滿 15 秒），都會自動退回**沒有 `blend` 的原始地表**，原因寫在主控台與 `?stats=1`。高度、路徑、碰撞、燈光、霧與音訊都不受影響。編譯失敗後，到重新整理前不再重試。

- 程式在 `js/guard.js`，分階清單在 `js/world.js` 的 `terrainMesh`。網址要求的候選排在清單最前面，失敗會先退回場景現在的地表，再不行才是原始地表。
- 網頁不會因為 `blend` 寫錯而報錯，改完請開 `?stats=1` 確認 `actual ground mode` 是 `blend`；腳本可用 `js/terrain.js` 的 `blendErrors`。
- 測試用的 `ground.fault=hook`、`compile`、`link` 會故意製造故障；森林候選另有 `forest-import`、`forest-hook`、`forest-grass`、`forest-ground-compile`、`forest-grass-compile`、`forest-decor-compile`、`forest-water-compile`。

**坡度與跳躍**（只在高度場範圍內生效，其他地面照舊）

- **40° 以下走得上去**，走路和衝刺都貼著地面。
- **40° 以上**：往上坡方向會被擋住，可以橫移，會往下滑，不能起跳。陡坡自動染成岩石色（36° 起、44° 全岩；用 `blend.slope` 可改）。
- **陡坎**：1.2 m 以下跳得上去，1.5 m 以上不行。跳高是 1.0 m，加上 0.3 m 跨步，所以比跳高多一點；和平台側面一致，屬正常行為。
- **踏上台緣或岩石旁的高地**：腳在 0.05 秒內追平地面，不會陷在地面下。沒有高度場的場景不受影響，維持原本約 0.2 秒的平滑（驗收「高度場 1」要求那些場景的走動軌跡逐位元不變）。
- **涉水不減速**，水深上限 0.6 m，超過會報錯。
- 高度限制在 -8～+30 m。

**和其他元素**

| 元素 | 規則 |
|---|---|
| 廣場、街道、草地 | 高度場範圍內一律以高度場為準，和 `plazas` 順序無關 |
| `sunken`、`terrace`、`plazas[].water` | 不可重疊 |
| `platforms`、`stairs`、`ramps` | 要加 `"onTerrain": true`：高度從地形起算（平台看中心點，台階與坡道看腳端），底部自動補到地形最低點以下 |
| `decks` | 維持絕對高度，可以橫跨溪谷當橋 |
| 模型建築 | 佔地內高差超過 0.3 m 會報錯，請加 `pad` |
| 程式生成的建築 | 不能放在高度場上 |
| 樹、岩石、`props` | 可以放在斜坡，自動沉到底部範圍的最低點，不會隨坡傾斜 |
| 傳送門 | 要在 `pad` 上，`radius` 至少是**觸發半徑 + 1 m** |
| `spawn`、傳送落點 | 周圍 1 m 要平坦。`spawn` 載入時檢查；落點在傳送當下檢查，不合格就留在原地，並指名門與落點 |

**資料設計注意事項**

- `path` 與 `pad` 外圍固定用 4 m 接回原地形。**`pad` 和周圍高差超過約 3.3 m，接回的那一圈就會超過 40°、走不上去**，要先用 `hill` 或 `basin` 把周圍墊近。
- 主要路線控制在 25° 以內。要當屏障的坡做到 50° 以上；40～50° 看起來像爬得上去，請避開。
- 四面都超過 40° 的凹地會讓人出不來，至少留一側緩坡，或用 `path` 開一條出口。
- 2 m 網格做不出銳利的矮坎，1 m 高差會變成約 27° 的緩坡。要「走不過、跳得過」的坎，請用平台或岩石。
- 水面範圍的邊要落在高於水位的地上，否則會看到水面被切齊。
- 底部很寬的物件（例如根盤直徑 6 m 的古樹）放在陡坡會沉得很深，請放在緩坡或 `pad` 上。

範例：`/walk/?layout=_terrain-test`

### 森林樣板 preview（`forest-slice-preview`）

`/walk/?layout=forest-slice-preview`：獨立的灰模場景，用來試空間、視線與動線，不是正式場景，也不對應原作地點。環狀土路約 83 m，西側一條約 8 m 的短支路通到水塘，走一圈回到起點，不用傳送，也沒有從其他場景連過來。

- 地形全部是高度場 `features`；四周的邊界是 50° 以上的土坡，走路、衝刺、踩著灌木連跳都翻不過去。坡肩高低不一，坡後有的續升、有的下降。
- 坡肩以外的樹與灌木走不到，只當遠景，`collision` 都是 `none`；要移進可走範圍時得改回 `nodes`。
- 只用現行模型。為了顯示現行版外觀，`js/leaf.js` 的闊葉、古樹、灌木清單與 `js/trunk.js` 的清單各加了這個場景一筆；下文各開關寫的作用場景，這四項都另外包含它。
- `gfx`、`env` 在這個場景不作用。

**森林地被候選（`ground=forest`，不是預設）**

| 網址 | 內容 |
|---|---|
| 不寫 | 修形後的灰模，和候選加入之前逐位元相同，也不下載 `js/forest.js` |
| `&ground=forest-paint` | 只換地表：土路柔邊、草色斑塊、裸土、樹根落葉圈、陡坡配色、濕土與泥。沒有草、水面不動 |
| `&ground=forest` | 再加地被（近帶草、遠帶草、蕨、落葉、小石，**擺位全部是編排**）與水塘的水面外觀 |

- 技術從 `js/meadow.js`（gfx2）移植，兩邊互不引用；`gfx=zelda` 的行為沒有變。程式裡沒有任何座標：路取自有 `tint` 的 `path`，水取自 `waters`，樹根取自 `props`，遮罩與參數全部寫在高度場的 `cover`，欄位說明在 `layout.schema.json`。其他場景的高度場補上 `cover` 也能用。
- `cover` 每一項都要填，沒有預設值。寫錯或缺項會退回場景原本的地表，原因寫在 `stats=1`。
- 只影響外觀：不改高度、水位、碰撞，不投影。水緣只往水裡縮，不會超出原本的水線。
- 任何一部分失敗（讀不到模組、插入點、編譯、參數、取樣和地面不合），整個候選一起收掉，水面也還原。
- 場景沒有 `cover`，或 `ground` 的值不認得時維持原樣，`stats=1` 註明非故障。

### 地標用 glTF 模型

建築加上 `model` 就改用模型，不再需要 `storeys`、`materials`、`roof`，但要有 `height`：

```json
{
  "id": "landmark-01", "name": "地標", "position": [0, -40], "rotation": 0,
  "size": [30, 24], "height": 22,
  "model": {
    "src": "../models/landmark-01.glb",
    "collision": "nodes",
    "doors": [{ "at": [0, 11.8], "width": 3, "height": 3 }],
    "lights": [{ "at": [0, 4, 0], "power": 14 }]
  }
}
```

| `collision` | 用途 |
| :--- | :--- |
| `footprint`（建築預設） | 整塊 `size` × `height` 擋住，不能進入 |
| `nodes` | 模型裡名稱以 `COL_` 開頭的方塊當碰撞，畫面上不顯示。可進入的地標建議用這個 |
| `boxes` | 碰撞方塊寫在 `model.boxes`，不用改模型 |
| `none` | 不擋 |

- **模型規格**：公尺制、Y 軸朝上、正面朝 +z、原點在佔地中心的地面。不合時用 `scale`、`yaw`、`offset` 修正。
- **門**：`model.doors` 由引擎加上自動門，模型的門洞請留空。`doors`、`boxes`、`lights` 都用建築局部座標，單位公尺。
- **放在廣場上**：建築預設不能壓到廣場。門、雕像這類露天模型加上 `"onPlaza": true` 就可以；不算室內，也不能放在 `sunken` 廣場裡。只對 `buildings` 有效。
- **缺檔**：模型還沒做好也能先填，會顯示同尺寸的佔位方塊，並在左上角列出缺哪些檔。
- **街道物件**：`props` 也能用 `model` 取代 `type`；有填 `size` 才會擋人。
- **檢查**：網址加 `&debug=1` 會畫出所有碰撞方塊，並列出模型尺寸與資料不符的項目。

`layouts/_model-test.json` 有每一種寫法的範例，開 `/walk/?layout=_model-test&debug=1` 可以看到。

### 室內分區（`indoor`）

整個分區都在室內時，在 layout 最外層加 `"indoor": true`：沒有日光、天空和陰影，環境光很暗，改由 `model.lights` 照明。

```json
"indoor": true,
"buildings": [
  { "id": "hall", "name": "大廳", "position": [0, 0], "rotation": 0, "size": [22, 102], "height": 16,
    "model": { "src": "../models/hall.glb", "collision": "nodes",
      "lights": [ { "at": [0, 5, 40], "color": "#ff9a4a", "power": 30, "flicker": true, "range": 28 } ] } }
]
```

| 欄位 | 說明 |
|---|---|
| `indoor` | `true`：整區室內。省略就是 `false` |
| `model.lights[].at` | 必填，建築局部座標 `[x, y, z]` |
| `model.lights[].color` | 省略是 `#ffc27a` |
| `model.lights[].power` | 亮度，省略是 10 |
| `model.lights[].flicker` | `true` 像火光一樣晃動 |
| `model.lights[].range` | 照射距離 1～60 m，省略是 11。戶外也能用 |

- 燈的數量不限，但同時只亮離玩家最近的幾盞：桌機 5 盞、手機 3 盞。大廳請用少量、照得遠的燈；火炬的火焰用模型的自發光材質。
- 燈光不會產生陰影，也會穿過牆。
- 模型要自己封好牆和屋頂，開口外面是全黑的。

範例：`/walk/?layout=_indoor-test`

### 傳送門（`portals`）

在兩份配置之間來回。同頁換場景，不重新整理。沒有 `portals` 的配置完全不受影響。

```json
"portals": [{
  "id": "a-to-b", "name": "測試門（往乙地）",
  "position": [0, -58], "trigger": { "radius": 2.5 }, "activate": "use",
  "target": { "layout": "_portal-b", "position": [0, -70], "yaw": 180 }
}]
```

| 欄位 | 必填 | 說明 |
|---|---|---|
| `id` | 是 | 同一份配置內不可重複；錯誤訊息用它指名 |
| `name` | 是 | 提示和讀取畫面顯示的文字 |
| `position` | 是 | 觸發範圍中心 `[x, z]` |
| `trigger.radius` | 是 | 0.5～10 m；同時要求與門所在地面高差小於 1.5 m |
| `activate` | 否 | `"use"`（預設）按互動鍵；`"step"` 踏入就傳 |
| `target.layout` | 是 | 目標配置的 `id`，也就是 `layouts/<id>.json` 的檔名，兩者必須相同 |
| `target.position` | 是 | 落點 `[x, z]`，高度取該處地面 |
| `target.yaw` | 否 | 落地面向，度，規則同 `spawn.yaw`，預設 0 |

- 傳送門只有觸發範圍，不畫任何東西；外觀由建築、物件或模型負責。
- 按下後黑幕淡出，顯示門名和「讀取中…」，至少 0.8 秒，期間不能操作。
- 先讀完、建好並檢查落點才換場景。任何一步失敗都留在原地，訊息指名門的 `id`、目標 `id` 和原因，可以再試。
- 落點必須在地面上、不被碰撞體擋住、不在目標地圖任何傳送門的觸發範圍內。
- 抵達後速度歸零、鏡頭歸位，保留第一／第三人稱。踏入式的門要先離開所有觸發範圍才會再次生效。
- 網址的 `layout` 會跟著換；重新整理會從新地圖的 `spawn` 開始。

測試場景：`_portal-a`、`_portal-b`（原創）。

## 手感參數

速度、跳躍、相機、門、搖桿都在 `js/config.js`。

操作：WASD 移動、Shift 奔跑、Q 衝刺、空白鍵跳躍、V 切換人稱、E 互動。手機用左下搖桿和右側按鈕。

跳躍初速 6.33 m/s、重力 20 m/s²，跳高約 1 m。

### 碰撞用真實高度（現實可達原則）

腳底高度（所在地面或平台＋跳躍高度）到達障礙物頂端，就能越過或站上去。走路時只跨得過 0.3 m 以下的高低差。沒有另外的隱形封鎖；從高處越過外牆會掉進雲海，再回到起點。

| 障礙物 | 頂端高度（從所在地面算起） | 平地跳得上去嗎 |
| :--- | :--- | :--- |
| `stool`、`bench` | 0.46、0.47 m（有靠背的長椅，靠背 0.93 m） | 可以 |
| `sack`、`planter`、水池石框 | 0.5、0.58、0.58 m | 可以 |
| `bed`、`crate`、`fountain` 盆緣 | 0.6、0.65（依 `s`）、0.68 m | 可以 |
| `cauldron`、`table`、`desk` | 0.8 m | 可以 |
| `barrel`、`anvil`、`well`、`chair`、`forge` | 0.9、0.9、0.93、0.95、0.95 m | 可以 |
| `stall` | 1.0 m | 剛好，不保證 |
| `counter`、`lectern`、`bolts`、`cart` | 1.05、1.1、1.2、1.2 m | 不行 |
| `terrace` 欄杆 | 約 1.3 m | 不行 |
| `mannequin`、`noticeboard`、`oven`、`shelf`、`hearth` | 1.6、2、2、2.1（依 `h`）、2.6 m | 不行 |
| 噴泉中央柱、樹幹、`streetlamp`、`bell` | 3.1、3.2、3.3、3.3 m | 不行 |
| `perimeter` 圍牆 | `height` 的值；牆垛只是裝飾，不擋 | 不行 |
| 南門 | 8 m | 不行 |
| 建築 | 牆與屋頂的實際高度 | 不行 |
| `model` | `collision` 方塊的實際高度 | 看高度 |

擺場景時的算法：**障礙物旁最高的可站面＋1.0 m**，超過頂端就翻得過去。可站面包含平台和平台上的長椅、花壇、木桶。`basket`、`rug`、`toolrack`、`mapwall`、`herbs`、吊燈和遮陽棚沒有碰撞。

## 樹冠受光與對照開關

闊葉 v4（全版與 lite）的葉子預設使用受光材質（`b`），樹幹、枝條和其他植物不變。目前只作用在 `horunka`，其他場景仍是原版（`a`）。`env` 與 `stats` 預設關閉。

| 網址參數 | 作用 |
|---|---|
| `leaf=a` | 葉材質回到原版。不寫 `leaf` 等於 `leaf=b`；要改預設，改 `js/leaf.js` 的 `LEAF_DEFAULT` |
| `leaf=b1` | H-4.2c-1 候選色票對照，**不是預設**。只換四個顏色，其餘參數和 `b` 相同；原本 `b` 的色票不變 |
| `pine=a` | 針葉葉材質回到原版。不寫 `pine` 等於 `pine=b`（H-4.2b-1 受光版）；要改預設，改 `js/leaf.js` 裡該樹種設定的 `def`。見下方「針葉受光」。和 `leaf` 互不影響，可以同時使用 |
| `willow=a` | 沼澤柳葉材質回到原版。不寫 `willow` 等於 `willow=b`（H-4.2b-2 受光版）；要改預設，改 `js/leaf.js` 裡該樹種設定的 `def`。見下方「沼澤柳受光」。和 `leaf`、`pine` 互不影響 |
| `ancient=a` | 古樹葉材質回到原版。不寫 `ancient` 等於 `ancient=b`（H-4.2b-3 受光版）；要改預設，改 `js/leaf.js` 裡該樹種設定的 `def`。見下方「古樹受光」。和 `leaf`、`pine`、`willow` 互不影響 |
| `shrub=a` | 帶刺灌木葉材質回到原版。不寫 `shrub` 等於 `shrub=b`（H-4.2b-4 受光版）；要改預設，改 `js/leaf.js` 裡該樹種設定的 `def`。見下方「帶刺灌木受光」。和 `leaf`、`pine`、`willow`、`ancient` 互不影響 |
| `trunk=g1` | 木質版本：闊葉 a 的枝幹與樹皮換成 G1 接入候選，**不是預設**，只作用在 `horunka`。不寫或寫了不認得的值都是 `v4`。見下方「木質版本」。和 `leaf` 等葉材質開關互不影響 |
| `trunk=g1uv` | 同上，改用樹皮 UV 修正版（uvfix）。**不是預設** |
| `trunk=g1uv2` | 同上，改用接縫修復候選（uvfix2）。**不是預設** |
| `trunk=g1uv2c` | 外觀同 `g1uv2`，碰撞改成貼合樹幹的版本（uvfix2c）。**不是預設** |
| `style=sample` | 街道與室內手繪樣板：起始之鎮全鎮換成手繪貼圖，旅人道具店與鐵風武器店一樓室內換材質與陳設，**不是預設**。不寫或寫了不認得的值都是 `default`。見下方「街道手繪樣板」 |
| `loft=sample` | 二樓客房樣板：起始之宿二樓換材質與客房陳設，**不是預設**。要和 `style=sample` 一起寫才有作用；不寫或寫了不認得的值都是 `default`。可和 `furniture=v2` 併用。見下方「起始之宿二樓客房」 |
| `furniture=v2` | 傢俱小物模型版：旅人道具店的瓶罐、布、書、陶罐與櫃台背面改用模型，**不是預設**。要和 `style=sample` 一起寫才有作用；不寫或寫了不認得的值都是 `v1`。見下方「傢俱 v2」 |
| `storey=42` | 已是預設，加不加都相同，只為舊連結保留；寫了不認得的值會忽略，並在覆疊層註記。見下方「層高 4.2 m」 |
| `band=3m` | 建築候選：不可進入的樓上外觀帶改成 3 m，**不是預設**。目前是起始之宿、廣場旅館、風車旅館。見下方「建築候選」 |
| `window=view` | 建築候選：起始之宿二樓改成觀景窗，**不是預設**。可和 `band=3m` 併用，也不必搭配 `style=sample`。見下方「建築候選」 |
| `env=c` | 環境對照：天空、日光、陰影、霧，參數在 `js/env.js` 的 `ENV`。天空著色器的常數對不上或編譯失敗時整組不套、維持原版環境，其他功能照常；測試用的 `env.fault=const`、`compile` 會故意製造故障 |
| `gfx=aaa` | 3A 向渲染管線樣板：HDR 後期鏈（泛光、ACES、調色、暗角、FXAA）、地面與樹幹材質、貼圖 AO、霧與太陽光暈、較細的陰影、葉片風擺，**不是預設**，只作用在 `horunka`，參數在 `js/gfx.js` 的 `GFX`。只改外觀，碰撞與擺位不變。和 `env=c` 互斥（同時寫時 gfx 不啟用），可和其他開關併用。後期鏈故障時自動改回直接繪製，原因寫在 `stats=1` 的 `gfx fallback reason`；測試用的 `gfx.fault=compile`、`target`、`ao`、`ao-compile` 會故意製造故障 |
| `gfx=zelda` | 手繪草原樣板：`gfx=aaa` 的全部內容，再加實體草（InstancedMesh，近密遠疏，隨距離逐叢縮小收尾，和葉片共用同一個風的節奏）、草地與土路的多層混色與柔邊、散佈小物（小花、矮草本、小石，**全部是編排**）、飽和草綠／暖陽／遠景藍調的色票，**不是預設**，只作用在 `horunka` 村西木柵欄外的路線兩側。參數在 `js/gfx.js` 的 `GFX.zelda`，程式在 `js/meadow.js`（只有這一階才下載）。草與小物沒有碰撞、不投影。任何一項失敗就整階退回 `gfx=aaa`，原因寫在 `stats=1`；測試用的 `gfx.fault=grass`、`grass-hook`、`ground`、`grass-compile`、`ground-compile`、`import` 會故意製造故障 |
| `ground=forest` | 森林地被候選：地表混色、草、蕨、落葉、小石與水塘水面外觀，**不是預設**，只作用在高度場寫了 `cover` 的場景（目前是 `forest-slice-preview`）。`ground=forest-paint` 只換地表。失敗會退回場景原本的地表。見「森林樣板 preview」 |
| `audio=off` | 完全關閉背景音樂：不下載音訊程式與音檔，也不建立 AudioContext |
| `stats=1` | 左上角顯示幀時間、繪製量、解析度、葉材質狀態；按「量測 3×30 秒」自動走固定路線 |

`stats=1` 的葉材質狀態：

| 顯示 | 意思 |
|---|---|
| `requested mode` | 要求的版本：網址有寫就照網址，沒寫就是預設的 `b` |
| `actual leaf mode` | 實際使用的版本。`b`、`b1` 會附上網格數，以及著色器是否已在顯示卡上編譯 |
| `fallback reason` | 要求 `b` 或 `b1` 卻沒用上的原因。因故障退回時整塊變成紅字；「不在 B 範圍」是正常狀況 |
| `pine requested mode`、`actual pine mode`、`pine fallback reason` | 針葉的同三項，網址寫 `pine=a` 時不出現 |
| `willow requested mode`、`actual willow mode`、`willow fallback reason` | 沼澤柳的同三項，網址寫 `willow=a` 時不出現 |
| `ancient requested mode`、`actual ancient mode`、`ancient fallback reason` | 古樹的同三項，網址寫 `ancient=a` 時不出現 |
| `shrub requested mode`、`actual shrub mode`、`shrub fallback reason` | 帶刺灌木的同三項，網址寫 `shrub=a` 時不出現 |
| `trunk requested mode`、`actual trunk mode`、`trunk fallback reason` | 木質版本的同三項，一律顯示；換上候選時附棵數 |
| `style requested mode`、`actual style mode`、`style fallback reason` | 街道樣板的同三項，一律顯示；換上時附貼圖張數 |
| `interior <建築 id> requested mode`、`actual interior mode`、`interior fallback reason` | 室內樣板的同三項，每間店一組，只在網址寫 `style=sample` 時出現；換上時附傢俱件數與專用貼圖張數 |
| `loft requested mode`、`actual loft mode`、`loft fallback reason` | 二樓樣板的同三項，只在網址寫 `loft=sample` 時出現；換上時附傢俱件數與專用貼圖張數 |
| `furniture requested mode`、`actual furniture mode`、`furniture fallback reason` | 傢俱小物版本的同三項，只在網址寫 `furniture=v2` 時出現；換上時附模型種數 |
| `storey requested mode`、`actual storey mode`、`storey fallback reason` | 層高參數的同三項，只在網址寫了 `storey` 時出現；值是 `42` 時附建築 id 與層高 |
| `band requested mode`、`actual band mode`、`band fallback reason` | 外觀帶候選的同三項，只在網址寫了 `band` 時出現；套用時附棟數、建築 id 與高度。`window` 的三項相同，附樓層與窗戶類型 |
| `density <建築 id> requested mode`、`actual density mode`、`density fallback reason` | 室內密度增量的同三項，每間一組，跟著該間的室內樣板出現；擺上時附件數 |
| `ground requested mode`、`actual ground mode`、`ground fallback reason` | 地表著色器的同三項，只在 layout 的高度場寫了 `blend`，或網址寫了 `ground` 時出現；森林候選生效時多兩行：地被各層數量、水面。`actual` 是 `plain` 代表退回原始地表，見「地表安全回退」 |
| `env requested mode`、`actual env mode`、`env fallback reason` | 環境對照的同三項，只在網址寫了 `env` 時出現；`actual` 是 `a` 代表原版環境 |
| `audio track`、`bus` | 目前場景的曲目與狀態；是否已解鎖、靜音、音量，以及讀不到的曲目。`audio=off` 時顯示 `audio: off` |
| `Pixel Ratio` | 目前的像素比與起始值；低於起始值代表自動降過解析度 |
| `FPS`、`frame time` | 最近 5 秒的中位數 |

**自動退回 A**：枝群檔缺少、內容或雜湊不符，或葉著色器在顯示卡上編譯、連結失敗，整個場景都會退回 `a`，並在主控台警告。顯示卡失敗後，到重新整理前都不再嘗試。測試用的 `leaf=b&leaf.fault=compile`（或 `link`）會故意製造這種失敗。`b1` 的規則相同，也是直接退回 `a`，不會改用 `b`。

受光模式的色票：

| 模式 | `lit` 亮面 | `base` 中間 | `shade` 陰面 | `deep` 最深 |
|---|---|---|---|---|
| `b`（預設） | `b9d958` | `609e49` | `286451` | `193f40` |
| `b1`（候選，非預設） | `c7d95f` | `719e49` | `32684b` | `23463e` |

- 受光版的參數在 `js/leaf.js` 的 `LEAF`（`b1` 只在 `PALETTES` 覆蓋四個顏色），可用網址覆寫，例：`leaf.group=0.7&leaf.leaf=0.3`。
- H-4.2c-2 局部透光**試驗，預設關閉**：`leaf.lux`（透光強度）、`leaf.luxPow`（對齊日光的陡度）、`leaf.luxDepth`（只留外層葉的程度）、`leaf.midSep`（背光區分層）。四個都預設 0；`lux` 與 `midSep` 都是 0 時，著色器與原本的 `b` 相同。
- 每個模型旁邊有同名的 `.clusters.bin`，記錄每片葉的枝群方向。它和模型的葉片座標綁定：模型重新匯出後要重做，並更新 `js/leaf.js` 的 `SUMS`（整檔 FNV-1a），否則會退回 `a`。

### 針葉受光（預設 B）

預設讓針葉 a／b／c 的 v4（全版與 lite）改用受光材質，只作用在 `south-tower-forest` 和 `west-fields`；其他場景會顯示「不在 B 範圍（非故障）」。`?pine=a` 回到原版；不寫或寫了不認得的值都是 `b`。

- 受光法、枝群檔格式、自動退回規則都和闊葉相同，但狀態各自獨立：針葉退回 `a` 不影響闊葉，反過來也是。故障測試用 `pine=b&pine.fault=compile`（或 `link`）。
- 枝群以「層（tier）」為單位：針簇著生在哪一層，就屬於那一群。
- 參數在 `js/leaf.js` 的 `PINE`，用 `pine.*` 覆寫，例：`pine=b&pine.crown=0&pine.lit=8bb944`。與闊葉不同的只有 `crown` 0.25、`detail` 0.8 和四個顏色；沒有透光參數。
- 四色取自 `pine_bunch` 貼圖的綠色針葉像素，不是闊葉色票：`lit` `78ab44`、`base` `4b7c3f`、`shade` `365f40`、`deep` `254737`（後兩個在 H-4.2b-INT 由 `2f5c3c`、`193b2d` 提亮，讓近看的陰面分得出針簇）。

### 沼澤柳受光（預設 B）

預設讓 `marsh-willow-v4` 的柳葉改用受光材質，只作用在 `ne-marsh`；其他場景會顯示「不在 B 範圍（非故障）」。`?willow=a` 回到原版；不寫或寫了不認得的值都是 `b`。

- 受光法、枝群檔格式、自動退回規則都和闊葉相同，狀態獨立。故障測試用 `willow=b&willow.fault=compile`（或 `link`）。
- 枝群：垂條以束為單位（每根主枝分枝端、枝中段兩束），方向沿垂條走向逐節點取樣，束頂朝上受光、束尾朝下入陰；頂冠小葉以 L1 細枝為單位。
- 參數在 `js/leaf.js` 的 `WILLOW`，用 `willow.*` 覆寫，例：`willow=b&willow.crown=.35`。數值與闊葉 `b` 相同，只有四個顏色不同。
- 四色取自柳樹原版在 `ne-marsh` 的實際畫面：`lit` `95b640`、`base` `5d831f`、`shade` `386a13`、`deep` `0b370f`。

### 古樹受光（預設 B）

預設讓 `ancient-tree-v5` 的樹冠改用受光材質，只作用在 `horunka` 和 `south-tower-forest`；其他場景會顯示「不在 B 範圍（非故障）」。`?ancient=a` 回到原版；不寫或寫了不認得的值都是 `b`。

- 只換樹冠葉片。金苔面、苔盤、樹幹和枝條的材質與顏色都不變。
- 受光法、枝群檔格式、自動退回規則都和闊葉相同，狀態獨立。故障測試用 `ancient=b&ancient.fault=compile`（或 `link`）。
- 枝群以 L1 細枝為單位，共 36 群。
- 參數在 `js/leaf.js` 的 `ANCIENT`，用 `ancient.*` 覆寫，例：`ancient=b&ancient.crown=.35`。數值與闊葉 `b` 相同，只有四個顏色不同。
- 四色取自古樹原版在這兩個場景的實際畫面：`lit` `759429`、`base` `507615`、`shade` `3a6120`、`deep` `173c20`（後兩個在 H-4.2b-INT 由 `315c12`、`0a2e10` 提亮，讓近看的陰面分得出葉群）。

### 帶刺灌木受光（預設 B）

預設讓 `thorn-shrub-v4` 的葉片改用受光材質，作用在 `horunka`、`ne-marsh`、`north-canyon`、`south-tower-forest`；其他場景會顯示「不在 B 範圍（非故障）」。`?shrub=a` 回到原版；不寫或寫了不認得的值都是 `b`。

- 只換葉片。深色內核和細枝的材質與顏色都不變。v4 模型沒有獨立的刺。
- 受光法、枝群檔格式、自動退回規則都和闊葉相同，狀態獨立。故障測試用 `shrub=b&shrub.fault=compile`（或 `link`）。
- 枝群以枝為單位：40 根枝，每枝 9 片葉。
- 參數在 `js/leaf.js` 的 `SHRUB`，用 `shrub.*` 覆寫。`group` .6、`leaf` .4、`detail` .8 與闊葉不同，因為闊葉的 .8／.2／.5 會讓每簇葉變成同一塊亮綠；要看闊葉起始值用 `shrub=b&shrub.group=.8&shrub.leaf=.2&shrub.detail=.5`。
- 四色取自灌木原版在 `horunka` 和 `north-canyon` 的實際畫面：`lit` `8cb036`、`base` `538822`、`shade` `2b641d`、`deep` `0f361a`。

### 木質版本（預設 v4，`?trunk=g1` 為 G1 接入候選）

`?trunk=g1` 把 `horunka` 的闊葉 a 換成枝幹重建、換新樹皮的候選：`broadleaf-tree-a-v4.glb` → `broadleaf-tree-a-g1s2-deep.glb`，`-lite` 對 `-lite`。其他場景與其他樹種不變，會顯示「不在 g1 範圍（非故障）」；`_terrain-test` 用的舊版 `broadleaf-tree-a.glb` 也不換。

- 在載入時改模型網址（`js/trunk.js`），layout 的 `src` 不用改。v4 的檔案都還在，拿掉參數重新載入就回到原樣。
- 候選檔只要有一個讀不到，整個場景都留在 v4，覆疊層變紅字並寫出原因，不會新舊混用。
- 傳送後網址會保留參數，回到 `horunka` 仍是 g1。
- 碰撞節點與 v4 相同，葉片數與枝群也相同；葉材質照 `leaf` 的設定，枝群檔雜湊已登錄在 `SUMS`。
- 檔案較大：全版 2.99 MB（v4 為 1.89 MB），lite 2.09 MB（v4 為 0.85 MB），因為兩份都內嵌新樹皮。
- **已知未達門檻**：次枝洞口一圈的樹皮貼圖有擠扁與歪斜，主幹分岔的截面積偏差超過 30%。所以目前只供預覽。
- 模型由 `tools/tree-g1/` 產生，參數與雜湊都在設定檔裡，用法見該目錄的 README。

**`?trunk=g1uv`（UV 修正版，uvfix）**：載入 `broadleaf-tree-a-g1s2-deep-uvfix.glb` 與 `-uvfix-lite.glb`，範圍、退回規則與 `g1` 相同，覆疊層會寫 `g1uv`。

- 和 `g1` 只差枝幹的貼圖座標；形狀、貼圖、葉片、碰撞節點都相同，枝群檔內容也相同，所以 `js/leaf.js` 的 `SUMS` 兩組值一樣（全版 `0xabf8e312`、lite `0x4edfefc5`）。
- 修好了次枝洞口一圈的擠扁與歪斜：主幹與三主枝的紋理方向 p95 由 65.27°／58.71° 降為 4.43°／5.75°（全版／lite），拉伸 p95 由 9.06／6.74 降為 1.30／1.36。
- **仍未達門檻**：主幹主枝最大拉伸 4.27／4.76，超過 2:1 的面積約 0.2%；次枝與細枝的拉伸 p95 仍高於 1.5；主幹分岔截面積偏差與 `g1` 相同。所以同樣只供預覽。

**`?trunk=g1uv2`（接縫修復候選，uvfix2）**：載入 `broadleaf-tree-a-g1s2-deep-uvfix2.glb` 與 `-uvfix2-lite.glb`，範圍、退回規則與 `g1` 相同，覆疊層會寫 `g1uv2`。

- 和 `g1uv` 的差別：次枝接點的貼圖座標；lite 另在中央主枝補 3 圈環、次枝3 與次枝11 的枝領多切一圈。全版形狀不變。樹皮貼圖、葉片、碰撞節點都相同，枝群檔與 `SUMS` 值也相同。
- 主枝1→次枝11、主枝0→次枝3 的貼環硬切消失，花紋跨過環邊連續。次枝枝領的方向 p95 由 38.62°／36.87° 降為 28.85°／24.54°，拉伸 p95 由 4.72／3.05 降為 2.27／2.18（全版／lite，全部次枝合計）。
- lite 主枝2→次枝18、次枝21 的截面積偏差由 −20.0%／−23.3% 變成 −17.1%／−18.6%。
- **仍未達門檻**：上面的枝領數字仍高於 15° 與 1.5；接上母枝座標的次枝3、次枝11（lite 還有次枝21），枝領內的紋理會轉向，方向比 `g1uv` 更歪；其餘次枝只換位移，近看仍可能有淡的接縫；主幹主枝最大拉伸不變。所以同樣只供預覽。

### 街道手繪樣板（預設關閉，`?style=sample` 預覽）

`?layout=town-of-beginnings-avenue&style=sample` 把起始之鎮全鎮換成手繪貼圖：38 棟程序化建築的外牆、屋頂與門窗框，大道路面、路緣、人行道，水池公園、圓形廣場、側街、南門外與黑鐵宮前庭的鋪面，以及路燈基座、長椅、花壇、攤位、推車、噴泉、告示牌的石木布材質。佔地、街上的碰撞與 layout 的街道資料都不變。

維持原樣的有：黑鐵宮、南門、四座轉移門（glTF 模型，自帶貼圖）、圍牆、草地、水面、金屬與玻璃，以及兩間店（加 `loft=sample` 時還有起始之宿二樓）以外的室內。

- 設定都在 `js/style.js` 的 `SAMPLE`：範圍、貼圖、每格公尺數、底色、原材質對應哪一種樣板材質。
- 貼圖在 `assets/street/`，都是 512² webp，木紋沿貼圖的橫向。`stone`、`plaster`、`planks`、`timber` 由專案原創的手繪圖裁切、校正而成；`terracotta`（屋頂）與 `floor-light`（室內地板）是程序化繪製，設計提示詞、參數、seed 與雜湊記在 `assets/street/SOURCES.json`。`roof.webp` 是第一版樣板的屋頂，已由 `terracotta` 取代，目前沒有引用。
- 屋頂：`terracotta` 一格 2.4 m，每片瓦寬 0.30 m、露出 0.24 m，瓦唇朝下坡。原本是石板瓦的屋頂也用同一張，底色壓成深褐，和橘瓦區隔。
- 收邊：大道兩端（南門下、水池公園口）、廣場口、側街口與街尾各有一道 0.6 m、與路面齊平的石帶（`band`、`seams`），只是換材質，沒有高差。
- 五張街道貼圖有任何一張讀不到，整鎮都留在原材質，覆疊層變紅字並寫出檔名。預設模式不會下載這些貼圖。

#### 兩間店的室內（同一個 `?style=sample`）

- `SAMPLE.rooms` 列出哪一棟用哪組傢俱：旅人道具店用 `furnitureSets.shop-sample`，鐵風武器店用 `weapons-sample`；預設仍用 `shop`、`weapons`。陳設都是**編排**，無原作出處，是通用的商店傢俱、雜貨、刀劍與鍛冶工具。
- 牆、天花、樑與傢俱用手繪灰泥和木紋，和街道共用貼圖。地板用室內專用的淺色 `floor-light`。臨街牆補上腰板與門窗木框，只有外觀，貼牆不到 10 cm。
- 照明走原本的傢俱點光，仍由固定 5 盞（手機 3 盞）的燈池分配。兩間都是正中央那盞和預設同位置，另外兩盞填了 `"inside": true`，人在店裡才會亮，不會透牆照到店面，也不佔街上的燈。壁燈只有發光材質，不佔點光。
- 回退分三層：街道貼圖讀不到，街道與室內一起退；`floor-light` 讀不到，所有室內樣板一起退，街道照換；某一間的傢俱組不存在或有不認得的類型，只有那一間退。
- 為道具店新增的傢俱類型：`bottles`（擺在檯面的小瓶）、`scales`（天平）、`openbox`（敞口箱，`goods` 可填 `scrolls`、`rope`）、`walllamp`（壁燈）；`shelf` 的 `goods` 多了 `potions`、`sundry`。
- 為武器店新增的傢俱類型：`swordrack`（劍架）、`polerack`（長兵器架）、`showcase`（玻璃展示櫃）、`workbench`（工作台，含虎鉗、鎚、鉗）、`quenchtub`（淬火桶）、`grindstone`（磨輪）都會擋人；`blades`（平放的劍）、`wallarms`（掛牆的劍，`goods: "shield"` 是圓盾）只有外觀。`swordrack` 與 `blades` 的 `from` 是從第幾種刀劍開始排。
- `bottles`、`scales`、`blades` 的 `y` 是檯面高度，沒有自己的碰撞。

#### 起始之宿二樓客房（`?style=sample&loft=sample`）

- 只寫 `style=sample` 時二樓維持原樣。要換哪一棟寫在 `SAMPLE.loft`，`storey: 2` 代表換的是 `upstairs` 的二樓；一樓不變。傢俱用 `furnitureSets.loft-sample`，預設仍用 `loft`。陳設是**編排**，無原作出處。
- 樓板、樓梯、護欄、門窗位置與碰撞都沒有動。地板是在原樓板上鋪一層 3 mm 的 `floor-light`，四面牆補腰板，都只有外觀。
- 吊燈與提燈和 `loft` 同位置。兩盞床頭油燈填了 `"inside": true`；二樓的 `inside` 燈還要人上到樓梯中段以上才會亮，不會改到一樓的燈光。
- 新增的傢俱類型：`guestbed`（`color` 被子、`throw` 床尾毯）、`nightstand`（填 `"lamp": false` 就不放油燈）、`wardrobe`、`dresser`（`goods: "wash"` 是臉盆與水壺，省略是花瓶）、`teatable` 都會擋人；`curtains` 只有外觀，`at` 填窗戶所在的牆面。

#### 層高 4.2 m（預設；`?storey=42` 只為舊連結保留）

- 程式生成的建築一樓都是 4.2 m，開放二樓的幾棟樓上各層也是 4.2 m，直接寫在 layout 的 `storeyHeight`、`upperHeight`。沒有開放二樓的，樓上外觀帶維持 3 m。三層旅館的第三層不可進入，預設跟著 `upperHeight` 是 4.2 m，可用 `bandHeight` 分開。模型建築不受影響。
- 傢俱的高度寫死在 `furniture.js`。建築填 `"fitCeiling": true` 時，吊燈與提燈抬到吊桿接上天花，壁爐、烤爐、鍛爐的煙道與香草束的吊繩接到天花，樓上的窗簾跟著窗抬高；其餘傢俱不動。不填就是原本的高度。
- 樓梯隨層高變長（層高 ÷ 0.72）。**改了開放二樓那幾棟的層高或傢俱，要檢查樓梯腳與樓梯口**：壓到的傢俱會跨在開口上，或被淨空規則拿掉。
- `?storey=42` 加不加畫面都相同，`js/storey.js` 只回報狀態，不改資料。

#### 建築候選（`?band=3m`、`?window=view`）

候選寫在建築自己的 `variants`，鍵就是網址的寫法，值只能有該開關的那一個欄位：

```json
"variants": { "band=3m": { "bandHeight": 3 }, "window=view": { "windows": { "2": "view" } } }
```

- 哪幾棟有候選、候選值多少都由 layout 決定；`js/variant.js` 只認得開關名稱與它能改的欄位。沒寫開關時不讀 `variants`，寫錯也不影響預設畫面。
- `band=3m`：起始之宿、廣場旅館、風車旅館的第三層由 4.2 m 改成 3 m，屋頂與它的碰撞整體下移 1.2 m。一樓、二樓、佔地、門、樓梯、事件點都不變。
- `window=view`：起始之宿二樓前後共 8 扇窗，窗台 1.61 → 1.15 m、窗高 1.25 → 1.80 m，眼高 1.6 m 看得到街道。
- 候選資料只要有一棟不合格，該開關在整個場景都不套用，覆疊層變紅字並指名。場景沒有候選資料、或網址寫了不認得的值，都維持現況並註記「非故障」。
- 要定案：把 `variants` 裡的欄位搬到建築本身，再刪掉該筆候選。

#### 傢俱 v2（`?style=sample&furniture=v2`）

- 只作用在 `SAMPLE.rooms` 裡填了 `goods: true` 的旅人道具店：三種藥水瓶、三種書、布疊與布捲、陶罐、櫃台背面的抽屜與格架，改用 `assets/goods/shop-goods-v2.glb`。只寫 `style=sample` 就是 v1，兩版並存。
- **碰撞與擺位和 v1 相同**：碰撞仍由層架、桌、櫃台負責；選哪種書、哪種布由位置算出，不取用傢俱共用的亂數，後面的陳設才不會跟著變。
- 玻璃感是畫在貼圖上的液體與高光，加上低粗糙度，**全部不透明**，沒有透明排序問題。
- 模型讀進來後併入整棟的合併網格（`Batch.mesh`），三種材質共用一張圖集。`shop-goods-v2.glb` 只有網址寫 `furniture=v2` 時才會下載。
- 模型讀不到、內容損壞或少件，自動退回 v1，街道與室內樣板照換，覆疊層變紅字並寫出原因。
- 模型由 `tools/goods-v2/build.py` 產生（Python＋numpy＋PIL，沒有使用生圖模型），參數與雜湊記在 `assets/goods/SOURCES.json`。

#### 室內密度增量（`dense: true`，併入上面三個開關）

- 道具店、武器店的增量跟著 `style=sample`，起始之宿二樓的跟著 `loft=sample`，沒有新的網址參數；預設模式不會下載，也不會畫。內容是層架補貨、檯面雜物、牆面掛物、角落堆疊，二樓另有屏風隔出的三個睡眠區與一個閱讀角。全部是**編排**，無原作出處。
- 資料在 `furnitureSets` 的 `shop-sample`、`weapons-sample`、`loft-sample` 後半，每筆都填 `"dense": true`。原本的陳設、碰撞與燈一項都沒改；增量不新增點光，油燈火苗只是發光材質。
- `goods`：一筆擺多件模型。`list` 每項是 `[件名, x, y, z, 轉向°, 縮放, 染色, 前傾°, 側傾°]`，座標相對於 `at` 與 `yaw`，前四項必填。檯面、層架與掛件不擋人；落地的填 `solid: [寬, 高, 深]`。`on` 只供密度統計。
- `signboard`：掛牆小告示牌，`note` 最多 120 字，沒有碰撞。
- 模型每間一個檔：`density-shop.glb`、`density-weapons.glb`、`density-loft.glb`，共用圖集 `density-atlas.jpg`，都在 `assets/goods/`。由 `tools/density-v1/build.py` 產生（Python＋numpy＋PIL，沒有使用生圖模型），參數、seed 與雜湊記在 `SOURCES.json`。
- 某一間的模型讀不到、內容損壞，或 `dense` 資料有誤，只有那一間不擺增量，其餘樣板照換；圖集讀不到則三間都不擺。覆疊層變紅字並寫出原因。

#### 中央填充（`dense: true` 再加 `center: true`，同樣併入上面的開關）

- 道具店是島台與補貨台，武器店是展示台與立式兵器架，起始之宿二樓是起居區長桌與兩張長凳，底下各鋪地毯。全部是**編排**，無原作出處。不新增點光；落地的填 `solid` 會擋人，地毯與檯面小物沒有碰撞。
- 大件模型每間一個檔：`center-shop.glb`、`center-weapons.glb`、`center-loft.glb`，共用 `density-atlas.jpg`，由 `tools/center-v1/build.py` 產生（程序化，沒有使用生圖模型）。檯面小物沿用 `density-*.glb` 的件。
- 某一間的 `center-*.glb` 讀不到、損壞，或 `center` 資料有誤，只拿掉那一間的中央組。同一間的 `density-*.glb` 讀不到時，中央組也不擺。覆疊層每間多三行 `center`，故障時變紅字。
- **走道至少留 1.2 m。武器店的工作台前與左長兵器架前已經剛好 1.20 m，這兩處周邊不要再加落地物。**

## 背景音樂

layout 頂層填 `"bgm": "<曲目代號>"`，代號對應 `audio/manifest.json` 的 `tracks`，慣例和 layout id 相同。省略就是安靜。目前有音樂的是 `town-of-beginnings-avenue`、`horunka`、`west-fields`。

- 音檔放 `audio/bgm/<代號>.ogg`。manifest 記錄 loop 點（`loopEndSample` 不含該樣本）、取樣率、響度、雜湊和來源。`appliedGainDb` 已套用在檔案裡，播放時不要再套。
- 播放由 `js/audio.js` 負責，增益、淡入淡出秒數等參數在檔頭的 `AUDIO`。第一次點擊或按鍵後才會建立 AudioContext 並下載音檔。
- 換場景時舊曲淡出、新曲淡入，各 2 秒；兩個場景同一首就不中斷。分頁切到背景會暫停，回來從原位置接續。
- 音檔讀不到或解不開時只會沒有聲音，原因寫在主控台與統計覆疊層。
- 主控台可用 `WalkAudio.setVolume(0～1)`、`WalkAudio.setMuted(true)`、`WalkAudio.getState()`。音量與靜音存在 localStorage。目前沒有畫面上的音量按鈕。
- AMB、SFX、STINGER 三條 bus 只有介面，還沒有資產。

## 目前限制

- 沒填 `upstairs` 的建築只有一樓可進入；三樓以上都是外觀。
- 街道是一條南北向直街（P2 再擴充 `street` 格式）。
- 模型裡的台階和坡道不會讓人走高，要另外填 `stairs`／`ramps`。
- 模型不播動畫，也不支援 Draco 壓縮（Meshopt 可以）。
