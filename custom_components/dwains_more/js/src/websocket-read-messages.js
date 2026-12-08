"use strict";

const READ_TYPES = Object.freeze({
  configuration: "dwains_more/configuration/get",
  navigation: "dwains_more/navigation/get",
  morePages: "dwains_more/more_pages/get",
  morePage: "dwains_more/more_page/get",
  blueprints: "dwains_more/get_blueprints",
  notifications: "dwains_more_notification/get",
  areas: "config/area_registry/list",
  devices: "config/device_registry/list",
  entities: "config/entity_registry/list",
  floors: "config/floor_registry/list",
});

const READ_MESSAGES = Object.freeze(
  Object.fromEntries(
    Object.entries(READ_TYPES).map(([key, type]) => [key, Object.freeze({ type })]),
  ),
);

module.exports = { READ_MESSAGES, READ_TYPES };
