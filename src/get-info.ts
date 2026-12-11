import type { InfoContract } from "breeze-plugin-kit";
import { PLUGIN_ID, SITE_BASE } from "./common";

function comicListEntry(id: string, title: string, source: string) {
  return {
    id,
    title,
    action: {
      type: "openComicList" as const,
      payload: {
        scene: {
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
        },
      },
    },
  };
}

// kit 0.14.0 的 InfoContract 沒有這兩個欄位，但宿主（Breeze App 原始碼
// lib/cubit/plugin_registry_cubit.dart）只看 getInfo 回傳的標準位：
// 首頁「選擇漫畫源」只列出 haveHome === true 的已啟用插件，雲端收藏同理
// haveCloudFavorite。只實作 getPluginHomePagesBundle 不夠，必須同時宣告。
export type PluginInfoWithCapabilities = InfoContract & {
  haveHome?: boolean;
  haveCloudFavorite?: boolean;
};

export function buildPluginInfo(): PluginInfoWithCapabilities {
  return {
    name: "嬉皮漫畫",
    uuid: PLUGIN_ID,
    iconUrl: "https://m.hipmh.com/assets/images/Logo.png",
    describe:
      "嬉皮漫畫（hipmh.com）免費漫畫：國漫、韓漫、日漫，支援搜尋、分類篩選、詳情、章節閱讀與下載。無需登入。",
    version: "0.1.3",
    haveHome: true,
    updateUrl:
      "https://api.github.com/repos/Rico957/Breeze-plugin-hipmh/releases/latest",
    home: SITE_BASE,
    function: [
      comicListEntry("recent", "最新更新", "recent"),
      comicListEntry("popular", "人氣榜", "popular"),
      comicListEntry("weekly", "本週熱門", "weekly"),
      comicListEntry("latest", "最新上架", "latest"),
      comicListEntry("completed", "完結推薦", "completed"),
      {
        id: "home",
        title: "首頁精選",
        action: {
          type: "openPluginFunction" as const,
          payload: {
            id: "home",
            title: "首頁精選",
            presentation: "page" as const,
            source: PLUGIN_ID,
          },
        },
      },
    ],
  };
}

export function buildManifestInfo(): PluginInfoWithCapabilities {
  return buildPluginInfo();
}
