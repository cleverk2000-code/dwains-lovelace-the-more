'use strict';
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '../custom_components/dwains_dashboard/js');
const read = p => fs.readFileSync(path.join(root,p),'utf8');
const write = (p,s) => fs.writeFileSync(path.join(root,p),s);
function once(s,a,b) { const i=s.indexOf(a); if(i<0 || s.indexOf(a,i+a.length)>=0) throw Error('Expected exactly one anchor: '+a.slice(0,160)); return s.slice(0,i)+b+s.slice(i+a.length); }
// Keep the native HA drawer, sidebar, menu items and permissions. No preference changes.
const methods = `
    _moreConnect() {
      if (this._moreMedia) return;
      this._moreMedia = window.matchMedia('(orientation: landscape) and (min-width: 480px)');
      this._moreRoute = () => {
        if (!this.isConnected) return;
        const id = window.location.hash.slice(1);
        if (id && this.data?.some(item => item.area.area_id === id)) this.selectedArea = id;
        this.requestUpdate();
      };
      this._moreMediaChange = () => this._moreSyncDrawer();
      window.addEventListener('hashchange', this._moreRoute);
      this._moreMedia.addEventListener('change', this._moreMediaChange);
      this._moreSyncDrawer();
    }
    _moreFindMain() {
      let node = this;
      for (let depth = 0; node && depth < 40; depth++) {
        if (node.localName === 'home-assistant-main') return node;
        node = node.parentNode || node.getRootNode?.().host;
      }
    }
    _moreSyncDrawer() {
      if (!this._moreMedia?.matches || !this.isConnected) { this._moreRestoreDrawer(); return; }
      if (this._moreDrawer) {
        const { main } = this._moreDrawer;
        if (main.narrow || main.hass?.dockedSidebar === 'always_hidden' || main.hass?.kioskMode) this._moreRestoreDrawer();
        else return;
      }
      const main = this._moreFindMain();
      const drawer = main?.shadowRoot?.querySelector('ha-drawer');
      const sidebar = drawer?.querySelector('ha-sidebar');
      // Already native-modal, external app, older HA, or kiosk: leave HA in control.
      if (!drawer || !sidebar || main.narrow || main.hass?.dockedSidebar === 'always_hidden' || !('type' in drawer) || !('open' in drawer) || drawer.type ||
          main.hass?.auth?.external?.config?.hasSidebar || main.hass?.kioskMode) return;
      this._moreDrawer = { main, drawer, sidebar, type: drawer.type, open: drawer.open,
        narrow: sidebar.narrow, alwaysExpand: sidebar.alwaysExpand,
        sidebarWidth: drawer.style.getPropertyValue('--ha-sidebar-width'),
        sidebarWidthPriority: drawer.style.getPropertyPriority('--ha-sidebar-width') };
      this._moreMenuEvent = event => {
        if (!this._moreDrawer || !this._moreMedia?.matches) return;
        event.stopImmediatePropagation();
        drawer.open = event.detail?.open ?? !drawer.open;
      };
      this._moreDrawerClosed = () => { drawer.open = false; };
      main.addEventListener('hass-toggle-menu', this._moreMenuEvent, true);
      drawer.addEventListener('hass-drawer-closed', this._moreDrawerClosed);
      drawer.style.setProperty('--ha-sidebar-width', 'calc(256px + var(--safe-area-inset-left, 0px))');
      drawer.type = 'modal'; drawer.open = false;
      sidebar.narrow = true; sidebar.alwaysExpand = true;
    }
    _moreRestoreDrawer() {
      const saved = this._moreDrawer;
      if (!saved) return;
      this._moreDrawer = undefined;
      saved.main.removeEventListener('hass-toggle-menu', this._moreMenuEvent, true);
      saved.drawer.removeEventListener('hass-drawer-closed', this._moreDrawerClosed);
      if (saved.sidebarWidth) saved.drawer.style.setProperty('--ha-sidebar-width', saved.sidebarWidth, saved.sidebarWidthPriority);
      else saved.drawer.style.removeProperty('--ha-sidebar-width');
      const nativeModal = saved.main.narrow || saved.main.hass?.dockedSidebar === 'always_hidden' || saved.main.hass?.kioskMode;
      saved.drawer.open = false; saved.drawer.type = nativeModal ? 'modal' : saved.type;
      saved.sidebar.narrow = nativeModal || saved.narrow;
      saved.sidebar.alwaysExpand = nativeModal || saved.alwaysExpand;
    }
    _moreDisconnect() {
      this._moreRestoreDrawer();
      if (!this._moreMedia) return;
      this._moreMedia.removeEventListener('change', this._moreMediaChange);
      window.removeEventListener('hashchange', this._moreRoute);
      this._moreMedia = undefined;
    }
    _moreMenu() {
      this._moreSyncDrawer();
      this.dispatchEvent(new CustomEvent('hass-toggle-menu', { detail: { open: true }, bubbles: true, composed: true }));
    }
    _moreHome() {
      this._backButtonClick();
      this.requestUpdate();
    }
`;
const css = `
        /* DD_MORE_ROOM_POLISH_V1: normal-flow badges, no clipping at narrow widths. */
        .dd-dashboard-style-refresh .area-button.dd-more-room-card {
          display: grid !important; grid-template-columns: minmax(0,1fr) auto;
          align-items: start; gap: .3rem; height: auto !important; min-height: 10rem;
          box-sizing: border-box; padding: .65rem; overflow: visible;
        }
        .dd-more-room-card > .dd-more-room-main {
          display: grid !important; grid-template-rows: 3.5rem auto; align-content: start;
          height: auto; min-height: 0; min-width: 0; max-width: none !important;
          gap: .45rem;
        }
        .dd-more-room-card .dd-more-room-main > .ha-icon { width: 100%; height: 3.5rem; display: flex; align-items: center; justify-content: flex-start; }
        .dd-more-room-card .dd-more-room-main > .ha-icon > ha-icon { width: 3rem !important; height: 3rem !important; margin: 0 !important; }
        .dd-more-room-card h3 { margin: 0 0 .2rem !important; overflow-wrap: anywhere; }
        .dd-more-room-card .sensors { display: block !important; max-height: none !important; overflow: visible !important; white-space: normal; font-size: .85rem !important; }
        .dd-more-room-card .info, .dd-more-room-card .info.room-aqi-info {
          position: static !important; inset: auto !important; display: grid !important;
          grid-template-columns: minmax(0, max-content); grid-auto-rows: minmax(1.35rem,auto);
          align-content: start; align-items: center; justify-items: end;
          height: auto !important; min-height: 0; max-height: none !important;
          gap: .12rem; overflow: visible !important; min-width: 0; margin: 0; padding: 0;
        }
        .dd-more-room-card .info > *, .dd-more-room-card .room-fan-aqi-pair > * { margin: 0 !important; }
        .dd-more-room-card .info .info-badge { box-sizing: border-box; min-height: 1.35rem !important; min-width: 1.6rem !important; padding: .05rem .14rem !important; white-space: nowrap; justify-content: flex-end; gap: .1rem; line-height: 1; }
        .dd-more-room-card .info .info-badge ha-icon { width: 1.2rem !important; height: 1.2rem !important; margin: 0 !important; flex: none; }
        .dd-more-room-card .info .room-aqi-badge { justify-content: center; }
        .dd-more-room-card .info .room-fan-aqi-pair { display: contents; }
        .dd-more-room-card .info br { display: none !important; }
        .dd-overview-grid > [data-area-id] { min-width: 0; display: flex; flex-direction: column; }
        .dd-overview-grid > [data-area-id] > .dd-more-room-card { flex: 1; }
        .dd-more-portrait-nav { display: none; }
        @media (orientation: landscape) and (min-width: 480px) {
          .dd-more-selected #areas > .flex:first-child { display: none; }
          .dd-more-selected .dd-more-room-controls { margin: 0 0 .4rem; background: var(--primary-background-color); }
          .dd-more-selected .dd-more-overview { padding-top: 0; }
          .dd-dashboard-style-refresh .dd-more-selected .dd-more-room-card { min-height: 5.8rem; padding: .45rem; gap: .2rem; }
          .dd-more-selected .dd-more-room-card > .dd-more-room-main { grid-template-rows: 1.9rem auto; gap: .2rem; min-height: 0; }
          .dd-more-selected .dd-more-room-main > .ha-icon { height: 1.9rem; }
          .dd-more-selected .dd-more-room-main > .ha-icon > ha-icon { height: 1.65rem !important; width: 1.65rem !important; }
          .dd-more-selected .dd-more-room-card .info, .dd-more-selected .dd-more-room-card .info.room-aqi-info { grid-template-columns: repeat(2,minmax(0,max-content)); }
          .dd-more-selected .dd-more-room-card .sensors { font-size: .75rem !important; }
        }
        @media (orientation: portrait), (max-width: 479px) {
          .dd-more-selected > .dd-more-overview { display: none !important; }
          .dd-more-selected > .dd-more-detail { display: block !important; width: 100% !important; box-sizing: border-box; }
          .dd-more-selected .dd-more-portrait-nav {
            display: flex; gap: .25rem; overflow-x: auto; overscroll-behavior-x: contain;
            scrollbar-width: none; padding: .25rem 0 .5rem; margin: 0 0 .35rem;
            position: sticky; top: 0; z-index: 10; background: var(--primary-background-color);
          }
          .dd-more-portrait-nav::-webkit-scrollbar { display: none; }
          .dd-more-portrait-nav button { flex: 0 0 4.2rem; min-width: 0; min-height: 3.8rem; border: 0;
            background: transparent; border-radius: .65rem; color: var(--secondary-text-color);
            display: grid; grid-template-rows: 1.75rem auto; justify-items: center; align-items: center;
            gap: .2rem; padding: .35rem .15rem; font: inherit; font-size: .7rem; cursor: pointer;
          }
          .dd-more-portrait-nav button ha-icon { --mdc-icon-size: 1.65rem; color: var(--primary-color); }
          .dd-more-portrait-nav button span { width: 100%; text-align: center; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
          .dd-more-portrait-nav button[aria-current="true"] { color: var(--primary-color); background: var(--secondary-background-color); box-shadow: inset 0 0 0 1px var(--primary-color); }
          .dd-more-portrait-nav button:focus-visible { outline: 2px solid var(--primary-color); outline-offset: -2px; }
        }

        /* DD_MORE_LANDSCAPE_V1 DD_MORE_MOBILE_V2: preserve the native room cards and detail editors. */
        .dd-more-room-controls { display: none; }
        @media (orientation: landscape) and (min-width: 480px) {
          .dd-homepage-columns.flex { display: grid !important; grid-template-columns: minmax(0,1fr) minmax(0,0fr); align-items: start; transition: grid-template-columns 280ms ease; width: 100%; min-width: 0; }
          .dd-homepage-columns > .dd-more-overview { display: block !important; width: 100% !important; min-width: 0; }
          .dd-homepage-columns > .dd-more-detail { display: none !important; min-width: 0; width: 100% !important; }
          .dd-homepage-columns.dd-more-selected { grid-template-columns: clamp(145px,29%,280px) minmax(0,1fr) !important; }
          .dd-more-selected > .dd-more-overview { position: sticky; top: 0; max-height: calc(100dvh - 3.5rem - env(safe-area-inset-bottom)); overflow: auto; overscroll-behavior: contain; padding: .5rem .625rem; }
          .dd-more-selected > .dd-more-detail { display: block !important; min-width: 0; max-width: 100%; padding: .5rem .5rem; animation: dd-more-reveal 280ms ease both; }
          .dd-more-selected .dd-area-view.block { animation: dd-more-reveal 220ms ease both; }
          .dd-more-selected .dd-more-home-summary { display: none; }
          .dd-more-selected .dd-more-room-controls { display: flex; align-items: center; justify-content: space-evenly; position: sticky; top: 0; z-index: 5; padding: .3rem; gap: .5rem; background: var(--primary-background-color); }
          .dd-more-room-controls button { display: grid; place-items: center; min-height: 40px; min-width: 40px; flex: 1; border: 0; border-radius: var(--ha-card-border-radius,8px); color: var(--primary-color); background: var(--ha-card-background,var(--card-background-color)); cursor: pointer; font: inherit; font-size: .75rem; }
          .dd-more-room-controls button:focus-visible { outline: 2px solid var(--primary-color); }
          .dd-more-room-controls ha-icon { --mdc-icon-size: 24px; }
          .dd-more-selected .dd-overview-grid { grid-template-columns: minmax(0,1fr) !important; gap: .35rem; }
          .dd-homepage-columns:not(.dd-more-selected) .dd-overview-grid { grid-template-columns: repeat(auto-fit,minmax(min(100%,145px),1fr)) !important; }
          .dd-more-selected #areas { margin-top: .25rem; }
          .dd-more-selected #areas > .flex:first-child { margin-bottom: .25rem; }
          .dd-more-selected .dd-more-detail .dd-area-view { min-width: 0; max-width: 100%; }
          .dd-more-selected .dd-more-detail .area-view-entity-sortable { min-width: 0; }
          .dd-more-selected .dd-overview-grid .area-button { min-height: 5.25rem; height: auto; padding: .45rem; }
          .dd-more-selected .area-button > .h-full { min-height: 4.5rem; max-width: 76%; }
          .dd-more-selected .area-button > .h-full .ha-icon ha-icon { width: 2rem; height: 2rem; }
          .dd-more-selected .area-button h3 { font-size: 1rem; }
          .dd-more-selected .area-button .sensors { font-size: .8rem; }
          .dd-more-selected .area-button.dd-more-current { outline: 2px solid var(--primary-color); outline-offset: -2px; }
          .dd-more-back { display: none !important; }
        }
        /* DD_MORE_NAV_SURFACE_V1: use the identical surface and radius as the detail header. */
        .dd-dashboard-style-refresh .dd-more-room-controls,
        .dd-dashboard-style-refresh .dd-more-portrait-nav {
          background: var(--dd-subtle-surface, var(--ha-card-background, var(--card-background-color))) !important;
          border-radius: var(--dd-subtle-radius,16px);
          box-shadow: var(--dd-subtle-shadow,none);
          box-sizing: border-box;
        }
        .dd-dashboard-style-refresh .dd-more-room-controls button {
          color: var(--primary-text-color) !important;
          background: transparent !important;
          border-radius: var(--dd-subtle-radius-small,12px);
        }
        .dd-dashboard-style-refresh .dd-more-room-controls button ha-icon {
          color: var(--primary-text-color) !important;
        }
        .dd-dashboard-style-refresh .dd-more-room-controls button:hover,
        .dd-dashboard-style-refresh .dd-more-room-controls button:active {
          background: color-mix(in srgb,var(--primary-text-color) 8%,transparent) !important;
        }
        @media (orientation: landscape) and (min-width: 480px) {
          .dd-homepage-columns.dd-more-selected > .dd-more-overview {
            display: flex !important; flex-direction: column; overflow: hidden;
            min-height: 0; gap: .4rem; padding-top: .5rem;
          }
          .dd-more-selected .dd-more-room-controls {
            position: relative !important; top: auto !important;
            flex: 0 0 auto; margin: 0; padding: .3rem; gap: .25rem;
          }
          .dd-more-selected .dd-more-overview > #areas {
            flex: 1 1 auto; min-height: 0; overflow-y: auto; overflow-x: hidden;
            overscroll-behavior-y: contain; margin: 0; scrollbar-width: thin;
          }
        }
        @media (orientation: portrait), (max-width: 479px) {
          .dd-dashboard-style-refresh .dd-more-portrait-nav {
            padding: .35rem; gap: .25rem; margin-bottom: .55rem;
          }
          .dd-more-portrait-nav button { border-radius: var(--dd-subtle-radius-small,12px); }
          .dd-dashboard-style-refresh .dd-more-portrait-nav button[aria-current="true"] {
            background: color-mix(in srgb,var(--primary-color) 12%,var(--dd-subtle-surface)) !important;
          }
        }
        @keyframes dd-more-reveal { from { opacity: .4; transform: translateX(8px); } to { opacity: 1; transform: translateX(0); } }
        @media (prefers-reduced-motion: reduce) { .dd-homepage-columns, .dd-more-detail, .dd-area-view.block { transition: none !important; animation: none !important; } }
`;
const controls = '<div class="dd-more-room-controls"><button type="button" @click=${this._moreHome} aria-label="홈"><ha-icon icon="mdi:home"></ha-icon><span>홈</span></button><button type="button" @click=${this._moreMenu} aria-label="대시보드 메뉴"><ha-icon icon="mdi:menu"></ha-icon><span>대시보드</span></button></div>';
const selected = '${window.location.hash && this.data.some(item => item.area.area_id === window.location.hash.slice(1)) ? "dd-more-selected" : ""}';
const source = 'src/dwains-homepage-card.js';
const bundle = 'dwains-dashboard.js';
function patchHomepage(s,compiled) {
  if (compiled) {
    const a = 'async connectedCallback(){super.connectedCallback(),this._subscriptions.connect(),this._timers.connect(),await this._startIfReady()}';
    // The homepage is the occurrence adjacent to its unique lifecycle teardown.
    const i = s.indexOf('Error starting homepage card:');
    const j = s.lastIndexOf(a,i); if(i<0 || j<0) throw Error('homepage lifecycle missing');
    s = s.slice(0,j)+methods+a.replace('await this._startIfReady()','this._moreConnect(),await this._startIfReady()')+s.slice(j+a.length);
    s = once(s,'disconnectedCallback(){super.disconnectedCallback(),this._destroyRoomSortables(),','disconnectedCallback(){super.disconnectedCallback(),this._moreDisconnect(),this._destroyRoomSortables(),');
  } else {
    s = once(s,'async connectedCallback(){',methods+'async connectedCallback(){');
    s = once(s,'this._timers.connect();\n\n\t      await this._startIfReady();','this._timers.connect();\n      this._moreConnect();\n\n\t      await this._startIfReady();');
    s = once(s,'super.disconnectedCallback();\n          this._destroyRoomSortables();','super.disconnectedCallback();\n          this._moreDisconnect();\n          this._destroyRoomSortables();');
  }
  s = once(s,'dd-homepage-columns flex flex-wrap','dd-homepage-columns flex flex-wrap '+selected);
  const i = s.indexOf('dd-homepage-columns flex flex-wrap');
  const j = s.indexOf('<div class="w-full ',i);
  const k = s.indexOf('<div class="w-full ',s.indexOf('${this._renderAreaButtons(this.data)}',j));
  if (i<0||j<0||k<0) throw Error('homepage columns missing');
  s = s.slice(0,k)+s.slice(k).replace('<div class="w-full ','<div class="dd-more-detail w-full ');
  s = s.slice(0,j)+s.slice(j).replace('<div class="w-full ','<div class="dd-more-overview w-full ');
  s = once(s,'<div class="dd-homepage-status mb-2">',controls+'<div class="dd-more-home-summary"><div class="dd-homepage-status mb-2">');
  s = once(s,'${this._renderFavorites()}\n\n                <div id="areas"','${this._renderFavorites()}</div>\n\n                <div id="areas"');
  const b = s.indexOf('<div class="sticky z-30 bottom-0 ',s.indexOf('dd-more-detail w-full'));
  if(b<0) throw Error('homepage back button missing');
  s = s.slice(0,b)+s.slice(b).replace('sticky z-30 bottom-0 ','dd-more-back sticky z-30 bottom-0 ');
  const card = 'class="flex justify-between h-44 p-3 area-button ';
  s = once(s,card,card+(compiled?'${window.location.hash.slice(1)===e.area.area_id?"dd-more-current":""} ':'${window.location.hash.slice(1)===data.area.area_id?"dd-more-current":""} '));
  // Give the existing room-card markup explicit layout hooks without changing any badges or callbacks.
  const ci=s.indexOf('class="flex justify-between h-44 p-3 area-button ');
  if(ci<0)throw Error('room card anchor missing');
  const mi=s.indexOf('class="h-full flex flex-wrap content-between"',ci);
  if(mi<0)throw Error('room main anchor missing');
  s=s.slice(0,mi)+s.slice(mi).replace('class="h-full flex flex-wrap content-between"','class="dd-more-room-main h-full flex flex-wrap content-between"');
  s=once(s,'class="flex justify-between h-44 p-3 area-button ','class="flex justify-between h-44 p-3 area-button dd-more-room-card ');
  // Render the same configured room icons, without status badges, in the portrait room switcher.
  const tag=compiled?'n.qy':'html';
  const strip='<nav class="dd-more-portrait-nav" aria-label="방 선택">${this.data.map(item => '+tag+'`<button type="button" data-area-id=${item.area.area_id} aria-current=${window.location.hash.slice(1)===item.area.area_id?"true":"false"} @click=${this._handleAreaClick} title=${item.area.name}><ha-icon .hass=${this._hass} .icon=${this.configuration.areas?.[item.area.area_id]?.icon || item.area.icon || "mdi:texture-box"}></ha-icon><span>${item.area.name}</span></button>`)}</nav>';
  const detail=s.indexOf('dd-more-detail w-full');
  const list=compiled?'${this.data.map(e=>this._renderAreaView(e))}':'${this.data.map((i) => this._renderAreaView(i))}';
  const li=s.indexOf(list,detail);
  if(li<0)throw Error('detail list anchor missing');
  s=s.slice(0,li)+strip+s.slice(li);
  const style = '        .dd-overview-grid {';
  const si=s.indexOf(style,s.indexOf('dd-more-back sticky')); if(si<0) throw Error('homepage CSS missing');
  s=s.slice(0,si)+css+s.slice(si);
  return s;
}
const navCss = '\n        @media (orientation: landscape) and (min-width: 480px) { .toggle-sidebar.dd-more-home-menu { display: block; } }\n';
function patchNav(s,compiled) {
  const cls = compiled ? 'class="toggle-sidebar sidebar-${this._hass.dockedSidebar}"' : 'class="toggle-sidebar sidebar-${this._hass.dockedSidebar}"';
  s=once(s,cls,'class="toggle-sidebar sidebar-${this._hass.dockedSidebar} ${window.location.pathname === "/dwains-dashboard/home" ? "dd-more-home-menu" : ""}"');
  return once(s,'.sidebar-always_hidden {',navCss+'.sidebar-always_hidden {');
}
const src = patchHomepage(read(source),false);
const nav = patchNav(read('src/dwains-navigation-card.js'),false);
const deployed = patchNav(patchHomepage(read(bundle),true),true);
new vm.Script(deployed);
for (const s of [src,deployed]) for (const marker of ['DD_MORE_LANDSCAPE_V1','dd-more-room-controls','hass-toggle-menu','dd-more-current','this._moreDisconnect()','this._renderAreaButtons(this.data)']) if (!s.includes(marker)) throw Error('Missing '+marker);
write(source,src); write('src/dwains-navigation-card.js',nav); write(bundle,deployed);
// Runtime-level regression checks for the drawer owner using a mocked HA host.
const assert = require('node:assert/strict');
const ownerProto = new vm.Script('class Owner {' + methods + '}; Owner.prototype').runInNewContext();
const listeners = new Map();
const props = new Map();
const drawer = { type:'', open:false, style: {
  getPropertyValue:key=>props.get(key)||'', getPropertyPriority:()=>'', setProperty:(key,value)=>props.set(key,value), removeProperty:key=>props.delete(key)
}, querySelector:()=>sidebar, addEventListener:(type,fn)=>listeners.set(type,fn), removeEventListener:type=>listeners.delete(type) };
const sidebar = { narrow:false, alwaysExpand:false };
const main = { narrow:false, hass:{dockedSidebar:'auto'}, shadowRoot:{querySelector:()=>drawer}, addEventListener:(type,fn)=>listeners.set(type,fn), removeEventListener:type=>listeners.delete(type) };
const owner = Object.assign(Object.create(ownerProto), { _moreMedia:{matches:true}, isConnected:true, _moreFindMain:()=>main });
owner._moreSyncDrawer();
assert.equal(drawer.type,'modal'); assert.equal(sidebar.narrow,true); assert.equal(drawer.open,false);
assert.ok(props.get('--ha-sidebar-width').includes('256px'));
listeners.get('hass-toggle-menu')({detail:{open:true},stopImmediatePropagation(){}});
assert.equal(drawer.open,true);
listeners.get('hass-drawer-closed')(); assert.equal(drawer.open,false);
owner._moreRestoreDrawer();
assert.equal(drawer.type,''); assert.equal(sidebar.narrow,false); assert.equal(listeners.size,0); assert.equal(props.size,0);
owner._moreSyncDrawer(); main.narrow=true; owner._moreRestoreDrawer();
assert.equal(drawer.type,'modal'); assert.equal(sidebar.narrow,true);
main.narrow=false; drawer.type=''; sidebar.narrow=false; sidebar.alwaysExpand=false;
owner._moreMedia.matches=false; owner._moreSyncDrawer(); assert.equal(drawer.type,'');
console.log('Dwains More: native drawer open/close, rotation and restoration mock tests passed.');
const component = path.resolve(root,'..');
const manifestPath = path.join(component,'manifest.json');
const manifest=JSON.parse(fs.readFileSync(manifestPath,'utf8')); manifest.version='3.11.0';
fs.writeFileSync(manifestPath,JSON.stringify(manifest,null,2)+'\n');
const constPath=path.join(component,'const.py');
fs.writeFileSync(constPath,once(fs.readFileSync(constPath,'utf8'),'VERSION = "3.10.3"','VERSION = "3.11.0"'));
console.log('Dwains More: source and deployed bundle patched and bundle syntax validated.');
