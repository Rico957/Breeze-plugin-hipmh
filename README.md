# 嬉皮漫畫 Breeze 插件 v0.1.0

站源：https://m.hipmh.com/（嬉皮漫畫：國漫、韓漫、日漫免費漫畫）
插件 ID：`c3f2e554-97a7-4678-b148-afb96aaf5cc7`

## 安裝

在 Breeze：發現頁 → 右上角設定 → 插件商店 → 瀏覽安裝 → **網絡安裝**，
輸入本 zip 內 `breeze-plugin-hipmh.bundle.cjs` 的檔案（或用本地檔案安裝），
也可以把整個插件目錄放進 Breeze 的插件目錄後用開發模式載入。

> 未在 Breeze App 內實測過 UI；以下鏈路已在 Node 以真站 API 跑過端到端測試：
> 搜尋、排行榜、篩選、詳情（64 章）、閱讀快照（192 頁）、圖片下載（WebP 正常）。

## 功能

- 發現頁入口：最新更新、人氣榜、本週熱門、最新上架、完結推薦、首頁精選
- 列表篩選：分類（國漫／韓漫／日漫）、類型（13 種）、狀態（連載中／完結）、排序（更新／人氣／最新）
- 搜尋：`/v1/search`，支援翻頁
- 詳情：標題、作者、分類、類型、別名、簡介、瀏覽數、章節列表、同類型推薦
- 閱讀／下載：章節圖片走 `/v2/chapter`，圖片直連 `hip-tx-1.s3imgs.top`
- 設定：顯示成人內容（預設關）、圖片線路 1／2 切換

## 資料來源（2026-12-11 實測）

站方公開 API `https://hipapi1.s3file.top`，無需登入、無 Cloudflare 攔截：

| 用途 | 請求 |
| --- | --- |
| 列表 | `GET /v1/mangas?category=&genre=&tag=&author=&status=&sort=updated\|popular\|latest&page=&per_page=`（插件用 18；章節每頁上限 50） |
| 搜尋 | `GET /v1/search?q=&page=&page_size=20` |
| 詳情 | `GET /v1/manga?mid=`（mid = 作品 slug 首段，如 `bToxNjE1OQ`） |
| 章節 | `GET /v1/manga/chapters?mid=&page=&per_page=50&order=asc\|desc` |
| 閱讀 | `GET /v2/chapter?hid=`（hid = 章節 hid 去掉首段後重編，見下方） |
| 首頁 | `GET /v1/home`（recent_updates / weekly_hot / popularity_ranking / new_releases / high_rated_korean / completed_recommendations） |

分類 ID：韓漫 1、國漫 2、日漫 3；類型 ID 見 `src/index.ts` 的 `GENRE_OPTIONS`
（2026-12-11 從各 `/genre/{slug}` 頁的 `manga-list-container` 實測）。

## 章節圖片解碼（重要）

`/v2/chapter` 的 `images` 是編碼字串，不是直接可用的網址。
解碼邏輯還原自閱讀器 `https://reader.hipmh.top/assets/runtime/chapter-decoder.js`，
實作在 `src/common.ts` 的 `decodeChapterImages`，已用站方解碼器對照驗證
（第 66 話 192 頁、第 65 話 4 頁，輸出完全一致）。
另注意 `hid` 換算：前端 hid 首段是 `base64url("{mangaId}-c:{chapterId}")`，
base64 邊界橫跨了 `-`，不能直接按 `-` 切分，必須先解開、去掉 `{mangaId}-` 再重編，
見 `src/common.ts` 的 `apiHid`。若站方更換 decoder 版本，閱讀會拋錯，需重新對照。

## 開發

```bash
pnpm install
pnpm run dev    # 開發伺服器，輸出 bundle 地址供 Breeze 網絡安裝
pnpm run build  # 產物在 dist/（.bundle.cjs + .br）
```

## 已知限制

- 評論、點讚、雲端收藏需登入帳號，站方未提供公開接口，插件不支援（詳情頁會顯示原因）。
- 站方詳情頁寫「共 63 章」，章節 API 回傳 total 64，以 API 為準。
- 章節顯示話數（如第 66 話）與章節標題編號（如 059）可能不一致，插件以 API 的 `chapter_number`／標題為準，不自行推導。
- 圖片線路：預設線路 1（`hip-tx-1.s3imgs.top`）；v2 回傳 `line===9` 時自動改用 `-s1` 變體；設定頁可切線路 2（`hip-cf-1.s3imgs.top`）。
