DOMAIN = "dwains_more"
VERSION = "3.12.2"
BACKEND_BUILD_REVISION = "20261203.1"
# Keep the integration version compatible while giving changed frontend
# artifacts a distinct module URL. The revision is the leading digest of the
# checked-in production bundle and must change whenever that bundle changes.
FRONTEND_ASSET_REVISION = "9ac9b12f"
# Increment when a standalone loader/layout changes without changing the main
# bundle. This keeps every globally registered module URL cache-safe.
FRONTEND_RESOURCE_REVISION = f"{FRONTEND_ASSET_REVISION}-r1"
