import type {
  ActionItem,
  ComicInfoPageAction,
  ComicListItem,
  ImageItem,
  MetadataListItem,
  StringMap,
} from "breeze-plugin-kit";
import { pluginConfig } from "breeze-plugin-kit";

// 嬉皮漫畫 https://m.hipmh.com/ （m.hipmh.com / reader.hipmh.top）
// 資料來源：站方公開 API https://hipapi1.s3file.top
//   列表   GET /v1/mangas?category=&genre=&tag=&author=&status=&sort=updated|popular|latest&page=&per_page=
//   搜尋   GET /v1/search?q=&page=&page_size=
//   詳情   GET /v1/manga?mid=        （mid = 作品 slug 首段 base64，如 bToxNjE1OQ）
//   章節   GET /v1/manga/chapters?mid=&page=&per_page=（上限 50）&order=asc|desc
//   閱讀   GET /v2/chapter?hid=      （hid = 章節 hid 去掉首段，如 YzoxOTY4MDI-MTYxNTk6NjYuMDA）
//   首頁   GET /v1/home              （banners / recent_updates / weekly_hot / popularity_ranking / …）
// 詳情頁、列表頁另有 SSR HTML 可作備援，但 API 已覆蓋全部鏈路，故本插件只走 API。
export const PLUGIN_ID = "c3f2e554-97a7-4678-b148-afb96aaf5cc7";

export const API_BASE = "https://hipapi1.s3file.top";
export const COVER_BASE = "https://cover.s3imgs.top";
export const SITE_BASE = "https://m.hipmh.com";

// 圖片線路（閱讀器 data-chapter-img-base-*；line===9 時用 -s1 變體）
export const IMG_LINE1 = "https://hip-tx-1.s3imgs.top";
export const IMG_LINE2 = "https://hip-cf-1.s3imgs.top";
export const IMG_LINE1_S = "https://hip-tx-s1.s3imgs.top";
export const IMG_LINE2_S = "https://hip-cf-s1.s3imgs.top";

export const USER_AGENT =
  "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/150.0.0.0 Mobile Safari/537.36";

// 占位圖片 URL：必須是有效格式的非空字串，不能為 404 地址。
// 宿主不會用它下載圖片，但會校驗格式。
export const NOT_FOUND_IMAGE_URL = "https://httpstat.us/200?identifier=placeholder";
export const PLACEHOLDER_IMAGE_PATH = "placeholder/image-404.png";

const EMPTY_ACTION = {} as ComicInfoPageAction;

export function toStringMap(value: unknown): StringMap {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return {};
  }
  return value as Record<string, unknown>;
}

export function createActionItem(
  name: unknown,
  onTap: ComicInfoPageAction = EMPTY_ACTION,
  extern: StringMap = {},
): ActionItem {
  return {
    name: String(name ?? ""),
    onTap,
    extern,
  };
}

export function createImage(
  input: {
    id?: string;
    url?: string;
    name?: string;
    path?: string;
    extern?: StringMap;
  } = {},
): ImageItem {
  return {
    id: String(input.id ?? ""),
    url: String(input.url ?? "").trim() || NOT_FOUND_IMAGE_URL,
    name: String(input.name ?? ""),
    path: String(input.path ?? "").trim() || PLACEHOLDER_IMAGE_PATH,
    extern: input.extern ?? {},
  };
}

export function createMetadataActionList(
  type: string,
  name: string,
  values: unknown,
  mapItem?: (value: string) => ActionItem,
): MetadataListItem {
  const list = Array.isArray(values) ? values : values == null ? [] : [values];
  const normalized = list
    .map((item) => String(item ?? "").trim())
    .filter((item) => item.length > 0)
    .map((item) => (mapItem ? mapItem(item) : createActionItem(item)));

  return {
    type,
    name,
    value: normalized,
  };
}

/** 封面/圖片 URL：站方回傳多為相對路徑（/kk/vertical/….webp），補上 cover 域名。 */
export function coverUrl(input: unknown): string {
  const url = String(input ?? "").trim();
  if (!url) return NOT_FOUND_IMAGE_URL;
  if (url.startsWith("http://") || url.startsWith("https://")) return url;
  return `${COVER_BASE}${url.startsWith("/") ? "" : "/"}${url}`;
}

export function formatDate(input: unknown): string {
  const s = String(input ?? "").trim();
  if (!s) return "";
  // "2026-12-09T10:44:29.537784Z" -> "2026-12-09 10:44"
  const m = s.match(/^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})/);
  if (m) return `${m[1]} ${m[2]}`;
  return s.slice(0, 10);
}

