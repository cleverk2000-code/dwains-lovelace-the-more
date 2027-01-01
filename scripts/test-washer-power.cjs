const fs=require("node:fs"), vm=require("node:vm"), assert=require("node:assert/strict"), path=require("node:path");
const root=path.join(__dirname,"..","custom_components","dwains_more","js");
const washer="binary_sensor.setagsil_washer_running",food="binary_sensor.setagsil_food_disposer_running",dryer="binary_sensor.setagsil_dryer_running";
const legacy=["switch.setagsil_washer_power_active","switch.setagsil_plug_power_active"];
for(const f of ["src/dwains-homepage-card.js","src/dwains-house-information-card.js","dwains-dashboard.js"]){
 const src=fs.readFileSync(path.join(root,f),"utf8");
 const funcs=[...src.matchAll(/_switchPowerActive\(entity\)\{([\s\S]*?)\n\}/g)];
 assert(funcs.length,f);
 for(const match of funcs){
  const test=vm.runInNewContext("(function(entity){"+match[1]+"})");
  const ctx={_hass:{states:{}}};
  for(const id of [washer,food,dryer]){
   assert.equal(test.call(ctx,{entity_id:id,state:"on"}),true);
   for(const state of ["off","unavailable","unknown"]) assert.equal(test.call(ctx,{entity_id:id,state}),false);
  }
  for(const id of legacy)assert.equal(test.call(ctx,{entity_id:id,state:"on"}),false);
 }
 if(f.includes("homepage")||f==="dwains-dashboard.js"){
  const a=src.indexOf("_entitiesByDomain(",src.indexOf("_roomDomainEntities("));
  // Locate actual method, not its call sites.
  const begin=src.indexOf(f==="dwains-dashboard.js"?"_entitiesByDomain(e){":"_entitiesByDomain(entities){");
  const finish=src.indexOf("_centerRoomGroupTitle(",begin);
  assert(begin>=0&&finish>begin);
  const method=src.slice(begin,finish).trim();
  const g=()=>({binary_sensor:[{entity_id:washer},{entity_id:food},{entity_id:dryer}],switch:[]});
  const env={f:g,groupEntityStatesByDomain:g,d:{Zz:[],Xt:[],Ti:[],K5:[],ge:[],R9:[],gJ:[]},TOGGLE_DOMAINS:[],SENSOR_DOMAINS:[],ALERT_DOMAINS:[],COVER_DOMAINS:[],CLIMATE_DOMAINS:[],OTHER_DOMAINS:[],DEVICE_CLASSES:{}};
  const obj=vm.runInNewContext("(new class {"+method+"})",env);
  obj._hass={states:{[washer]:{entity_id:washer,state:"off"},[food]:{entity_id:food,state:"on"},[dryer]:{entity_id:dryer,state:"on"}}};
  obj.configuration={entities:{}};obj._areaSensorDeviceClasses=()=>[];
  const both=obj._entitiesByDomain(new Set([washer,food,dryer]));
  assert.equal(both.switch.length,3);
  assert.equal(both.binary_sensor.length,0);
  assert.equal(both.switch.filter(x=>x.state==="on").length,2);
  assert.equal(obj._entitiesByDomain(new Set()).switch.length,0);
  obj.configuration.entities[food]={excluded:true};
  assert.equal(obj._entitiesByDomain(new Set([washer,food,dryer])).switch.length,2);
  const body=src.slice(src.indexOf("const ids = ",src.indexOf("stopImmediatePropagation",src.lastIndexOf("_toggle(",src.indexOf(".currentTarget.activeIds")))),src.indexOf("return",src.indexOf(".currentTarget.activeIds")));
  const click=new Function("ev","e",body);
  const calls=[],states={};
  const ctx={_hass:{states,callService:(...args)=>calls.push(args)},_switchPowerActive:x=>x?.state==="on"};
  for(const room of ["anbang","haneulibang"]){
    const id="switch."+room+"_mat_power_active";
    const relay="switch."+(room==="anbang"?"mein_cimsil_anbang":"haneulibang_haneulibang")+"_peulreogeu_socket";
    const tap=activeIds=>{const evt={currentTarget:{activeIds}};click.call(ctx,evt,evt)};
    states[relay]={state:"on"};states[id]={state:"on"};
    tap([washer,food,dryer]);assert.equal(calls.length,0);
    tap([id]);assert.deepEqual(calls.splice(0),[["script",room+"_mat_power_cycle",{}]]);
    states[relay].state="off";tap([id]);assert.equal(calls.length,0);
    states[relay].state="on";states[id].state="off";tap([id]);assert.equal(calls.length,0);
  }
 }
}
for(const f of ["src/dwains-devicespage-card.js","dwains-dashboard.js"]){
 const src=fs.readFileSync(path.join(root,f),"utf8");
 assert(src.includes('["switch.anbang_mat_power_active","switch.haneulibang_mat_power_active"].includes'));
 assert(src.includes(washer)&&src.includes(food));
}
console.log("READ_ONLY_LAUNDRY_SUMMARY_TESTS_PASS");
