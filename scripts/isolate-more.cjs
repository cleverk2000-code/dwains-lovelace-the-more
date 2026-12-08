'use strict';
const fs=require('node:fs'), path=require('node:path'), vm=require('node:vm'), crypto=require('node:crypto');
const root=path.resolve(__dirname,'../custom_components');
const src=path.join(root,'dwains_dashboard'), dst=path.join(root,'dwains_more');
const tags=['dwains-blueprint-card-editor','dwains-card-picker','dwains-card-config-editor','dwains-card-preview','dwains-dashboard-layout','dwainsboard-navigation-card','dwains-blueprint-card','dwains-create-custom-card-card','dwains-edit-area-button-card','dwains-edit-device-button-card','dwains-edit-device-card-card','dwains-edit-device-popup-card','dwains-edit-entity-card','dwains-edit-entity-card-card','dwains-edit-entity-popup-card','dwains-edit-more-page-card','dwains-flexbox-card','dwains-heading-card','dwains-house-information-card','dwains-house-information-more-info-card','dwains-notification-card','homepage-card','devices-card','more-page-card','more-pages-card','dd-lazy-card','card-tools-popup'];
const replacements=Object.fromEntries(tags.map(x=>[x,'ddmore-'+x]));
function transform(s){
  s=s.replace(/dwains_dashboard/g,'dwains_more');
  s=s.replace(/dwains-dashboard(?![a-z0-9-])/g,'dwains-more');
  s=s.replace(/dwains-more(?=\.js(?:\b|$))/g,'dwains-dashboard');
  const re=new RegExp('(?<![a-z0-9_-])(?<!\\./)('+tags.sort((a,b)=>b.length-a.length).join('|')+')(?![a-z0-9_-]|\\.js)','g');
  return s.replace(re,m=>replacements[m]).replace(/startsWith\((["'])dwains-\1\)/g,(_,quote)=>'startsWith('+quote+'ddmore-'+quote+')').replaceAll('dwains-dashboard-runtime-ready','dwains-more-runtime-ready').replaceAll('dwains-dashboard-more-page-saved','dwains-more-more-page-saved').replaceAll('dwains-dashboard-more-page-metadata-changed','dwains-more-more-page-metadata-changed');
}
fs.rmSync(dst,{recursive:true,force:true}); fs.cpSync(src,dst,{recursive:true});
// Bundle the original Dwains brand artwork locally for HA 2026.3+.
fs.cpSync(path.resolve(__dirname,'../assets/dwains-brand'),path.join(dst,'brand'),{recursive:true});
for(const name of ["icon.png","icon@2x.png","logo.png","logo@2x.png","dark_logo.png","dark_logo@2x.png"]){const bytes=fs.readFileSync(path.join(dst,'brand',name));if(bytes.subarray(0,8).toString('hex')!=='89504e470d0a1a0a')throw Error('Invalid brand PNG: '+name);}

function walk(dir){return fs.readdirSync(dir,{withFileTypes:true}).flatMap(e=>e.isDirectory()?walk(path.join(dir,e.name)):[path.join(dir,e.name)]);}
for(const file of walk(dst)){
  if(file.endsWith('.map')){fs.unlinkSync(file);continue;}
  if(!/\.(py|json|js|yaml|txt)$/.test(file)||file.endsWith('LICENSE.txt'))continue;
  fs.writeFileSync(file,transform(fs.readFileSync(file,'utf8')));
}
const manifestPath=path.join(dst,'manifest.json');
const manifest=JSON.parse(fs.readFileSync(manifestPath,'utf8'));
manifest.domain='dwains_more'; manifest.name='Dwains More'; manifest.version='3.12.8';
manifest.documentation='https://github.com/cleverk2000-code/dwains-lovelace-the-more';
manifest.issue_tracker=manifest.documentation+'/issues';
fs.writeFileSync(manifestPath,JSON.stringify(manifest,null,2)+'\n');
const constPath=path.join(dst,'const.py');
let c=fs.readFileSync(constPath,'utf8').replace('VERSION = "3.11.0"','VERSION = "3.12.8"');
const setupPath=path.join(dst,'__init__.py');
let setup=fs.readFileSync(setupPath,'utf8');
setup=setup.replace('import logging','import logging\nfrom .clone_layout import clone_layout_once');
setup=setup.replace('await process_yaml(hass, config_entry)','await hass.async_add_executor_job(clone_layout_once, hass.config.path("dwains-dashboard"), hass.config.path("dwains-more"))\n        await process_yaml(hass, config_entry)');
if(!setup.includes('clone_layout_once, hass.config.path("dwains-dashboard")'))throw Error('setup anchor not found');
fs.writeFileSync(setupPath,setup);
const cloneCode=[
'"""Initialize an independent layout, optionally migrating DD3 once."""',
'from pathlib import Path',
'import os, shutil, tempfile, re, json',
'TAGS = '+JSON.stringify(replacements),
'PATTERN = re.compile(r"(?<![a-z0-9_-])(?<!\\./)(" + "|".join(re.escape(k) for k in sorted(TAGS, key=len, reverse=True)) + r")(?![a-z0-9_-]|\\.js)")',
'',
'def clone_layout_once(source, target):',
'    source, target = Path(source), Path(target)',
'    if target.exists():',
'        if not (target / "configs").is_dir():',
'            raise RuntimeError("Dwains More directory exists but configs are missing")',
'        return',
'    staging = Path(tempfile.mkdtemp(prefix=".dwains-more-", dir=target.parent))',
'    try:',
'        copy = staging / "data"',
'        if (source / "configs").is_dir():',
'            shutil.copytree(source, copy, symlinks=False)',
'        else:',
'            configs = copy / "configs"',
'            configs.mkdir(parents=True)',
'            for name in ("areas", "entities", "devices", "settings"):',
'                (configs / (name + ".yaml")).write_text("{}\\n", encoding="utf-8")',
'            for folder in ("cards/areas", "cards/devices", "cards/entities", "cards/entities_popup", "cards/devices_card", "cards/devices_popup", "more_pages", "blueprints"):',
'                (configs / folder).mkdir(parents=True, exist_ok=True)',
'        for file in copy.rglob("*.yaml"):',
'            raw = file.read_text(encoding="utf-8")',
'            new = PATTERN.sub(lambda m: TAGS[m.group(0)], raw)',
'            new = new.replace("/dwains-dashboard/", "/dwains-more/").replace("dwains-dashboard/configs/", "dwains-more/configs/")',
'            if new != raw:',
'                file.write_text(new, encoding="utf-8")',
'        if target.exists():',
'            raise RuntimeError("Dwains More directory appeared during clone")',
'        os.rename(copy, target)',
'    finally:',
'        shutil.rmtree(staging, ignore_errors=True)',
''
].join('\n');
fs.writeFileSync(path.join(dst,'clone_layout.py'),cloneCode);
const dashboardPath=path.join(dst,'load_dashboard.py');
fs.writeFileSync(dashboardPath,fs.readFileSync(dashboardPath,'utf8').replace('sidepanel_title = "Dwains Dashboard"','sidepanel_title = "Dwains More"'));
const updatePath=path.join(dst,'update.py');
fs.writeFileSync(updatePath, 'from homeassistant.components.update import UpdateEntity\nfrom .const import VERSION\n\nasync def async_setup_entry(hass, config_entry, async_add_entities):\n    async_add_entities([DwainsMoreUpdate()])\n\nclass DwainsMoreUpdate(UpdateEntity):\n    _attr_name = "Dwains More Version"\n    _attr_unique_id = "dwains-more-version"\n    _attr_installed_version = VERSION\n    _attr_latest_version = VERSION\n    _attr_release_url = "https://github.com/cleverk2000-code/dwains-lovelace-the-more"\n    _attr_should_poll = False\n');
const loader=path.join(dst,'js/dwains-dashboard-loader.js');
let l=fs.readFileSync(loader,'utf8');
l=l.replace('  load();\n  window.addEventListener("location-changed", load);\n  window.addEventListener("popstate", load);', '  let wasMore = isDwainsRoute();\n  const routeChanged = () => { const now = isDwainsRoute(); if (now !== wasMore) { wasMore = now; window.location.reload(); return; } load(); };\n  load();\n  window.addEventListener("location-changed", routeChanged);\n  window.addEventListener("popstate", routeChanged);');
if(!l.includes('let wasMore'))throw Error('loader hook missing');
fs.writeFileSync(loader,l);
// More-only bottom navigation. Preserve original DD3 viewport tests and behavior.
function edit(relative,fn){const p=path.join(dst,relative);const before=fs.readFileSync(p,'utf8');const after=fn(before);if(before===after)throw Error('No patch applied: '+relative);fs.writeFileSync(p,after);}
function exact(s,a,b){if(s.split(a).length!==2)throw Error('Bottom nav anchor missing or duplicate: '+a.slice(0,100));return s.replace(a,()=>b);}
const bottomCss='/* DD_MORE_BOTTOM_NAV_V1 */ :host(:not([mobile-navigation])) #dwains_navigation{position:fixed;left:var(--dd-more-nav-left,0px);right:var(--dd-more-nav-right,0px);top:auto;bottom:0;z-index:30;padding-bottom:env(safe-area-inset-bottom,0px);background:var(--ha-card-background,var(--card-background-color))} :host(:not([mobile-navigation])) #dwains_more{padding-top:1px;padding-bottom:calc(var(--dd-more-nav-height,5rem) + .5rem)}';
function removeRoomControls(s){
  const re=/<div class="dd-more-room-controls"><button[\s\S]*?<\/button><\/div>/g;
  if([...s.matchAll(re)].length!==1)throw Error('Duplicate room controls markup anchor missing');
  return s.replace(re,'');
}
edit('js/src/dwains-homepage-card.js',removeRoomControls);
edit('js/dwains-dashboard-layout.js',s=>exact(s,'env(safe-area-inset-bottom))}";','env(safe-area-inset-bottom))}" + '+JSON.stringify(bottomCss)+';'));
edit('js/src/dwains-dashboard-layout.js',s=>exact(s,'    \u0060;\n  }\n\n  render()',bottomCss+'\n    \u0060;\n  }\n\n  render()'));
const boundsSource=String.raw`  if (layout?.getBoundingClientRect && wrapper?.getBoundingClientRect) {
    const box = layout.getBoundingClientRect();
    layout.style.setProperty("--dd-more-nav-left", Math.max(0,box.left)+"px");
    layout.style.setProperty("--dd-more-nav-right", Math.max(0,window.innerWidth-box.right)+"px");
    layout.style.setProperty("--dd-more-nav-height", wrapper.offsetHeight+"px");
  }
`;
edit('js/src/visual-viewport-navigation.js',s=>{
  s=exact(s,'  setBooleanAttribute(layout, "mobile-navigation", state.mobile);','  setBooleanAttribute(layout, "mobile-navigation", state.mobile);\n'+boundsSource);
  s=exact(s,'    this._listeners.connect();\n    this.refresh();','    this._listeners.connect();\n    const layout=target?.getRootNode?.()?.host;\n    if (this._window.ResizeObserver && layout?.localName==="ddmore-dwains-dashboard-layout") { this._resizeObserver=new this._window.ResizeObserver(this._scheduleRefresh); this._resizeObserver.observe(layout); if(target.parentElement)this._resizeObserver.observe(target.parentElement); }\n    this.refresh();');
  return exact(s,'    this._listeners.disconnect();','    this._resizeObserver?.disconnect(); this._resizeObserver=undefined;\n    this._listeners.disconnect();');
});
edit('js/dwains-dashboard.js',s=>{
  s=removeRoomControls(s);
  s=exact(s,'      }\n    \u0060}render(){return a.qy\u0060\n      <div id="dwains_navigation">','      }\n'+bottomCss+'\n    \u0060}render(){return a.qy\u0060\n      <div id="dwains_navigation">');
  s=exact(s,'n(a,"mobile-navigation",t.mobile),t.compensate','n(a,"mobile-navigation",t.mobile),a?.getBoundingClientRect&&r?.getBoundingClientRect&&(()=>{const b=a.getBoundingClientRect();a.style.setProperty("--dd-more-nav-left",Math.max(0,b.left)+"px");a.style.setProperty("--dd-more-nav-right",Math.max(0,window.innerWidth-b.right)+"px");a.style.setProperty("--dd-more-nav-height",r.offsetHeight+"px")})(),t.compensate');
  s=exact(s,'this._listeners.connect(),this.refresh()}refresh(){this._target&&s(this._target,o(this._window,this._document))}','this._listeners.connect(),(()=>{const a=e?.getRootNode?.()?.host;if(this._window.ResizeObserver&&a?.localName==="ddmore-dwains-dashboard-layout"){this._resizeObserver=new this._window.ResizeObserver(this._scheduleRefresh);this._resizeObserver.observe(a);e.parentElement&&this._resizeObserver.observe(e.parentElement)}})(),this.refresh()}refresh(){this._target&&s(this._target,o(this._window,this._document))}');
  return exact(s,'this._listeners.disconnect(),this._target&&s(this._target,{mobile:!1','this._resizeObserver?.disconnect(),this._resizeObserver=void 0,this._listeners.disconnect(),this._target&&s(this._target,{mobile:!1');
});
console.log('Bottom navigation applied to preload, source and production bundle; duplicate controls removed.');

// Portrait room names use the same readable theme foreground as entity labels.
const portraitTextCss = '/* DD_MORE_PORTRAIT_TEXT_V1 */ @media (orientation: portrait), (max-width: 479px) { .dd-dashboard-style-refresh .dd-more-portrait-nav button { flex: 0 0 auto; min-width: 4.4rem; padding-inline: .45rem; font-size: .9rem; color: var(--primary-text-color) !important; } .dd-dashboard-style-refresh .dd-more-portrait-nav button span { color: var(--primary-text-color) !important; font-size: .9rem; font-weight: 500; line-height: 1.3; overflow: visible; text-overflow: clip; } .dd-dashboard-style-refresh .dd-more-portrait-nav button[aria-current="true"] { color: var(--primary-text-color) !important; } }';
for (const file of ['js/src/dwains-homepage-card.js','js/dwains-dashboard.js']) {
  edit(file,s=>exact(s,'        @keyframes dd-more-reveal',portraitTextCss+'\n        @keyframes dd-more-reveal'));
}

// Equal-height sidebar room cards with fixed badge start and natural horizontal wrapping.
const roomSidebarCss = '/* DD_MORE_EQUAL_ROOMS_V1 DD_MORE_BADGE_WIDTH_V2 */ @media (orientation: landscape) and (min-width: 480px) { .dd-dashboard-style-refresh .dd-more-selected .dd-overview-grid { grid-auto-rows: 1fr; align-items: stretch; } .dd-dashboard-style-refresh .dd-more-selected .dd-overview-grid > [data-area-id] { min-width: 0; min-height: 0; align-self: stretch; } .dd-dashboard-style-refresh .dd-more-selected .dd-overview-grid > [data-area-id] > .dd-more-room-card { flex: 1 0 auto; width: 100%; } .dd-dashboard-style-refresh .dd-more-selected .area-button.dd-more-room-card { grid-template-columns: minmax(0, 40%) minmax(0,1fr) !important; align-items: start; column-gap: .35rem; height: auto !important; } .dd-dashboard-style-refresh .dd-more-selected .dd-more-room-card > .dd-more-room-main { width: 100%; min-width: 0; } .dd-dashboard-style-refresh .dd-more-selected .dd-more-room-card > .info, .dd-dashboard-style-refresh .dd-more-selected .dd-more-room-card > .info.room-aqi-info { display: flex !important; flex-flow: row wrap; align-content: flex-start; align-items: flex-start; justify-content: flex-start; justify-self: stretch; align-self: start; grid-row: auto; grid-column: 2; width: 100%; min-width: 0; gap: .16rem; } .dd-dashboard-style-refresh .dd-more-selected .dd-more-room-card .info .info-badge, .dd-dashboard-style-refresh .dd-more-selected .dd-more-room-card .info .room-fan-aqi-pair > .info-badge { flex: 0 0 auto !important; width: max-content !important; min-width: 1.75rem !important; max-width: 100% !important; justify-content: center; } .dd-dashboard-style-refresh .dd-more-selected .dd-more-room-card .info .room-fan-aqi-pair { display: contents !important; } .dd-dashboard-style-refresh .dd-more-selected .dd-more-room-card .info br { display: none !important; } }';
for (const file of ['js/src/dwains-homepage-card.js','js/dwains-dashboard.js']) {
  edit(file,s=>exact(s,'        @keyframes dd-more-reveal',roomSidebarCss+'\n        @keyframes dd-more-reveal'));
}

// Shared native sidebar for every More tab.
const sidebarMethods = "\n  _moreSidebarSync() {\n    const key=Symbol.for(\"dwains-more.sidebar-owner\");\n    const route=()=>/^\\/dwains-more(?:\\/|$)/.test(window.location.pathname);\n    let state=window[key];\n    if(!this.isConnected||!route()){if(state?.owner===this)state.release();return;}\n    let main=this;\n    for(let depth=0;main&&depth<40;depth++){if(main.localName===\"home-assistant-main\")break;main=main.parentNode||main.getRootNode?.().host;}\n    if(main?.localName!==\"home-assistant-main\")return;\n    const drawer=main.shadowRoot?.querySelector(\"ha-drawer\"),sidebar=drawer?.querySelector(\"ha-sidebar\");\n    const native=()=>main.narrow||main.hass?.dockedSidebar===\"always_hidden\"||main.hass?.kioskMode||main.hass?.auth?.external?.config?.hasSidebar;\n    if(state&&(state.main!==main||state.drawer!==drawer||native())){state.release();state=undefined;}\n    if(!drawer||!sidebar||native()||!(\"type\" in drawer)||!(\"open\" in drawer))return;\n    if(state){state.owner=this;state.sync();return;}\n    if(drawer.type===\"modal\")return;\n    const saved={width:drawer.style.getPropertyValue(\"--ha-sidebar-width\"),priority:drawer.style.getPropertyPriority(\"--ha-sidebar-width\"),type:drawer.type,narrow:sidebar.narrow,expand:sidebar.alwaysExpand};\n    state={owner:this,main,drawer,path:window.location.pathname,open:false};\n    const sync=()=>{\n      if(window[key]!==state)return;\n      if(!route()||native()){state.release();return;}\n      if(drawer.type!==\"modal\")drawer.type=\"modal\";\n      if(drawer.open!==state.open)drawer.open=state.open;\n      if(!sidebar.narrow)sidebar.narrow=true;\n      if(!sidebar.alwaysExpand)sidebar.alwaysExpand=true;\n    };\n    const menu=e=>{if(!route()||main._sidebarEditMode)return;e.stopImmediatePropagation();state.open=e.detail?.open??!state.open;sync();};\n    const closed=()=>{state.open=false;sync();};\n    const changed=()=>{if(!route()){state.release();return;}if(state.path!==window.location.pathname){state.path=window.location.pathname;state.open=false;}sync();};\n    const observer=window.MutationObserver?new window.MutationObserver(sync):null;\n    state.sync=sync;\n    state.release=()=>{\n      if(window[key]!==state)return;\n      delete window[key];observer?.disconnect();\n      main.removeEventListener(\"hass-toggle-menu\",menu,true);\n      drawer.removeEventListener(\"hass-drawer-closed\",closed);\n      window.removeEventListener(\"location-changed\",changed);window.removeEventListener(\"popstate\",changed);\n      if(saved.width)drawer.style.setProperty(\"--ha-sidebar-width\",saved.width,saved.priority);else drawer.style.removeProperty(\"--ha-sidebar-width\");\n      drawer.open=false;drawer.type=native()?\"modal\":saved.type;sidebar.narrow=!!native()||saved.narrow;sidebar.alwaysExpand=!!native()||saved.expand;\n    };\n    window[key]=state;\n    main.addEventListener(\"hass-toggle-menu\",menu,true);drawer.addEventListener(\"hass-drawer-closed\",closed);\n    window.addEventListener(\"location-changed\",changed);window.addEventListener(\"popstate\",changed);\n    drawer.style.setProperty(\"--ha-sidebar-width\",\"calc(256px + var(--safe-area-inset-left, 0px))\");\n    observer?.observe(drawer,{attributes:true,attributeFilter:[\"type\"]});observer?.observe(main,{attributes:true,attributeFilter:[\"modal\",\"expanded\"]});\n    sync();\n  }\n  _moreSidebarConnect(){this._moreSidebarResize=()=>this._moreSidebarSync();window.addEventListener(\"resize\",this._moreSidebarResize);this._moreSidebarSync();queueMicrotask(()=>this._moreSidebarSync());}\n  _moreSidebarDisconnect(){window.removeEventListener(\"resize\",this._moreSidebarResize);const key=Symbol.for(\"dwains-more.sidebar-owner\");queueMicrotask(()=>{const state=window[key];if(state?.owner===this&&!this.isConnected)state.release();});}\n";
function hashOnly(){const begin=this.indexOf("    _moreConnect() {"),end=this.indexOf("    _moreHome() {",begin);if(begin<0||end<0)throw Error("Homepage owner missing");return this.slice(0,begin)+'    _moreConnect() { if(this._moreRoute)return; this._moreRoute=()=>{if(!this.isConnected)return;const id=window.location.hash.slice(1);if(id&&this.data?.some(item=>item.area.area_id===id))this.selectedArea=id;this.requestUpdate();}; window.addEventListener("hashchange",this._moreRoute); }\n    _moreDisconnect() { if(this._moreRoute)window.removeEventListener("hashchange",this._moreRoute);this._moreRoute=undefined; }\n'+this.slice(end);}
function patchNav(s,compiled){
  s=exact(s,'@media (orientation: landscape) and (min-width: 480px) { .toggle-sidebar.dd-more-home-menu { display: block; } }','/* DD_MORE_ALL_TABS_SIDEBAR_V1 */ .toggle-sidebar { display:block !important; }');
  s=exact(s,' ${window.location.pathname === "/dwains-more/home" ? "dd-more-home-menu" : ""}','');
  if(compiled){
    s=exact(s,'connectedCallback(){super.connectedCallback(),this._viewportNavigation.connect(this),',sidebarMethods+'connectedCallback(){super.connectedCallback(),this._moreSidebarConnect(),this._viewportNavigation.connect(this),');
    s=exact(s,'disconnectedCallback(){super.disconnectedCallback(),this._viewportNavigation.disconnect(),','disconnectedCallback(){super.disconnectedCallback(),this._moreSidebarDisconnect(),this._viewportNavigation.disconnect(),');
    return exact(s,'set hass(e){const t=p(this._hass,e);this._hass=e;','set hass(e){const t=p(this._hass,e);this._hass=e;this.isConnected&&this._moreSidebarSync();');
  }
  s=exact(s,'      connectedCallback() {\n        super.connectedCallback();\n        this._viewportNavigation.connect(this);',sidebarMethods+'      connectedCallback() {\n        super.connectedCallback();\n        this._moreSidebarConnect();\n        this._viewportNavigation.connect(this);');
  s=exact(s,'      disconnectedCallback() {\n        super.disconnectedCallback();\n        this._viewportNavigation.disconnect();','      disconnectedCallback() {\n        super.disconnectedCallback();\n        this._moreSidebarDisconnect();\n        this._viewportNavigation.disconnect();');
  return exact(s,'        this._hass = hass;\n        const cached = navigationConfigurationCache','        this._hass = hass;\n        if(this.isConnected)this._moreSidebarSync();\n        const cached = navigationConfigurationCache');
}
edit('js/dwains-dashboard.js',s=>patchNav(hashOnly.call(s),true));
edit('js/src/dwains-homepage-card.js',s=>hashOnly.call(s));
edit('js/src/dwains-navigation-card.js',s=>patchNav(s,false));
console.log('Native sidebar ownership moved to shared navigation.');

const leftRoomFontCss = "/* DD_MORE_LEFT_ROOM_FONT_V1 DD_MORE_ROOM_TITLE_MATCH_V3 DD_MORE_SENSOR_FIT_V1 */\n@media (orientation: landscape) and (min-width: 480px) {\n  .dd-dashboard-style-refresh .dd-more-selected .dd-more-room-card > .dd-more-room-main {\n    grid-template-rows: 2.55rem auto;\n    gap: .25rem;\n  }\n  .dd-dashboard-style-refresh .dd-more-selected .dd-more-room-card > .dd-more-room-main > .ha-icon {\n    height: 2.55rem;\n  }\n  .dd-dashboard-style-refresh .dd-more-selected .dd-more-room-card > .dd-more-room-main > .ha-icon > ha-icon {\n    width: 2.3rem !important;\n    height: 2.3rem !important;\n    --mdc-icon-size: 2.3rem !important;\n  }\n  .dd-dashboard-style-refresh .dd-more-selected .dd-more-room-card > .dd-more-room-main h3 {\n    font-size: 1.125rem !important;\n    line-height: 1.75rem !important;\n    font-weight: 760 !important;\n    letter-spacing: -0.02em;\n    color: var(--primary-text-color) !important;\n  }\n  .dd-dashboard-style-refresh .dd-more-selected .dd-more-room-card > .dd-more-room-main .sensors,\n  .dd-dashboard-style-refresh .dd-more-selected .dd-more-room-card > .dd-more-room-main .sensors > span {\n    font-size: var(--dd-more-sensor-fit-size, 1.02rem) !important;\n    white-space: nowrap !important;\n    line-height: 1.28 !important;\n    color: var(--secondary-text-color) !important;\n  }\n  .dd-dashboard-style-refresh .dd-more-selected .dd-more-room-card > .dd-more-room-main > .w-full > span.text-gray {\n    font-size: .98rem !important;\n    line-height: 1.25 !important;\n    color: var(--secondary-text-color) !important;\n  }\n}";
for (const file of ['js/src/dwains-homepage-card.js','js/dwains-dashboard.js']) {
  edit(file,s=>exact(s,'        @keyframes dd-more-reveal',leftRoomFontCss+'\n        @keyframes dd-more-reveal'));
}

const sensorFitMethods="\n  _moreFitSensors(){\n    if(!this.isConnected||!this.shadowRoot)return;\n    const key=\"--dd-more-sensor-fit-size\";\n    const active=window.matchMedia(\"(orientation: landscape) and (min-width: 480px)\").matches;\n    const rows=active?[...this.shadowRoot.querySelectorAll(\".dd-more-selected .dd-more-room-card > .dd-more-room-main .sensors\")].filter(e=>e.clientWidth>0&&e.textContent.trim()):[];\n    const first=rows[0];\n    if(first!==this._moreFitObserved){\n      this._moreFitObserver?.disconnect();this._moreFitObserved=first;\n      if(first&&window.ResizeObserver){this._moreFitObserver??=new ResizeObserver(()=>this._moreQueueSensorFit());this._moreFitObserver.observe(first);}\n    }\n    if(!rows.length){this._moreFitSignature=undefined;this.style.removeProperty(key);return;}\n    const rootSize=parseFloat(getComputedStyle(document.documentElement).fontSize);\n    const signature=JSON.stringify([rootSize, ...rows.map(e=>[e.clientWidth,e.textContent,getComputedStyle(e).fontFamily,getComputedStyle(e).fontWeight])]);\n    if(signature===this._moreFitSignature)return;\n    this._moreFitSignature=signature;\n    const max=1.02*rootSize;\n    this.style.setProperty(key,max+\"px\");\n    const range=document.createRange();\n    const width=e=>{range.selectNodeContents(e);return range.getBoundingClientRect().width;};\n    let best=max;\n    for(const row of rows){const w=width(row);if(w>row.clientWidth-.5)best=Math.min(best,max*(row.clientWidth-.5)/w);}\n    best=Math.max(1,Math.floor(best*100)/100);\n    this.style.setProperty(key,best+\"px\");\n    // Guard against font hinting/rounding; use the largest common size that fits.\n    for(let n=0;n<4;n++){if(rows.every(e=>width(e)<=e.clientWidth+.05))break;best=Math.max(1,best-.1);this.style.setProperty(key,best+\"px\");}\n  }\n  _moreQueueSensorFit(){if(this._moreFitFrame||!this.isConnected)return;this._moreFitFrame=requestAnimationFrame(()=>{this._moreFitFrame=0;this._moreFitSensors();});}\n  _moreSensorFitConnect(){this._moreFitResize=()=>this._moreQueueSensorFit();window.addEventListener(\"resize\",this._moreFitResize);document.fonts?.ready.then(()=>{this._moreFitSignature=undefined;this._moreQueueSensorFit();});}\n  _moreSensorFitDisconnect(){window.removeEventListener(\"resize\",this._moreFitResize);this._moreFitObserver?.disconnect();this._moreFitObserved=undefined;this._moreFitSignature=undefined;if(this._moreFitFrame)cancelAnimationFrame(this._moreFitFrame);this._moreFitFrame=0;this.style.removeProperty(\"--dd-more-sensor-fit-size\");}\n";
for(const file of ['js/src/dwains-homepage-card.js','js/dwains-dashboard.js']){
  edit(file,s=>{
    s=exact(s,'    _moreHome() {',sensorFitMethods+'\n    _moreHome() {');
    s=exact(s,'window.addEventListener("hashchange",this._moreRoute); }','window.addEventListener("hashchange",this._moreRoute); this._moreSensorFitConnect(); }');
    s=exact(s,'this._moreRoute=undefined; }','this._moreRoute=undefined; this._moreSensorFitDisconnect(); }');
    if(file.includes('/src/')) return exact(s,'updated(){','updated(){ this._moreQueueSensorFit();');
    return exact(s,'updated(){this._scheduleIconRepoke(),this._layoutMasonry(),this._syncRoomSortables()}','updated(){this._moreQueueSensorFit(),this._scheduleIconRepoke(),this._layoutMasonry(),this._syncRoomSortables()}');
  });
}

const motionMethods="\n  _moreMotionClear(){\n    const state=this._moreMotion;\n    if(!state)return;\n    this._moreMotion=undefined;\n    for(const a of state.animations)a.cancel();\n    state.layer.remove();\n  }\n  _moreMotionSnapshot(columns){\n    const selected=columns.classList.contains(\"dd-more-selected\");\n    const area=columns.querySelector(\"#areas\");\n    const clip=area?.getBoundingClientRect()||columns.getBoundingClientRect();\n    const records=new Map();\n    for(const card of columns.querySelectorAll(\".dd-more-room-card\")){\n      const r=card.getBoundingClientRect(), id=card.dataset.areaId;\n      if(!id||!r.width||!r.height)continue;\n      const visible=r.bottom>Math.max(0,clip.top)&&r.top<Math.min(window.innerHeight,clip.bottom)&&r.right>Math.max(0,clip.left)&&r.left<Math.min(window.innerWidth,clip.right);\n      const record={rect:r,visible};\n      if(visible){\n        const clone=card.cloneNode(true);\n        // The clone is visual only. Preserve actual custom icon properties.\n        const originalIcons=card.querySelectorAll(\"ha-icon\"),icons=clone.querySelectorAll(\"ha-icon\");\n        icons.forEach((icon,i)=>{const source=originalIcons[i];if(source){icon.hass=source.hass;icon.icon=source.icon||source.getAttribute(\"icon\");}});\n        record.clone=clone;\n      }\n      records.set(id,record);\n    }\n    return {selected,records,sensorSize:this.style.getPropertyValue(\"--dd-more-sensor-fit-size\")};\n  }\n  _moreMotionPlay(snapshot,columns){\n    const layer=document.createElement(\"div\");\n    layer.className=\"dd-dashboard-style-refresh dd-more-motion-layer\"+(snapshot.selected?\" dd-more-selected\":\"\");\n    layer.setAttribute(\"aria-hidden\",\"true\");\n    layer.inert=true;\n    if(snapshot.sensorSize)layer.style.setProperty(\"--dd-more-sensor-fit-size\",snapshot.sensorSize);\n    const state={layer,animations:[]};\n    this._moreMotion=state;\n    this.shadowRoot.append(layer);\n    const options={duration:240,easing:\"cubic-bezier(.2,.75,.25,1)\",fill:\"both\"};\n    const animate=(el,frames,opts=options)=>{const a=el.animate(frames,opts);state.animations.push(a);return a;};\n    for(const card of columns.querySelectorAll(\".dd-more-room-card\")){\n      const old=snapshot.records.get(card.dataset.areaId),r=card.getBoundingClientRect();\n      if(!r.width||!r.height)continue;\n      if(old?.clone){\n        const c=old.clone, a=old.rect;\n        c.removeAttribute(\"data-area-id\");\n        c.classList.add(\"dd-more-motion-ghost\");\n        for(const [key,val] of Object.entries({left:a.left+\"px\",top:a.top+\"px\",width:a.width+\"px\",height:a.height+\"px\",minHeight:a.height+\"px\",maxHeight:a.height+\"px\",margin:\"0\",boxSizing:\"border-box\"})){\n          c.style.setProperty(key.replace(/[A-Z]/g,m=>\"-\"+m.toLowerCase()),val,\"important\");\n        }\n        layer.append(c);\n        const end=\"translate3d(\"+(r.left-a.left)+\"px,\"+(r.top-a.top)+\"px,0) scale(\"+(r.width/a.width)+\",\"+(r.height/a.height)+\")\";\n        animate(c,[{transform:\"translate3d(0,0,0) scale(1,1)\"},{transform:end}]);\n        animate(c,[{opacity:1,offset:0},{opacity:1,offset:.70},{opacity:0,offset:1}],{duration:240,easing:\"linear\",fill:\"both\"});\n        animate(card,[{opacity:0,offset:0},{opacity:0,offset:.70},{opacity:1,offset:1}],{duration:240,easing:\"linear\",fill:\"both\"});\n      }else{\n        animate(card,[{opacity:0},{opacity:1}],{duration:190,easing:\"ease-out\",fill:\"both\"});\n      }\n    }\n    const panel=columns.classList.contains(\"dd-more-selected\")?columns.querySelector(\".dd-more-detail\"):columns.querySelector(\".dd-more-home-summary\");\n    if(panel&&panel.getClientRects().length)animate(panel,[{opacity:0,transform:\"translate3d(12px,0,0)\"},{opacity:1,transform:\"translate3d(0,0,0)\"}],{duration:210,easing:options.easing,fill:\"both\"});\n    Promise.allSettled(state.animations.map(a=>a.finished)).then(()=>{if(this._moreMotion===state)this._moreMotionClear();});\n  }\n  scheduleUpdate(){\n    const columns=this.shadowRoot?.querySelector(\".dd-homepage-columns\"),id=window.location.hash.slice(1);\n    const selected=!!id&&!!this.data?.some(item=>item.area.area_id===id);\n    const landscape=window.matchMedia(\"(orientation: landscape) and (min-width: 480px) and (prefers-reduced-motion: no-preference)\").matches;\n    if(!columns||!landscape||typeof Element.prototype.animate!==\"function\"||document.visibilityState!==\"visible\"||columns.classList.contains(\"dd-more-selected\")===selected||this.areaEditMode||this.areaViewEditMode||this.favoriteEditMode)return super.scheduleUpdate();\n    this._moreMotionClear();\n    const snapshot=this._moreMotionSnapshot(columns);\n    const result=super.scheduleUpdate();\n    const play=()=>{\n      if(!this.isConnected)return;\n      const next=this.shadowRoot?.querySelector(\".dd-homepage-columns\");\n      if(!next||next.classList.contains(\"dd-more-selected\")!==selected)return;\n      this._moreFitSensors();\n      this._moreMotionPlay(snapshot,next);\n    };\n    if(result&&typeof result.then===\"function\")return result.then(play);\n    play();return result;\n  }\n";
const motionCss="/* DD_MORE_ROOM_MOTION_V2 */\n@media (orientation: landscape) and (min-width: 480px) {\n .dd-homepage-columns.flex { transition: none !important; }\n .dd-more-selected > .dd-more-detail, .dd-more-selected .dd-area-view.block { animation: none !important; }\n .dd-more-motion-layer { position: fixed !important; inset: 0 !important; z-index: 15; pointer-events: none !important; overflow: hidden !important; background: transparent !important; }\n .dd-more-motion-layer .dd-more-motion-ghost { position: absolute !important; transform-origin: top left !important; pointer-events: none !important; transition: none !important; will-change: transform,opacity; }\n}";
for(const file of ['js/src/dwains-homepage-card.js','js/dwains-dashboard.js']){
  edit(file,s=>{
    s=exact(s,'    _moreHome() {',motionMethods+'\n    _moreHome() {');
    s=exact(s,'this._moreSensorFitDisconnect(); }','this._moreSensorFitDisconnect(); this._moreMotionClear(); }');
    s=exact(s,'        @keyframes dd-more-reveal',motionCss+'\n        @keyframes dd-more-reveal');
    return s;
  });
}

// Keep independent landscape scroll in regenerated source and production bundle.
const independentScrollCss="/* DD_MORE_INDEPENDENT_SCROLL_V1 */\n@media (orientation: landscape) and (min-width: 480px) {\n  .dd-homepage-horizontal-scroll:has(> .dd-homepage-columns.dd-more-selected) {\n    height: calc(100dvh - var(--dd-more-nav-height, 5rem) - .5rem - 1px);\n    min-height: 0; overflow: hidden;\n  }\n  .dd-homepage-columns.dd-more-selected {\n    height: 100%; min-height: 0; grid-template-rows: minmax(0,1fr);\n    align-items: stretch !important; overflow: hidden;\n  }\n  .dd-homepage-columns.dd-more-selected > .dd-more-overview {\n    position: relative; top: auto; height: 100%; max-height: none;\n    min-height: 0; box-sizing: border-box; overflow: hidden;\n  }\n  .dd-more-selected .dd-more-overview > #areas {\n    min-height: 0; overflow-y: auto; overscroll-behavior: contain;\n  }\n  .dd-homepage-columns.dd-more-selected > .dd-more-detail {\n    height: 100%; min-height: 0; box-sizing: border-box;\n    overflow-y: auto; overflow-x: hidden; overscroll-behavior: contain;\n    scrollbar-width: thin;\n  }\n}";
const independentScrollMethod="_moreResetDetailScroll(){const id=window.location.hash.slice(1);if(id===this._moreDetailScrollId)return;this._moreDetailScrollId=id;if(id&&window.matchMedia(\"(orientation: landscape) and (min-width: 480px)\").matches){const panel=this.shadowRoot?.querySelector(\".dd-homepage-columns.dd-more-selected > .dd-more-detail\");if(panel)panel.scrollTop=0;}}";
for(const file of ['js/src/dwains-homepage-card.js','js/dwains-dashboard.js']){
  edit(file,s=>{
    s=exact(s,'        @keyframes dd-more-reveal',independentScrollCss+'\n        @keyframes dd-more-reveal');
    s=exact(s,'    _moreHome() {',independentScrollMethod+'\n    _moreHome() {');
    let count=0;
    s=s.replace(/updated\(\)\s*\{\s*this\._moreQueueSensorFit\(\)/g,v=>{count++;return v.replace('this._moreQueueSensorFit()','this._moreResetDetailScroll();this._moreQueueSensorFit()');});
    if(count!==1)throw Error('Independent scroll updated anchor mismatch '+count);
    return s;
  });
}


// Responsive weather and clock header; retain existing badges and native theme.
function patch(s,method,css){
 const replace=(a,b)=>{if(s.split(a).length!==2)throw Error("anchor mismatch "+a.slice(0,80));s=s.replace(a,()=>b);};
 const isBundle=s.includes('this.configuration.homepage_header.weather_entity?n.qy`');
 const a=s.indexOf('<div id="weather">',s.indexOf('<div class="dd-more-home-summary">'));
 const b=s.indexOf('${this.badgesCard}',a);
 if(a<0||b<0)throw Error("header markup not found");
 const old=s.slice(a,b);
 const welcome=old.match(/\$\{this\.configuration(?:\['homepage_header'\]\['disable_welcome_message'\]|\.homepage_header\.disable_welcome_message)[^\n]*\n\s*\$\{this\.notificationCard\}/)?.[0];
 if(!welcome)throw Error("welcome markup missing");
 const header=isBundle?'${this._moreWeatherHeader(n.qy,c,p,u,this.configuration.homepage_header.am_pm_clock?r:t+":"+i,a,d.My)}':'${this._moreWeatherHeader(html,weatherState,weatherIcon,weatherStateTranslated,this.configuration.homepage_header.am_pm_clock?currTimeAmPm:h+":"+m,dateNice,WEATHER_ICONS)}';
 const replacement='</div>\n                '+header+'\n                <div class="dd-more-welcome">'+welcome+'</div>\n                ';
 s=s.slice(0,a)+replacement+s.slice(b);
 replace('<div class="dd-more-home-summary"><div class="dd-homepage-status mb-2">','<div class="dd-more-home-summary"><div class="dd-more-alarm-row">');
 replace('    _moreHome() {',method+'\n    _moreHome() {');
 replace('this._moreMotionClear(); }','this._moreMotionClear(); this._moreForecastStop(); }');
 replace('this._moreResetDetailScroll();this._moreQueueSensorFit()','this._moreForecastSync();this._moreResetDetailScroll();this._moreQueueSensorFit()');
 replace('        @keyframes dd-more-reveal',css+'\n        @keyframes dd-more-reveal');
 return s;
}
const moreWeatherMethod="_moreForecastStop(){const old=this._moreForecastSubscription;this._moreForecastSubscription=undefined;this._moreForecastDays=[];if(old?.unsubscribe)Promise.resolve().then(()=>old.unsubscribe()).catch(()=>{});}\n_moreForecastSync(){const id=this.configuration?.homepage_header?.weather_entity,conn=this._hass?.connection,state=id&&this._hass?.states[id];const old=this._moreForecastSubscription;if(!this.isConnected||!id||!conn||!state||!(Number(state.attributes?.supported_features)&1)){if(old)this._moreForecastStop();return;}if(old?.id===id&&old?.conn===conn)return;this._moreForecastStop();const sub={id,conn};this._moreForecastSubscription=sub;this._moreForecastError=false;Promise.resolve().then(()=>conn.subscribeMessage(event=>{if(this._moreForecastSubscription!==sub)return;this._moreForecastDays=Array.isArray(event?.forecast)?event.forecast.slice(0,7):[];this._moreForecastError=false;this.requestUpdate();},{type:\"weather/subscribe_forecast\",forecast_type:\"daily\",entity_id:id})).then(unsubscribe=>{if(this._moreForecastSubscription!==sub)return unsubscribe();sub.unsubscribe=unsubscribe;}).catch(()=>{if(this._moreForecastSubscription===sub){this._moreForecastError=true;this.requestUpdate();}});}\n_moreWeatherHeader(tag,state,icon,label,time,date,icons){const cfg=this.configuration.homepage_header,attrs=state?.attributes||{},id=cfg.weather_entity,days=Array.isArray(this._moreForecastDays)?this._moreForecastDays:[],unit=attrs.temperature_unit||this._hass.config.unit_system.temperature||\"°C\",locale=this._hass.locale.language||\"ko\",zone=this._hass.config.time_zone;const number=v=>v!==null&&v!==undefined&&v!==\"\"&&Number.isFinite(Number(v));const format=v=>number(v)?Number(v).toLocaleString(locale,{maximumFractionDigits:1}):\"—\";const dayLabel=v=>{try{return new Intl.DateTimeFormat(locale,{weekday:\"short\",timeZone:zone}).format(new Date(v));}catch{return \"—\";}};const info=[number(attrs.humidity)?`습도 ${format(attrs.humidity)}%`:\"\",number(attrs.wind_speed)?`풍속 ${format(attrs.wind_speed)} ${attrs.wind_speed_unit||\"\"}`:\"\"].filter(Boolean);const forecast=days.length?days.map(day=>tag`<div class=\"dd-more-forecast-day\"><span class=\"dd-more-forecast-label\">${dayLabel(day.datetime)}</span><ha-icon .icon=${icons[day.condition]||\"mdi:weather-cloudy-alert\"}></ha-icon><span class=\"dd-more-forecast-high\">${format(day.temperature)}°</span><span class=\"dd-more-forecast-low\">${format(day.templow)}°</span></div>`):tag`<span class=\"dd-more-forecast-empty\">${this._moreForecastError||!(Number(attrs.supported_features)&1)?\"일별 예보 없음\":\"예보 불러오는 중\"}</span>`;return !id&&cfg.disable_clock?tag``:tag`<div class=\"dd-more-weather-header ${!id?\"dd-more-weather-no-entity\":\"\"} ${cfg.disable_clock?\"dd-more-weather-no-clock\":\"\"}\">${id?tag`<button type=\"button\" class=\"dd-more-current-weather\" .entity=${id} @click=${this._handleMoreInfo} aria-label=\"현재 날씨 상세\"><div class=\"dd-more-current-weather-main\"><ha-icon .icon=${icon||\"mdi:weather-cloudy-alert\"}></ha-icon><span class=\"dd-more-current-temp\">${number(attrs.temperature)?format(attrs.temperature)+unit:\"—\"}</span></div><span class=\"dd-more-current-condition\">${label||\"날씨 정보 없음\"}</span>${info.map(v=>tag`<span class=\"dd-more-current-meta\">${v}</span>`)}</button><button type=\"button\" class=\"dd-more-forecast\" .entity=${id} @click=${this._handleMoreInfo} aria-label=\"일별 날씨 예보\">${forecast}</button>`:\"\"}${cfg.disable_clock?\"\":tag`<div id=\"clock\" class=\"dd-more-weather-clock\"><h2 class=\"font-semibold\">${time}</h2><span class=\"text-gray capitalize\">${date}</span></div>`}</div>`;}";
const moreWeatherCss="/* DD_MORE_WEATHER_HEADER_V1 */\n.dd-more-weather-header {\n display:grid; grid-template-columns:minmax(8rem,max-content) minmax(0,1fr) minmax(7rem,max-content);\n align-items:center; gap:.75rem; padding:.7rem .85rem; margin:0 0 .5rem;\n background:var(--dd-subtle-surface,var(--ha-card-background,var(--card-background-color)));\n border-radius:var(--dd-subtle-radius,var(--ha-card-border-radius,12px));\n box-shadow:var(--dd-subtle-shadow,none); color:var(--primary-text-color); box-sizing:border-box;\n}\n.dd-more-weather-header button {font:inherit;color:inherit;background:none;border:0;padding:0;cursor:pointer;text-align:inherit;min-width:0;}\n.dd-more-weather-header button:focus-visible {outline:2px solid var(--primary-color);outline-offset:3px;border-radius:var(--dd-subtle-radius-small,8px);}\n.dd-more-current-weather {display:flex;flex-direction:column;align-items:flex-start;gap:.14rem;justify-content:center;}\n.dd-more-current-weather-main {display:flex;align-items:center;gap:.45rem;white-space:nowrap;}\n.dd-more-current-weather-main ha-icon {--mdc-icon-size:2.1rem;color:var(--primary-color);}\n.dd-more-current-temp {font-size:1.65rem;line-height:1.2;font-weight:600;}\n.dd-more-current-condition {font-size:.85rem;}\n.dd-more-current-meta {font-size:.73rem;color:var(--secondary-text-color);white-space:nowrap;}\n.dd-more-weather-header .dd-more-forecast {display:flex;align-items:center;justify-content:space-evenly;gap:.2rem;overflow-x:auto;scrollbar-width:thin;}\n.dd-more-forecast-day {display:flex;flex:1 0 2.2rem;flex-direction:column;align-items:center;gap:.13rem;font-size:.8rem;white-space:nowrap;}\n.dd-more-forecast-day ha-icon {--mdc-icon-size:1.55rem;color:var(--primary-color);}\n.dd-more-forecast-high {font-weight:600;}\n.dd-more-forecast-low,.dd-more-forecast-label,.dd-more-forecast-empty {color:var(--secondary-text-color);}\n.dd-more-forecast-empty {font-size:.8rem;}\n.dd-more-weather-clock {align-self:center;text-align:right;white-space:nowrap;}\n.dd-more-weather-clock h2 {font-size:1.8rem;line-height:1.15;margin:0;}\n.dd-more-weather-clock span {font-size:.78rem;}\n.dd-more-weather-no-entity {grid-template-columns:1fr;}\n.dd-more-weather-no-clock {grid-template-columns:minmax(8rem,max-content) minmax(0,1fr);}\n.dd-more-home-summary .dd-more-alarm-row:not(:has(.area-button)) {display:none;}\n.dd-more-home-summary .dd-more-alarm-row {display:flex;margin-bottom:.3rem;}\n.dd-more-home-summary .dd-more-welcome:empty {display:none;}\n@media (orientation:portrait),(max-width:620px) {\n .dd-more-weather-header {grid-template-columns:minmax(0,1fr) auto;gap:.35rem .5rem;padding:.45rem .6rem;}\n .dd-more-current-weather {grid-row:1;grid-column:1;display:grid;grid-template-columns:max-content minmax(0,1fr);align-items:center;column-gap:.35rem;row-gap:.1rem;}\n .dd-more-current-weather-main {grid-row:1 / span 2;gap:.25rem;}\n .dd-more-current-weather-main ha-icon {--mdc-icon-size:1.55rem;}\n .dd-more-current-temp {font-size:1.25rem;}\n .dd-more-current-condition,.dd-more-current-meta {font-size:.69rem;}\n .dd-more-current-meta:last-child:not(:nth-child(3)) {display:none;}\n .dd-more-weather-clock {grid-row:1;grid-column:2;align-self:center;}\n .dd-more-weather-clock h2 {font-size:1.35rem;}\n .dd-more-weather-clock span {font-size:.68rem;}\n .dd-more-weather-header .dd-more-forecast {grid-row:2;grid-column:1/-1;gap:.1rem;justify-content:space-between;}\n .dd-more-forecast-day {flex:1 0 1.8rem;gap:.06rem;font-size:.7rem;}\n .dd-more-forecast-day ha-icon {--mdc-icon-size:1.15rem;}\n .dd-more-weather-no-entity .dd-more-weather-clock {grid-column:1/-1;}\n .dd-more-weather-no-clock .dd-more-current-weather {grid-column:1/-1;}\n}\n";
for(const file of ['js/src/dwains-homepage-card.js','js/dwains-dashboard.js'])edit(file,s=>patch(s,moreWeatherMethod,moreWeatherCss));

// Compact summary card without altering native icon sizes or horizontal scroll.
function compactSummary(s){
 const a="  ha-card .dd-header-tabs {\n    gap: 0.45rem;\n    padding: 0.7rem;\n  }";
 const b="  /* DD_MORE_COMPACT_SUMMARY_V1: balanced vertical padding; retain horizontal spacing and icon/text sizes. */\n  ha-card .dd-header-tabs {\n    gap: 0.45rem;\n    height: auto;\n    padding: 0.35rem 0.7rem;\n    align-items: center;\n  }\n  ha-card .dd-header-tab .round-badge {\n    height: 1.5rem !important;\n    padding-bottom: 0;\n    align-items: center;\n  }\n  ha-card .dd-header-tab .round-badge > div { align-items: center; }\n  ha-card .dd-header-tabs:has(img.rounded-full) .round-badge { height: 50px !important; }\n  ha-card .dd-header-tab > div > span { display: block; }";
 const c="    padding: 0.35rem 0.55rem;\n    border: 0;\n    border-radius: var(--dd-subtle-radius-small);";
 const d="    padding: 0.2rem 0.55rem;\n    border: 0;\n    border-radius: var(--dd-subtle-radius-small);";
 for(const [x,y] of [[a,b],[c,d]]){if(s.split(x).length!==2)throw Error("compact anchor mismatch "+x);s=s.replace(x,()=>y);}
 return s;
}
for(const file of ['js/src/styles/dwains-subtle-style.js','js/dwains-dashboard.js'])edit(file,compactSummary);

// Balance visible top/bottom summary clearance, not merely CSS padding.
function balanceVisibleSummary(s){
 const a="  /* DD_MORE_COMPACT_SUMMARY_V1: balanced vertical padding; retain horizontal spacing and icon/text sizes. */\n  ha-card .dd-header-tabs {\n    gap: 0.45rem;\n    height: auto;\n    padding: 0.35rem 0.7rem;\n    align-items: center;\n  }";
 const b="  /* DD_MORE_COMPACT_SUMMARY_V1 DD_MORE_VISUAL_SUMMARY_BALANCE_V2: compensate visible icon/text insets; keep bottom clearance unchanged. */\n  ha-card .dd-header-tabs {\n    gap: 0.45rem;\n    height: auto;\n    padding: 0.8rem 0.7rem 0.35rem;\n    align-items: center;\n  }";
 if(s.split(a).length!==2)throw Error("summary anchor mismatch");return s.replace(a,()=>b);
}
for(const file of ['js/src/styles/dwains-subtle-style.js','js/dwains-dashboard.js'])edit(file,balanceVisibleSummary);

// Condition-specific weather colors in native homepage icons.
function colorWeather(s){
 const pairs=[
 ['<ha-icon .icon=${icons[day.condition]||"mdi:weather-cloudy-alert"}></ha-icon>','<ha-icon data-weather-condition=${day.condition||"unknown"} .icon=${icons[day.condition]||"mdi:weather-cloudy-alert"}></ha-icon>'],
 ['<ha-icon .icon=${icon||"mdi:weather-cloudy-alert"}></ha-icon>','<ha-icon data-weather-condition=${state?.state||"unknown"} .icon=${icon||"mdi:weather-cloudy-alert"}></ha-icon>'],
 ['.dd-more-forecast-day ha-icon {--mdc-icon-size:1.55rem;color:var(--primary-color);}',`.dd-more-forecast-day ha-icon {--mdc-icon-size:1.55rem;color:var(--primary-color);}
 /* DD_MORE_WEATHER_COLORS_V1: native icon shapes, condition-specific theme-aware colors. */
 .dd-more-weather-header ha-icon[data-weather-condition] {color:var(--secondary-text-color);}
 .dd-more-weather-header ha-icon[data-weather-condition="cloudy"] {color:var(--primary-text-color);}
 .dd-more-weather-header ha-icon[data-weather-condition="sunny"],
 .dd-more-weather-header ha-icon[data-weather-condition="partlycloudy"] {color:color-mix(in srgb,#efb932 78%,var(--primary-text-color));}
 .dd-more-weather-header ha-icon[data-weather-condition="rainy"],
 .dd-more-weather-header ha-icon[data-weather-condition="pouring"],
 .dd-more-weather-header ha-icon[data-weather-condition="hail"] {color:color-mix(in srgb,#609fee 82%,var(--primary-text-color));}
 .dd-more-weather-header ha-icon[data-weather-condition="snowy"],
 .dd-more-weather-header ha-icon[data-weather-condition="snowy-rainy"] {color:color-mix(in srgb,#a5d5ee 55%,var(--primary-text-color));}
 .dd-more-weather-header ha-icon[data-weather-condition="lightning"],
 .dd-more-weather-header ha-icon[data-weather-condition="lightning-rainy"] {color:color-mix(in srgb,#efb54c 75%,var(--primary-text-color));}
 .dd-more-weather-header ha-icon[data-weather-condition="clear-night"] {color:color-mix(in srgb,#d7c99c 65%,var(--primary-text-color));}
 .dd-more-weather-header ha-icon[data-weather-condition="fog"],
 .dd-more-weather-header ha-icon[data-weather-condition="windy"],
 .dd-more-weather-header ha-icon[data-weather-condition="windy-variant"] {color:color-mix(in srgb,#9caebd 50%,var(--secondary-text-color));}
 .dd-more-weather-header ha-icon[data-weather-condition="exceptional"] {color:var(--warning-color,#e1a129);}`]
 ];
 for(const [a,b] of pairs){if(s.split(a).length!==2)throw Error("weather color anchor mismatch "+a.slice(0,100));s=s.replace(a,()=>b);}return s;
}
for(const file of ['js/src/dwains-homepage-card.js','js/dwains-dashboard.js'])edit(file,colorWeather);

// Weekend weekday text accents, independent of forecast icon and temperature colors.
function weekendWeather(s){
 const pairs=[
 ['const info=[number(attrs.humidity)?','const dayKey=v=>{try{return new Intl.DateTimeFormat("en-US",{weekday:"short",timeZone:zone}).format(new Date(v)).toLowerCase();}catch{return "";}};const info=[number(attrs.humidity)?'],
 ['<span class="dd-more-forecast-label">${dayLabel(day.datetime)}</span>','<span class="dd-more-forecast-label" data-weather-weekday=${dayKey(day.datetime)}>${dayLabel(day.datetime)}</span>'],
 ['.dd-more-forecast-low,.dd-more-forecast-label,.dd-more-forecast-empty {color:var(--secondary-text-color);}',`.dd-more-forecast-low,.dd-more-forecast-label,.dd-more-forecast-empty {color:var(--secondary-text-color);}
 /* DD_MORE_WEATHER_WEEKEND_V1: muted weekday label accents only, in HA timezone. */
 .dd-more-weather-header .dd-more-forecast-label[data-weather-weekday="sat"] {color:color-mix(in srgb,#b88758 88%,var(--primary-text-color));}
 .dd-more-weather-header .dd-more-forecast-label[data-weather-weekday="sun"] {color:color-mix(in srgb,#bb7378 88%,var(--primary-text-color));}`]
 ];
 for(const [a,b] of pairs){if(s.split(a).length!==2)throw Error("weekend anchor mismatch "+a.slice(0,100));s=s.replace(a,()=>b);}return s;
}
for(const file of ['js/src/dwains-homepage-card.js','js/dwains-dashboard.js'])edit(file,weekendWeather);
const bundle=path.join(dst,'js/dwains-dashboard.js');
const bytes=fs.readFileSync(bundle);
const digest=crypto.createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex').slice(0,8);
// The HA extra module loader is not necessarily represented by a script[src].
// Use an immutable, content-addressed path; do not rely on query propagation.
const assetName='dwains-more-'+digest+'.js';
fs.copyFileSync(bundle,path.join(dst,'js',assetName));
l=fs.readFileSync(loader,'utf8');
const oldBundle='new URL("/dwains_more/js/dwains-dashboard.js", window.location.origin)';
if(!l.includes(oldBundle))throw Error('Loader bundle path not found');
l=l.replace(oldBundle,'new URL("/dwains_more/js/'+assetName+'", window.location.origin)');
fs.writeFileSync(loader,l);
console.log('Immutable frontend bundle:',assetName);
c=c.replace(/FRONTEND_ASSET_REVISION = "[^"]+"/,'FRONTEND_ASSET_REVISION = "'+digest+'"');
fs.writeFileSync(constPath,c);
const check=fs.readFileSync(bundle,'utf8');
new vm.Script(check);
if (/\d+\.\d+\.\d+rem/.test(check)) throw Error('Invalid CSS rem length in production bundle');
// Inspect actual production registration sites, not merely the intended tag list.
const registrations=[...check.matchAll(/\b[a-zA-Z_$][\w$]*\("((?:dwains-|ddmore-|dd-)[a-z0-9-]+)",[a-zA-Z_$][\w$]*\)/g)].map(m=>m[1]);
if(registrations.length<27 || registrations.some(name=>!name.startsWith('ddmore-'))) throw Error('Unisolated production registration: '+registrations.join(','));
console.log('All production registration sites verified:',registrations.length);
if (/startsWith\(["']dwains-["']\)/.test(check)) throw Error('Original custom element prefix retained in bundle');
const assert=require('node:assert/strict');
const registrySource=fs.readFileSync(path.join(dst,'js/src/custom-element-registration.js'),'utf8');
const registryModule={exports:{}};
const runtime={};
new vm.Script('(function(require,module){'+registrySource+'\n})').runInNewContext()(()=>({getDwainsRuntimeState:()=>runtime}),registryModule);
const registry=new Map(), api=registryModule.exports;
const mockRegistry={get:name=>registry.get(name),define:(name,ctor)=>registry.set(name,ctor)};
for(const tag of tags){
  const name=replacements[tag];
  if(tag==='card-tools-popup'||tag==='dd-lazy-card') continue;
  assert.equal(api.isDwainsElementName(name),true,name);
  assert.equal(api.isDwainsElementName(name+'-ddfix'),true,name);
  const C=class {setConfig(){}};
  api.defineDwainsElement(name,C,{registry:mockRegistry,windowObject:{}});
  assert.equal(registry.get(name),C,name);
}
assert.equal(api.isDwainsElementName('dwains-notification-card'),false);
console.log('Namespaced component registrations and ddfix variants verified:',registry.size);
for(const p of ['dwains_more/configuration/get','/dwains-more/home','ddmore-homepage-card','ddmore-dwains-dashboard-layout','dwains-more.runtime'])if(!check.includes(p))throw Error('missing isolated marker '+p);
for(const p of ['dwains_dashboard/configuration/get','/dwains-dashboard/home'])if(check.includes(p))throw Error('old route or API present '+p);
const yaml=fs.readFileSync(path.join(dst,'lovelace/views/01.homepage.yaml'),'utf8');
if(!yaml.includes('custom:ddmore-homepage-card')||!yaml.includes('custom:ddmore-dwains-dashboard-layout'))throw Error('Lovelace custom tags not isolated');
const preload=fs.readFileSync(path.join(dst,'js/dwains-dashboard-layout.js'),'utf8');
if(!preload.includes('ddmore-dwains-dashboard-layout'))throw Error('layout preload not isolated');
fs.rmSync(src,{recursive:true,force:true});
const hacs=path.resolve(root,'../hacs.json');
const h=JSON.parse(fs.readFileSync(hacs,'utf8'));h.name='Dwains More';fs.writeFileSync(hacs,JSON.stringify(h,null,2)+'\n');
console.log('Isolated domain, custom elements, resources and route; clone-once setup ready.');