/** 作品 slug（如 bToxNjE1OQ-hao-yi-ge-guai-guai-nv-16151）→ 詳情/章節 API 用的 mid（首段）。 */
export function apiMid(comicId: string): string {
  const clean = comicId
    .replace(/^https?:\/\/[^/]+\//, "")
    .replace(/^\/?(zh\/)?works\//, "")
    .replace(/\/$/, "");
  return clean.split("-")[0] ?? "";
}

/** 章節 hid（如 bToxNjE1OS1jOjE5NjgwMg-MTYxNTk6NjYuMDA）→ v2 章節 API 用的 hid。
 * 前端 hid = base64url("{mangaId}-c:{chapterId}") + "-" + base64url("{mangaId}:{num}.00")，
 * API hid  = base64url("c:{chapterId}") + "-" + base64url("{mangaId}:{num}.00")。
 * 不能直接按 "-" 切分：首段 base64 編碼橫跨了 "16159-c:196802" 的邊界，
 * 必須先解開首段、去掉 "{mangaId}-" 再重新編碼（已用第 66、65 話實測驗證）。 */
export function apiHid(hid: string): string {
  const dash = hid.indexOf("-");
  if (dash < 0) return hid;
  const head = hid.slice(0, dash);
  const tail = hid.slice(dash + 1);
  let decoded: string;
  try {
    decoded = base64UrlDecodeToString(head);
  } catch {
    return hid;
  }
  const innerDash = decoded.indexOf("-");
  const rest = innerDash >= 0 ? decoded.slice(innerDash + 1) : decoded;
  return `${base64UrlEncodeStr(rest)}-${tail}`;
}

/** UTF-8 字串 → base64url（無 padding），與 base64UrlDecodeToString 互為反函式。 */
export function base64UrlEncodeStr(input: string): string {
  const bytes: number[] = [];
  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i);
    if (code < 0x80) {
      bytes.push(code);
    } else if (code < 0x800) {
      bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    } else if (code >= 0xd800 && code < 0xdc00 && i + 1 < input.length) {
      const next = input.charCodeAt(i + 1);
      if (next >= 0xdc00 && next < 0xe000) {
        const cp = 0x10000 + ((code - 0xd800) << 10) + (next - 0xdc00);
        bytes.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
        i++;
        continue;
      }
      bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
    } else {
      bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
    }
  }
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const b1 = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const b2 = i + 2 < bytes.length ? bytes[i + 2] : 0;
    const triple = (b0 << 16) | (b1 << 8) | b2;
    out += B64_ALPHABET[(triple >> 18) & 63] + B64_ALPHABET[(triple >> 12) & 63];
    if (i + 1 < bytes.length) out += B64_ALPHABET[(triple >> 6) & 63];
    if (i + 2 < bytes.length) out += B64_ALPHABET[triple & 63];
  }
  return out.replace(/\+/g, "-").replace(/\//g, "_");
}

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url, {
    headers: {
      "Content-Type": "application/json",
      "User-Agent": USER_AGENT,
    },
  });
  if (!res.ok) {
    throw new Error(`請求失敗 (${res.status})：${url}`);
  }
  const json = (await res.json()) as {
    code?: number;
    message?: string;
    data?: T;
  };
  if (json.code !== undefined && json.code !== 200) {
    throw new Error(json.message || `API 錯誤：${json.code}`);
  }
  return (json.data ?? json) as T;
}

export async function apiGet<T>(path: string, params: Record<string, string | number | undefined> = {}): Promise<T> {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== "") query.set(key, String(value));
  }
  const suffix = query.toString();
  return fetchJson<T>(`${API_BASE}${path}${suffix ? `?${suffix}` : ""}`);
}

// ---------------------------------------------------------------------------
// 站方 API 回傳型別（只取插件用到的欄位）
// ---------------------------------------------------------------------------

export type ApiMangaItem = {
  mid?: string;
  id?: string;
  title?: string;
  vertical_image_url?: string;
  cover_image_url?: string;
  author_names?: string[];
  authors?: Array<{ id?: number; name?: string }>;
  genres?: Array<{ id?: number; name?: string; slug?: string }>;
  categories?: Array<{ id?: number; name?: string; slug?: string }>;
  tags?: Array<{ id?: number; name?: string; slug?: string }>;
  status?: string;
  content_rating?: number | string;
  cover_color?: string | null;
  updated_at?: string;
  created_at?: string;
  views?: number;
  stats?: { views?: number; likes?: number; favorites?: number };
  alt_titles?: string[];
  description?: string;
};

export type ApiMangaList = {
  items: ApiMangaItem[];
  page: number;
  per_page: number;
  total: number;
  total_pages: number;
};

export type ApiSearchResult = {
  data: ApiMangaItem[];
  total: number;
  page: number;
  total_pages: number;
};

