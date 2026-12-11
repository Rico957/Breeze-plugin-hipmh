import type {
  CapabilitiesBundleContract,
  ChapterContentContract,
  ChapterPage,
  ChapterPayload,
  ChapterSummary,
  ComicDetailContract,
  ComicDetailNormal,
  ComicDetailPayload,
  ComicListScene,
  ComicListSceneBundleContract,
  ComicPagedListContract,
  CreatorPageAction,
  FetchImageBytesPayload,
  FilterBundleContract,
  FunctionPageContract,
  GetFunctionPagePayload,
  InfoContract,
  ReadSnapshotContract,
  ReadSnapshotPayload,
  SearchComicPayload,
  SearchResultContract,
  SettingChangedPayload,
  SettingsBundleContract,
} from "breeze-plugin-kit";
import { flutterTools, pluginConfig, runtime } from "breeze-plugin-kit";
import {
  PLUGIN_ID,
  USER_AGENT,
  apiGet,
  apiHid,
  apiMid,
  coverUrl,
  createActionItem,
  createImage,
  createMetadataActionList,
  decodeChapterImages,
  formatDate,
  imageBaseFor,
  isAdultItem,
  loadAdultAllowed,
  loadImageLine,
  toComicItem,
  toStringMap,
} from "./common";
import type {
  ApiChapterDetail,
  ApiChapterItem,
  ApiChapterList,
  ApiHome,
  ApiMangaDetail,
  ApiMangaItem,
  ApiMangaList,
  ApiSearchResult,
} from "./common";
import { buildPluginInfo } from "./get-info";

// ---------------------------------------------------------------------------
// 小工具
// ---------------------------------------------------------------------------

function chapterName(item: ApiChapterItem): string {
  const title = String(item.title ?? "").trim();
  if (title) return title;
  return `第${item.chapter_number}話`;
}

function toChapterSummary(item: ApiChapterItem, order: number): ChapterSummary {
  return {
    id: item.hid,
    requestId: item.hid,
    logicalKey: item.hid,
    storageChapterId: item.hid,
    name: chapterName(item),
    order,
    extern: {
      hid: item.hid,
      chapter_number: item.chapter_number,
      cover: item.cover_image_url ?? "",
    },
  };
}

/** 取回某作品的全部章節（升序；API 每頁上限 50 筆）。 */
async function fetchAllChapters(mid: string): Promise<ApiChapterItem[]> {
  const first = await apiGet<ApiChapterList>("/v1/manga/chapters", {
    mid,
    page: 1,
    per_page: 50,
    order: "asc",
  });
  const items = [...(first.items ?? [])];
  const totalPages = Math.max(1, Number(first.total_pages ?? 1) || 1);
  for (let page = 2; page <= totalPages; page++) {
    const next = await apiGet<ApiChapterList>("/v1/manga/chapters", {
      mid,
      page,
      per_page: 50,
      order: "asc",
    });
    items.push(...(next.items ?? []));
  }
  items.sort((a, b) => (a.chapter_number ?? 0) - (b.chapter_number ?? 0));
  return items;
}

/** 列表 API 的排序預設：依入口 source 決定；篩選選了排序時以篩選為準。 */
function defaultSortFor(source: string): string {
  if (source === "popular") return "popular";
  if (source === "latest") return "latest";
  return "updated";
}

/** 首頁分區（/v1/home）名稱 → 資料鍵。 */
const HOME_SECTIONS: Array<{ key: keyof ApiHome; title: string; source: string }> = [
  { key: "recent_updates", title: "近期更新", source: "recent" },
  { key: "weekly_hot", title: "本週熱門", source: "weekly" },
  { key: "popularity_ranking", title: "人氣排名", source: "popular" },
  { key: "new_releases", title: "最新上架", source: "latest" },
  { key: "high_rated_korean", title: "高分韓漫", source: "highRatedKorean" },
  { key: "completed_recommendations", title: "完結推薦", source: "completed" },
];

