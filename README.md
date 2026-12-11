# 嬉皮漫畫 Breeze 插件

[Breeze](https://github.com/breeze-project-org/Breeze) 漫畫閱讀器的站源插件，站源為 [嬉皮漫畫](https://m.hipmh.com/)（國漫、韓漫、日漫免費漫畫）。

插件 ID：`c3f2e554-97a7-4678-b148-afb96aaf5cc7`

## 安裝

在 Breeze 插件商店搜尋「嬉皮漫畫」直接安裝即可（本倉庫會被官方插件列表自動收錄）。

手動安裝：到本倉庫的 Releases 下載 `breeze-plugin-hipmh.bundle.cjs`，
在 Breeze：發現頁 → 右上角設定 → 插件商店 → 瀏覽安裝 → 本地安裝，選該檔案。
（Breeze 本地安裝只接受 `.js` / `.cjs` / `.br` 檔，不接受 zip。）

## 功能

- 首頁漫畫源：最新更新、人氣榜、本週熱門、最新上架、完結推薦、首頁精選六個頁籤
- 發現頁入口：同上六個入口
- 列表篩選：分類（國漫／韓漫／日漫）、類型（13 種）、狀態（連載中／完結）、排序（最新更新／人氣／最新上架）
- 搜尋：支援翻頁
- 詳情：標題、作者、分類、類型、標籤、別名、狀態、簡介、瀏覽數、章節列表、同類型推薦
- 閱讀／下載：章節圖片雙線路可切換
- 設定：顯示成人內容（預設關）、圖片線路 1／2 切換

不支援：評論、點讚、雲端收藏（站方無公開接口，收藏需登入）。

## 資料來源

站方公開 API `https://hipapi1.s3file.top`，無需登入：

| 用途 | 請求 |
| --- | --- |
| 列表 | `GET /v1/mangas?category=&genre=&tag=&author=&status=&sort=updated\|popular\|latest&page=&per_page=` |
| 搜尋 | `GET /v1/search?q=&page=&page_size=20` |
| 詳情 | `GET /v1/manga?mid=`（mid 為作品 slug 首段） |
| 章節 | `GET /v1/manga/chapters?mid=&page=&per_page=&order=asc`（per_page 上限 50） |
| 閱讀 | `GET /v2/chapter?hid=`（images 為編碼字串，解碼邏輯見 `src/common.ts`） |
| 首頁 | `GET /v1/home` |

章節圖片的編碼格式還原自站方閱讀器的 `chapter-decoder.js`；
若站方更換解碼器，閱讀會報錯，屆時需重新對照更新 `decodeChapterImages`。

## 開發

需要 Node 22+ 與 pnpm 10+。

```bash
pnpm install
pnpm run build   # 產物在 dist/：.bundle.cjs 與 .bundle.cjs.br
pnpm run dev     # 開發模式，輸出 bundle / log 地址供 Breeze 網絡安裝調試
```

版本號寫在 `src/get-info.ts` 的 `buildPluginInfo()`，build 會同步到
`package.json` 與 `manifest.json`。發 Release 時 tag 須與版本號一致。

## 免責聲明

本插件僅供學習交流，內容版權歸原站方與作者所有。請勿用於商業用途。
