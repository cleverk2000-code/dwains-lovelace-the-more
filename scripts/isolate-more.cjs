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
function walk(dir){return fs.readdirSync(dir,{withFileTypes:true}).flatMap(e=>e.isDirectory()?walk(path.join(dir,e.name)):[path.join(dir,e.name)]);}
for(const file of walk(dst)){
  if(file.endsWith('.map')){fs.unlinkSync(file);continue;}
  if(!/\.(py|json|js|yaml|txt)$/.test(file)||file.endsWith('LICENSE.txt'))continue;
  fs.writeFileSync(file,transform(fs.readFileSync(file,'utf8')));
}
const manifestPath=path.join(dst,'manifest.json');
const manifest=JSON.parse(fs.readFileSync(manifestPath,'utf8'));
manifest.domain='dwains_more'; manifest.name='Dwains More'; manifest.version='3.11.5';
manifest.documentation='https://github.com/cleverk2000-code/dwains-lovelace-the-more';
manifest.issue_tracker=manifest.documentation+'/issues';
fs.writeFileSync(manifestPath,JSON.stringify(manifest,null,2)+'\n');
const constPath=path.join(dst,'const.py');
let c=fs.readFileSync(constPath,'utf8').replace('VERSION = "3.11.0"','VERSION = "3.11.5"');
const setupPath=path.join(dst,'__init__.py');
let setup=fs.readFileSync(setupPath,'utf8');
setup=setup.replace('import logging','import logging\nfrom .clone_layout import clone_layout_once');
setup=setup.replace('await process_yaml(hass, config_entry)','await hass.async_add_executor_job(clone_layout_once, hass.config.path("dwains-dashboard"), hass.config.path("dwains-more"))\n        await process_yaml(hass, config_entry)');
if(!setup.includes('clone_layout_once, hass.config.path("dwains-dashboard")'))throw Error('setup anchor not found');
fs.writeFileSync(setupPath,setup);
const cloneCode=[
'"""Clone the existing DD3 layout once without mutating it."""',
'from pathlib import Path',
'import os, shutil, tempfile, re',
'TAGS = '+JSON.stringify(replacements),
'PATTERN = re.compile(r"(?<![a-z0-9_-])(?<!\\./)(" + "|".join(re.escape(k) for k in sorted(TAGS, key=len, reverse=True)) + r")(?![a-z0-9_-]|\\.js)")',
'',
'def clone_layout_once(source, target):',
'    source, target = Path(source), Path(target)',
'    if target.exists():',
'        if not (target / "configs").is_dir():',
'            raise RuntimeError("Dwains More directory exists but configs are missing")',
'        return',
'    if not (source / "configs").is_dir():',
'        raise RuntimeError("Original Dwains config directory is unavailable")',
'    staging = Path(tempfile.mkdtemp(prefix=".dwains-more-", dir=target.parent))',
'    try:',
'        shutil.copytree(source, staging / "data", symlinks=False)',
'        copy = staging / "data"',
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
