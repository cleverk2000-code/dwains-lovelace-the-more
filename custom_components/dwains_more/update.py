from homeassistant.components.update import UpdateEntity
from .const import VERSION

async def async_setup_entry(hass, config_entry, async_add_entities):
    async_add_entities([DwainsMoreUpdate()])

class DwainsMoreUpdate(UpdateEntity):
    _attr_name = "Dwains More Version"
    _attr_unique_id = "dwains-more-version"
    _attr_installed_version = VERSION
    _attr_latest_version = VERSION
    _attr_release_url = "https://github.com/cleverk2000-code/dwains-lovelace-the-more"
    _attr_should_poll = False