export type ApiChapterItem = {
  hid: string;
  chapter_number: number;
  title: string;
  cover_image_url?: string;
  created_at?: string;
  updated_at?: string;
};

export type ApiChapterList = {
  items: ApiChapterItem[];
  page: number;
  per_page: number;
  total: number;
  total_pages: number;
};

export type ApiMangaDetail = ApiMangaItem & {
  id?: number;
  slug?: string;
  total_chapters?: number;
  first_chapter?: { hid?: string; chapter_number?: number; title?: string };
  last_chapter?: { hid?: string; chapter_number?: number; title?: string };
};

export type ApiChapterDetail = {
  chapter_id?: number;
  chapter_number?: number;
  chapter_title?: string;
  images?: string | string[];
  order_id?: number;
  sid?: number;
  manga_id?: number;
  manga_title?: string;
  manga_slug?: string;
  prev_hid?: string | null;
  next_hid?: string | null;
  line?: number;
};

export type ApiHome = {
  banners?: ApiMangaItem[];
  recent_updates?: ApiMangaItem[];
  weekly_hot?: ApiMangaItem[];
  popularity_ranking?: ApiMangaItem[];
  new_releases?: ApiMangaItem[];
  high_rated_korean?: ApiMangaItem[];
  completed_recommendations?: ApiMangaItem[];
  featured?: ApiMangaItem[];
};

// ---------------------------------------------------------------------------
// 列表卡片
// ---------------------------------------------------------------------------

export function isAdultItem(item: ApiMangaItem): boolean {
  return item.content_rating === 2 || item.content_rating === "adult";
}

export function toComicItem(raw: ApiMangaItem): ComicListItem {
  const id = String(raw.mid ?? raw.id ?? "").trim();
  const authors = (raw.author_names ?? raw.authors?.map((a) => a.name) ?? []).filter(Boolean);
  const genres = (raw.genres ?? []).map((g) => g.name).filter(Boolean) as string[];
  const stats = raw.stats ?? {};
  const views = Number(stats.views ?? raw.views ?? 0) || 0;
  const likes = Number(stats.likes ?? 0) || 0;
  return {
    source: PLUGIN_ID,
    id,
    title: String(raw.title ?? "").trim(),
    subtitle: [...authors, ...genres].slice(0, 3).join(" / "),
    finished: raw.status === "completed",
    likesCount: likes,
    viewsCount: views,
    updatedAt: formatDate(raw.updated_at),
    cover: {
      id,
      url: coverUrl(raw.vertical_image_url || raw.cover_image_url),
      name: "cover",
      path: `comic/${id}/cover.webp`,
      extern: {},
    },
    metadata: [
      createMetadataActionList("author", "作者", authors),
      createMetadataActionList("categories", "分類", (raw.categories ?? []).map((c) => c.name)),
      createMetadataActionList("tags", "標籤", genres),
    ],
    raw: raw as unknown as Record<string, unknown>,
    extern: {},
  } satisfies ComicListItem;
}

// ---------------------------------------------------------------------------
// 設定（pluginConfig，讀取失敗時用預設值）
// ---------------------------------------------------------------------------

// pluginConfig.load 回傳 {ok, value} 信封；舊版存的是 {value: ...} 物件，兩種都解。
async function loadConfigValue(key: string): Promise<unknown> {
  const raw = await pluginConfig.load(key, "");
  if (!raw) return undefined;
  let value: unknown = JSON.parse(raw).value;
  if (value && typeof value === "object") {
    value = (value as Record<string, unknown>).value;
  }
  return value;
}

export async function loadAdultAllowed(): Promise<boolean> {
  try {
    return (await loadConfigValue("content.adult")) === true;
  } catch {
    return false;
  }
}

export async function loadImageLine(): Promise<"line1" | "line2"> {
  try {
    return (await loadConfigValue("image.line")) === "line2" ? "line2" : "line1";
  } catch {
    return "line1";
  }
}

/** 依線路設定與 v2 回傳的 line 決定圖片域名（line===9 時用 -s1 變體）。 */
export function imageBaseFor(line: "line1" | "line2", apiLine?: number): string {
  const useS = apiLine === 9;
  if (line === "line2") return useS ? IMG_LINE2_S : IMG_LINE2;
  return useS ? IMG_LINE1_S : IMG_LINE1;
}

