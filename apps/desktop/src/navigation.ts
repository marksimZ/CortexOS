import { useMemo, useSyncExternalStore } from "react";
import { flushSync } from "react-dom";
export type PageName = "chat" | "knowledge" | "graph" | "settings";
const pages: readonly PageName[] = ["chat", "knowledge", "graph", "settings"];
export function navigationParams(hash: string): URLSearchParams {
  const query = hash.indexOf("?");
  return new URLSearchParams(query < 0 ? "" : hash.slice(query + 1));
}
const subscribe = (change: () => void) => {
  window.addEventListener("hashchange", change);
  window.addEventListener("popstate", change);
  return () => { window.removeEventListener("hashchange", change); window.removeEventListener("popstate", change); };
};
export function useNavigation() {
  const hash = useSyncExternalStore(subscribe, () => window.location.hash);
  return useMemo(() => parseNavigation(hash), [hash]);
}
export function parseNavigation(hash: string) {
  const [path] = hash.replace(/^#\//, "").split("?", 1);
  const params = navigationParams(hash);
  const page = pages.find(item => item === path) ?? "chat";
  const number = Number(params.get("version"));
  const sourceVersion = Number(params.get("sourceVersion"));
  const startLine = Number(params.get("startLine"));
  const endLine = Number(params.get("endLine"));
  const citation = params.has("citation") ? Number(params.get("citation")) : -1;
  const back = params.get("back");
  return {
      page,
      params,
      hash,
      workspace: params.get("workspace"),
      conversation: params.get("conversation"),
      run: params.get("run"),
      node: params.get("node"),
      source: params.get("source"),
      sourceVersion: Number.isSafeInteger(sourceVersion) && sourceVersion > 0 ? sourceVersion : undefined,
      startLine: Number.isSafeInteger(startLine) && startLine > 0 ? startLine : undefined,
      endLine: Number.isSafeInteger(endLine) && endLine > 0 ? endLine : undefined,
      event: params.get("event"),
      message: params.get("message"),
      citation: Number.isSafeInteger(citation) && citation >= 0 ? citation : undefined,
      version: Number.isSafeInteger(number) && number > 0 ? number : undefined,
      mode: "knowledge" as const,
      back: back && /^(#\/graph\?|#\/chat\?)/.test(back) ? back : null,
  };
}
export function navigationHash(
  page: PageName,
  values: Record<string, string | number | null | undefined> = {},
) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(values))
    if (value !== null && value !== undefined) params.set(key, String(value));
  return `#/${page}${params.size ? `?${params}` : ""}`;
}
function applyHash(hash: string, options: { replace?: boolean; state?: unknown } = {}) {
  const oldURL = window.location.href;
  window.history[options.replace ? "replaceState" : "pushState"](options.state ?? null, "", hash);
  window.dispatchEvent(new HashChangeEvent("hashchange", { oldURL, newURL: window.location.href }));
}
export function navigateHash(hash: string, options: { replace?: boolean; state?: unknown } = {}) {
  if (hash === window.location.hash && !options.replace) return;
  const prevPage = parseNavigation(window.location.hash).page;
  const nextPage = parseNavigation(hash).page;
  const doc = document as Document & {
    startViewTransition?: (cb: () => void) => { finished: Promise<unknown> };
  };
  const canTransition =
    prevPage !== nextPage &&
    typeof doc.startViewTransition === "function" &&
    document.visibilityState === "visible" &&
    !document.body.classList.contains("app-dialog-open") &&
    !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (canTransition) {
    document.documentElement.dataset.vtScope = "page";
    try {
      const vt = doc.startViewTransition!(() => {
        flushSync(() => applyHash(hash, options));
      });
      void vt.finished.finally(() => {
        if (document.documentElement.dataset.vtScope === "page") {
          delete document.documentElement.dataset.vtScope;
        }
      });
      return;
    } catch {
      delete document.documentElement.dataset.vtScope;
    }
  }
  applyHash(hash, options);
}
export function navigate(page: PageName, values: Record<string, string | number | null | undefined> = {}, options: { replace?: boolean; state?: unknown } = {}) {
  navigateHash(navigationHash(page, values), options);
}
