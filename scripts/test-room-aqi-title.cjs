const fs=require('node:fs');
const vm=require('node:vm');
const assert=require('node:assert/strict');
const tag=(strings,...args)=>strings.reduce((p,t,i)=>p+t+(i<args.length?[args[i]].flat(Infinity).map(v=>v??'').join(''):''),'');
const conf={areas:{},homepage_header:{v2_mode:true}};
const classes={light:{0:'mdi:lightbulb-outline',1:'mdi:lightbulb'},fan:{0:'mdi:fan-off',1:'mdi:fan'}};
const deps={html:tag,n:{qy:tag},window:{location:{hash:''}},TOGGLE_DOMAINS:['light','fan'],SENSOR_DOMAINS:[],ALERT_DOMAINS:[],OTHER_DOMAINS:[],COVER_DOMAINS:[],DOMAIN_STATE_ICONS:classes,d:{Xt:[],Zz:['light','fan'],qJ:classes,R9:[],Ti:[],K5:[]}};
function get(s){
 const a=s.indexOf('_renderAreaButton(',s.indexOf('_roomAqiValue(ids)'));
 const b=s.indexOf('_renderAreaViewCustomCards(',a);
 assert(a>0&&b>a);
 return vm.runInNewContext('(new class {'+s.slice(s.indexOf('_roomAqiValue(ids)'),s.indexOf('_laundryWindowBadgeState(area)'))+s.slice(a,b)+'})',deps);
}
const path=require('node:path');
const crypto=require('node:crypto');
const root=path.join(__dirname,'..','custom_components','dwains_more');
const bundle=fs.readFileSync(path.join(root,'js','dwains-dashboard.js'));
const source=fs.readFileSync(path.join(root,'js','src','dwains-homepage-card.js'),'utf8');
const revision=crypto.createHash('sha1').update('blob '+bundle.length+'\0').update(bundle).digest('hex').slice(0,8);
assert(fs.readFileSync(path.join(root,'const.py'),'utf8').includes('FRONTEND_ASSET_REVISION = "'+revision+'"'));
assert(fs.readFileSync(path.join(root,'js','dwains-dashboard-loader.js'),'utf8').includes('dwains-more-'+revision+'.js'));
assert.deepEqual(fs.readFileSync(path.join(root,'js','dwains-more-'+revision+'.js')),bundle);
const versions=[['source',get(source)],['bundle',get(bundle.toString('utf8'))]];
function render(method,name,states,fan){
 const st=Object.fromEntries(states.map((state,i)=>['sensor.a'+i,{state:state[0],attributes:{device_class:'aqi',...(state[1]||{})}}]));
 return method._renderAreaButton.call({_roomAqiValue:method._roomAqiValue,_roomAqiColor:method._roomAqiColor,_hass:{states:st},configuration:conf,_entitiesByDomain:()=>({light:[{}],fan:fan?[{}]:[]}),_areaBinarySensorValues:()=>['19.9°C','45.3%'],_areaSensorDeviceClasses:()=>[],_isOn:(_,d)=>d==='fan'&&fan?1:0,_climateState:()=>'(24°C)',_roomDomainEntities:()=>[],_roomDeviceActive:()=>false,_laundryWindowBadgeState:()=>null},{area:{area_id:'sample',name},entities:Object.keys(st)});
}
for(const room of ['안방','해담이방','하늘이방','거실']){
 for(const [states,value,color] of [[[],null,null],[[['unavailable'],['500',{valid_sources:1}]],null,null],[[['17']],17,'#22c55e'],[[['0']],0,'#22c55e'],[[['17'],['151']],151,'#ef4444']]){
  for(const fan of [true,false]){
   for(const [kind,mod] of versions){
   const now=render(mod,room,states,fan);
   const scope=(s)=>s.match(/<h3[^>]*>[\s\S]*?<\/h3>/)[0];
   assert(scope(now).includes('>'+room+'<'));assert(!scope(now).includes('room-sensor-aqi'));
   const row=now.match(/<div class="sensors text-gray[^"]*"[^>]*>[\s\S]*?<\/div>/)[0];
   assert(row.includes('19.9°C')&&row.includes('45.3%'));
   if(value===null){assert(!now.includes('room-sensor-aqi'));assert(!now.includes('room-aqi-badge'));}
   else {assert(row.includes('AQI '+value));assert(row.includes(color));assert(row.indexOf('45.3%')<row.indexOf('class="room-sensor-aqi"'));assert.equal((now.match(/class="room-sensor-aqi"/g)||[]).length,1);assert(!now.includes('room-fan-aqi-pair'));assert(!now.includes('room-aqi-badge'));}
   assert.equal((now.match(/class="info-badge toggle-badge/g)||[]).length,fan?2:1,kind+' '+room);
   }
  }
 }
}
console.log('80 source and bundle render fixtures passed; revision and served bundle match.');