// ---------------------------------------------------------------------------
// init / getInfo
// ---------------------------------------------------------------------------

async function init(): Promise<{ source: string; data: { ok: boolean } }> {
  return { source: PLUGIN_ID, data: { ok: true } };
}

async function getInfo(): Promise<InfoContract> {
  return buildPluginInfo() as InfoContract;
}

// ---------------------------------------------------------------------------
// searchComic — GET /v1/search?q=&page=&page_size=20
// ---------------------------------------------------------------------------

async function searchComic(payload: SearchComicPayload = {}): Promise<SearchResultContract> {
  const extern = toStringMap(payload.extern);
  const page = Math.max(1, Number(payload.page ?? 1) || 1);
  const keyword = String(payload.keyword ?? extern.keyword ?? "").trim();
  const adultAllowed = await loadAdultAllowed();

  if (!keyword) {
    const paging = { page, pages: 1, total: 0, hasReachedMax: true };
    return {
      source: PLUGIN_ID,
      extern: payload.extern ?? null,
      scheme: { version: "1.0.0" as const, type: "searchResult" as const, source: PLUGIN_ID, list: "comicGrid" },
      data: { paging, items: [] },
      paging,
      items: [],
    };
  }

  const result = await apiGet<ApiSearchResult>("/v1/search", {
    q: keyword,
    page,
    page_size: 20,
  });
  let items = (result.data ?? [])
    .filter((item) => adultAllowed || !isAdultItem(item))
    .map((item) => toComicItem(item));
  // 搜尋結果的 id 欄位就是作品 slug，與列表的 mid 格式一致。
  items = items.filter((item) => item.id && item.title);
  const totalPages = Math.max(1, Number(result.total_pages ?? 1) || 1);
  const paging = {
    page,
    pages: totalPages,
    total: Number(result.total ?? items.length) || 0,
    hasReachedMax: page >= totalPages,
  };
  return {
    source: PLUGIN_ID,
    extern: payload.extern ?? null,
    scheme: { version: "1.0.0" as const, type: "searchResult" as const, source: PLUGIN_ID, list: "comicGrid" },
    data: { paging, items },
    paging,
    items,
  };
}

// ---------------------------------------------------------------------------
// getComicDetail — GET /v1/manga?mid= + 章節列表
// ---------------------------------------------------------------------------

