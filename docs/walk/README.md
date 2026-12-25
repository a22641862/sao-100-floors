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
| `materials` | `ground`、`upper`、`roof`、`floor` 填材質代號；`frame` 是 `timber` 或 `stone` |
| `colors` | 乘在材質上的色調，如 `"wall": "#f3e6cf"` |
| `roof` | `type`：`gable` 山牆朝街、`eaves` 屋簷朝街、`stepped` 階梯山牆；`pitch` 斜度；`dormers` 老虎窗位置（限 `eaves`） |
| `door`、`shopWindows`、`backWindows` | 離牆面中心的公尺數；門高固定 2.1 |
| `enterable`、`furniture` | 可否進入、使用哪個 `furnitureSets` |
| `sign`、`awning`、`note` | 招牌、遮陽棚、互動文字 |

傢俱的 `at` 是室內比例座標（-1 到 1，z = 1 是臨街面），改建築尺寸時傢俱會跟著走；`dx`、`dz` 是額外的公尺偏移。擋到門口的傢俱會自動略過。可用的 `type` 見 `js/furniture.js`。

### 掛自己的貼圖

頂層 `materials` 可自訂代號，路徑相對於 layout 檔：

```json
"materials": {
  "wall-a": { "base": "plaster", "map": "../assets/wall-a.jpg", "normalMap": "../assets/wall-a-n.jpg", "metres": 3 }
}
```

之後在建築寫 `"upper": "wall-a"`。`metres` 是貼圖一格代表幾公尺；圖片建議 1024 或 2048 見方、可無縫拼接。

## 手感參數

速度、相機、門、搖桿都在 `js/config.js`。

## 目前限制

- 只有一樓可進入，樓上是外觀。
- 室內沒有樓梯，地面高度只有路面和人行道兩種。
- 街道是一條南北向直街；要彎路或多條街，需先擴充 `street` 格式。
- 建築由參數生成，還不能載入 glTF 模型。