// ---------------------------------------------------------------------------
// 章節圖片解碼
// ---------------------------------------------------------------------------
// 來源：閱讀器 https://reader.hipmh.top/assets/runtime/chapter-decoder.js
// v2 章節 API 的 images 是編碼字串，結構：
//   "qM9" + inner + "Z7"，其中 inner = [D 段]["Vx"][B 段]["pL0"][C 段]
//   N = inner.length - 5，C = floor(N/3)，D = floor((N-C)/2)，B = N-C-D
//   還原順序：payload = C段 + D段 + B段；
//   再以 7 字元分塊，奇數塊反轉；
//   再以自訂字母表置換回標準 base64url；
//   最後 base64url 解碼得到 JSON 陣列（圖片相對路徑，如 /i/{token}/{檔名}_{頁}.{隨機}.webp）。
// 已用站方解碼器對照驗證：兩章（192 頁、4 頁）輸出完全一致。
// 若站方更換解碼器版本，此函式會拋錯，屆時需重新對照 decoder 檔案。
// ---------------------------------------------------------------------------

const DECODE_SRC_ALPHABET = "_-9876543210abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";
const DECODE_DST_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
const B64_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

function base64UrlDecodeToString(input: string): string {
  const std = input.replace(/-/g, "+").replace(/_/g, "/");
  const pad = (4 - (std.length % 4)) % 4;
  const s = std + "=".repeat(pad);
  const bytes: number[] = [];
  for (let i = 0; i < s.length; i += 4) {
    const n = [0, 1, 2, 3].map((k) => (s[i + k] === "=" ? 0 : B64_ALPHABET.indexOf(s[i + k])));
    const triple = (n[0] << 18) | (n[1] << 12) | (n[2] << 6) | n[3];
    bytes.push((triple >> 16) & 255, (triple >> 8) & 255, triple & 255);
  }
  const trimmed = bytes.slice(0, bytes.length - pad);
  // UTF-8 解碼（不依賴 atob / TextDecoder，QuickJS 也能跑）
  let out = "";
  for (let i = 0; i < trimmed.length; ) {
    const b = trimmed[i];
    if (b < 0x80) {
      out += String.fromCharCode(b);
      i += 1;
    } else if ((b & 0xe0) === 0xc0) {
      out += String.fromCharCode(((b & 0x1f) << 6) | (trimmed[i + 1] & 0x3f));
      i += 2;
    } else if ((b & 0xf0) === 0xe0) {
      out += String.fromCharCode(
        ((b & 0x0f) << 12) | ((trimmed[i + 1] & 0x3f) << 6) | (trimmed[i + 2] & 0x3f),
      );
      i += 3;
    } else {
      const cp =
        ((b & 0x07) << 18) |
        ((trimmed[i + 1] & 0x3f) << 12) |
        ((trimmed[i + 2] & 0x3f) << 6) |
        (trimmed[i + 3] & 0x3f);
      const v = cp - 0x10000;
      out += String.fromCharCode(0xd800 + (v >> 10), 0xdc00 + (v & 0x3ff));
      i += 4;
    }
  }
  return out;
}

export function decodeChapterImages(encoded: string): string[] {
  if (typeof encoded !== "string" || !encoded.startsWith("qM9") || !encoded.endsWith("Z7")) {
    throw new Error("章節圖片編碼格式不符（站方可能已更換解碼器）");
  }
  const inner = encoded.slice(3, -2);
  const n = inner.length - 5;
  if (n <= 0) throw new Error("章節圖片編碼長度異常");
  const cLen = Math.floor(n / 3);
  const dLen = Math.floor((n - cLen) / 2);
  const bLen = n - cLen - dLen;
  const partD = inner.slice(0, dLen);
  if (inner.slice(dLen, dLen + 2) !== "Vx") throw new Error("章節圖片編碼校驗失敗");
  const partB = inner.slice(dLen + 2, dLen + 2 + bLen);
  if (inner.slice(dLen + 2 + bLen, dLen + 2 + bLen + 3) !== "pL0") {
    throw new Error("章節圖片編碼校驗失敗");
  }
  const partC = inner.slice(dLen + 2 + bLen + 3);
  if (partC.length !== cLen) throw new Error("章節圖片編碼校驗失敗");
  const payload = partC + partD + partB;
  let unshuffled = "";
  for (let i = 0, idx = 0; i < payload.length; i += 7, idx++) {
    const chunk = payload.slice(i, i + 7);
    unshuffled += idx % 2 ? [...chunk].reverse().join("") : chunk;
  }
  let b64 = "";
  for (const ch of unshuffled) {
    const j = DECODE_SRC_ALPHABET.indexOf(ch);
    if (j < 0) throw new Error("章節圖片編碼含未知字元");
    b64 += DECODE_DST_ALPHABET[j];
  }
  const parsed: unknown = JSON.parse(base64UrlDecodeToString(b64));
  if (!Array.isArray(parsed)) throw new Error("章節圖片解析失敗");
  return (parsed as unknown[]).filter((v) => typeof v === "string") as string[];
}