async function getComicDetail(payload: ComicDetailPayload = {}): Promise<ComicDetailContract> {
  const comicId = String(payload.comicId ?? "").trim();
  if (!comicId) throw new Error("comicId 不能为空");
  const mid = apiMid(comicId);
  if (!mid) throw new Error("無法解析作品 ID");

  const detail = await apiGet<ApiMangaDetail>("/v1/manga", { mid });
  const chapters = await fetchAllChapters(mid);
  const adultAllowed = await loadAdultAllowed();

  const authors = (detail.authors ?? []).map((a) => String(a.name ?? "").trim()).filter(Boolean);
  const genres = (detail.genres ?? []).map((g) => String(g.name ?? "").trim()).filter(Boolean);
  const categories = (detail.categories ?? []).map((c) => String(c.name ?? "").trim()).filter(Boolean);
  const tags = (detail.tags ?? []).map((t) => String(t.name ?? "").trim()).filter(Boolean);
  const altTitles = (detail.alt_titles ?? []).map((t) => String(t ?? "").trim()).filter(Boolean);
  const stats = detail.stats ?? {};
  const views = Number(stats.views ?? 0) || 0;
  const likes = Number(stats.likes ?? 0) || 0;
  const finished = detail.status === "completed";
  const eps = chapters.map((item, index) => toChapterSummary(item, index + 1));

  // 推薦：同類型熱門（排除自己）；無類型時用全站人氣榜。
  let recommend: ReturnType<typeof toComicItem>[] = [];
  try {
    const genreId = detail.genres?.[0]?.id;
    const list = await apiGet<ApiMangaList>("/v1/mangas", {
      genre: genreId,
      sort: "popular",
      page: 1,
      per_page: 12,
    });
    recommend = (list.items ?? [])
      .filter((item) => String(item.mid ?? "") !== comicId && (adultAllowed || !isAdultItem(item)))
      .map((item) => toComicItem(item))
      .slice(0, 10);
  } catch {
    recommend = [];
  }

  const normal: ComicDetailNormal = {
    comicInfo: {
      id: comicId,
      title: String(detail.title ?? comicId),
      titleMeta: [
        createActionItem(`瀏覽：${views.toLocaleString()}`),
        createActionItem(`章節數：${chapters.length}`),
        createActionItem(finished ? "已完結" : "連載中"),
      ],
      creator: {
        id: authors.length > 0 ? `author-${detail.authors?.[0]?.id ?? 0}` : "",
        name: authors[0] ?? "",
        // 作者無頭像：按契約手寫全空 ImageItem，不要填佔位 URL。
        avatar: { id: "", url: "", name: "", path: "", extern: {} },
        onTap: {} as CreatorPageAction,
        extern: {},
      },
      description: String(detail.description ?? ""),
      cover: createImage({
        id: comicId,
        url: coverUrl(detail.vertical_image_url || detail.cover_image_url),
        name: "cover",
        path: `comic/${comicId}/cover.webp`,
        extern: {},
      }),
      metadata: [
        createMetadataActionList("author", "作者", authors),
        createMetadataActionList("categories", "分類", categories),
        createMetadataActionList("tags", "類型", genres),
        ...(tags.length > 0 ? [createMetadataActionList("tags", "標籤", tags)] : []),
        ...(altTitles.length > 0 ? [createMetadataActionList("altTitles", "別名", altTitles)] : []),
        createMetadataActionList("status", "狀態", [finished ? "完結" : "連載中"]),
        createMetadataActionList("updatedAt", "更新", [formatDate(detail.updated_at)]),
      ],
      extern: { mid, mangaId: String(detail.id ?? ""), totalChapters: chapters.length },
    },
    eps,
    recommend,
    totalViews: views,
    totalLikes: likes,
    totalComments: 0,
    isFavourite: false,
    isLiked: false,
    allowComments: false,
    allowCommentsReason: "嬉皮漫畫未提供評論接口",
    allowLike: false,
    allowLikeReason: "嬉皮漫畫未提供點讚接口",
    allowCollected: false,
    allowCollectedReason: "嬉皮漫畫收藏需登入帳號，本插件暫不支援",
    allowDownload: true,
    extern: {},
  };

  return {
    source: PLUGIN_ID,
    comicId,
    extern: payload.extern ?? null,
    scheme: { version: "1.0.0" as const, type: "comicDetail" as const, source: PLUGIN_ID },
    data: {
      normal,
      raw: detail as unknown as Record<string, unknown>,
    },
  };
}

// ---------------------------------------------------------------------------
// 閱讀：getReadSnapshot / getChapter — GET /v2/chapter?hid= + 解碼圖片
// ---------------------------------------------------------------------------

type LoadedChapter = {
  comicId: string;
  title: string;
  chapter: ChapterSummary & { pages: ChapterPage[] };
  chapters: ChapterSummary[];
  extern: Record<string, unknown>;
};

