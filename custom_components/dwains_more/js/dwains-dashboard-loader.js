(function () {
  "use strict";

  const runtimeStateKey = Symbol.for("dwains-more.runtime");
  const runtimeState = (window[runtimeStateKey] ||= {});
  if (runtimeState.routeLoaderInstalled) return;
  runtimeState.routeLoaderInstalled = true;

  const reportLoaderError = (context, error) => {
    console.error(`Dwains Dashboard loader: ${context}`, error);
  };

  const isDwainsRoute = () => {
    const path = window.location.pathname || "";
    return path === "/dwains-more" || path.startsWith("/dwains-more/");
  };

  try {
    const localStore = window.localStorage
      || (typeof localStorage !== "undefined" ? localStorage : undefined);
    const sessionStore = window.sessionStorage
      || (typeof sessionStorage !== "undefined" ? sessionStorage : undefined);
    localStore?.removeItem("dwains_more_restore_until");
    localStore?.removeItem("dwains_more_last_url");
    sessionStore?.removeItem("dwains_more_last_url");
  } catch (error) {
    reportLoaderError("failed to clear obsolete route restore state", error);
  }

  const bundleUrl = () => {
    const url = new URL("/dwains_more/js/dwains-more-2345add1.js", window.location.origin);
    try {
      const scripts = document.querySelectorAll('script[src*="/dwains_more/js/dwains-dashboard-loader.js"]');
      const script = scripts[scripts.length - 1];
      let version = script && script.src ? new URL(script.src).searchParams.get("version") : "";
      if (!version && typeof performance !== "undefined") {
        const loaded = performance.getEntriesByType("resource").slice().reverse().find(entry => { const candidate = new URL(entry.name, window.location.origin); return candidate.origin === window.location.origin && candidate.pathname === "/dwains_more/js/dwains-dashboard-loader.js" && candidate.searchParams.has("version"); });
        if (loaded) version = new URL(loaded.name).searchParams.get("version");
      }
      if (version) url.searchParams.set("version", version);
    } catch (error) {
      reportLoaderError("failed to read the loader version", error);
    }
    return url.href;
  };

  const load = () => {
    if (!isDwainsRoute()) return;
    if (runtimeState.pendingFrontendRevision && runtimeState.pendingFrontendRevision !== runtimeState.loadedFrontendRevision) {
      window.location.reload();
      return;
    }
    if (runtimeState.routeBundleRequested) return;
    runtimeState.routeBundleRequested = true;
    const url = bundleUrl();
    runtimeState.loadedFrontendRevision = new URL(url).searchParams.get("version");
    import(url).catch((err) => {
      runtimeState.routeBundleRequested = false;
      console.error("Dwains Dashboard: failed to load route bundle", err);
    });
  };

  load();
  window.addEventListener("location-changed", load);
  window.addEventListener("popstate", load);
})();
