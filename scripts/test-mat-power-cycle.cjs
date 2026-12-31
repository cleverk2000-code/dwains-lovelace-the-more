const fs=require("node:fs"), vm=require("node:vm"), assert=require("node:assert/strict"), path=require("node:path");
const srcRoot=path.join(__dirname,"..","custom_components","dwains_more","js");
const ids=[
  ["switch.anbang_mat_power_active","switch.mein_cimsil_anbang_peulreogeu_socket","sensor.mein_cimsil_anbang_peulreogeu_power","anbang_mat_power_cycle"],
  ["switch.haneulibang_mat_power_active","switch.haneulibang_haneulibang_peulreogeu_socket","sensor.haneulibang_haneulibang_peulreogeu_power","haneulibang_mat_power_cycle"],
];
async function cardTest(text){
  const nodes=()=>({dataset:{},title:"",haIcon:{},setAttribute(){},addEventListener(){},querySelector(){return this.haIcon}});
  class HTMLElement {
    attachShadow(){ const children={".relay":nodes(),".usage":nodes(),".name":nodes(),".state":nodes()};this.shadowRoot={querySelector:k=>children[k]}; }
  }
  const reg={};const customElements={get:s=>reg[s],define:(s,c)=>{reg[s]=c}};
  vm.runInNewContext(text,{HTMLElement,customElements,window:{}});
  const Card=reg["ddmore-dual-plug-card"];
  for (const [entity,relay,power,script] of ids){
    const card=new Card(),calls=[];
    card.setConfig({entity,relay,power_sensor:power,name:"온열매트"});
    for(const physical of ["on","off","unavailable"]){
      card.hass={states:{[entity]:{state:"off"},[relay]:{state:physical},[power]:{state:"1"}},callService:async (...args)=>calls.push(args)};
      const left=card.shadowRoot.querySelector(".usage"),right=card.shadowRoot.querySelector(".relay");
      assert.equal(left.haIcon.icon,"mdi:heating-coil");
      assert.equal(right.haIcon.icon,physical==="on"?"mdi:power-plug":"mdi:power-plug-off");
      assert.equal(left.dataset.state,"off");
      assert.equal(right.disabled,physical==="unavailable");
      await card._toggleRelay({preventDefault(){},stopPropagation(){}});
    }
    assert.equal(JSON.stringify(calls),JSON.stringify([["script",script,{}],["script",script,{}]]));
  }
}
(async()=>{
 const full=fs.readFileSync(path.join(srcRoot,"dwains-dashboard.js"),"utf8");
 const dual=fs.readFileSync(path.join(srcRoot,"src","dual-plug-card.js"),"utf8");
 const dualStart=full.lastIndexOf("// Measured consumption and physical relay");
 assert(dualStart>0);
 await cardTest(dual); await cardTest(full.slice(dualStart));
 const plans=JSON.parse(fs.readFileSync(path.join(__dirname,"..","deployment","ha","mat-power-cycle.json"),"utf8"));
 for(const [,relay,,script] of ids){
   const s=plans[script]; assert.equal(s.mode,"single");
   assert(s.sequence[0].value_template.includes("states('"+relay+"') in ['on','off']"));
   const onBranch=s.sequence[1];
   assert(onBranch.if[0].value_template.includes("is_state('"+relay+"', 'on')"));
   assert.equal(onBranch.then[0].action,"switch.turn_off");
   assert.equal(onBranch.then[0].target.entity_id,relay);
   assert(onBranch.then[1].wait_template.includes("is_state('"+relay+"', 'off')"));
   assert.deepEqual(onBranch.then[2].then[0].delay,{seconds:2});
   assert.equal(s.sequence[2].action,"switch.turn_on");
   assert.equal(s.sequence[2].target.entity_id,relay);
   assert.equal(s.sequence[4].repeat.count,2);
   assert.equal(s.sequence[5].then[0].error,true);
 }
 const existing=[["binary_sensor.setagsil_washer_running","세탁기","mdi:washing-machine"],["binary_sensor.setagsil_dryer_running","건조기","mdi:tumble-dryer"],["binary_sensor.setagsil_food_disposer_running","음식물처리기","mdi:trash-can-outline"]];
 for(const content of [fs.readFileSync(path.join(srcRoot,"src","dwains-devicespage-card.js"),"utf8"),full]){
   const from=content.indexOf("_switchApplianceRows(data) {"),to=content.indexOf("_renderSwitchAppliances(data,entities)",from);
   assert(from>0&&to>from);
   const a=vm.runInNewContext("(new class {"+content.slice(from,to)+"})");
   a.configuration={area_cards:{setagsil:{"zz-dwain-laundry-running.yaml":{entities:existing.map(([entity,name,icon])=>({entity,name,icon}))}}},entities:{}};
   a._hass={states:Object.fromEntries(existing.map(([id])=>[id,{state:"on"}]))};
   const rows=JSON.parse(JSON.stringify(a._switchApplianceRows({domain:"switch"})));
   assert.deepEqual(rows.map(r=>r.entity),[existing[0][0],existing[2][0]]);
   assert(rows.every(r=>r.tap_action.action==="none"&&r.hold_action.action==="none"&&r.double_tap_action.action==="none"));
   assert.equal(a._switchApplianceRows({domain:"fan"}).length,0);
 }
 console.log("THERMAL_MAT_CARD_2S_AND_LAUNDRY_DISPLAY_ONLY_TESTS_PASS");
})().catch(e=>{console.error(e);process.exitCode=1});