async function loadChapter(comicId: string, chapterHid: string): Promise<LoadedChapter> {
  const mid = apiMid(comicId);
  if (!mid) throw new Error("無法解析作品 ID");
  const hid = String(chapterHid ?? "").trim();
  if (!hid) throw new Error("chapterId 不能为空");

  const [allChapters, line] = await Promise.all([fetchAllChapters(mid), loadImageLine()]);
  const summaries = allChapters.map((item, index) => toChapterSummary(item, index + 1));
  const current = summaries.find((c) => c.requestId === hid) ?? summaries[0];
  if (!current) throw new Error("找不到該章節");

  const detail = await apiGet<ApiChapterDetail>("/v2/chapter", { hid: apiHid(hid) });
  const rawImages = detail.images;
  const paths = typeof rawImages === "string" ? decodeChapterImages(rawImages) : Array.isArray(rawImages) ? rawImages : [];
  if (paths.length === 0) throw new Error("本章節沒有圖片");
  const base = imageBaseFor(line, detail.line);
  const pages: ChapterPage[] = paths.map((path, index) => {
    const url = path.startsWith("http://") || path.startsWith("https://") ? path : `${base}${path}`;
    return {
      id: String(index + 1),
      name: `${index + 1}.webp`,
      path: `comic/${comicId}/${hid}/${index + 1}.webp`,
      url,
      extern: { index: index + 1 },
    };
  });

  const title = String(detail.manga_title ?? "");
  return {
    comicId,
    title,
    chapter: { ...current, pages },
    chapters: summaries,
    extern: {
      hid,
      apiHid: apiHid(hid),
      mangaId: String(detail.manga_id ?? ""),
      chapterNumber: detail.chapter_number ?? current.extern.chapter_number,
      prevHid: detail.prev_hid ?? null,
      nextHid: detail.next_hid ?? null,
      imageBase: base,
    },
  };
}

async function getReadSnapshot(payload: ReadSnapshotPayload = {}): Promise<ReadSnapshotContract> {
  const comicId = String(payload.comicId ?? "").trim();
  const loaded = await loadChapter(comicId, String(payload.chapterId ?? ""));
  return {
    source: PLUGIN_ID,
    extern: payload.extern ?? null,
    data: {
      comic: { id: comicId, source: PLUGIN_ID, title: loaded.title, extern: {} },
      chapter: loaded.chapter,
      chapters: loaded.chapters.map((item) => ({
        id: item.id,
        name: item.name,
        order: item.order,
        extern: item.extern,
      })),
    },
  };
}

async function getChapter(payload: ChapterPayload = {}): Promise<ChapterContentContract> {
  const comicId = String(payload.comicId ?? "").trim();
  const chapterId = String(payload.chapterId ?? "");
  const loaded = await loadChapter(comicId, chapterId);
  return {
    source: PLUGIN_ID,
    comicId,
    chapterId: loaded.chapter.requestId,
    extern: payload.extern ?? null,
    scheme: { version: "1.0.0" as const, type: "chapterContent" as const, source: PLUGIN_ID },
    data: {
      comic: { id: comicId, source: PLUGIN_ID, title: loaded.title, extern: {} },
      chapter: loaded.chapter,
      chapters: loaded.chapters,
    },
  };
}

// ---------------------------------------------------------------------------
// fetchImageBytes — 圖片直連（需帶二進位透傳頭）
// ---------------------------------------------------------------------------

