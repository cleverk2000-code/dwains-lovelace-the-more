const fs = require('node:fs');
const assert = require('node:assert/strict');
const path = require('node:path');
const root = path.join(__dirname,'../custom_components/dwains_more/js');
const washer='switch.setagsil_washer_power_active';
const food='switch.setagsil_plug_power_active';
for(const file of ['src/dwains-homepage-card.js','src/dwains-house-information-card.js','dwains-dashboard.js']){
  const s=fs.readFileSync(path.join(root,file),'utf8');
  const funcs=[...s.matchAll(/_switchPowerActive\(entity\)\{([\s\S]*?)\n\}/g)];
  assert.equal(funcs.length,file==='dwains-dashboard.js'?2:1);
  for(const f of funcs){
    const fn=Function('entity',f[1]);
    const context={_hass:{states:{'sensor.zigbee_switch_power_2':{state:'2.9',attributes:{unit_of_measurement:'W'}},'sensor.setaggi_power':{state:'0',attributes:{unit_of_measurement:'W'}}}}};
    assert.equal(fn.call(context,{entity_id:washer,state:'on'}),true);
    assert.equal(fn.call(context,{entity_id:washer,state:'off'}),false);
    assert.equal(fn.call(context,{entity_id:washer,state:'unavailable'}),false);
    assert.equal(fn.call(context,{entity_id:food,state:'on'}),false);
    context._hass.states['sensor.zigbee_switch_power_2'].state='3';
    assert.equal(fn.call(context,{entity_id:food,state:'on'}),true);
  }
}
for(const file of ['src/dwains-devicespage-card.js','src/dwains-house-information-card.js','dwains-dashboard.js']){
  const s=fs.readFileSync(path.join(root,file),'utf8');
  assert(s.includes('"switch.setagsil_plug_power_active","'+washer+'"].includes'));
}
for(const file of ['src/dual-plug-card.js','dwains-dashboard.js']){
  const s=fs.readFileSync(path.join(root,file),'utf8');
  assert(s.includes('"'+washer+'": ["switch.setaggi_switch","sensor.setaggi_power"]'));
}
console.log('Washer hold-state and existing 3W devices: verified');
