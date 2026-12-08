"""Initialize an independent layout, optionally migrating DD3 once."""
from pathlib import Path
import os, shutil, tempfile, re, json
TAGS = {"dwains-blueprint-card-editor":"ddmore-dwains-blueprint-card-editor","dwains-card-picker":"ddmore-dwains-card-picker","dwains-card-config-editor":"ddmore-dwains-card-config-editor","dwains-card-preview":"ddmore-dwains-card-preview","dwains-dashboard-layout":"ddmore-dwains-dashboard-layout","dwainsboard-navigation-card":"ddmore-dwainsboard-navigation-card","dwains-blueprint-card":"ddmore-dwains-blueprint-card","dwains-create-custom-card-card":"ddmore-dwains-create-custom-card-card","dwains-edit-area-button-card":"ddmore-dwains-edit-area-button-card","dwains-edit-device-button-card":"ddmore-dwains-edit-device-button-card","dwains-edit-device-card-card":"ddmore-dwains-edit-device-card-card","dwains-edit-device-popup-card":"ddmore-dwains-edit-device-popup-card","dwains-edit-entity-card":"ddmore-dwains-edit-entity-card","dwains-edit-entity-card-card":"ddmore-dwains-edit-entity-card-card","dwains-edit-entity-popup-card":"ddmore-dwains-edit-entity-popup-card","dwains-edit-more-page-card":"ddmore-dwains-edit-more-page-card","dwains-flexbox-card":"ddmore-dwains-flexbox-card","dwains-heading-card":"ddmore-dwains-heading-card","dwains-house-information-card":"ddmore-dwains-house-information-card","dwains-house-information-more-info-card":"ddmore-dwains-house-information-more-info-card","dwains-notification-card":"ddmore-dwains-notification-card","homepage-card":"ddmore-homepage-card","devices-card":"ddmore-devices-card","more-page-card":"ddmore-more-page-card","more-pages-card":"ddmore-more-pages-card","dd-lazy-card":"ddmore-dd-lazy-card","card-tools-popup":"ddmore-card-tools-popup"}
PATTERN = re.compile(r"(?<![a-z0-9_-])(?<!\./)(" + "|".join(re.escape(k) for k in sorted(TAGS, key=len, reverse=True)) + r")(?![a-z0-9_-]|\.js)")

def clone_layout_once(source, target):
    source, target = Path(source), Path(target)
    if target.exists():
        if not (target / "configs").is_dir():
            raise RuntimeError("Dwains More directory exists but configs are missing")
        return
    staging = Path(tempfile.mkdtemp(prefix=".dwains-more-", dir=target.parent))
    try:
        copy = staging / "data"
        if (source / "configs").is_dir():
            shutil.copytree(source, copy, symlinks=False)
        else:
            configs = copy / "configs"
            configs.mkdir(parents=True)
            for name in ("areas", "entities", "devices", "settings"):
                (configs / (name + ".yaml")).write_text("{}\n", encoding="utf-8")
            for folder in ("cards/areas", "cards/devices", "cards/entities", "cards/entities_popup", "cards/devices_card", "cards/devices_popup", "more_pages", "blueprints"):
                (configs / folder).mkdir(parents=True, exist_ok=True)
        for file in copy.rglob("*.yaml"):
            raw = file.read_text(encoding="utf-8")
            new = PATTERN.sub(lambda m: TAGS[m.group(0)], raw)
            new = new.replace("/dwains-dashboard/", "/dwains-more/").replace("dwains-dashboard/configs/", "dwains-more/configs/")
            if new != raw:
                file.write_text(new, encoding="utf-8")
        if target.exists():
            raise RuntimeError("Dwains More directory appeared during clone")
        os.rename(copy, target)
    finally:
        shutil.rmtree(staging, ignore_errors=True)