async function fetchImageBytes(payload: FetchImageBytesPayload): Promise<Uint8Array> {
  const url = String(payload.url ?? "").trim();
  if (!url) throw new Error("圖片地址為空");
  const timeoutMs = Number(payload.timeoutMs ?? 30000) || 30000;
  if (payload.taskGroupKey) {
    try {
      if (await runtime.isTaskGroupCancelled(payload.taskGroupKey)) return new Uint8Array(0);
    } catch {
      // 忽略取消檢查失敗，繼續下載
    }
  }
  const res = await fetch(url, {
    headers: {
      "x-rquickjs-host-offload-binary-v1": "1",
      "User-Agent": USER_AGENT,
      Referer: "https://m.hipmh.com/",
    },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) {
    throw new Error(`圖片下載失敗: ${res.status}`);
  }
  const buf = await res.arrayBuffer();
  return new Uint8Array(buf);
}

async function getDownloadConcurrency(): Promise<{ concurrency: number }> {
  return { concurrency: 4 };
}

// ---------------------------------------------------------------------------
// 列表：getRankingData / getRankingFilterBundle / getComicListSceneBundle
// ---------------------------------------------------------------------------

async function getRankingData(payload: SearchComicPayload = {}): Promise<ComicPagedListContract> {
  const extern = toStringMap(payload.extern);
  const page = Math.max(1, Number(payload.page ?? 1) || 1);
  const source = String(extern.source ?? "recent");
  const adultAllowed = await loadAdultAllowed();

  const filterCategory = String(extern.category ?? "");
  const filterGenre = String(extern.genre ?? "");
  const filterStatus = String(extern.status ?? "");
  const filterSort = String(extern.sort ?? "");
  const hasFilter = Boolean(filterCategory || filterGenre || filterStatus || filterSort);

  // 本週熱門 / 高分韓漫只有首頁接口（/v1/home，不分頁）；未加篩選時直接取該分區。
  const homeOnly: Record<string, keyof ApiHome> = {
    weekly: "weekly_hot",
    highRatedKorean: "high_rated_korean",
  };
  if (!hasFilter && homeOnly[source]) {
    const home = await apiGet<ApiHome>("/v1/home");
    const items = ((home[homeOnly[source]] ?? []) as ApiMangaItem[])
      .filter((item) => adultAllowed || !isAdultItem(item))
      .map((item) => toComicItem(item))
      .filter((item) => item.id && item.title);
    return {
      source: PLUGIN_ID,
      extern: payload.extern ?? null,
      scheme: { version: "1.0.0", type: "comicPagedList", source: PLUGIN_ID },
      data: { items: page === 1 ? items : [], hasReachedMax: true },
    };
  }

  const sort = filterSort || defaultSortFor(source);
  const list = await apiGet<ApiMangaList>("/v1/mangas", {
    category: filterCategory || undefined,
    genre: filterGenre || undefined,
    status: filterStatus || (source === "completed" ? "completed" : undefined),
    sort,
    page,
    per_page: 18,
  });
  const items = (list.items ?? [])
    .filter((item) => adultAllowed || !isAdultItem(item))
    .map((item) => toComicItem(item))
    .filter((item) => item.id && item.title);
  const totalPages = Math.max(1, Number(list.total_pages ?? 1) || 1);
  return {
    source: PLUGIN_ID,
    extern: payload.extern ?? null,
    scheme: { version: "1.0.0", type: "comicPagedList", source: PLUGIN_ID },
    data: { items, hasReachedMax: page >= totalPages },
  };
}

// 類型 ID 於 2026-12-11 從各 /genre/{slug} 頁的 manga-list-container 實測取得。
const GENRE_OPTIONS: Array<{ label: string; id: string }> = [
  { label: "全部", id: "" },
  { label: "劇情", id: "3" },
  { label: "穿越", id: "20" },
  { label: "玄幻", id: "27" },
  { label: "大女主", id: "30" },
  { label: "復仇", id: "31" },
  { label: "逆襲", id: "32" },
  { label: "冒險", id: "38" },
  { label: "武俠", id: "39" },
  { label: "動作", id: "40" },
  { label: "宮鬥", id: "44" },
  { label: "重生", id: "46" },
  { label: "異能", id: "51" },
  { label: "系統", id: "67" },
];

async function getRankingFilterBundle(): Promise<FilterBundleContract> {
  return {
    source: PLUGIN_ID,
    scheme: {
      version: "1.0.0" as const,
      type: "rankingFilter",
      title: "篩選漫畫",
      fields: [
        {
          key: "category",
          kind: "choice" as const,
          label: "分類",
          options: [
            { label: "全部", value: "", result: { extern: { category: "" } } },
            { label: "國漫", value: "cn", result: { extern: { category: "2" } } },
            { label: "韓漫", value: "ko", result: { extern: { category: "1" } } },
            { label: "日漫", value: "jp", result: { extern: { category: "3" } } },
          ],
        },
        {
          key: "genre",
          // 文件說 dropdown 適用於長列表，但目前 kit 型別只接受 "choice"，先用 choice。
          kind: "choice" as const,
          label: "類型",
          options: GENRE_OPTIONS.map((g) => ({
            label: g.label,
            value: g.id,
            result: { extern: { genre: g.id } },
          })),
        },
        {
          key: "status",
          kind: "choice" as const,
          label: "狀態",
          options: [
            { label: "全部", value: "", result: { extern: { status: "" } } },
            { label: "連載中", value: "ongoing", result: { extern: { status: "ongoing" } } },
            { label: "完結", value: "completed", result: { extern: { status: "completed" } } },
          ],
        },
        {
          key: "sort",
          kind: "choice" as const,
          label: "排序",
          options: [
            { label: "最新更新", value: "updated", result: { extern: { sort: "updated" } } },
            { label: "人氣", value: "popular", result: { extern: { sort: "popular" } } },
            { label: "最新上架", value: "latest", result: { extern: { sort: "latest" } } },
          ],
        },
      ],
    },
    data: { values: { category: "", genre: "", status: "", sort: "updated" } },
  };
}

async function getComicListSceneBundle(): Promise<ComicListSceneBundleContract> {
  return {
    source: PLUGIN_ID,
    scheme: { version: "1.0.0" as const, type: "comicListSceneBundle" as const },
    data: {
      scene: {
        title: "最新更新",
        source: PLUGIN_ID,
        body: {
          type: "pluginPagedComicList" as const,
          request: {
            fnPath: "getRankingData",
            core: {},
            extern: { source: "recent" },
          },
        },
        filter: {
          fnPath: "getRankingFilterBundle",
          extern: { source: "recent" },
        },
      },
    },
  };
}

// ---------------------------------------------------------------------------
// 插件首頁 bundle：首頁「漫畫源」選擇器只列出有實作此函式的插件。
// 之前未匯出它，所以插件頁測試正常（搜尋／閱讀都通），首頁源列表卻看不到。
// kit 0.14.0 沒有這個型別，按文件手寫（tab 二選一：scene 走分頁列表，page 走功能頁）。
// ---------------------------------------------------------------------------

type HomePageTab =
  | { id: string; title: string; scene: ComicListScene }
  | { id: string; title: string; page: FunctionPageContract };

type PluginHomePagesBundleContract = {
  source: string;
  scheme: { version: "1.0.0"; type: "homePagesBundle" };
  data: { tabs: HomePageTab[] };
};

function buildListScene(title: string, source: string): ComicListScene {
  return {
    title,
    source: PLUGIN_ID,
    body: {
      type: "pluginPagedComicList" as const,
      request: {
        fnPath: "getRankingData",
        core: {},
        extern: { source },
      },
    },
    filter: {
      fnPath: "getRankingFilterBundle",
      extern: { source },
    },
  };
}

async function getPluginHomePagesBundle(): Promise<PluginHomePagesBundleContract> {
  const tabs: HomePageTab[] = [
    { id: "recent", title: "最新更新", scene: buildListScene("最新更新", "recent") },
    { id: "popular", title: "人氣榜", scene: buildListScene("人氣榜", "popular") },
    { id: "weekly", title: "本週熱門", scene: buildListScene("本週熱門", "weekly") },
    { id: "latest", title: "最新上架", scene: buildListScene("最新上架", "latest") },
    { id: "completed", title: "完結推薦", scene: buildListScene("完結推薦", "completed") },
  ];
  // 首頁精選要拉 /v1/home，失敗時不拖垮整個首頁 bundle，只省略這個 tab。
  try {
    const homePage = await getFunctionPage({ id: "home" });
    tabs.push({ id: "home", title: "首頁精選", page: homePage });
  } catch (error) {
    console.log("[getPluginHomePagesBundle] 首頁精選載入失敗，已省略:", error);
  }
  return {
    source: PLUGIN_ID,
    scheme: { version: "1.0.0" as const, type: "homePagesBundle" as const },
    data: { tabs },
  };
}

// ---------------------------------------------------------------------------
// 功能頁：首頁精選 — GET /v1/home
// ---------------------------------------------------------------------------

async function getFunctionPage(payload: GetFunctionPagePayload = {}): Promise<FunctionPageContract> {
  const id = String(payload.id ?? payload.extern?.id ?? "");
  if (id !== "home") throw new Error(`未知功能: ${id}`);
  const home = await apiGet<ApiHome>("/v1/home");
  const adultAllowed = await loadAdultAllowed();
  const sections = HOME_SECTIONS.map((section) => {
    const items = ((home[section.key] ?? []) as ApiMangaItem[])
      .filter((item) => adultAllowed || !isAdultItem(item))
      .map((item) => toComicItem(item))
      .filter((item) => item.id && item.title);
    return {
      title: section.title,
      subtitle: "",
      action: {
        type: "openComicList" as const,
        payload: {
          scene: {
            title: section.title,
            source: PLUGIN_ID,
            body: {
              type: "pluginPagedComicList" as const,
              request: {
                fnPath: "getRankingData",
                core: {},
                extern: { source: section.source },
              },
            },
            filter: {
              fnPath: "getRankingFilterBundle",
              extern: { source: section.source },
            },
          },
        },
      },
      items,
    };
  }).filter((section) => section.items.length > 0);

  return {
    source: PLUGIN_ID,
    scheme: {
      version: "1.0.0" as const,
      type: "page" as const,
      title: "首頁精選",
      body: { type: "list", children: [{ type: "comic-section-list", key: "sections" }] },
    },
    data: {
      sections,
      hasReachedMax: true,
    },
  };
}

// ---------------------------------------------------------------------------
// 設定 / 能力
// ---------------------------------------------------------------------------

async function getSettingsBundle(): Promise<SettingsBundleContract> {
  const adultAllowed = await loadAdultAllowed();
  const line = await loadImageLine();
  return {
    source: PLUGIN_ID,
    scheme: {
      version: "1.0.0" as const,
      type: "settings" as const,
      sections: [
        {
          id: "content",
          title: "內容",
          fields: [
            {
              key: "content.adult",
              kind: "switch" as const,
              label: "顯示成人內容",
              fnPath: "onAdultChanged",
            },
          ],
        },
        {
          id: "network",
          title: "圖片線路",
          fields: [
            {
              key: "image.line",
              kind: "select" as const,
              label: "圖片線路（閱讀圖片載入失敗時可切換）",
              options: [
                { label: "線路 1（預設）", value: "line1" },
                { label: "線路 2", value: "line2" },
              ],
              fnPath: "onLineChanged",
            },
          ],
        },
      ],
    },
    data: {
      canShowUserInfo: false,
      values: { "content.adult": adultAllowed, "image.line": line },
    },
  };
}

async function getCapabilitiesBundle(): Promise<CapabilitiesBundleContract> {
  return {
    source: PLUGIN_ID,
    scheme: { version: "1.0.0" as const, type: "capabilities" as const, actions: [] },
    data: {},
  };
}

async function onAdultChanged(
  payload: SettingChangedPayload<boolean> = { extern: {}, key: "", value: false },
): Promise<Record<string, unknown>> {
  await pluginConfig.save(payload.key, JSON.stringify({ value: payload.value }));
  return {};
}

async function onLineChanged(
  payload: SettingChangedPayload<string> = { extern: {}, key: "", value: "" },
): Promise<Record<string, unknown>> {
  await pluginConfig.save(payload.key, JSON.stringify({ value: payload.value }));
  return {};
}

async function clearPluginCache(): Promise<Record<string, unknown>> {
  await flutterTools.showToast({ message: "快取已清理", level: "success", seconds: 2 });
  return { ok: true };
}

// ---------------------------------------------------------------------------
// default export — 匯出所有函式
// ---------------------------------------------------------------------------

export default {
  init,
  getInfo,
  searchComic,
  getComicDetail,
  getChapter,
  getReadSnapshot,
  fetchImageBytes,
  getDownloadConcurrency,
  getRankingData,
  getRankingFilterBundle,
  getComicListSceneBundle,
  getPluginHomePagesBundle,
  getFunctionPage,
  getSettingsBundle,
  getCapabilitiesBundle,
  onAdultChanged,
  onLineChanged,
  clearPluginCache,
};
