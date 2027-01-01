import { moreInfo } from "./card-tools-compat";
import { popUp } from "./dwains-popup";
import { mdiDotsVertical, mdiCog } from "@mdi/js";
import { css, html, LitElement } from 'lit';
import Cookies from 'js-cookie'
import {
  WEATHER_ICONS,
  STATES_OFF,
  UNAVAILABLE_STATES,
  SENSOR_DOMAINS,
  ALERT_DOMAINS,
  COVER_DOMAINS,
  TOGGLE_DOMAINS,
  CLIMATE_DOMAINS,
  OTHER_DOMAINS,
  DEVICE_CLASSES,
  DOMAIN_STATE_ICONS,
  ALARM_ICONS,
 } from './variables'
import { computeDomain} from './frontend-helpers';
import Sortable from 'sortablejs/modular/sortable.complete.esm.js';
import translateEngine from './translate-engine';
import { createCardElementSafe, resolveEntityName } from './helpers';
import {
  subtleDetailViewStyles,
  subtleHomepageStyles,
} from './styles/dwains-subtle-style';
const { EventSubscriptionOwner } = require('./event-subscription-owner');
const {
  averageEntityStates,
  countActiveEntities,
  groupEntityStatesByDomain,
  isEntityHiddenInArea,
  localizedClimateState,
} = require('./entity-aggregation');
const { TimerOwner } = require('./timer-owner');
const { PopupOpenScheduler } = require('./popup-open-scheduler');
const { ReloadableLoadOwner } = require('./reloadable-load-owner');
const { hassConnectionIdentity, hasHassConnectionChanged } = require('./hass-connection');
const { websocketReadStore } = require('./websocket-read-store');
const { loadDashboardRegistrySnapshot } = require('./dashboard-registry-snapshot');
const { resolveHass } = require('./hass-provider');
const { loadCardHelpers } = require('./card-helpers-loader');
const { closeParentDropdown } = require('./dropdown-controller');
const { defineDwainsElement } = require('./custom-element-registration');
const { attachDeferredCard } = require('./deferred-card');
const {
  entityRecoveryActions,
  entitySettingsFromConfiguration,
} = require('./entity-settings-config');
const {
  createHomepageCardElement,
  propagateHomepageHass,
} = require('./homepage-card-runtime');
const {
  areaBinarySensorDeviceClasses,
  areaBinarySensorEntities,
  areaSensorDeviceClasses,
  groupingMode,
  readBooleanCookie,
  resolveGroupingPreference,
} = require('./homepage-preferences');
const {
  collectAreaBinarySensorValues,
  entityBelongsToArea,
  summaryTranslationKey,
} = require('./area-binary-sensors');

function getDwainsHass() {
  return resolveHass();
}

	  class HomepageCard extends LitElement {
    static get properties() {
      return {
        data: {},
        favorites: {},
        favoriteEditMode: {},
        selectedArea: {},
        areaEditMode: {},
        areaViewEditMode: {},
        areaViewDisplayGrouped: {},
        areaDisplayGrouped: {},
      };
    }

    constructor() {
      super();
      this._subscriptions = new EventSubscriptionOwner();
      this._timers = new TimerOwner();
      this._popupOpens = new PopupOpenScheduler(this._timers);
      this._loads = new ReloadableLoadOwner((context) => this._loadConfiguration(context));
      this._startedHass = undefined;
    }

	    async loadHelpers() {
	      return loadCardHelpers();
	    }

    _entityDisplayName(entityId, entityRegistryEntry) {
      const entityEntry = entityRegistryEntry || this.entitiesById?.get(entityId);
      const deviceEntry = entityEntry?.device_id
        ? this.devicesById?.get(entityEntry.device_id)
        : undefined;
      return resolveEntityName(
        this._hass,
        this.configuration,
        entityId,
        entityEntry,
        deviceEntry,
      );
    }

    /**
     * @param {any} hass
     */
    set hass(hass) {
      const connectionChanged = hasHassConnectionChanged(this._hass, hass);
      this._hass = hass;
      propagateHomepageHass(this, hass);
      if(this.startedUp){
        this._update_hass(hass);
      }
      if (connectionChanged && this.isConnected) {
        this._subscriptions.disconnect();
        this._subscriptions.connect();
      }
      void this._startIfReady(connectionChanged);
    }

	    _update_hass(hass){
	      this._hass = hass;
	      propagateHomepageHass(this, hass);

	      //console.log('set hass runned');
	      if(this.data == null || this.data.length === 0) return;

      //Only update the cards for the opened area page.
	      this.data.forEach((data) => {
	        if(data.area.area_id == this.selectedArea){
	          data.cards.forEach((item) => {
	            if(item.card) item.card.hass = hass;
	          });
	          data.customCardsTop.forEach((item) => {
	            if(item.card) item.card.hass = hass;
	          });
	          data.customCardsBottom.forEach((item) => {
	            if(item.card) item.card.hass = hass;
	          });
	        }
	      });

	      if(this.favorites.length != 0){
	        this.favorites.forEach((item) => {
	          if(item.card) item.card.hass = hass;
	        })
	      }
	      if(this.badgesCard) this.badgesCard.hass = hass;

	      if(this.timeout) {
	        this._pendingHassUpdate = true;
	        return;
	      }
	      this.timeout = true;
	      this._pendingHassUpdate = false;
	      const delay = this.areaEditMode || this.favoriteEditMode || this.areaViewEditMode
	        ? 1000
	        : 100;
	      const timer = this._timers.schedule('hass-update-throttle', () => {
	        this.timeout = false;
	        if(this._pendingHassUpdate){
	          this._pendingHassUpdate = false;
	          this.requestUpdate();
	        }
	      }, delay);
	      if(timer === undefined){
	        this.timeout = false;
	        this._pendingHassUpdate = false;
	      }
	      this.requestUpdate();

	    }

    async setConfig(config) {
      this.startedUp = false;
      this.timeout = false;
      this._pendingHassUpdate = false;

	      if (!this._hass) this._hass = getDwainsHass();

      this.selectedArea = window.location.hash.substring(1);
      this.areaEditMode = false;
      this.favoriteEditMode = false;
      this.areaViewEditMode = false;
      this.areaViewDisplayGrouped = this._areaViewDisplayGroupedFromClient();
      this.areaDisplayGrouped = this._areaDisplayGroupedFromClient();

      this._config = config;

      this._cardHelpersReady = this.loadHelpers();
      this.cardHelpers = await this._cardHelpersReady;
      await this._startIfReady();
    }

    _areaViewDisplayGroupedFromClient(){
      return readBooleanCookie(Cookies, 'dwains_more_areaViewDisplayGrouped');
    }

    _areaViewGroupingMode(){
      return groupingMode(this.configuration, 'area_view_grouping_mode');
    }

    _areaViewDisplayGroupedFromPreference(){
      return resolveGroupingPreference(
        this.configuration,
        'area_view_grouping_mode',
        this._areaViewDisplayGroupedFromClient(),
      );
    }

    _applyAreaViewGroupingPreference(){
      this.areaViewDisplayGrouped = this._areaViewDisplayGroupedFromPreference();
    }

    _areaDisplayGroupedFromClient(){
      return readBooleanCookie(Cookies, 'dwains_more_areaDisplayGrouped');
    }

    _areaFloorGroupingMode(){
      return groupingMode(this.configuration, 'area_floor_grouping_mode');
    }

    _areaDisplayGroupedFromPreference(){
      return resolveGroupingPreference(
        this.configuration,
        'area_floor_grouping_mode',
        this._areaDisplayGroupedFromClient(),
      );
    }

    _applyAreaDisplayGroupingPreference(){
      this.areaDisplayGrouped = this._areaDisplayGroupedFromPreference();
    }

	    

    /* DD_MORE_CO2_24H_V1 */
    _co2Sensor(){
      const states=this._hass?.states||{};
      const candidates=Object.values(states).filter(s=>s.entity_id.startsWith("sensor.")&&(s.attributes?.device_class==="carbon_dioxide"||(/(?:co2|carbon_dioxide|isanhwatanso|이산화탄소)/i.test(s.entity_id+" "+(s.attributes?.friendly_name||""))&&String(s.attributes?.unit_of_measurement).toLowerCase()==="ppm")));
      const kitchen=candidates.filter(s=>/(?:jubang|kitchen|주방)/i.test(s.entity_id+" "+(s.attributes?.friendly_name||"")));
      return kitchen.length===1?kitchen[0]:candidates.length===1?candidates[0]:null;
    }
    _co2Value(){const v=this._energyNum(this._co2Sensor()?.state);return v!==null&&v>=0?v:null;}
    _co2Text(v){return v===null||v===undefined?"—":Math.round(v).toLocaleString("ko-KR");}
    _co2Color(v){return v===null?"var(--secondary-text-color)":v>=1500?"#ef6262":v>=1000?"#eac647":"#55ba70";}
    _co2Sync(){
      if(!this.isConnected||window.location.hash.slice(1)!=="dd-energy"||!this._hass?.callWS)return;
      const s=this._co2Sensor();if(!s)return;
      const now=Date.now(),conn=this._hass.connection,old=this._co2Cache;
      if(old?.id===s.entity_id&&old.conn===conn&&(old.pending||now-old.at<300000))return;
      const c={id:s.entity_id,conn,at:now,start:now-86400000,pending:true,rows:old?.id===s.entity_id&&old.conn===conn?old.rows:null};this._co2Cache=c;
      const start=new Date(c.start).toISOString(),end=new Date(now).toISOString();
      const clean=rows=>rows.filter(r=>Number.isFinite(r.t)&&r.t>=c.start-300000&&r.t<=now&&r.v!==null&&r.v>=0).sort((a,b)=>a.t-b.t);
      Promise.resolve().then(async()=>{
        let rows=[];try{const data=await this._hass.callWS({type:"recorder/statistics_during_period",start_time:start,end_time:end,statistic_ids:[c.id],period:"5minute",types:["mean"]});rows=clean((data?.[c.id]||[]).map(r=>({t:Number(r.start),v:this._energyNum(r.mean)})));}catch{}
        if(rows.length<2){const h=await this._hass.callApi("GET","history/period/"+encodeURIComponent(start)+"?filter_entity_id="+encodeURIComponent(c.id)+"&end_time="+encodeURIComponent(end)+"&minimal_response&no_attributes");rows=clean((h?.[0]||[]).map(r=>({t:Date.parse(r.last_changed||r.last_updated),v:this._energyNum(r.state)})));}
        return rows;
      }).then(rows=>{if(this._co2Cache!==c)return;c.rows=rows;c.pending=false;c.error=false;if(this.isConnected)this.requestUpdate();}).catch(()=>{if(this._co2Cache!==c)return;c.pending=false;c.error=true;if(this.isConnected)this.requestUpdate();});
    }
    _renderCo2Detail(tag){
      const value=this._co2Value(),sensor=this._co2Sensor(),c=this._co2Cache,rows=(c?.id===sensor?.entity_id?c?.rows:null)||[];
      const end=c?.at||Date.now(),start=end-86400000,values=rows.map(r=>r.v);
      const lo=values.length?Math.min(...values):null,hi=values.length?Math.max(...values):null,avg=values.length?values.reduce((a,b)=>a+b,0)/values.length:null;
      const min=Math.max(0,Math.floor(Math.min(400,lo??400)/200)*200),max=Math.max(1200,Math.ceil(Math.max(hi??0,value??0,1000)/200)*200);
      const x=t=>Math.max(46,Math.min(354,46+(t-start)/86400000*308)),y=v=>8+128*(max-v)/(max-min);
      const path=rows.map((r,i)=>(i===0||r.t-rows[i-1].t>1200000?"M":"L")+x(r.t).toFixed(2)+" "+y(r.v).toFixed(2)).join(" ");
      const times=Array.from({length:5},(_,i)=>new Date(start+i*21600000).toLocaleTimeString("ko-KR",{timeZone:"Asia/Seoul",hour:"2-digit",minute:"2-digit",hour12:false}));
      const ticks=Array.from({length:5},(_,i)=>max-(max-min)*i/4);
      return tag`<ha-card class="dd-co2-detail"><div class="dd-co2-head"><ha-icon icon="mdi:molecule-co2"></ha-icon><div><h3>CO₂ (이산화탄소)</h3><small>최근 24시간 · ppm</small></div><div class="dd-co2-current"><strong style=${"color:"+this._co2Color(value)}>${this._co2Text(value)}</strong> <small>ppm</small><small class="dd-co2-status" style=${"color:"+this._co2Color(value)}>${value===null?"측정값 없음":value>=1000?"환기 필요":"양호"}</small></div></div>
      ${rows.length>=2?tag`<div class="dd-co2-chart"><svg viewBox="0 0 360 158" role="img" aria-label="최근 24시간 이산화탄소 농도 그래프">${ticks.map(v=>tag`<svg x="0" y=${y(v)-7} width="360" height="14"><line x1="46" y1="7" x2="354" y2="7" stroke="currentColor" opacity=".16"/><text x="40" y="10" text-anchor="end" fill="currentColor" font-size="10">${Math.round(v).toLocaleString("ko-KR")}</text></svg>`)}<path d=${path} fill="none" stroke="var(--primary-color)" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"/>${times.map((t,i)=>tag`<svg x=${46+i*77-18} y="140" width="36" height="16"><text x="18" y="12" text-anchor="middle" fill="currentColor" font-size="10">${t}</text></svg>`)}</svg></div>`:tag`<div class="dd-energy-message">${!sensor?"CO₂ 센서를 찾을 수 없습니다.":c?.pending||!c?"기록 불러오는 중…":c.error?"기록 조회 실패":"최근 24시간 기록 부족"}</div>`}
      <div class="dd-co2-stats">${[["24시간 평균",avg],["최저",lo],["최고",hi]].map(([label,v])=>tag`<div><small>${label}</small><strong>${this._co2Text(v)} <small>ppm</small></strong></div>`)}</div></ha-card>`;
    }
    /* DD_MORE_ENERGY_V1 */
    _energyDefs(){return [
      ["electric","전기","mdi:lightning-bolt","#eac647","kWh","W",1],
      ["heat","난방","mdi:thermometer","#ef6262","m³","m³/h",2],
      ["hotwater","온수","mdi:water-thermometer-outline","#efa050","m³","m³/h",1],
      ["water","수도","mdi:water-outline","#68a5ed","m³","m³/h",1]
    ];}
    _energyDate(){const t=new Date(Date.now()+9*3600000);return {y:t.getUTCFullYear(),m:t.getUTCMonth(),d:t.getUTCDate()};}
    _energyStart(y,m,d=1){return new Date(Date.UTC(y,m,d)-9*3600000).toISOString();}
    _energyId(key,suffix="total"){return "sensor.bestin_energy_"+key+"_"+suffix;}
    _energySync(){
      if(!this.isConnected||!this._hass?.callWS||!this.data?.length)return;
      const selected=window.location.hash.slice(1)==="dd-energy";
      if(selected)this._co2Sync();
      if(!selected&&window.location.hash)return;
      const now=Date.now(),date=this._energyDate(),conn=this._hass.connection;
      if(this._energyConn!==conn){this._energyConn=conn;this._energyCache={};}
      const cache=this._energyCache??={};
      const mode=selected&&this._energyPeriod==="month"?"month":"day";
      for(const period of new Set(["day",mode])){
        const start=period==="day"?this._energyStart(date.y,date.m):this._energyStart(date.y,date.m-11);
        const old=cache[period];
        if(old?.start===start&&(old.pending||now-old.at<300000))continue;
        const item={start,at:now,pending:true,rows:old?.start===start?old.rows:null};
        cache[period]=item;
        const ids=this._energyDefs().map(d=>this._energyId(d[0]));
        Promise.resolve().then(()=>this._hass.callWS({type:"recorder/statistics_during_period",start_time:start,end_time:new Date(now).toISOString(),statistic_ids:ids,period,types:["change"]})).then(rows=>{
          if(this._energyCache!==cache||cache[period]!==item)return;
          item.rows=rows;item.pending=false;item.error=false;
          if(this.isConnected)this.requestUpdate();
        }).catch(()=>{
          if(this._energyCache!==cache||cache[period]!==item)return;
          item.pending=false;item.error=true;if(this.isConnected)this.requestUpdate();
        });
      }
    }
    _energyRows(key,period="day"){return this._energyCache?.[period]?.rows?.[this._energyId(key)]||[];}
    _energyNum(v){return v!==null&&v!==undefined&&v!==""&&Number.isFinite(Number(v))?Number(v):null;}
    _energyFormat(v,dec){return v===null||v===undefined?"—":Number(v).toFixed(dec);}
    _energySummary(key){
      const rows=this._energyRows(key),date=this._energyDate(),today=Date.parse(this._energyStart(date.y,date.m,date.d));
      const valid=rows.filter(r=>this._energyNum(r.change)!==null);
      const day=valid.find(r=>Number(r.start)===today);
      return {day:day?Number(day.change):null,month:valid.length?valid.reduce((n,r)=>n+Number(r.change),0):null};
    }
    _energyOpen(){window.location.hash="dd-energy";this.selectedArea="dd-energy";window.scrollTo(0,0);this._energySync();this.requestUpdate();}
    _energyKey(e){if(e.key==="Enter"||e.key===" "){e.preventDefault();this._energyOpen();}}

    /* DD_MORE_ENERGY_COST_V1 DD_MORE_WIRYE_RATE_202610 */
    _energyRates(){
      if(this._energyRateConfig)return this._energyRateConfig;
      let saved={};try{saved=JSON.parse(localStorage.getItem("dd-more-energy-rates-wirye-202610-v2")||"{}")||{};}catch{}
      const clean=v=>v!==null&&v!==""&&v!==undefined&&Number.isFinite(Number(v))&&Number(v)>=0&&Number(v)<=1000000?Number(v):null;
      return this._energyRateConfig={electric:saved.electric==="low"?"low":"high",heat:clean(saved.heat)??119845,heatCustom:!!saved.heatCustom,hotwater:clean(saved.hotwater)??6793,hotwaterCustom:!!saved.hotwaterCustom,water:clean(saved.water)??1249,waterCustom:!!saved.waterCustom};
    }
    _energySaveRate(key,event){
      const rates={...this._energyRates()},v=event.currentTarget.value;
      if(key==="electric")rates.electric=v==="low"?"low":"high";
      else if(v.trim()===""){rates[key]=key==="hotwater"?6793:key==="water"?1249:119845;rates[key+"Custom"]=false;}
      else if(Number.isFinite(Number(v))&&Number(v)>=0&&Number(v)<=1000000){rates[key]=Number(v);rates[key+"Custom"]=true;}
      else{return;}
      this._energyRateConfig=rates;try{localStorage.setItem("dd-more-energy-rates-wirye-202610-v2",JSON.stringify(rates));}catch{}
      this.requestUpdate();
    }
    _energyBill(key,amount,month,baseCharge=true){
      const v=this._energyNum(amount);if(v===null||v<0)return null;
      const rates=this._energyRates();
      if(key!=="electric"){const r=rates[key];return r===null||r===undefined?null:Math.round(v*r);}
      const high=rates.electric==="high",summer=month===6||month===7,winter=month===11||month===0||month===1;
      const a=summer?300:200,b=summer?450:400,unit=high?[105,174,242.3]:[120,214.6,307.3],basic=high?[730,1260,6060]:[910,1600,7300];
      let power=Math.min(v,a)*unit[0]+Math.max(0,Math.min(v,b)-a)*unit[1]+Math.max(0,v-b)*unit[2];
      if((summer||winter)&&v>1000)power+=(v-1000)*((high?601.3:736.2)-unit[2]);
      const subtotal=Math.floor(power)+Math.floor(v*9)+Math.floor(v*5)+(baseCharge?basic[v<=a?0:v<=b?1:2]:0);
      return Math.floor((subtotal+Math.round(subtotal*.1)+Math.floor(subtotal*.027/10)*10)/10)*10;
    }
    _energyWon(v){return v===null||v===undefined?"—":Math.round(v).toLocaleString("ko-KR")+"원";}
    _energyCosts(key,summary){
      const date=this._energyDate(),total=summary.month,today=summary.day,rows=this._energyRows(key);
      const month=this._energyBill(key,total,date.m);
      const before=total===null||today===null?null:Math.max(0,total-today);
      const prev=this._energyBill(key,before,date.m,before!==0);
      const day=key==="electric"?(month===null||prev===null||today===null?null:today===0?0:Math.max(0,month-prev)):this._energyBill(key,today,date.m);
      const dayStart=Date.parse(this._energyStart(date.y,date.m,date.d));
      const done=rows.filter(r=>Number(r.start)<dayStart&&this._energyNum(r.change)!==null);
      const count=new Set(done.map(r=>Number(r.start))).size;
      const days=new Date(Date.UTC(date.y,date.m+1,0)).getUTCDate();
      const projected=total!==null&&count===date.d-1&&count>=3?Math.max(total,done.reduce((n,r)=>n+Number(r.change),0)/count*days):null;
      return {day,month,forecast:this._energyBill(key,projected,date.m)};
    }
    _renderEnergyRates(tag){
      const r=this._energyRates();
      return tag`<details class="dd-energy-rate-settings"><summary>위례2차 아이파크 · 2026년 10월분 단가 설정</summary><div class="dd-energy-rate-fields">
        <label>전기 계약<select .value=${r.electric} @change=${e=>this._energySaveRate("electric",e)}><option value="high">주택용 고압 (기본)</option><option value="low">주택용 저압</option></select></label>
        <label>난방 (원/표시값 1단위, 추정)<input type="number" min="0" max="1000000" step="any" placeholder="단가 입력" .value=${r.heat===null?"":String(r.heat)} @change=${e=>this._energySaveRate("heat",e)}></label>
        <label>온수 (원/m³)<input type="number" min="0" max="1000000" step="any" .value=${String(r.hotwater)} @change=${e=>this._energySaveRate("hotwater",e)}></label>
        <label>수도 (원/m³)<input type="number" min="0" max="1000000" step="any" .value=${String(r.water)} @change=${e=>this._energySaveRate("water",e)}></label>
      </div><small>위례2차 아이파크 2026년 10월 관리비 명세서: 온수 6,793원/톤(기재 단가), 세대 수도 약 1,249원/톤(부과액÷사용량, 서울 공시 1,230원/m³). 난방 119,845원은 명세서 기재 단가이나 HA 원본 단위와 대조 전이라 잠정 계산입니다. 전기 계약은 확인되지 않아 고압을 기본 가정합니다. 세대 사용분 추정, 공용·할인 제외. 설정은 이 브라우저에 저장됩니다.</small></details>`;
    }

    _energySetPeriod(period){this._energyPeriod=period;this._energySync();this.requestUpdate();}
    _renderEnergyCard(tag){
      if(this.areaEditMode)return "";
      const active=window.location.hash.slice(1)==="dd-energy";
      return tag`<div class="dd-energy-wrapper" data-energy-card><div class="flex justify-between h-44 p-3 area-button dd-more-room-card dd-energy-room ${active?"dd-more-current":""}" data-area-id="dd-energy" role="button" tabindex="0" aria-label="에너지 사용량 상세" @click=${this._energyOpen} @keydown=${this._energyKey}>
        <div class="dd-energy-mini-head"><ha-icon icon="mdi:molecule-co2"></ha-icon><h3 class="dd-co2-mini">CO₂ <span style=${"color:"+this._co2Color(this._co2Value())}>${this._co2Text(this._co2Value())}</span> <small>ppm</small></h3><ha-icon class="dd-energy-chevron" icon="mdi:chevron-right"></ha-icon></div>
        <div class="dd-energy-mini-table"><span></span><span></span><span>오늘</span><span>이번 달</span>
        ${this._energyDefs().map(d=>{const [key,name,icon,color,unit,rt,dec]=d;const s=this._energySummary(key);return tag`<ha-icon .icon=${icon} style=${"color:"+color}></ha-icon><b>${name}</b><span>${this._energyFormat(s.day,dec)}</span><span>${this._energyFormat(s.month,dec)}</span>`;})}</div>
        <small class="dd-energy-mini-note">전기 kWh · 그 외 m³</small>
      </div></div>`;
    }
    _renderEnergyNav(tag){return tag`<button type="button" data-area-id="dd-energy" aria-current=${window.location.hash.slice(1)==="dd-energy"?"true":"false"} @click=${this._energyOpen} title="에너지"><ha-icon icon="mdi:lightning-bolt"></ha-icon><span>에너지</span></button>`;}
    _renderEnergyDetail(tag){
      if(window.location.hash.slice(1)!=="dd-energy")return "";
      const period=this._energyPeriod==="month"?"month":"day",cache=this._energyCache?.[period],date=this._energyDate();
      const slots=period==="day"?Array.from({length:date.d},(_,i)=>({start:Date.parse(this._energyStart(date.y,date.m,i+1)),label:String(i+1)})):Array.from({length:12},(_,i)=>{const x=new Date(Date.UTC(date.y,date.m-11+i,1));return {start:Date.parse(this._energyStart(x.getUTCFullYear(),x.getUTCMonth())),label:(x.getUTCMonth()+1)+"월"};});
      return tag`<div class="dd-area-view w-full mb-12 block dd-energy-detail" id="dd-energy">
        ${this._renderCo2Detail(tag)}
        <section class="dd-energy-section" aria-label="에너지 사용량">
        <div class="dd-area-view-header dd-detail-view-header"><div class="dd-area-view-title dd-detail-view-title"><h2 class="font-semibold text-lg"><ha-icon icon="mdi:lightning-bolt"></ha-icon> 에너지 사용량</h2><span class="text-gray">BESTIN · 시간별 장기 통계 기준</span></div></div>
        <div class="dd-energy-tabs"><button type="button" aria-pressed=${period==="day"} @click=${()=>this._energySetPeriod("day")}>일별</button><button type="button" aria-pressed=${period==="month"} @click=${()=>this._energySetPeriod("month")}>월별</button></div>
        ${this._renderEnergyRates(tag)}
        ${cache?.error?tag`<div class="dd-energy-message">통계 조회 실패 · 기존 자료가 있으면 표시합니다.</div>`:!cache?.rows?tag`<div class="dd-energy-message">통계 불러오는 중…</div>`:""}
        <div class="dd-energy-detail-grid">${this._energyDefs().map(d=>{
          const [key,name,icon,color,unit,rt,dec]=d,s=this._energySummary(key),current=this._energyNum(this._hass?.states?.[this._energyId(key,"realtime")]?.state);
          const cost=this._energyCosts(key,s),rates=this._energyRates();
          const map=new Map(this._energyRows(key,period).map(r=>[Number(r.start),this._energyNum(r.change)]));
          const values=slots.map(x=>map.get(x.start)??null);
          const max=Math.max(.001,...values.filter(x=>x!==null&&x>=0));
          return tag`<ha-card class="dd-energy-graph" style=${"--energy-color:"+color}>
            <div class="dd-energy-graph-head"><ha-icon .icon=${icon}></ha-icon><h3>${name}</h3><small>현재 ${current===null?"—":current+" "+rt}</small></div>
            <div class="dd-energy-totals"><div><small>오늘 사용량</small><strong>${this._energyFormat(s.day,dec)} <small>${unit}</small></strong><span class="dd-energy-cost">약 ${this._energyWon(cost.day)}</span></div><div><small>이번 달 사용량</small><strong>${this._energyFormat(s.month,dec)} <small>${unit}</small></strong><span class="dd-energy-cost">약 ${this._energyWon(cost.month)}</span></div></div>
            <div class="dd-energy-forecast"><span>월말 예상 요금</span><strong>${this._energyWon(cost.forecast)}</strong></div>
            <small class="dd-energy-cost-note">${key==="electric"?"주택용 "+(rates.electric==="high"?"고압":"저압")+" 가정 · 오늘은 누진 증가분":key==="heat"?(rates.heatCustom?"입력 단가":"119,845원/표시값 1단위 가정")+" · HA 난방 단위 미확인":key==="hotwater"?(rates.hotwaterCustom?"입력 단가":"10월 명세서 기재 단가 6,793원/m³"):key==="water"?(rates.waterCustom?"입력 단가":"10월 세대 평균 부과단가 약 1,249원/m³"):"입력한 단가 기준"} · 월말은 완료된 일평균 기준</small>
            <div class="dd-energy-chart" role="img" aria-label=${name+" "+(period==="day"?"일별":"월별")+" 사용량 "+slots.map((x,i)=>x.label+": "+(values[i]===null?"기록 없음":values[i])).join(", ")}>
              <div class="dd-energy-axis"><span>${this._energyFormat(max,dec)}</span><span>${this._energyFormat(max/2,dec)}</span><span>0</span></div>
              <div class="dd-energy-bars">${slots.map((x,i)=>{const v=values[i];return tag`<div class="dd-energy-bar-slot" title=${x.label+" · "+(v===null?"기록 없음":this._energyFormat(v,dec)+" "+unit)}><div class="dd-energy-bar-track"><span class=${v===null?"missing":""} style=${"height:"+(v===null?0:Math.max(1,100*Math.max(0,v)/max))+"%"}></span></div><small>${period==="month"||i===0||i===slots.length-1||(i+1)%5===0?x.label:""}</small></div>`;})}</div>
            </div>
            ${period==="month"&&key==="water"&&values.some(v=>v!==null&&v>100)?tag`<small class="dd-energy-warning">비정상적으로 높은 과거 수도 통계 포함 · 검침값 확인 필요</small>`:""}
            ${values.every(v=>v===null)?tag`<small>저장된 통계 없음</small>`:""}
          </ha-card>`;
        })}</div></section></div>`;
    }

    _moreConnect() { if(this._moreRoute)return; this._moreRoute=()=>{if(!this.isConnected)return;const id=window.location.hash.slice(1);if(id&&(id==="dd-energy"||this.data?.some(item=>item.area.area_id===id)))this.selectedArea=id;this.requestUpdate();}; window.addEventListener("hashchange",this._moreRoute); this._moreSensorFitConnect(); }
    _moreDisconnect() { if(this._moreRoute)window.removeEventListener("hashchange",this._moreRoute);this._moreRoute=undefined; this._moreSensorFitDisconnect(); this._moreMotionClear(); this._moreForecastStop(); }

  _moreFitSensors(){
    if(!this.isConnected||!this.shadowRoot)return;
    const key="--dd-more-sensor-fit-size";
    const active=window.matchMedia("(orientation: landscape) and (min-width: 480px)").matches;
    const rows=active?[...this.shadowRoot.querySelectorAll(".dd-more-selected .dd-more-room-card > .dd-more-room-main .sensors")].filter(e=>e.clientWidth>0&&e.textContent.trim()):[];
    const first=rows[0];
    if(first!==this._moreFitObserved){
      this._moreFitObserver?.disconnect();this._moreFitObserved=first;
      if(first&&window.ResizeObserver){this._moreFitObserver??=new ResizeObserver(()=>this._moreQueueSensorFit());this._moreFitObserver.observe(first);}
    }
    if(!rows.length){this._moreFitSignature=undefined;this.style.removeProperty(key);return;}
    const rootSize=parseFloat(getComputedStyle(document.documentElement).fontSize);
    const signature=JSON.stringify([rootSize, ...rows.map(e=>[e.clientWidth,e.textContent,getComputedStyle(e).fontFamily,getComputedStyle(e).fontWeight])]);
    if(signature===this._moreFitSignature)return;
    this._moreFitSignature=signature;
    const max=1.02*rootSize;
    this.style.setProperty(key,max+"px");
    const range=document.createRange();
    const width=e=>{range.selectNodeContents(e);return range.getBoundingClientRect().width;};
    let best=max;
    for(const row of rows){const w=width(row);if(w>row.clientWidth-.5)best=Math.min(best,max*(row.clientWidth-.5)/w);}
    best=Math.max(1,Math.floor(best*100)/100);
    this.style.setProperty(key,best+"px");
    // Guard against font hinting/rounding; use the largest common size that fits.
    for(let n=0;n<4;n++){if(rows.every(e=>width(e)<=e.clientWidth+.05))break;best=Math.max(1,best-.1);this.style.setProperty(key,best+"px");}
  }
  _moreQueueSensorFit(){if(this._moreFitFrame||!this.isConnected)return;this._moreFitFrame=requestAnimationFrame(()=>{this._moreFitFrame=0;this._moreFitSensors();});}
  _moreSensorFitConnect(){this._moreFitResize=()=>this._moreQueueSensorFit();window.addEventListener("resize",this._moreFitResize);document.fonts?.ready.then(()=>{this._moreFitSignature=undefined;this._moreQueueSensorFit();});}
  _moreSensorFitDisconnect(){window.removeEventListener("resize",this._moreFitResize);this._moreFitObserver?.disconnect();this._moreFitObserved=undefined;this._moreFitSignature=undefined;if(this._moreFitFrame)cancelAnimationFrame(this._moreFitFrame);this._moreFitFrame=0;this.style.removeProperty("--dd-more-sensor-fit-size");}


  _moreMotionClear(){
    const state=this._moreMotion;
    if(!state)return;
    this._moreMotion=undefined;
    for(const a of state.animations)a.cancel();
    state.layer.remove();
  }
  _moreMotionSnapshot(columns){
    const selected=columns.classList.contains("dd-more-selected");
    const area=columns.querySelector("#areas");
    const clip=area?.getBoundingClientRect()||columns.getBoundingClientRect();
    const records=new Map();
    for(const card of columns.querySelectorAll(".dd-more-room-card")){
      const r=card.getBoundingClientRect(), id=card.dataset.areaId;
      if(!id||!r.width||!r.height)continue;
      const visible=r.bottom>Math.max(0,clip.top)&&r.top<Math.min(window.innerHeight,clip.bottom)&&r.right>Math.max(0,clip.left)&&r.left<Math.min(window.innerWidth,clip.right);
      const record={rect:r,visible};
      if(visible){
        const clone=card.cloneNode(true);
        // The clone is visual only. Preserve actual custom icon properties.
        const originalIcons=card.querySelectorAll("ha-icon"),icons=clone.querySelectorAll("ha-icon");
        icons.forEach((icon,i)=>{const source=originalIcons[i];if(source){icon.hass=source.hass;icon.icon=source.icon||source.getAttribute("icon");}});
        record.clone=clone;
      }
      records.set(id,record);
    }
    return {selected,records,sensorSize:this.style.getPropertyValue("--dd-more-sensor-fit-size")};
  }
  _moreMotionPlay(snapshot,columns){
    const layer=document.createElement("div");
    layer.className="dd-dashboard-style-refresh dd-more-motion-layer"+(snapshot.selected?" dd-more-selected":"");
    layer.setAttribute("aria-hidden","true");
    layer.inert=true;
    if(snapshot.sensorSize)layer.style.setProperty("--dd-more-sensor-fit-size",snapshot.sensorSize);
    const state={layer,animations:[]};
    this._moreMotion=state;
    this.shadowRoot.append(layer);
    const options={duration:240,easing:"cubic-bezier(.2,.75,.25,1)",fill:"both"};
    const animate=(el,frames,opts=options)=>{const a=el.animate(frames,opts);state.animations.push(a);return a;};
    for(const card of columns.querySelectorAll(".dd-more-room-card")){
      const old=snapshot.records.get(card.dataset.areaId),r=card.getBoundingClientRect();
      if(!r.width||!r.height)continue;
      if(old?.clone){
        const c=old.clone, a=old.rect;
        c.removeAttribute("data-area-id");
        c.classList.add("dd-more-motion-ghost");
        for(const [key,val] of Object.entries({left:a.left+"px",top:a.top+"px",width:a.width+"px",height:a.height+"px",minHeight:a.height+"px",maxHeight:a.height+"px",margin:"0",boxSizing:"border-box"})){
          c.style.setProperty(key.replace(/[A-Z]/g,m=>"-"+m.toLowerCase()),val,"important");
        }
        layer.append(c);
        const end="translate3d("+(r.left-a.left)+"px,"+(r.top-a.top)+"px,0) scale("+(r.width/a.width)+","+(r.height/a.height)+")";
        animate(c,[{transform:"translate3d(0,0,0) scale(1,1)"},{transform:end}]);
        animate(c,[{opacity:1,offset:0},{opacity:1,offset:.70},{opacity:0,offset:1}],{duration:240,easing:"linear",fill:"both"});
        animate(card,[{opacity:0,offset:0},{opacity:0,offset:.70},{opacity:1,offset:1}],{duration:240,easing:"linear",fill:"both"});
      }else{
        animate(card,[{opacity:0},{opacity:1}],{duration:190,easing:"ease-out",fill:"both"});
      }
    }
    const panel=columns.classList.contains("dd-more-selected")?columns.querySelector(".dd-more-detail"):columns.querySelector(".dd-more-home-summary");
    if(panel&&panel.getClientRects().length)animate(panel,[{opacity:0,transform:"translate3d(12px,0,0)"},{opacity:1,transform:"translate3d(0,0,0)"}],{duration:210,easing:options.easing,fill:"both"});
    Promise.allSettled(state.animations.map(a=>a.finished)).then(()=>{if(this._moreMotion===state)this._moreMotionClear();});
  }
  scheduleUpdate(){
    const columns=this.shadowRoot?.querySelector(".dd-homepage-columns"),id=window.location.hash.slice(1);
    const selected=!!id&&!!this.data?.some(item=>item.area.area_id===id);
    const landscape=window.matchMedia("(orientation: landscape) and (min-width: 480px) and (prefers-reduced-motion: no-preference)").matches;
    if(!columns||!landscape||typeof Element.prototype.animate!=="function"||document.visibilityState!=="visible"||columns.classList.contains("dd-more-selected")===selected||this.areaEditMode||this.areaViewEditMode||this.favoriteEditMode)return super.scheduleUpdate();
    this._moreMotionClear();
    const snapshot=this._moreMotionSnapshot(columns);
    const result=super.scheduleUpdate();
    const play=()=>{
      if(!this.isConnected)return;
      const next=this.shadowRoot?.querySelector(".dd-homepage-columns");
      if(!next||next.classList.contains("dd-more-selected")!==selected)return;
      this._moreFitSensors();
      this._moreMotionPlay(snapshot,next);
    };
    if(result&&typeof result.then==="function")return result.then(play);
    play();return result;
  }

_moreResetDetailScroll(){const id=window.location.hash.slice(1);if(id===this._moreDetailScrollId)return;this._moreDetailScrollId=id;if(id&&window.matchMedia("(orientation: landscape) and (min-width: 480px)").matches){const panel=this.shadowRoot?.querySelector(".dd-homepage-columns.dd-more-selected > .dd-more-detail");if(panel)panel.scrollTop=0;}}
_moreForecastStop(){const old=this._moreForecastSubscription;this._moreForecastSubscription=undefined;this._moreForecastDays=[];if(old?.unsubscribe)Promise.resolve().then(()=>old.unsubscribe()).catch(()=>{});}
_moreForecastSync(){const id=this.configuration?.homepage_header?.weather_entity,conn=this._hass?.connection,state=id&&this._hass?.states[id];const old=this._moreForecastSubscription;if(!this.isConnected||!id||!conn||!state||!(Number(state.attributes?.supported_features)&1)){if(old)this._moreForecastStop();return;}if(old?.id===id&&old?.conn===conn)return;this._moreForecastStop();const sub={id,conn};this._moreForecastSubscription=sub;this._moreForecastError=false;Promise.resolve().then(()=>conn.subscribeMessage(event=>{if(this._moreForecastSubscription!==sub)return;this._moreForecastDays=Array.isArray(event?.forecast)?event.forecast.slice(0,7):[];this._moreForecastError=false;this.requestUpdate();},{type:"weather/subscribe_forecast",forecast_type:"daily",entity_id:id})).then(unsubscribe=>{if(this._moreForecastSubscription!==sub)return unsubscribe();sub.unsubscribe=unsubscribe;}).catch(()=>{if(this._moreForecastSubscription===sub){this._moreForecastError=true;this.requestUpdate();}});}
_moreWeatherHeader(tag,state,icon,label,time,date,icons){const cfg=this.configuration.homepage_header,attrs=state?.attributes||{},id=cfg.weather_entity,days=Array.isArray(this._moreForecastDays)?this._moreForecastDays:[],unit=attrs.temperature_unit||this._hass.config.unit_system.temperature||"°C",locale=this._hass.locale.language||"ko",zone=this._hass.config.time_zone;const number=v=>v!==null&&v!==undefined&&v!==""&&Number.isFinite(Number(v));const format=v=>number(v)?Number(v).toLocaleString(locale,{maximumFractionDigits:1}):"—";const dayLabel=v=>{try{return new Intl.DateTimeFormat(locale,{weekday:"short",timeZone:zone}).format(new Date(v));}catch{return "—";}};const dayKey=v=>{try{return new Intl.DateTimeFormat("en-US",{weekday:"short",timeZone:zone}).format(new Date(v)).toLowerCase();}catch{return "";}};const info=[number(attrs.humidity)?`습도 ${format(attrs.humidity)}%`:"",number(attrs.wind_speed)?`풍속 ${format(attrs.wind_speed)} ${attrs.wind_speed_unit||""}`:""].filter(Boolean);const forecast=days.length?days.map(day=>tag`<div class="dd-more-forecast-day"><span class="dd-more-forecast-label" data-weather-weekday=${dayKey(day.datetime)}>${dayLabel(day.datetime)}</span><ha-icon data-weather-condition=${day.condition||"unknown"} .icon=${icons[day.condition]||"mdi:weather-cloudy-alert"}></ha-icon><span class="dd-more-forecast-high">${format(day.temperature)}°</span><span class="dd-more-forecast-low">${format(day.templow)}°</span></div>`):tag`<span class="dd-more-forecast-empty">${this._moreForecastError||!(Number(attrs.supported_features)&1)?"일별 예보 없음":"예보 불러오는 중"}</span>`;return !id&&cfg.disable_clock?tag``:tag`<div class="dd-more-weather-header ${!id?"dd-more-weather-no-entity":""} ${cfg.disable_clock?"dd-more-weather-no-clock":""}">${id?tag`<button type="button" class="dd-more-current-weather" .entity=${id} @click=${this._handleMoreInfo} aria-label="현재 날씨 상세"><div class="dd-more-current-weather-main"><ha-icon data-weather-condition=${state?.state||"unknown"} .icon=${icon||"mdi:weather-cloudy-alert"}></ha-icon><span class="dd-more-current-temp">${number(attrs.temperature)?format(attrs.temperature)+unit:"—"}</span></div><span class="dd-more-current-condition">${label||"날씨 정보 없음"}</span>${info.map(v=>tag`<span class="dd-more-current-meta">${v}</span>`)}</button><button type="button" class="dd-more-forecast" .entity=${id} @click=${this._handleMoreInfo} aria-label="일별 날씨 예보">${forecast}</button>`:""}${cfg.disable_clock?"":tag`<div id="clock" class="dd-more-weather-clock"><h2 class="font-semibold">${time}</h2><span class="text-gray capitalize">${date}</span></div>`}</div>`;}
    _moreHome() {
      this._backButtonClick();
      this.requestUpdate();
    }
async connectedCallback(){
	      super.connectedCallback();
	      this._subscriptions.connect();
	      this._timers.connect();
      this._moreConnect();

	      await this._startIfReady();
	    }

    async _startIfReady(reload = false) {
      const connection = hassConnectionIdentity(this._hass);
      if (!this.isConnected || !this._hass || !this._config || this._startedHass === connection) return;
      const hass = this._hass;
      this._startedHass = connection;
      try {
        if(this._cardHelpersReady){
          this.cardHelpers = await this._cardHelpersReady;
        }
        if (reload) await this._reloadCard();
        else await this._loadData();
        if (this.isConnected && hassConnectionIdentity(this._hass) === connection && this._startedHass === connection) {
          await this._subscribeReload();
          this._scheduleIconRepoke();
        }
      } catch (error) {
        if (this._startedHass === connection) this._startedHass = undefined;
        console.error('Error starting homepage card:', error);
      }
    }

	    disconnectedCallback(){
	      super.disconnectedCallback();
          this._moreDisconnect();
          this._destroyRoomSortables();
	      this._subscriptions.disconnect();
	      this._timers.disconnect();
	      this._startedHass = undefined;
	      this._loads.invalidate();
	      this.timeout = false;
	      this._pendingHassUpdate = false;
	      this.__iconRepokeScheduled = false;
	      if(this.__masonryRO){
	        this.__masonryRO.disconnect();
	        this.__masonryRO = undefined;
	      }
	      if(this.__masonryRaf){
	        cancelAnimationFrame(this.__masonryRaf);
	        this.__masonryRaf = 0;
	      }
	    }

	    _subscribeReload(){
	      return this._subscriptions.subscribeEvent(
	        'homepage',
	        this._hass,
	        "dwains_more_homepage_card_reload",
	        () => {
	          websocketReadStore.invalidate(this._hass);
	          this._reloadCard().catch((error) => {
	            console.error('Error reloading homepage card:', error);
	          });
	        },
	      );
	    }

	    updated(){ this._moreForecastSync();this._energySync();this._moreResetDetailScroll();this._moreQueueSensorFit();
	      this._scheduleIconRepoke();
	      this._layoutMasonry();
          this._syncRoomSortables();
	    }

	    _repokeIcons(){
	      try {
	        if(!this.shadowRoot) return;
	        this.shadowRoot.querySelectorAll(".area-button ha-icon").forEach((iconEl) => {
	          const icon = iconEl.icon;
	          if(!icon || icon.indexOf(":") < 1) return;
	          const root = iconEl.shadowRoot;
	          const svgIcon = root && root.querySelector("ha-svg-icon");
	          if(svgIcon && svgIcon.path) return;
	          const path = root && root.querySelector("svg path");
	          if(path && (path.getAttribute("d") || "").length) return;
	          iconEl.icon = "";
	          iconEl.icon = icon;
	        });
	      } catch (error) {
	        console.error("Failed to repoke homepage icons", error);
	      }
	    }

	    _scheduleIconRepoke(){
	      if(this.__iconRepokeScheduled) return;
	      this.__iconRepokeScheduled = true;
	      const delays = [60, 300, 900, 2000, 4000, 8000, 12000];
	      const timers = delays.map((delay, index) => this._timers.schedule(`icon-repoke-${index}`, () => {
	        if(index === delays.length - 1){
	          this.__iconRepokeScheduled = false;
	        }
	        this._repokeIcons();
	      }, delay));
	      if(timers.every((timer) => timer === undefined)) {
	        this.__iconRepokeScheduled = false;
	      }
	    }

	    _layoutMasonry(){
	      try {
	        if(!this.shadowRoot) return;
	        const grids = this.shadowRoot.querySelectorAll(this.areaViewEditMode ? ".dd-masonry, .area-view-entity-sortable" : ".dd-masonry");
	        if(!grids.length) return;
	        if(!this.__masonryRO && "ResizeObserver" in window){
	          this.__masonryRO = new ResizeObserver(() => {
	            if(this.__masonryRaf) return;
	            this.__masonryRaf = requestAnimationFrame(() => {
	              this.__masonryRaf = 0;
	              this._applyMasonrySpans();
	            });
	          });
	        }
	        grids.forEach((grid) => {
	          Array.from(grid.children).forEach((item) => {
	            try {
	              if(this.__masonryRO) this.__masonryRO.observe(item);
	            } catch (error) {
	              console.error("Failed to observe a homepage masonry item", error);
	            }
	          });
	        });
	        this._applyMasonrySpans();
	      } catch (error) {
	        console.error("Failed to update homepage masonry observers", error);
	      }
	    }

	    _currentMasonryRowSpan(item){
	      const width = window.innerWidth || 0;
	      const classes = Array.from(item.classList || []);
	      let rowSpanClass;
	      if(width >= 1536){
	        rowSpanClass = classes.find((className) => className.startsWith("xl-row-span-"));
	      } else if(width >= 1024){
	        rowSpanClass = classes.find((className) => className.startsWith("lg-row-span-"));
	      } else {
	        rowSpanClass = classes.find((className) => className.startsWith("row-span-"));
	      }
	      const rowSpan = rowSpanClass ? Number(rowSpanClass.split("-").pop()) : 1;
	      return Number.isFinite(rowSpan) && rowSpan > 0 ? rowSpan : 1;
	    }

	    _applyMasonrySpans(){
	      try {
	        if(!this.shadowRoot) return;
	        const edit = this.areaViewEditMode || this.favoriteEditMode;
	        this.shadowRoot.querySelectorAll(edit ? ".dd-masonry, .area-view-entity-sortable" : ".dd-masonry").forEach((grid) => {
	          if(edit){
	            grid.style.gridAutoRows = "auto";
	            grid.style.alignItems = "stretch";
	            grid.style.rowGap = "1rem";
	            Array.from(grid.children).forEach((item) => item.style.gridRowEnd = "");
	          } else {
	            grid.style.gridAutoRows = "";
	            grid.style.alignItems = "";
	            grid.style.rowGap = "";
	            Array.from(grid.children).forEach((item) => {
	              const manualRowSpan = this._currentMasonryRowSpan(item);
	              if(manualRowSpan > 1){
	                item.style.gridRowEnd = "";
	                return;
	              }
	              const height = item.getBoundingClientRect().height;
	              if(height > 0) item.style.gridRowEnd = "span " + (Math.ceil(height) + 16);
	            });
	          }
	        });
	      } catch (error) {
	        console.error("Failed to apply homepage masonry spans", error);
	      }
	    }

    async _reloadCard(){
      await this._loads.reload();
      this.requestUpdate();
    }

    _loadData(){
      return this._loads.load();
    }

    async _loadConfiguration({ isCurrent = () => true } = {}){
      this.startedUp = false;

      const snapshot = await loadDashboardRegistrySnapshot(
        this._hass,
        { includeFloors: true },
      );
      if (!isCurrent()) return;
      Object.assign(this, snapshot);

      this._applyAreaViewGroupingPreference();
      this._applyAreaDisplayGroupingPreference();

      const data = [];
      const disabledAreas = [];
      const favorites = [];

      if(this.areas == null || this.areas.length === 0
      || this.devices == null || this.devices.length === 0
      || this.entities == null || this.entities.length === 0
      || this.configuration == null || this.configuration.length === 0
      ){
      } else {
        const [notificationCard, badgesCard] = await Promise.all([
          this.createCardElement2({
            type: "custom:ddmore-dwains-notification-card",
            hass: this._hass,
          }),
          this.createCardElement2({
            type: "custom:ddmore-dwains-house-information-card",
            hass: this._hass,
          }),
        ]);
        if (!isCurrent()) return;
        this.notificationCard = notificationCard;
        this.badgesCard = badgesCard;


        //Favorites load part
        if(this.configuration['entities']){
          const favoritesEntities = [];
          await Promise.all(Object.entries(this.configuration['entities']).map(async ([entity,v]) => {
            if(v['favorite']){
              const domain = computeDomain(entity);
              const hideEntity = this.configuration['entities'][entity] ? (this.configuration['entities'][entity]['hidden'] ? true : false) : false;
              const excludeEntity = this.configuration['entities'][entity] ? (this.configuration['entities'][entity]['excluded'] ? true : false) : false;
              const configuredFriendlyName = this.configuration['entities'][entity] ? this.configuration['entities'][entity]['friendly_name'] : "";
              const friendlyName = this._entityDisplayName(entity);
              const customCard = this.configuration['entities'][entity] && this.configuration['entities'][entity]['custom_card'] ? this.configuration['entities'][entity]['custom_card'] : false;
              const customPopup = this.configuration['entities'][entity] && this.configuration['entities'][entity]['custom_popup'] ? this.configuration['entities'][entity]['custom_popup'] : false;
              const isFavorite = this.configuration['entities'][entity] && this.configuration['entities'][entity]['favorite'] ? this.configuration['entities'][entity]['favorite'] : false;

              let cardConfig = {};
              let rowSpan = "1";
              let colSpan = "1";
              let rowSpanLg = "1";
              let colSpanLg = "1";
              let rowSpanXl = "1";
              let colSpanXl = "1";
              if(customCard && this.configuration['entity_cards'] && this.configuration['entity_cards'][entity]){
                //If entity has a custom card set by user
                cardConfig = {input_name: friendlyName, input_entity: entity,...this.configuration['entity_cards'][entity]};
              } else if(this.configuration['devices_card'][domain]){
                //If domain has a custom card set by user
                cardConfig = {input_name: friendlyName, input_entity: entity,...this.configuration['devices_card'][domain]};
	              } else if (domain === 'sensor' && this._hass && this._hass.states[entity].attributes.unit_of_measurement
	              && !this.configuration['homepage_header']['disable_sensor_graph']) {
	                cardConfig = {
	                  graph: "line",
	                  type: "sensor",
	                  hours_to_show: 24,
	                  detail: 1,
	                  entity: entity,
	                  ...(friendlyName ? { name: friendlyName } : {})
	                };
	              } else {
                switch(domain) {
	                  default:
                    // cardConfig = {
                    //   type: "custom:dwains-button-card",
                    //   friendly_name: friendlyName
                    // };
	                    cardConfig = friendlyName ? {
	                      type: "tile",
	                      name: friendlyName,
	                    } : {
	                      type: "tile",
	                    }
	                    break;
	                  case "camera":
	                    cardConfig = {
	                      type: "picture-entity",
	                      camera_view: "auto"
	                    };
                    rowSpan = "2";
                    colSpan = "2";
                    rowSpanLg = "2";
                    colSpanLg = "2";
                    rowSpanXl = "2";
                    colSpanXl = "2";
                    break;
                  case "climate":
                    // cardConfig = {
                    //   type: "custom:dwains-thermostat-card",
                    //   friendly_name: friendlyName
                    // };
	                    cardConfig = friendlyName ? {
	                      type: "thermostat",
	                      name: friendlyName,
	                      features: [
                        {
                          type: "climate-fan-modes",
                          fan_modes: ["quiet","low","medium","high"],
                        },
                        {
                          type: "climate-hvac-modes",
                          hvac_modes: ["heat_cool","heat","dry","fan_only","cool","off"]
	                        }
	                      ]
	                    } : {
	                      type: "thermostat",
	                      features: [
	                        {
	                          type: "climate-fan-modes",
	                          fan_modes: ["quiet","low","medium","high"],
	                        },
	                        {
	                          type: "climate-hvac-modes",
	                          hvac_modes: ["heat_cool","heat","dry","fan_only","cool","off"]
	                        }
	                      ]
	                    }
	                    break;
                  case "cover":
                    // cardConfig = {
                    //   type: "custom:dwains-cover-card",
                    //   friendly_name: friendlyName
                    // };
	                    cardConfig = friendlyName ? {
	                      type: "tile",
	                      name: friendlyName,
	                      features: [
                        {
                          type: "cover-open-close"
                        },
                        {
                          type: "cover-position"
	                        }
	                      ]
	                    } : {
	                      type: "tile",
	                      features: [
	                        {
	                          type: "cover-open-close"
	                        },
	                        {
	                          type: "cover-position"
	                        }
	                      ]
	                    }
	                    break;
                  case "light":
                    // cardConfig = {
                    //   type: "custom:dwains-light-card",
                    //   friendly_name: friendlyName
                    // };
	                    cardConfig = friendlyName ? {
	                      type: "tile",
	                      name: friendlyName,
	                      features: [
                        {
                          type: "light-brightness",
	                        }
	                      ]
	                    } : {
	                      type: "tile",
	                      features: [
	                        {
	                          type: "light-brightness",
	                        }
	                      ]
	                    };
	                    break;
                }

                cardConfig = {entity: entity,...cardConfig};
              }

              if(this.configuration['entities'][entity] && this.configuration['entities'][entity]['row_span']){
                rowSpan = this.configuration['entities'][entity]['row_span'];
              }
              if(this.configuration['entities'][entity] && this.configuration['entities'][entity]['col_span']){
                colSpan = this.configuration['entities'][entity]['col_span'];
              }
              if(this.configuration['entities'][entity] && this.configuration['entities'][entity]['row_span_lg']){
                rowSpanLg = this.configuration['entities'][entity]['row_span_lg'];
              }
              if(this.configuration['entities'][entity] && this.configuration['entities'][entity]['col_span_lg']){
                colSpanLg = this.configuration['entities'][entity]['col_span_lg'];
              }
              if(this.configuration['entities'][entity] && this.configuration['entities'][entity]['row_span_xl']){
                rowSpanXl = this.configuration['entities'][entity]['row_span_xl'];
              }
              if(this.configuration['entities'][entity] && this.configuration['entities'][entity]['col_span_xl']){
                colSpanXl = this.configuration['entities'][entity]['col_span_xl'];
              }

	              favoritesEntities.push(attachDeferredCard({
                domain: domain,
                entity: entity,
                rowSpan: rowSpan,
                colSpan: colSpan,
                rowSpanLg: rowSpanLg,
                colSpanLg: colSpanLg,
                rowSpanXl: rowSpanXl,
                colSpanXl: colSpanXl,
                friendlyName: configuredFriendlyName,
                hideEntity: hideEntity,
                excludeEntity: excludeEntity,
                customCard: customCard,
                customPopup: customPopup,
                isFavorite: isFavorite,
                favorite_sort_order: (this.configuration['entities'][entity] && this.configuration['entities'][entity]['favorite_sort_order'] ? this.configuration['entities'][entity]['favorite_sort_order']: 99),
              }, () => this.createCardElement2(cardConfig)));
            }
          }));

          this.favorites = favoritesEntities;
        }

        for(const area of this.areas){
          if(this.configuration['areas'][area.area_id] && this.configuration['areas'][area.area_id]['disabled']){
            disabledAreas.push(area);
          } else {
            // //Check if selectedArea is empty (no hash and this is first area to loop throug so set it)
            // if(this.selectedArea.length === 0){
            //   this.selectedArea = area.area_id;
            // }

            const areaEntities = new Set();
            const areaCardsByDomain = [];
            const areaEntitiesNoState = [];
            const areaEntitiesHidden = [];
            const areaEntitiesDisabled = [];
            const areaCustomCardsTop = [];
            const areaCustomCardsBottom = [];

            for (const entity of this.entitiesByAreaId.get(area.area_id) || []) {
                if(entity.hidden_by){
                  continue;
                }
                const entityConfig = this.configuration['entities']?.[entity.entity_id];
                if (isEntityHiddenInArea(entityConfig)) {
                  areaEntitiesHidden.push(entity.entity_id);
                  // Only hide the room content card; retain its room overview status.
                  if (!entityConfig?.disabled && !entityConfig?.excluded && this._hass.states[entity.entity_id]) {
                    areaEntities.add(entity.entity_id);
                  }
                  continue;
                }
                const disableEntity = this.configuration['entities'][entity.entity_id] ? (this.configuration['entities'][entity.entity_id]['disabled'] ? true : false) : false;
                if(disableEntity){
                  areaEntitiesDisabled.push(entity.entity_id);
                  continue;
                }
                const domain = entity.entity_id.slice(0, entity.entity_id.indexOf("."));
                const stateObj = this._hass.states[entity.entity_id];

                if (stateObj) {
                  const hideEntity = this.configuration['entities'][entity.entity_id] ? (this.configuration['entities'][entity.entity_id]['hidden'] ? true : false) : false;
                  const excludeEntity = this.configuration['entities'][entity.entity_id] ? (this.configuration['entities'][entity.entity_id]['excluded'] ? true : false) : false;
                  const configuredFriendlyName = this.configuration['entities'][entity.entity_id] ? this.configuration['entities'][entity.entity_id]['friendly_name'] : "";
                  const friendlyName = this._entityDisplayName(entity.entity_id, entity);
                  const customCard = this.configuration['entities'][entity.entity_id] && this.configuration['entities'][entity.entity_id]['custom_card'] ? this.configuration['entities'][entity.entity_id]['custom_card'] : false;
                  const customPopup = this.configuration['entities'][entity.entity_id] && this.configuration['entities'][entity.entity_id]['custom_popup'] ? this.configuration['entities'][entity.entity_id]['custom_popup'] : false;
                  const isFavorite = this.configuration['entities'][entity.entity_id] && this.configuration['entities'][entity.entity_id]['favorite'] ? this.configuration['entities'][entity.entity_id]['favorite'] : false;

                  if(hideEntity){
                    areaEntitiesHidden.push(entity.entity_id);

                    //Also add the entity to the normal area entities because a hidden entity is still used in area button (states)
                    areaEntities.add(entity.entity_id);
                  } else {
                    let cardConfig = {};
                    let rowSpan = "1";
                    let colSpan = "1";
                    let rowSpanLg = "1";
                    let colSpanLg = "1";
                    let rowSpanXl = "1";
                    let colSpanXl = "1";
                    if(customCard && this.configuration['entity_cards'] && this.configuration['entity_cards'][entity.entity_id]){
                      //If entity has a custom card set by user
                      cardConfig = {input_name: friendlyName,input_entity: entity.entity_id,...this.configuration['entity_cards'][entity.entity_id]};
                    } else if(this.configuration['devices_card'][domain]){
                      //If domain has a custom card set by user
                      cardConfig = {input_name: friendlyName,input_entity: entity.entity_id,...this.configuration['devices_card'][domain]};
	                    } else if (domain === 'sensor' && this._hass && this._hass.states[entity.entity_id].attributes.unit_of_measurement
	                    && !this.configuration['homepage_header']['disable_sensor_graph']) {
	                      cardConfig = {
	                        graph: "line",
	                        type: "sensor",
	                        hours_to_show: 24,
	                        detail: 1,
	                        entity: entity.entity_id,
	                        ...(friendlyName ? { name: friendlyName } : {})
	                      };
	                    } else {
                      switch(domain) {
	                        default:
                          // cardConfig = {
                          //   type: "custom:dwains-button-card",
                          //   friendly_name: friendlyName
                          // };
	                          cardConfig = friendlyName ? {
	                            type: "tile",
	                            name: friendlyName,
	                          } : {
	                            type: "tile",
	                          }
	                          break;
	                        case "camera":
	                          cardConfig = {
	                            type: "picture-entity",
	                            camera_view: "auto"
	                          };
                          rowSpan = "2";
                          colSpan = "2";
                          rowSpanLg = "2";
                          colSpanLg = "2";
                          rowSpanXl = "2";
                          colSpanXl = "2";
                          break;
                        case "climate":
                          // cardConfig = {
                          //   type: "custom:dwains-thermostat-card",
                          //   friendly_name: friendlyName
                          // };
	                          cardConfig = friendlyName ? {
	                            type: "thermostat",
	                            name: friendlyName,
	                            features: [
                              {
                                type: "climate-fan-modes",
                                fan_modes: ["quiet","low","medium","high"],
                              },
                              {
                                type: "climate-hvac-modes",
                                hvac_modes: ["heat_cool","heat","dry","fan_only","cool","off"]
	                              }
	                            ]
	                          } : {
	                            type: "thermostat",
	                            features: [
	                              {
	                                type: "climate-fan-modes",
	                                fan_modes: ["quiet","low","medium","high"],
	                              },
	                              {
	                                type: "climate-hvac-modes",
	                                hvac_modes: ["heat_cool","heat","dry","fan_only","cool","off"]
	                              }
	                            ]
	                          }
	                          break;
                        case "cover":
                          // cardConfig = {
                          //   type: "custom:dwains-cover-card",
                          //   friendly_name: friendlyName
                          // };
	                          cardConfig = friendlyName ? {
	                            type: "tile",
	                            name: friendlyName,
	                            features: [
                              {
                                type: "cover-open-close"
                              },
                              {
                                type: "cover-position"
	                              }
	                            ]
	                          } : {
	                            type: "tile",
	                            features: [
	                              {
	                                type: "cover-open-close"
	                              },
	                              {
	                                type: "cover-position"
	                              }
	                            ]
	                          }
	                          break;
                        case "light":
                          // cardConfig = {
                          //   type: "custom:dwains-light-card",
                          //   friendly_name: friendlyName
                          // };
	                          cardConfig = friendlyName ? {
	                            type: "tile",
	                            name: friendlyName,
	                            features: [
                              {
                                type: "light-brightness",
	                              }
	                            ]
	                          } : {
	                            type: "tile",
	                            features: [
	                              {
	                                type: "light-brightness",
	                              }
	                            ]
	                          };
	                          break;
                      }

                      cardConfig = {entity: entity.entity_id,...cardConfig};
                    }

                    if(this.configuration['entities'][entity.entity_id] && this.configuration['entities'][entity.entity_id]['row_span']){
                      rowSpan = this.configuration['entities'][entity.entity_id]['row_span'];
                    }
                    if(this.configuration['entities'][entity.entity_id] && this.configuration['entities'][entity.entity_id]['col_span']){
                      colSpan = this.configuration['entities'][entity.entity_id]['col_span'];
                    }
                    if(this.configuration['entities'][entity.entity_id] && this.configuration['entities'][entity.entity_id]['row_span_lg']){
                      rowSpanLg = this.configuration['entities'][entity.entity_id]['row_span_lg'];
                    }
                    if(this.configuration['entities'][entity.entity_id] && this.configuration['entities'][entity.entity_id]['col_span_lg']){
                      colSpanLg = this.configuration['entities'][entity.entity_id]['col_span_lg'];
                    }
                    if(this.configuration['entities'][entity.entity_id] && this.configuration['entities'][entity.entity_id]['row_span_xl']){
                      rowSpanXl = this.configuration['entities'][entity.entity_id]['row_span_xl'];
                    }
                    if(this.configuration['entities'][entity.entity_id] && this.configuration['entities'][entity.entity_id]['col_span_xl']){
                      colSpanXl = this.configuration['entities'][entity.entity_id]['col_span_xl'];
                    }


                    areaCardsByDomain.push(attachDeferredCard({
                      domain: domain,
                      entity: entity.entity_id,
                      rowSpan: rowSpan,
                      colSpan: colSpan,
                      rowSpanLg: rowSpanLg,
                      colSpanLg: colSpanLg,
                      rowSpanXl: rowSpanXl,
                      colSpanXl: colSpanXl,
                      friendlyName: configuredFriendlyName,
                      hideEntity: hideEntity,
                      excludeEntity: excludeEntity,
                      customCard: customCard,
                      customPopup: customPopup,
                      isFavorite: isFavorite,
                      sort_order: (this.configuration['entities'][entity.entity_id] && this.configuration['entities'][entity.entity_id]['sort_order'] ? this.configuration['entities'][entity.entity_id]['sort_order']: 99),
                      grouped_sort_order: (this.configuration['entities'][entity.entity_id] && this.configuration['entities'][entity.entity_id]['grouped_sort_order'] ? this.configuration['entities'][entity.entity_id]['grouped_sort_order']: 99),
                    }, () => this.createCardElement2(cardConfig)));

                    areaEntities.add(entity.entity_id);
                  }
                } else {
                  areaEntitiesNoState.push(entity.entity_id);
                }
            }

            //Custom cards
            if(this.configuration.area_cards.length !== 0){
              if(this.configuration.area_cards[area.area_id]){
                //console.log(Object.entries(this.configuration.area_cards[area.area_id]));
                Object.entries(this.configuration.area_cards[area.area_id]).forEach(([k,v]) => {
                  const rowSpan = v["row_span"] ? v["row_span"] : "1";
                  const colSpan = v["col_span"] ? v["col_span"] : "1";
                  const rowSpanLg = v["row_span_lg"] ? v["row_span_lg"] : "1";
                  const colSpanLg = v["col_span_lg"] ? v["col_span_lg"] : "1";
                  const rowSpanXl = v["row_span_xl"] ? v["row_span_xl"] : "1";
                  const colSpanXl = v["col_span_xl"] ? v["col_span_xl"] : "1";

                  if(v["position"] == 'bottom'){
                    areaCustomCardsBottom.push(attachDeferredCard({
                      filename: k,
                      area_id: area.area_id,
                      rowSpan: rowSpan,
                      colSpan: colSpan,
                      rowSpanLg: rowSpanLg,
                      colSpanLg: colSpanLg,
                      rowSpanXl: rowSpanXl,
                      colSpanXl: colSpanXl,
                    }, () => this.createCardElement2(v)));
                  } else {
                    areaCustomCardsTop.push(attachDeferredCard({
                      filename: k,
                      area_id: area.area_id,
                      rowSpan: rowSpan,
                      colSpan: colSpan,
                      rowSpanLg: rowSpanLg,
                      colSpanLg: colSpanLg,
                      rowSpanXl: rowSpanXl,
                      colSpanXl: colSpanXl,
                    }, () => this.createCardElement2(v)));
                  }
                });
              }
            }

            const floor = this.floorsById.get(area.floor_id);
            //if(areaCardsByDomain.length != 0){
              data.push({
                entitiesNoState: areaEntitiesNoState,
                entitiesHidden: areaEntitiesHidden,
                entitiesDisabled: areaEntitiesDisabled,
                entities: areaEntities,
                area: area,
                cards: areaCardsByDomain,
                customCardsTop: areaCustomCardsTop,
                customCardsBottom: areaCustomCardsBottom,
	                floor: floor?.name || translateEngine(this._hass, 'area.no_floor'),
	                floorLevel: floor?.level ?? 9999,
                sort_order: (this.configuration['areas'][area.area_id] && this.configuration['areas'][area.area_id]['sort_order'] ? this.configuration['areas'][area.area_id]['sort_order']: 99),
                grouped_sort_order: (this.configuration['areas'][area.area_id] && this.configuration['areas'][area.area_id]['grouped_sort_order'] ? this.configuration['areas'][area.area_id]['grouped_sort_order']: 99),
              });
            //}
          }
        }

        if (!isCurrent()) return;
        data.sort(function (x, y) {
          let a = x.sort_order,
              b = y.sort_order;
          return a == b ? 0 : a > b ? 1 : -1;
        });

        if (!isCurrent()) return;
	        //Check if selectedArea is empty (no hash and this is first area to loop throug so set it)
	        if(this.selectedArea.length === 0){
	          this.selectedArea = data[0]['area']['area_id'];
	        }
	        this.data = data;
        this.disabledAreas = disabledAreas;

        this.startedUp = true;
      }
    }

    _average(data, domain, deviceClass) {
      return averageEntityStates(data, domain, deviceClass, {
        isAvailable: (entity) => this._isAvailableEntity(entity),
      });
    }

    _switchPowerActive(entity){
 const id=entity?.entity_id;
 // Read-only appliance status is calculated by HA, not the relay.
 if(["binary_sensor.setagsil_washer_running","binary_sensor.setagsil_food_disposer_running","binary_sensor.setagsil_dryer_running"].includes(id))return entity.state==="on";
 const exact={"switch.anbang_mat_power_active":"sensor.mein_cimsil_anbang_peulreogeu_power","switch.haneulibang_mat_power_active":"sensor.haneulibang_haneulibang_peulreogeu_power"};
 if(!Object.prototype.hasOwnProperty.call(exact,id)||entity.state!=="on")return false;
 const sensor=this._hass?.states?.[exact[id]], raw=sensor?.state, unit=sensor?.attributes?.unit_of_measurement;
 if((typeof raw!=="string"&&typeof raw!=="number")||String(raw).trim()===""||!["W","kW"].includes(unit))return false;
 const watts=Number(raw)*(unit==="kW"?1000:1);
 return Number.isFinite(watts)&&watts>=3;
}

    _isOn(data, domain, deviceClass) {
      if (domain === 'switch') return data?.[domain]?.filter(entity => this._switchPowerActive(entity)).length;
      return countActiveEntities(data, domain, deviceClass, {
        unavailableStates: UNAVAILABLE_STATES,
        statesOff: STATES_OFF,
      });
    }

    _coverOpenCount(data, deviceClass) {
      const entities = data["cover"];
      if (!entities) {
        return undefined;
      }
      const invertCover = !!(
        this.configuration &&
        this.configuration.homepage_header &&
        this.configuration.homepage_header.invert_cover
      );
      return entities
        .filter((entity) =>
          deviceClass ? entity.attributes.device_class === deviceClass : true
        )
        .filter((entity) => !UNAVAILABLE_STATES.includes(entity.state))
        .filter((entity) => {
          const position = Number(entity.attributes.current_position);
          if (!Number.isNaN(position)) {
            return invertCover ? position === 0 : position > 0;
          }
          return invertCover
            ? STATES_OFF.includes(entity.state)
            : !STATES_OFF.includes(entity.state);
        }).length;
    }

    _climateState(data, domain){
      return localizedClimateState(data, domain, {
        hass: this._hass,
        unavailableStates: UNAVAILABLE_STATES,
        statesOff: STATES_OFF,
      });
    }

    _handleAreaDisableAllEntitiesClicked(ev){
      const areaId = ev.currentTarget.area;
      const data = this.data.find((data) => data.area.area_id == areaId);
      const key = ev.currentTarget.key;
      const value = ev.currentTarget.value;

      this._hass.callWS({
        type: 'dwains_more/edit_entities_bool_value',
        entities: JSON.stringify([...data.entities]),
        key: key,
        value: value,
      }).then(
          (resp) => {
              console.log(resp);
          },
          (err) => {
              console.error('Message failed!', err);
          }
      );
    }

    _handleAreaClick(event){
      const id = event.currentTarget.dataset.areaId;
      window.location.hash = id;
      this.selectedArea = id;
      window.scrollTo(0,0);
      //this.requestUpdate();
      this._update_hass(this._hass);
    }

    _handleAreaDoubleClick(event){
      const areaId = event.currentTarget.dataset.areaId;
      const lightState = event.currentTarget.lightState;
      this._hass.callService(
        'light',
        (lightState ? "turn_off" : "turn_on"),
        undefined,
        {
          area_id: areaId,
        }
      );
    }

    _backButtonClick(){
      window.location.hash = "";
      //this.requestUpdate();
      this._update_hass(this._hass);
    }

    _handleMoreInfo(ev){
      moreInfo(ev.currentTarget.entity);
    }

    _roomHumidifierLowWater(entities){
     const inputs={
      "humidifier.zhimi_ca4_f876_humidifier":["sensor.zhimi_ca4_f876_water_level",128],
      "humidifier.zhimi_ca4_6f97_humidifier":["sensor.zhimi_ca4_6f97_water_level",128],
      "humidifier.zhimi_ca6_9d67_humidifier_2":["sensor.zhimi_ca6_9d67_water_level",null]
     };
     return entities.some(device=>{
      const input=inputs[device.entity_id];
      if(!input)return false;
      const sensor=this._hass?.states?.[input[0]];
      if(!sensor||["unavailable","unknown",""].includes(sensor.state))return false;
      if(input[1]===null)return sensor.state==="empty";
      const raw=sensor.attributes?.["humidifier.water_level"];
      if((typeof raw!=="number"&&typeof raw!=="string")||String(raw).trim()==="")return false;
      const value=Number(raw);
      return Number.isFinite(value)&&value>=0&&value<=input[1]&&Math.round(value/input[1]*100)<=10;
     });
    }

    _roomDeviceActive(entity, domain) {
      if (!entity || UNAVAILABLE_STATES.includes(entity.state)) return false;
      if (domain === 'climate') return entity.state !== 'off';
      return entity.state === 'on' || entity.state === 'humidifying';
    }

    _handleAreaDeviceMoreInfo(ev) {
      ev.preventDefault();
      ev.stopPropagation();
      if (ev.stopImmediatePropagation) ev.stopImmediatePropagation();
      const { areaId, domain } = ev.currentTarget.dataset;
      const data = this.data.find((item) => item.area.area_id === areaId);
      if (!data) return;
      const stateEntities = this._entitiesByDomain(data.entities)[domain] || [];
      if (!stateEntities.length) return;
      if (stateEntities.length === 1) {
        moreInfo(stateEntities[0].entity_id);
        return;
      }
      const entities = stateEntities.map((state) => ({
        entity_id: state.entity_id,
        area: data.area,
        friendlyName: this._entityDisplayName(state.entity_id),
      }));
      const title = domain === 'climate' ? '난방' : '가습기';
      this._popupOpens.schedule(() => {
        popUp(title, {
          type: 'custom:ddmore-dwains-house-information-more-info-card',
          domain,
          entities,
          deviceClass: '',
          configuration: this.configuration,
        }, true, '');
      });
    }

    _entitiesByDomain(entities){
      const groups=groupEntityStatesByDomain(entities, {
        states: this._hass.states,
        excludedEntities: this.configuration.entities,
        domainGroups: {
          toggle: TOGGLE_DOMAINS,
          sensor: SENSOR_DOMAINS,
          alert: ALERT_DOMAINS,
          cover: COVER_DOMAINS,
          climate: CLIMATE_DOMAINS,
          other: OTHER_DOMAINS,
        },
        deviceClasses: DEVICE_CLASSES,
        sensorDeviceClasses: this._areaSensorDeviceClasses(),
      });
      const candidates=new Set(entities||[]);
      for(const id of ["binary_sensor.setagsil_washer_running","binary_sensor.setagsil_food_disposer_running","binary_sensor.setagsil_dryer_running"]){
        const state=this._hass.states[id],config=this.configuration?.entities?.[id];
        if(!candidates.has(id)||!state||config?.disabled||config?.excluded||config?.hidden)continue;
        const bucket=groups.switch||(groups.switch=[]);
        if(!bucket.some(e=>e.entity_id===id))bucket.push(state);
      }
      if(groups.binary_sensor)groups.binary_sensor=groups.binary_sensor.filter(e=>!["binary_sensor.setagsil_washer_running","binary_sensor.setagsil_food_disposer_running","binary_sensor.setagsil_dryer_running"].includes(e.entity_id));
      return groups;
    }

    _centerRoomGroupTitle(card,config){
 if(config?.type!=="entities"||typeof config.title!=="string"||!(config.title==="화장실"||config.title==="재실"||config.title==="공기질"||/(?: 조명| 공기청정기)$/.test(config.title))||!card)return card;
 const apply=()=>{
  const root=card.shadowRoot;
  if(!root||root.querySelector("style[data-dd-room-group-title]"))return;
  const style=document.createElement("style");
  style.setAttribute("data-dd-room-group-title","");
  style.textContent=".card-header{box-sizing:border-box;width:100%;display:flex;justify-content:center;align-items:center;position:relative;padding:8px 30px;font-size:var(--ha-font-size-l,16px);font-weight:400;line-height:var(--ha-line-height-expanded,1.5);color:var(--primary-text-color);text-align:center}.card-header .name{flex:1;min-width:0;width:100%;margin:0;padding:0;font-size:var(--ha-font-size-l,16px);font-weight:400;line-height:var(--ha-line-height-expanded,1.5);text-align:center}.card-header hui-entities-toggle{position:absolute;inset-inline-end:12px}";
  if(config.title.endsWith(" 공기청정기")&&config.show_header_toggle===true&&config.entities?.[0]?.entity?.startsWith("fan."))style.textContent+=".card-header hui-entities-toggle{inset-inline-end:16px;top:50%;transform:translateY(-50%);margin:0!important}#states>div:first-child{display:none!important}";
  root.append(style);
 };
 apply();
 if(card.updateComplete)Promise.resolve(card.updateComplete).then(apply).catch(()=>{});
 return card;
}

    _layoutHumidifierTarget(card,config){
 if(config?.type!=="custom:mini-humidifier"||!card||typeof config.entity!=="string"||!config.entity.startsWith("humidifier."))return card;
 const entity=config.entity, owner=this;
 const modeLabel=value=>({
  off:"끔",constanthumidity:"습도",humidity:"습도",auto:"자동",automatic:"자동",sleep:"수면",strong:"강",fav:"선호",favorite:"선호",level1:"1단계",level2:"2단계",level3:"3단계"
 })[String(value??"").trim().toLowerCase().replace(/[\s_-]+/g,"")];
 // Translate only display labels. Keep the integration's original mode values for every service call.
 const popupKey=Symbol.for("dwains-more.humidifier-mode-labels");
 if(!window[popupKey]){
  window[popupKey]=true;
  let generation=0,observer=null,retry=null;
  const findPopup=entityId=>{
   const roots=[document];
   while(roots.length){
    const root=roots.shift();
    for(const popup of root.querySelectorAll("more-info-humidifier")){
     if(popup.stateObj?.entity_id===entityId&&popup.shadowRoot&&popup.isConnected)return popup;
    }
    for(const el of root.querySelectorAll("*"))if(el.shadowRoot)roots.push(el.shadowRoot);
   }
   return null;
  };
  const translatePopup=(popup,watch)=>{
   const modes=popup.stateObj?.attributes?.available_modes;
   if(!Array.isArray(modes)||!modes.length||!popup.shadowRoot)return false;
   let found=false;
   for(const menu of popup.shadowRoot.querySelectorAll("ha-control-select-menu")){
    const options=menu.options;
    if(!Array.isArray(options)||options.length!==modes.length||!options.every(o=>modes.includes(o?.value)))continue;
    found=true;
    let changed=false;
    const localized=options.map(o=>{
     const label=modeLabel(o.value);
     if(!label||label===o.label)return o;
     changed=true;return {...o,label};
    });
    if(changed)menu.options=localized;
    if(watch&&menu.shadowRoot)watch.observe(menu.shadowRoot,{childList:true,characterData:true,subtree:true});
   }
   return found;
  };
  window.addEventListener("hass-more-info",event=>{
   const serial=++generation,entityId=event.detail?.entityId;
   clearTimeout(retry);observer?.disconnect();observer=null;
   if(typeof entityId!=="string"||!entityId.startsWith("humidifier."))return;
   let attempts=0;
   const attach=()=>{
    if(serial!==generation)return;
    const popup=findPopup(entityId);
    if(!popup||!translatePopup(popup,null)){
     if(++attempts<60)retry=setTimeout(attach,150);
     return;
    }
    observer=new MutationObserver(()=>{if(serial===generation&&popup.isConnected)translatePopup(popup,observer);});
    observer.observe(popup.shadowRoot,{childList:true,characterData:true,subtree:true});
    translatePopup(popup,observer);
    // Wait for the nested control's first render so later label updates can be observed.
    let frames=0;
    const settle=()=>{if(serial!==generation||!popup.isConnected)return;translatePopup(popup,observer);if(++frames<6)retry=setTimeout(settle,150);};
    settle();
   };
   retry=setTimeout(attach,0);
  },true);
 }
 const parentCss=".wrap:has(mh-target-humidity){display:grid!important;grid-template-columns:max-content minmax(0,1fr) auto;grid-template-rows:auto auto;column-gap:6px;align-items:center}.wrap:has(mh-target-humidity) .entity__info__name_wrap,.wrap:has(mh-target-humidity) .ctl-wrap{display:contents!important}.wrap:has(mh-target-humidity) .entity__info__name{grid-column:1/3;grid-row:1;min-width:0;max-width:none}.wrap:has(mh-target-humidity) .entity__secondary_info{grid-column:1;grid-row:2;margin:0!important;display:flex!important;align-items:center!important;gap:3px;align-self:center;min-width:0;overflow:visible;white-space:nowrap}.wrap:has(mh-target-humidity) .entity__secondary_info__name{overflow:visible;white-space:nowrap;min-width:max-content;display:block!important;line-height:24px!important;translate:0 var(--dd-humidity-center,0px)}.wrap:has(mh-target-humidity) .entity__secondary_info_icon{flex:none;align-self:center;margin:0!important;display:flex!important;align-items:center;justify-content:center;line-height:0!important;padding:0!important;translate:0 var(--dd-humidity-center,0px)}.wrap:has(mh-target-humidity) mh-target-humidity{grid-column:2;grid-row:2;min-width:0;width:100%;align-self:center}.wrap:has(mh-target-humidity) mh-power{grid-column:3;grid-row:1/3;align-self:center;margin:0 -5px 0 auto}";
 const childCss=".mh-target_humidifier.flex{display:flex!important;flex-direction:row!important;align-items:center!important;justify-content:flex-start!important;gap:5px;height:24px!important;min-width:0;width:100%;box-sizing:border-box}.mh-target_humidifier ha-slider,.mh-target_humidifier__state .state__value,.mh-target_humidifier__state .state__uom{display:none!important}.mh-target_humidifier__state{margin:0!important;flex:none;display:flex!important;align-items:center!important;height:24px!important;white-space:nowrap}.mh-target_humidifier__state ha-icon{margin:0!important;align-self:center;display:flex!important;align-items:center;justify-content:center;line-height:0!important;padding:0!important;translate:0 var(--dd-humidity-center,0px)}.dd-humidity-range{position:relative;display:block;height:24px;min-width:28px;flex:0 1 auto;width:var(--dd-humidity-range-width,100%);box-sizing:border-box;touch-action:none;user-select:none;cursor:pointer;outline:none;color:var(--primary-color,#03a9c7);isolation:isolate}.dd-humidity-range:focus-visible{outline:2px solid currentColor;outline-offset:2px;border-radius:6px}.dd-humidity-range[aria-disabled=true]{opacity:.5;cursor:default}.dd-humidity-track{position:absolute;inset:50% 0 auto;height:4px;border-radius:4px;transform:translateY(-50%);background:var(--divider-color,#484848);pointer-events:none;overflow:hidden}.dd-humidity-fill{height:100%;width:var(--dd-humidity-pos,50%);background:currentColor;border-radius:4px}.dd-humidity-thumb{position:absolute;top:50%;left:0;width:22px;height:22px;transform:translateY(-50%);border-radius:50%;background:var(--primary-color,#03a9c7);color:#fff;font-size:10px;font-weight:600;display:flex;align-items:center;justify-content:center;line-height:1;pointer-events:none}";
 const add=(root,key,css)=>{
  if(!root||root.querySelector("style["+key+"]"))return;
  const style=document.createElement("style");style.setAttribute(key,"");style.textContent=css;root.append(style);
 };
 let attempts=0;
 const apply=()=>{
  const queue=[card];let root;
  while(queue.length){
   const node=queue.shift(),sr=node?.shadowRoot;
   if(sr?.querySelector(".mh-humidifier__core")){root=sr;break}
   if(sr)queue.push(...sr.querySelectorAll("*"));
   if(node?.children)queue.push(...node.children);
  }
  if(!root){if(++attempts<40)setTimeout(apply,100);return;}
  if(root.querySelector("style[data-dd-humidifier-target-row]"))return;
  add(root,"data-dd-humidifier-target-row",parentCss);
  let activeTarget=null, targetObserver=null, indicatorObserver=null, resize=null, frame=0;
  const notify=message=>card.dispatchEvent(new CustomEvent("hass-notification",{bubbles:true,composed:true,detail:{message}}));
  const current=()=>owner._hass?.states?.[entity];
  // HA icons may paint their SVG several pixels below the host's bounding box.
  // Align visible SVG ink, Korean text ink, and track/number to one shared center.
  const iconInk=icon=>{
   if(!icon)return null;
   const roots=[icon],rects=[];
   while(roots.length){
    const el=roots.shift();
    if(el.tagName?.toLowerCase()==="svg"){
     for(const shape of el.querySelectorAll("path,rect,circle,ellipse,polygon,polyline,line,use")){
      const r=shape.getBoundingClientRect();
      if(r.width>0&&r.height>0&&getComputedStyle(shape).visibility!=="hidden")rects.push(r);
     }
    }
    if(el.shadowRoot)roots.push(...el.shadowRoot.children);
    if(el.children)roots.push(...el.children);
   }
   if(!rects.length)return icon.getBoundingClientRect();
   return {top:Math.min(...rects.map(r=>r.top)),bottom:Math.max(...rects.map(r=>r.bottom))};
  };
  const textInk=node=>{
   if(!node||!node.textContent.trim())return null;
   const r=document.createRange();r.selectNodeContents(node);
   const box=r.getBoundingClientRect();if(!box.height)return null;
   const style=getComputedStyle(node),ctx=document.createElement("canvas").getContext("2d");if(!ctx)return box;
   ctx.font=[style.fontStyle,style.fontWeight,style.fontSize,style.fontFamily].join(" ");
   const m=ctx.measureText(node.textContent.trim());
   if(!Number.isFinite(m.fontBoundingBoxAscent)||!Number.isFinite(m.actualBoundingBoxAscent))return box;
   const baseline=box.top+(box.height+m.fontBoundingBoxAscent-m.fontBoundingBoxDescent)/2;
   return {top:baseline-m.actualBoundingBoxAscent,bottom:baseline+m.actualBoundingBoxDescent};
  };
  const centerInk=(el,ink,center)=>{
   if(!el||!ink||!(ink.bottom>ink.top))return;
   const old=parseFloat(el.style.getPropertyValue("--dd-humidity-center"))||0;
   const error=center-(ink.top+ink.bottom)/2;
   if(Math.abs(error)<0.15)return;
   const offset=Math.max(-10,Math.min(10,old+error));
   if(Math.abs(offset-old)>0.1)el.style.setProperty("--dd-humidity-center",offset.toFixed(2)+"px");
  };
  const refresh=()=>{
   const target=root.querySelector("mh-target-humidity"),tr=target?.shadowRoot,wrap=tr?.querySelector(".mh-target_humidifier");
   if(!wrap)return;
   const mode=root.querySelector(".entity__secondary_info"),modeNode=mode?.querySelector(".entity__secondary_info__name");
   if(modeNode){
    const raw=modeNode.textContent.trim(),label=modeLabel(raw);
    if(label&&label!==raw){
     // Change the existing text node without removing the mini-humidifier's Lit markers.
     const walker=document.createTreeWalker(modeNode,NodeFilter.SHOW_TEXT);
     for(let node=walker.nextNode();node;node=walker.nextNode()){
      if(node.textContent.trim()===raw){node.textContent=label;break;}
     }
    }
    const displayed=label??raw;
    if(mode.title!==displayed)mode.title=displayed;
   }
   add(tr,"data-dd-humidifier-slider-row",childCss);
   let control=wrap.querySelector(".dd-humidity-range");
   if(!control){
    control=document.createElement("div");control.className="dd-humidity-range";control.setAttribute("role","slider");control.setAttribute("aria-label","목표 습도");control.setAttribute("aria-valuemin","45");control.setAttribute("aria-valuemax","75");control.tabIndex=0;
    control.innerHTML='<div class="dd-humidity-track"><div class="dd-humidity-fill"></div></div><span class="dd-humidity-thumb"></span>';
    wrap.append(control);
    const thumb=control.querySelector(".dd-humidity-thumb");
    let dragging=false,pointer=null,pending=null,pendingTimer=null,actual=null;
    const bounds=()=>{const a=current()?.attributes??{};return [Math.max(45,Math.ceil((Number(a.min_humidity)||45)/5)*5),Math.min(75,Math.floor((Number(a.max_humidity)||75)/5)*5)];};
    const clamp=v=>{const [lo,hi]=bounds();return Math.max(lo,Math.min(hi,v));};
    const paint=v=>{
     if(!Number.isFinite(v))return;
     const [lo,hi]=bounds();const ratio=(clamp(v)-lo)/Math.max(1,hi-lo);
     control.style.setProperty("--dd-humidity-pos",ratio*100+"%");control.style.setProperty("--dd-humidity-thumb-offset",22*ratio+"px");
     // Use a measured pixel position so even the maximum thumb remains inside the track.
     thumb.style.left=Math.max(0,(control.getBoundingClientRect().width-22)*ratio)+"px";
     if(thumb.textContent!==String(v))thumb.textContent=String(v);
     control.setAttribute("aria-valuenow",String(clamp(v)));control.setAttribute("aria-valuetext",String(v)+"%");
    };
    const sync=()=>{
     const state=current(),val=state?.attributes?.humidity??target.targetHumidity?.value??tr.querySelector(".state__value")?.textContent;
     actual=val==null||val===""?null:Number(val);
     const [lo,hi]=bounds();control.setAttribute("aria-valuemin",String(lo));control.setAttribute("aria-valuemax",String(hi));
     const disabled=hi<=lo||!state||["unavailable","unknown"].includes(state.state)||!Number.isFinite(actual);
     control.setAttribute("aria-disabled",String(disabled));control.tabIndex=disabled?-1:0;
     if(pending!==null&&actual===pending){pending=null;clearTimeout(pendingTimer);}
     if(!dragging)paint(pending??actual);
    };
    const commit=async value=>{
     if(control.getAttribute("aria-disabled")==="true"||!Number.isFinite(value)||value===actual||value===pending)return;
     pending=value;paint(value);clearTimeout(pendingTimer);pendingTimer=setTimeout(()=>{pending=null;sync()},8000);
     try{await owner._hass.callService("humidifier","set_humidity",{humidity:value},{entity_id:entity});}
     catch(err){pending=null;clearTimeout(pendingTimer);sync();notify("가습기 목표 습도 변경 실패");console.warn("Dwains humidity change failed",err);}
    };
    const point=e=>{const rect=control.getBoundingClientRect(),ratio=Math.max(0,Math.min(1,(e.clientX-rect.left-11)/Math.max(1,rect.width-22)));const [lo,hi]=bounds();return clamp(lo+Math.round(ratio*(hi-lo)/5)*5);};
    let choice=null;
    control.addEventListener("pointerdown",e=>{if(!e.isPrimary||e.button!==0||control.getAttribute("aria-disabled")==="true")return;e.stopPropagation();e.preventDefault();control.focus({preventScroll:true});dragging=true;pointer=e.pointerId;control.setPointerCapture(pointer);choice=point(e);paint(choice);});
    control.addEventListener("pointermove",e=>{if(!dragging||pointer!==e.pointerId)return;e.stopPropagation();choice=point(e);paint(choice);});
    control.addEventListener("pointerup",e=>{if(!dragging||pointer!==e.pointerId)return;e.stopPropagation();choice=point(e);dragging=false;pointer=null;void commit(choice);});
    control.addEventListener("pointercancel",()=>{dragging=false;pointer=null;sync();});
    control.addEventListener("lostpointercapture",()=>{if(dragging){dragging=false;pointer=null;sync();}});
    control.addEventListener("keydown",e=>{if(control.getAttribute("aria-disabled")==="true")return;const base=clamp(pending??actual);let v;if(e.key==="Home")v=bounds()[0];else if(e.key==="End")v=bounds()[1];else if(["ArrowRight","ArrowUp"].includes(e.key))v=clamp(base+5);else if(["ArrowLeft","ArrowDown"].includes(e.key))v=clamp(base-5);else return;e.preventDefault();e.stopPropagation();void commit(v);});
    control.addEventListener("click",e=>{e.preventDefault();e.stopPropagation();});
    control._ddSync=sync;control._ddPaint=paint;control._ddResize=()=>{if(dragging)paint(choice);else sync();};
    sync();
   }
   const indicators=root.querySelector("mh-indicators");
   // Align to the visible final measurement (not the full-width row or overflow menu).
   const textRight=()=>{
    const ir=indicators?.shadowRoot;if(!ir)return indicators?.getBoundingClientRect().right;
    let right=0;const walker=document.createTreeWalker(ir,NodeFilter.SHOW_TEXT);
    for(let node=walker.nextNode();node;node=walker.nextNode()){
     if(!node.textContent.trim())continue;const el=node.parentElement;if(!el||["STYLE","SCRIPT"].includes(el.tagName)||getComputedStyle(el).visibility==="hidden")continue;
     const range=document.createRange();range.selectNodeContents(node);for(const r of range.getClientRects())if(r.width>0&&r.height>0)right=Math.max(right,r.right);
    }return right||indicators.getBoundingClientRect().right;
   };
   const targetRect=target.getBoundingClientRect(),controlRect=control.getBoundingClientRect(),end=textRight();
   const width=Number.isFinite(end)&&end>controlRect.left+27?Math.min(targetRect.right,end)-controlRect.left:targetRect.right-controlRect.left;
   const desired=Math.max(28,width);
   const cssWidth=desired.toFixed(2)+"px";if(control.style.getPropertyValue("--dd-humidity-range-width")!==cssWidth)control.style.setProperty("--dd-humidity-range-width",cssWidth);
   control._ddResize();
   const rowRect=control.getBoundingClientRect(),center=rowRect.top+rowRect.height/2;
   const modeIcon=mode?.querySelector(".entity__secondary_info_icon"),dropIcon=tr.querySelector(".state__value_icon");
   if(rowRect.height>0){
    centerInk(modeIcon,iconInk(modeIcon),center);
    centerInk(modeNode,textInk(modeNode),center);
    centerInk(dropIcon,iconInk(dropIcon),center);
   }
   if(activeTarget!==target){
    activeTarget=target;targetObserver?.disconnect();indicatorObserver?.disconnect();resize?.disconnect();
    targetObserver=new MutationObserver(records=>{if(records.some(r=>!control.contains(r.target)&&r.target!==control))schedule();});targetObserver.observe(tr,{childList:true,characterData:true,subtree:true});
    if(indicators?.shadowRoot){indicatorObserver=new MutationObserver(schedule);indicatorObserver.observe(indicators.shadowRoot,{childList:true,characterData:true,subtree:true});}
    resize=new ResizeObserver(schedule);resize.observe(target);resize.observe(control);if(indicators)resize.observe(indicators);if(modeIcon)resize.observe(modeIcon);if(modeNode)resize.observe(modeNode);if(dropIcon)resize.observe(dropIcon);
    // Lazy HA icon SVGs and Korean fallback fonts may settle on the following frames.
    for(const delay of [50,200,700])setTimeout(schedule,delay);if(document.fonts?.ready)document.fonts.ready.then(schedule).catch(()=>{});
   }
  };
  const schedule=()=>{if(!frame)frame=requestAnimationFrame(()=>{frame=0;refresh();});};
  const child=()=>{const target=root.querySelector("mh-target-humidity");if(target?.updateComplete)Promise.resolve(target.updateComplete).then(schedule).catch(()=>{});schedule();};
  child();new MutationObserver(child).observe(root,{childList:true,characterData:true,subtree:true});
 };
 apply();return card;
}
    async createCardElement2(config){
      if (!this.cardHelpers) {
        this.cardHelpers = await loadCardHelpers();
      }
      const card = await createHomepageCardElement({
        helpers: this.cardHelpers,
        config,
        hass: this._hass,
        createCardElement: createCardElementSafe,
      });
      return this._layoutHumidifierTarget(this._centerRoomGroupTitle(card, config), config);
    }


    async _toggleHaedamLights(turnOff) {
      if (this._haedamLightToggleBusy) return;
      this._haedamLightToggleBusy = true;
      const ids = ["light.bestin_light_3_0", "light.bestin_light_3_1", "light.yeelink_bslamp1_7225_light"];
      const desired = turnOff ? "off" : "on";
      const service = turnOff ? "turn_off" : "turn_on";
      const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
      try {
        for (const id of ids) {
          for (let attempt = 0; attempt < 3; attempt++) {
            if (this._hass.states[id]?.state === desired) break;
            try {
              await this._hass.callService("light", service, {}, {entity_id: id});
            } catch (error) {
              console.warn("Haedam light command failed", id, error);
            }
            await sleep(500);
            for (let check = 0; check < 5 && this._hass.states[id]?.state !== desired; check++) {
              await sleep(200);
            }
          }
        }
        const missing = ids.filter(id => this._hass.states[id]?.state !== desired);
        if (missing.length) {
          this.dispatchEvent(new CustomEvent("hass-notification", {
            bubbles: true, composed: true,
            detail: {message: "해담이방 조명 상태 미확인: " + missing.join(", ")}
          }));
        }
      } finally {
        this._haedamLightToggleBusy = false;
      }
    }

    _toggle(ev) {
      closeParentDropdown(ev);
      ev.preventDefault();
      ev.stopPropagation();
      if(ev.stopImmediatePropagation) ev.stopImmediatePropagation();
      const domain = ev.currentTarget.domain;
      if (domain === "light" && ev.currentTarget.area_id === "agibang_2") {
        void this._toggleHaedamLights(Boolean(ev.currentTarget.state));
        return;
      }
      if (domain === "switch") {
        const ids = ev.currentTarget.activeIds || [];
        const mats = {
          "switch.anbang_mat_power_active": ["anbang_mat_power_cycle","switch.mein_cimsil_anbang_peulreogeu_socket"],
          "switch.haneulibang_mat_power_active": ["haneulibang_mat_power_cycle","switch.haneulibang_haneulibang_peulreogeu_socket"]
        };
        for (const id of ids) {
          if (!Object.hasOwn(mats,id)) continue;
          const [script, relay] = mats[id];
          if (this._hass.states[relay]?.state === "on" && this._switchPowerActive(this._hass.states[id]))
            void this._hass.callService("script",script,{});
        }
        return;
      }
      if (TOGGLE_DOMAINS.includes(domain)) {
        this._hass.callService(
          domain,
          (ev.currentTarget.state ? "turn_off" : "turn_on"),
          undefined,
          {
            area_id: ev.currentTarget.area_id,
          }
        );
      }
    }

    _addLovelaceCard(ev) {
      closeParentDropdown(ev);
      ev.stopPropagation();
      const area = ev.currentTarget.area;
      const areaName = ev.currentTarget.areaName;
      const position = ev.currentTarget.position;

      this._popupOpens.schedule(() => {

        popUp(translateEngine(this._hass, 'entity.add_card_to') + areaName, {
          type: "custom:ddmore-dwains-create-custom-card-card",
          area: area,
          position: position,
          page: "areas",
          name: areaName,
        }, true, '');
      });
    }

    _handleAreaEditClick(ev) {
      closeParentDropdown(ev);
      ev.stopPropagation();
      const areaId = ev.currentTarget.area_id;
      const icon = ev.currentTarget.area_icon;
      const disableArea = ev.currentTarget.disable_area;
      const hideIcon = ev.currentTarget.hide_icon;
      this._popupOpens.schedule(() => {

        popUp(translateEngine(this._hass, 'area.edit_area_button'), {
          type: "custom:ddmore-dwains-edit-area-button-card",
          areaId: areaId,
          icon: icon,
          disableArea: disableArea,
          hideIcon: hideIcon,
        }, false, '');
      });
    }

    _handleEntityEditClick(ev) {
      closeParentDropdown(ev);
      ev.stopPropagation();
      const entity = ev.currentTarget.entity;
      const configured = entitySettingsFromConfiguration(this.configuration, entity);
      const settings = {};
      for (const key of Object.keys(configured)) {
        settings[key] = ev.currentTarget[key] ?? configured[key];
      }
      this._openEntitySettings(settings);
    }

    _handleUnavailableEntityEditClick(ev) {
      closeParentDropdown(ev);
      ev.stopPropagation();
      this._openEntitySettings(
        entitySettingsFromConfiguration(this.configuration, ev.currentTarget.entity),
      );
    }

    _openEntitySettings(settings) {
      this._popupOpens.schedule(() => {
        popUp(translateEngine(this._hass, 'entity.edit_entity'), {
          type: "custom:ddmore-dwains-edit-entity-card",
          ...settings,
        }, false, '');
      });
    }

    _saveEntityBoolValue(entityId, key, value) {
      return this._hass.callWS({
        type: 'dwains_more/edit_entity_bool_value',
        entityId,
        key,
        value,
      }).catch((err) => {
        console.error('Failed to update entity setting:', err);
      });
    }
    _handleEntityEditBoolValueClick(ev) {
      closeParentDropdown(ev);
      ev.stopPropagation();
      this._saveEntityBoolValue(
        ev.currentTarget.entity,
        ev.currentTarget.key,
        ev.currentTarget.value,
      );
    }
    _handleEntityAreaVisibilityClick(ev, entityId, value) {
      closeParentDropdown(ev);
      ev.stopPropagation();
      this._saveEntityBoolValue(entityId, 'hidden_in_area', value);
    }
    _handleAreaEditBoolValueClick(ev) {
      closeParentDropdown(ev);
      ev.stopPropagation();
      const areaId = ev.currentTarget.areaId;
      const key = ev.currentTarget.key;
      const value = ev.currentTarget.value;

      this._hass.callWS({
        type: 'dwains_more/edit_area_bool_value',
        areaId: areaId,
        key: key,
        value: value,
      }).then(
          (resp) => {
              console.log(resp);
          },
          (err) => {
              console.error('Message failed!', err);
          }
      );

    }

    _handleEntityEditCardClick(ev) {
      closeParentDropdown(ev);
      ev.stopPropagation();
      const entityId = ev.currentTarget.entity;

      let cardConfig, mode;
      if(this.configuration['entity_cards'] && this.configuration['entity_cards'][entityId]){
        //cardConfig = this.configuration['entity_cards'][entityId];
        const friendlyName = this._entityDisplayName(entityId);
        cardConfig = {input_name: friendlyName,input_entity: entityId,...this.configuration['entity_cards'][entityId]};
        mode = "editor-element";
      }

      this._popupOpens.schedule(() => {

        popUp(translateEngine(this._hass, 'entity.edit_entity_card'), {
          type: "custom:ddmore-dwains-edit-entity-card-card",
          entity_id: entityId,
          cardConfig: cardConfig,
          mode: mode,
          existingCardEdit: cardConfig ? true : false,
        }, true, '');
      });
    }

    _handleEntityEditPopupClick(ev) {
      closeParentDropdown(ev);
      ev.stopPropagation();
      const entityId = ev.currentTarget.entity;

      let cardConfig, mode;
      if(this.configuration['entities_popup'] && this.configuration['entities_popup'][entityId]){
        //cardConfig = this.configuration['entities_popup'][entityId];
        const friendlyName = this._entityDisplayName(entityId);
        cardConfig = {input_name: friendlyName,input_entity: entityId,...this.configuration['entities_popup'][entityId]};
        mode = "editor-element";
      }

      this._popupOpens.schedule(() => {

        popUp(translateEngine(this._hass, 'entity.edit_entity_popup_card'), {
          type: "custom:ddmore-dwains-edit-entity-popup-card",
          entity_id: entityId,
          cardConfig: cardConfig,
          mode: mode,
          existingCardEdit: cardConfig ? true : false,
        }, true, '');
      });
    }

    _handleEntityAddToFavoritesClick(ev){
      closeParentDropdown(ev);
      ev.stopPropagation();
      const entityId = ev.currentTarget.entity;

      this._hass.callWS({
        type: 'dwains_more/edit_entity_favorite',
        entityId: entityId,
        favorite: true,
      }).then(
          (resp) => {
              console.log(resp);
          },
          (err) => {
              console.error('Message failed!', err);
          }
      );
    }

    _handleEntityRemoveFromFavoritesClick(ev){
      closeParentDropdown(ev);
      ev.stopPropagation();
      const entityId = ev.currentTarget.entity;

      this._hass.callWS({
        type: 'dwains_more/edit_entity_favorite',
        entityId: entityId,
        favorite: false,
      }).then(
          (resp) => {
              console.log(resp);
          },
          (err) => {
              console.error('Message failed!', err);
          }
      );

    }


    _handleAreaViewDisplayGroupedClicked(ev){
      closeParentDropdown(ev);
      ev.stopPropagation();

      const value = ev.currentTarget.value;
      const mode = this._areaViewGroupingMode();
      if(mode != 'client'){
        this.areaViewDisplayGrouped = mode == 'enabled';
        if(this.areaViewEditMode){
          this._requestAreaViewSortableRebuild();
        }
        return;
      }
      this.areaViewDisplayGrouped = value;
      Cookies.set('dwains_more_areaViewDisplayGrouped', value, { expires: 365 });
      if(this.areaViewEditMode){
        this._requestAreaViewSortableRebuild();
      }
    }

    _handleAreaDisplayGroupedClicked(ev){
      closeParentDropdown(ev);
      ev.stopPropagation();

      const value = ev.currentTarget.value;
      const mode = this._areaFloorGroupingMode();
      if(mode != 'client'){
        this.areaDisplayGrouped = mode == 'enabled';
        return;
      }
      this.areaDisplayGrouped = value;
      Cookies.set('dwains_more_areaDisplayGrouped', value, { expires: 365 });
    }

    _handleFavoriteEditModeClicked(ev){
      closeParentDropdown(ev);
      ev.stopPropagation();
      const value = ev.currentTarget.value;

      if(value){
        this._sortable = [];
        const sortableElements = this.shadowRoot.querySelectorAll('.sortable');
        const cardHass = this._hass;
        for(let i=0; i<sortableElements.length; i++){
          this._sortable[i] = new Sortable(sortableElements[i], {
              forceFallback: true,
              animation: 150,
              dataIdAttr: "data-entity",
              handle: '.sortable-move',
              onEnd: function(event){
                console.log(event);
                cardHass.callWS({
                    type: 'dwains_more/sort_entity',
                    sortData: JSON.stringify(this.toArray()),
                    sortType: 'favorite_sort_order',
                  }).then(
                      (resp) => {
                          console.log(resp);
                      },
                      (err) => {
                          console.error('Message failed!', err);
                      }
                  );
              }
          });
        }
      } else {
        this._sortable.forEach(sortElement => sortElement.destroy());
        this._sortable = undefined;
      }
      this.favoriteEditMode = value;
    }

    _handleAreaEditModeClicked(ev){
      closeParentDropdown(ev);
      ev.stopPropagation();
      const value = ev.currentTarget.value;

      if(value){
        this._sortable = [];
        const sortableElements = this.shadowRoot.querySelectorAll('.sortable');
        const cardHass = this._hass;
        for(let i=0; i<sortableElements.length; i++){
          const sortType = (this.areaDisplayGrouped ? 'grouped_sort_order' : 'sort_order');
          this._sortable[i] = new Sortable(sortableElements[i], {
              forceFallback: true,
              animation: 150,
              dataIdAttr: "data-area-id",
              handle: '.sortable-move',
              onEnd: function(event){
                console.log(event);
                cardHass.callWS({
                    type: 'dwains_more/sort_area_button',
                    sortData: JSON.stringify(this.toArray()),
                    sortType: sortType
                  }).then(
                      (resp) => {
                          console.log(resp);
                      },
                      (err) => {
                          console.error('Message failed!', err);
                      }
                  );
              }
          });
        }
      } else {
        this._sortable.forEach(sortElement => sortElement.destroy());
        this._sortable = undefined;
      }
      this.areaEditMode = value;
    }

    _destroySortables(){
      if(this._sortable){
        this._sortable.forEach(sortElement => sortElement.destroy());
        this._sortable = undefined;
      }
    }


    _roomCardKey(card) {
      return card.filename ? "card:" + card.filename : "entity:" + card.entity;
    }

    _roomCardOrder(areaId) {
      const order = this.configuration?.areas?.[areaId]?.room_card_order;
      return Array.isArray(order) ? order : [];
    }

    _mixedAreaCards(data) {
      const entities = [...this._filterUnavailableCards(data.cards)];
      const grouped = this.areaViewDisplayGrouped;
      const domainRank = domain => Number(this.configuration?.devices?.[domain]?.sort_order || 99);
      entities.sort((a,b) => grouped
        ? domainRank(a.domain) - domainRank(b.domain) || a.domain.localeCompare(b.domain) || a.grouped_sort_order - b.grouped_sort_order
        : a.sort_order - b.sort_order);
      const defaults = [...data.customCardsTop, ...entities, ...data.customCardsBottom];
      const order = this._roomCardOrder(data.area.area_id);
      if (!order.length) return defaults;
      const rank = new Map(order.map((key,index) => [key,index]));
      return defaults.sort((a,b) => (rank.get(this._roomCardKey(a)) ?? Infinity) - (rank.get(this._roomCardKey(b)) ?? Infinity) || 0);
    }

    async _saveRoomCardOrder(areaId, order) {
      if (this._roomSortSaving) return;
      this._roomSortSaving = true;
      this._roomSortables?.forEach(sort => sort.option("disabled", true));
      try {
        await this._hass.callWS({type:"dwains_more/sort_room_cards",area_id:areaId,order});
        // Keep the local view responsive without mutating the shared snapshot.
        const areas = this.configuration.areas || {};
        this.configuration = {...this.configuration, areas:{...areas,[areaId]:{...areas[areaId],room_card_order:order}}};
        this.requestUpdate();
      } catch (error) {
        console.error("Room card order save failed", error);
        window.alert("카드 순서를 저장하지 못했습니다. 다시 시도해 주세요.");
      } finally {
        this._roomSortSaving = false;
        this._roomSortables?.forEach(sort => sort.option("disabled", false));
      }
    }

    _destroyRoomSortables() {
      this._roomSortables?.forEach(sort => sort.destroy());
      this._roomSortables = undefined;
      this._roomSortGrids = undefined;
    }

    _syncRoomSortables() {
      const grids = this.areaViewEditMode && this.isConnected
        ? Array.from(this.shadowRoot.querySelectorAll(".dd-room-card-sortable")) : [];
      if (this._roomSortGrids?.length === grids.length &&
          grids.every((grid,index) => grid === this._roomSortGrids[index])) return;
      this._destroyRoomSortables();
      if (!grids.length) return;
      this._roomSortGrids = grids;
      this._roomSortables = grids.map(grid => {
        let previous, originalNext;
        const owner = this;
        return new Sortable(grid, {
          forceFallback:true, animation:150, dataIdAttr:"data-room-card-id",
          handle:".sortable-move", draggable:"[data-room-card-id]",
          disabled:!!this._roomSortSaving,
          onChoose(event) {
            previous = this.toArray();
            originalNext = event.item.nextSibling;
          },
          onEnd(event) {
            const order = this.toArray();
            // Restore the element to its Lit marker before a state-driven render.
            if (event.item.parentNode === grid && (!originalNext || originalNext.parentNode === grid)) {
              grid.insertBefore(event.item, originalNext || null);
            }
            if (previous && JSON.stringify(previous) !== JSON.stringify(order)) {
              void owner._saveRoomCardOrder(grid.dataset.roomArea, order);
            }
          }
        });
      });
    }

    _requestAreaViewSortableRebuild() {
      this.updateComplete.then(() => this._syncRoomSortables());
    }

    _renderMixedAreaCards(data) {
      return html`
        <div class="grid grid-cols-2 lg-grid-cols-3 xl-grid-cols-4 gap-4 my-4 area-view-entity-sortable dd-room-card-sortable ${this.areaViewEditMode ? "" : "dd-masonry"}"
             style="grid-auto-flow:row" data-room-area="${data.area.area_id}">
          ${this._mixedAreaCards(data).map(card => card.filename
            ? this._renderAreaViewCustomCard(card) : this._renderAreaViewCard(card))}
        </div>
      `;
    }

    _renderRoomCardLayout(data) {
      if (this.areaViewEditMode || this._roomCardOrder(data.area.area_id).length) {
        return this._renderMixedAreaCards(data);
      }
      return html`${this._renderAreaViewCustomCards(data,"top")}${this._renderAreaViewCards(data)}${this._renderAreaViewCustomCards(data,"bottom")}`;
    }

    _renderRoomOrderReset(data) {
      if (!this.areaViewEditMode || !this._roomCardOrder(data.area.area_id).length) return "";
      return html`<ha-button @click=${() => this._saveRoomCardOrder(data.area.area_id, [])}>기본 카드 배치로 복귀</ha-button>`;
    }

    _handleAreaViewEditModeClicked(ev){
      closeParentDropdown(ev);
      ev.stopPropagation();
      const value = ev.currentTarget.value;
      this.areaViewEditMode = value;

      if(value){
        this._requestAreaViewSortableRebuild();
      } else {
        this._destroyRoomSortables();
      }
    }

    _handleCustomCardEditClick(ev){
      closeParentDropdown(ev);
      ev.stopPropagation();
      const areaId = ev.currentTarget.area_id;
      const filename = ev.currentTarget.filename;

      const colSpan = ev.currentTarget.colSpan;
      const rowSpan = ev.currentTarget.rowSpan;
      const colSpanLg = ev.currentTarget.colSpanLg;
      const rowSpanLg = ev.currentTarget.rowSpanLg;
      const colSpanXl = ev.currentTarget.colSpanXl;
      const rowSpanXl = ev.currentTarget.rowSpanXl;

      // The dashboard snapshot is shared by every rendered area. Editing must
      // never delete Dwains layout metadata from that authoritative object.
      const cardConfig = structuredClone(
        this.configuration.area_cards[areaId][filename],
      );
      let position = "top";
      if(cardConfig["position"]){
        //Config has the DD position key, but editor doesnt understand that so remove it and parse it to editor
        position = cardConfig["position"];
        delete cardConfig["position"];
      }

      delete cardConfig["col_span"];
      delete cardConfig["row_span"];
      delete cardConfig["col_span_lg"];
      delete cardConfig["row_span_lg"];
      delete cardConfig["col_span_xl"];
      delete cardConfig["row_span_xl"];

      this._popupOpens.schedule(() => {

        popUp(this._hass.localize("ui.components.entity.entity-picker.edit"), {
          type: "custom:ddmore-dwains-create-custom-card-card",
          area: areaId,
          mode: "editor-element",
          page: "areas",
          cardConfig: cardConfig,
          position: position,
          filename: filename,
          colSpan: colSpan,
          rowSpan: rowSpan,
          colSpanLg: colSpanLg,
          rowSpanLg: rowSpanLg,
          colSpanXl: colSpanXl,
          rowSpanXl: rowSpanXl,
          }, true, '');
      });
    }

    _renderAreaButtons(data){
      if(!this.areaDisplayGrouped){
        return html`
          <div class="grid grid-cols-2 dd-overview-grid md-grid-cols-3 ${this.configuration['homepage_header']['v2_mode'] ? "lg-grid-cols-4 xl-grid-cols-5" : ""} gap-4 sortable">
            ${data.map((i) => this._renderAreaButton(i))}${this._renderEnergyCard(html)}
          </div>`;
      } else {
        //Sort by floor
        data.sort(function (x, y) {
          let a = x.floor,
              b = y.floor;
          return a == b ? 0 : a > b ? 1 : -1;
        });

        data.sort(function (x, y) {
          let a = x.grouped_sort_order,
              b = y.grouped_sort_order;
          return a == b ? 0 : a > b ? 1 : -1;
        });

        let group = data.reduce((r, a) => {
          //console.log("a", a);
          //console.log('r', r);
          r[a.floor] = [...r[a.floor] || [], a];
          return r;
         }, {});
        //console.log("group", group);


        return html`
        <div>
        ${Object.keys(group).map((key) =>
          html`
            <div class="mb-5">
              <h3 class="font-semibold capitalize text-gray">${key.replace(/_/g, " ")}</h3>
              <div class="grid grid-cols-2 dd-overview-grid md-grid-cols-3 ${this.configuration['homepage_header']['v2_mode'] ? "lg-grid-cols-4 xl-grid-cols-5" : ""} gap-4 sortable">
              ${Object.entries(group[key]).map(([k,v]) => html`${this._renderAreaButton(v)}`)}${key===Object.keys(group).at(-1)?this._renderEnergyCard(html):""}
              </div>
            </div>
          `
        )}
        </div>
        `;
      }
    }
    _renderAreaButtonCard(area, type) {
      return html`
        <div>
          <ha-card class="p-2">
            ${translateEngine(this._hass, 'area.title')}:<br>
            <span class="break-words">
            ${area.name}
            </span>
          </ha-card>
          <ha-card>
            <div class="card-actions">
              <ha-button
                .areaId="${area.area_id}"
                .key=${"disabled"}
                .value=${false}
                @click=${this._handleAreaEditBoolValueClick}
              >
                ${translateEngine(this._hass, 'area.enable')}
              </ha-button>
            </div>
          </ha-card>
        </div>
      `;
    }
    _areaSensorDeviceClasses() {
      return areaSensorDeviceClasses(this.configuration);
    }

    _areaBinarySensorDeviceClasses() {
      return areaBinarySensorDeviceClasses(this.configuration);
    }

    _areaBinarySensorEntities() {
      return areaBinarySensorEntities(this.configuration);
    }

    _areaBinarySensorLabel(deviceClass) {
      return translateEngine(this._hass, `device.${deviceClass}`, undefined, deviceClass.replace(/_/g, " "));
    }

    _translateAreaBinarySensorText(key, replacements = {}) {
      let text = translateEngine(this._hass, key, undefined, key);
      Object.entries(replacements).forEach(([replacementKey, replacementValue]) => {
        text = text.replace(new RegExp(`\\{${replacementKey}\\}`, "g"), replacementValue);
      });
      return text;
    }

    _isAvailableEntity(entity) {
      return entity && !UNAVAILABLE_STATES.includes(entity.state);
    }

    _areaBinarySensorSummary(deviceClass, activeCount) {
      const label = this._areaBinarySensorLabel(deviceClass);
      return this._translateAreaBinarySensorText(
        summaryTranslationKey(deviceClass, activeCount),
        {
        count: activeCount,
        label,
        },
      );
    }

    _entityBelongsToArea(entityId, areaId) {
      return entityBelongsToArea(entityId, areaId, {
        entitiesById: this.entitiesById,
        entities: this.entities,
        devicesById: this.devicesById,
      });
    }

    _areaEntityIdsForArea(areaId) {
      return (this.entitiesByAreaId?.get(areaId) || [])
        .filter((entity) => !entity.hidden_by)
        .filter((entity) => !(this.configuration['entities'][entity.entity_id] && this.configuration['entities'][entity.entity_id]['disabled']))
        .filter((entity) => this._hass.states[entity.entity_id])
        .map((entity) => entity.entity_id);
    }

    _binarySensorStateLabel(entity) {
      if(!entity){
        return "";
      }
      const deviceClass = entity.attributes.device_class || "_";
      return (
        this._hass.localize(`component.binary_sensor.entity_component.${deviceClass}.state.${entity.state}`) ||
        this._hass.localize(`component.binary_sensor.entity_component._.state.${entity.state}`) ||
        entity.state
      );
    }

    _areaBinarySensorValues(area) {
      const areaId = area.area_id;
      return collectAreaBinarySensorValues({
        areaId,
        areaEntityIds: this._areaEntityIdsForArea(areaId),
        states: this._hass.states,
        deviceClasses: this._areaBinarySensorDeviceClasses(),
        explicitEntityIds: this._areaBinarySensorEntities(),
        unavailableStates: UNAVAILABLE_STATES,
        offStates: STATES_OFF,
        belongsToArea: (entityId, targetAreaId) => (
          this._entityBelongsToArea(entityId, targetAreaId)
        ),
        summary: (deviceClass, count) => (
          this._areaBinarySensorSummary(deviceClass, count)
        ),
        displayName: (entityId) => this._entityDisplayName(entityId),
        stateLabel: (entity) => this._binarySensorStateLabel(entity),
      });
    }

    _roomAqiValue(ids) {
      const values = [];
      for (const id of ids) {
        const entity = this._hass.states[id];
        if (!id.startsWith('sensor.') || entity?.attributes?.device_class !== 'aqi'
          || entity.attributes.valid_sources !== undefined || entity.attributes.total_sources !== undefined
          || typeof entity.state !== 'string' || entity.state.trim() === '') continue;
        const value = Number(entity.state);
        if (Number.isFinite(value) && value >= 0) values.push(Math.round(value));
      }
      return values.length ? Math.max(...values) : null;
    }

    _roomAqiColor(value) {
      return value <= 50 ? '#22c55e' : value <= 100 ? '#facc15'
        : value <= 150 ? '#fb923c' : value <= 200 ? '#ef4444'
        : value <= 300 ? '#a855f7' : '#a52a46';
    }

    _laundryWindowBadgeState(area) {
      if (area?.area_id !== 'setagsil' && area?.name?.trim() !== '세탁실') return null;
      const entity = this._hass?.states?.['cover.setagsilcangmun_window'];
      const state = entity?.state;
      const active = state === 'open' || state === 'opening' || state === 'closing';
      const icon = state === 'closed' ? 'mdi:window-closed-variant'
        : active ? 'mdi:window-open-variant' : 'mdi:window-closed-variant';
      const color = active
        ? 'var(--state-cover-window-' + state + '-color, var(--state-cover-' + state + '-color, var(--state-cover-active-color, #9575CD)))'
        : '#A3A7AD';
      const title = ({open:'창문 열림',closed:'창문 닫힘',opening:'창문 열리는 중',closing:'창문 닫히는 중'})[state] || '창문 상태 확인 불가';
      return {icon,color,title};
    }

    _renderAreaButton(data){
      const entitiesByDomain = this._entitiesByDomain(
        data.entities
      );

      //console.log(entitiesByDomain);

      const sensors = [];
      SENSOR_DOMAINS.forEach((domain) => {
        if (!(domain in entitiesByDomain)) {
          return;
        }
        this._areaSensorDeviceClasses().forEach((deviceClass) => {
          if (
            entitiesByDomain[domain].some(
              (entity) => entity.attributes.device_class === deviceClass
            )
          ) {
            const average = this._average(entitiesByDomain, domain, deviceClass);
            if(average){
              sensors.push(average);
            }
          }
        });
      });
      sensors.push(...this._areaBinarySensorValues(data.area));

      // Room motion mini badge: use the live HA binary_sensor state independently
      // of the room entity cards. Explicitly include the BESTIN hallway sensor
      // even when it is hidden in the area or has no device_class metadata.
      // The room registry may contain hidden entities, so do not use the
      // filtered _areaEntityIdsForArea list here. Include off sensors too.
      const ddMotionIds = new Set([
        ...(this.entitiesByAreaId?.get(data.area.area_id) || []).map((entry) => entry.entity_id),
        ...(data.entities || []),
      ]);
      const ddMotionEntities = [...ddMotionIds]
        .map((entityId) => this._hass.states[entityId])
        .filter((entity) => entity?.entity_id?.startsWith('binary_sensor.')
          && (['motion', 'occupancy', 'presence', 'moving'].includes(entity.attributes?.device_class)
            || /(motion|occupancy|presence|jaesil|dongche)/i.test(entity.entity_id)));
      const ddIsHallway = data.area.name?.trim() === '복도' || data.area.area_id === 'bogdo';
      const ddHallMotion = this._hass.states['binary_sensor.bogdo_bogdomosyeonsenseo_motion'];
      if (ddIsHallway && ddHallMotion && !ddMotionEntities.some((entity) => entity.entity_id === ddHallMotion.entity_id)) {
        ddMotionEntities.push(ddHallMotion);
      }
      const ddMotionActive = ddMotionEntities.some((entity) => entity.state === 'on');

      const ddAqiValue = this._roomAqiValue(ddMotionIds);
      const ddAqiInline = ddAqiValue === null ? '' : html`
        <span class="room-sensor-aqi"
          style=${`color: ${this._roomAqiColor(ddAqiValue)};`}
          title=${`AQI ${ddAqiValue}`} aria-label=${`AQI ${ddAqiValue}`}>${ddAqiValue}</span>`;
      const configuredArea = this.configuration['areas']
        ? this.configuration['areas'][data.area.area_id]
        : undefined;
      const hideAreaIcon = configuredArea && configuredArea['hide_icon'];
      const areaIcon = hideAreaIcon
        ? ""
        : ((configuredArea && configuredArea['icon']) || data.area.icon || "mdi:texture-box");

      return html`
        <div class="relative" data-area-id='${data.area.area_id}'>
          <div
            class="flex justify-between h-44 p-3 area-button dd-more-room-card ${window.location.hash.slice(1)===data.area.area_id?"dd-more-current":""} ${this.selectedArea == data.area.area_id && !this.configuration['homepage_header']['v2_mode'] ? 'current' : ''}"
            data-area-id='${data.area.area_id}'
            @click=${this._handleAreaClick}
            .lightState=${this._isOn(entitiesByDomain, 'light')}
            @dblclick="${this._handleAreaDoubleClick}"
          >
            <div class="dd-more-room-main h-full flex flex-wrap content-between">
              <div class="w-full ha-icon">
                ${areaIcon ? html`
                  <ha-icon
                    class="h-14 w-14"
                    style="color: var(--primary-color);"
                    .hass=${this._hass}
                    .icon=${areaIcon}
                  ></ha-icon>
                ` : ""}
              </div>
              <div class="w-full">
                <h3 class="font-semibold text-lg">${data.area.name}</h3>
                ${sensors.length || ddAqiValue !== null ? html`
                    <div class="sensors text-gray ${ddAqiValue === null ? '' : 'room-sensor-with-aqi'}" title="${sensors.join(" - ")}">
                      <span class="room-sensor-readings">${sensors.map((sensor, index) => html`
                        <span class="sensor-chip">${sensor}</span>${index < sensors.length - 1 ? html`<span class="sensor-separator"> - </span>` : ""}
                      `)}</span>${ddAqiInline}
                    </div>` : ""}
                <span class="text-gray text-sm capitalize">${this._climateState(entitiesByDomain, 'climate')}</span>
              </div>
            </div>
            <div class="row-span-2 text-right space-y-0.5 info ${ddAqiValue !== null ? 'room-aqi-info' : ''}">
              ${TOGGLE_DOMAINS.map((domain) => {
                const on = domain in entitiesByDomain ? this._isOn(entitiesByDomain, domain) : 0;
                const visible = domain in entitiesByDomain && (domain === 'light' || on);
                const activeSwitches = domain === 'switch' ? (entitiesByDomain.switch || []).filter(entity => this._switchPowerActive(entity)) : [];
                const switchIcon = activeSwitches.some(entity => ["switch.anbang_mat_power_active","switch.haneulibang_mat_power_active"].includes(entity.entity_id)) ? "mdi:heating-coil"
                  : activeSwitches.length && activeSwitches.every(entity => ["binary_sensor.setagsil_washer_running","binary_sensor.setagsil_food_disposer_running","binary_sensor.setagsil_dryer_running"].includes(entity.entity_id)) ? "mdi:tumble-dryer" : null;
                const badge = visible ? html`
                  <span
                    class="info-badge toggle-badge inline-flex items-center px-1 py-0.5 rounded text-xs font-medium"
                    .activeIds=${activeSwitches.map(item => item.entity_id)}
                    .domain=${domain}
                    .area_id=${data.area.area_id}
                    .state=${on}
                    @click=${this._toggle}
                  >
                    <ha-icon class="${on ? 'on' : 'off'} w-6 h-6 mr-0.5"
                      .icon=${switchIcon || DOMAIN_STATE_ICONS[domain][on ? 'on' : 'off']}></ha-icon>
                    ${on}
                  </span>` : '';
                return visible ? html`${badge}<br>` : '';
              })}
              ${['climate', 'humidifier'].map((domain) => {
                const entities = entitiesByDomain[domain];
                if (!entities || !entities.length) return '';
                const active = entities.some((entity) => this._roomDeviceActive(entity, domain));
                const lowWater = domain === 'humidifier' && this._roomHumidifierLowWater(entities);
                const awayIdle = domain === 'climate' && active && entities.every((state) => {
                  if (!this._roomDeviceActive(state, domain)) return true;
                  const {preset_mode: p, hvac_action: action, temperature: target} = state.attributes || {};
                  const away = p === 'away' || ((!p || p === 'none') && /^climate\.bestin_thermostats_\d+$/.test(state.entity_id) && Number(target) === 16);
                  return away && (action === 'idle' || !action);
                });
                const color = lowWater ? '#D98288' : active
                  ? (domain === 'climate' ? (awayIdle ? '#FFE678' : '#facc15') : 'var(--primary-color, #38bdf8)')
                  : '#A3A7AD';
                const title = domain === 'climate' ? '난방' : '가습기';
                return html`
                  <span
                    class="info-badge room-device-badge inline-flex items-center px-1 py-0.5 rounded text-xs font-medium"
                    data-area-id=${data.area.area_id}
                    data-domain=${domain}
                    title=${title}
                    role="button"
                    tabindex="0"
                    @click=${this._handleAreaDeviceMoreInfo}
                    @keydown=${(ev) => {
                      if (ev.key === 'Enter' || ev.key === ' ') this._handleAreaDeviceMoreInfo(ev);
                    }}
                  >
                    <ha-icon class="w-6 h-6" style=${`color: ${color};`}
                      .icon=${DOMAIN_STATE_ICONS[domain][active ? 'on' : 'off']}>
                    </ha-icon>
                  </span><br>
                `;
              })}
              ${ALERT_DOMAINS.map((domain) => {
                if (!(domain in entitiesByDomain)) {
                  return "";
                }
                return DEVICE_CLASSES[domain].map((deviceClass) => {
                  // The motion/presence badge above is always visible and has no
                  // number. Do not duplicate it as the old on-only count badge.
                  if (['motion', 'occupancy', 'presence', 'moving'].includes(deviceClass)) return '';
                  const isOn = this._isOn(entitiesByDomain, domain, deviceClass);
                  if(isOn){
                    return html`
                      ${DOMAIN_STATE_ICONS[domain][deviceClass]
                        ? html`
                          <span class="info-badge inline-flex items-center px-1 py-0.5 rounded text-xs font-medium">
                            <ha-icon
                              class="w-6 h-6 mr-0.5"
                              .icon=${DOMAIN_STATE_ICONS[domain][deviceClass]}
                            ></ha-icon> ${isOn}
                          </span><br>`
                        : ""}
                    `
                  }
                });
              })}
              ${COVER_DOMAINS.map((domain) => {
                if (!(domain in entitiesByDomain)) {
                  return "";
                }
                return DEVICE_CLASSES[domain].map((deviceClass) => {
                  const isOn = this._coverOpenCount(entitiesByDomain, deviceClass);
                  if(isOn){
                    return html`
                      ${DOMAIN_STATE_ICONS[domain][deviceClass]
                        ? html`
                          <span class="info-badge inline-flex items-center px-1 py-0.5 rounded text-xs font-medium">
                            <ha-icon
                              class="w-6 h-6 mr-0.5"
                              .icon=${DOMAIN_STATE_ICONS[domain][deviceClass]}
                            ></ha-icon> ${isOn}
                          </span><br>`
                        : ""}
                    `
                  }
                });
              })}
              ${OTHER_DOMAINS.map((domain) => {
                if (domain === 'humidifier') return '';
                if (!(domain in entitiesByDomain)) {
                  return "";
                }
                const isOn = this._isOn(entitiesByDomain, domain);
                if(isOn){
                  return OTHER_DOMAINS.includes(domain)
                    ? html`
                      <span class="info-badge inline-flex items-center px-1 py-0.5 rounded text-xs font-medium">
                        <ha-icon
                          class="${isOn ? 'on' : 'off'} w-6 h-6 mr-0.5"
                          .icon=${DOMAIN_STATE_ICONS[domain][isOn ? "on" : "off"]}
                        >
                        </ha-icon>
                        ${isOn}
                      </span><br>
                      `
                    : "";
                }
              })}
              ${this._laundryWindowBadgeState(data.area) ? html`
                <span class="info-badge room-window-badge inline-flex items-center px-1 py-0.5 rounded text-xs font-medium"
                  title=${this._laundryWindowBadgeState(data.area).title} aria-label=${this._laundryWindowBadgeState(data.area).title}>
                  <ha-icon class="w-6 h-6" style=${'color: ' + this._laundryWindowBadgeState(data.area).color + '; transform: scale(0.83); transform-origin: center;'}
                    .icon=${this._laundryWindowBadgeState(data.area).icon}></ha-icon>
                </span><br>
              ` : ''}
              ${ddMotionEntities.length ? html`
                <span class="info-badge room-motion-badge inline-flex items-center px-1 py-0.5 rounded text-xs font-medium"
                  title=${ddMotionActive ? '모션 감지' : '모션 미감지'}>
                  <ha-icon class="w-6 h-6"
                    style=${`color: ${ddMotionActive ? '#22c55e' : '#A3A7AD'}; transform: scale(0.83); transform-origin: center;`}
                    .icon=${'mdi:motion-sensor'}></ha-icon>
                </span><br>
              ` : ''}
            </div>
          </div>
          ${this.areaEditMode ? html`
            <ha-card>
              <div class="card-actions-multiple">
                <div class="sortable-move">
                  <ha-icon
                    .icon=${"mdi:cursor-move"}
                  >
                  </ha-icon>
                </div>
                <ha-button
                  .area_id=${data.area.area_id}
                  .area_icon=${this.configuration['areas'][data.area.area_id] && this.configuration['areas'][data.area.area_id]['icon'] ? this.configuration['areas'][data.area.area_id]['icon']: ""}
                  .disable_area=${this.configuration['areas'][data.area.area_id] && this.configuration['areas'][data.area.area_id]['disabled'] ? this.configuration['areas'][data.area.area_id]['disabled']: false}
                  .hide_icon=${this.configuration['areas'][data.area.area_id] && this.configuration['areas'][data.area.area_id]['hide_icon'] ? this.configuration['areas'][data.area.area_id]['hide_icon']: false}

                  @click=${this._handleAreaEditClick}
                >
                  ${this._hass.localize("ui.components.entity.entity-picker.edit")}
                </ha-button>
              </div>
            </ha-card>
            ` : ""}
        </div>
      `;
    }


    _renderAreaViewCustomCards(data, position){
      return html`
      <div class="grid grid-flow-row-dense grid-cols-2 lg-grid-cols-3 xl-grid-cols-4 gap-4 my-4">
        ${position == "bottom" ?  data.customCardsBottom.map((i) =>
          html`${this._renderAreaViewCustomCard(i)}`
        ) : data.customCardsTop.map((i) =>
          html`${this._renderAreaViewCustomCard(i)}`
        )}
      </div>
      `;
    }
	    _renderAreaViewCustomCard(data){
	      return html`
	      <div data-room-card-id="${this._roomCardKey(data)}" class="col-span-${data.colSpan} row-span-${data.rowSpan} lg-col-span-${data.colSpanLg} lg-row-span-${data.rowSpanLg} xl-col-span-${data.colSpanXl} xl-row-span-${data.rowSpanXl} relative">
	        <div>
	          <ddmore-dd-lazy-card .card=${data.card} .cardFactory=${data.cardFactory} .hass=${this._hass}></ddmore-dd-lazy-card>
	        </div>
        ${this.areaViewEditMode ? html`
        <ha-card>
          <div class="card-actions-multiple">
            <div class="sortable-move" role="button" aria-label="카드 이동"><ha-icon .icon=${"mdi:cursor-move"}></ha-icon></div>
            <ha-button
              @click=${this._handleCustomCardEditClick}
              .area_id=${data.area_id}
              .filename=${data.filename}
              .rowSpan=${data.rowSpan}
              .colSpan=${data.colSpan}
              .rowSpanLg=${data.rowSpanLg}
              .colSpanLg=${data.colSpanLg}
              .rowSpanXl=${data.rowSpanXl}
              .colSpanXl=${data.colSpanXl}
            >
            ${this._hass.localize("ui.components.entity.entity-picker.edit")}
            </ha-button>
          </div>
        </ha-card>` : ""}
      </div>
      `;
    }

	    _hideUnavailableEntitiesEnabled(){
	      return !!(this.configuration && this.configuration.homepage_header && this.configuration.homepage_header.hide_unavailable_entities);
	    }

	    _filterUnavailableCards(cards){
	      if(this.areaViewEditMode || this.favoriteEditMode || !this._hideUnavailableEntitiesEnabled()){
	        return cards;
	      }
	      return cards.filter((card) => {
	        const stateObj = this._hass.states[card.entity];
	        return !(stateObj && stateObj.state === "unavailable");
	      });
	    }

	    _renderAreaViewCards(data){
	      const cards = this._filterUnavailableCards(data.cards);
	      if(!this.areaViewDisplayGrouped){
	        cards.sort(function (x, y) {
	          let a = x.sort_order,
	              b = y.sort_order;
	          return a == b ? 0 : a > b ? 1 : -1;
	        });

	        return html`
	        <div class="grid grid-flow-row-dense grid-cols-2 lg-grid-cols-3 xl-grid-cols-4 gap-4 sortable area-view-entity-sortable ${this.areaViewEditMode ? "" : "dd-masonry"}">
	          ${cards.map((i) =>
	            html`${this._renderAreaViewCard(i)}`
	          )}
	        </div>
	        `;
	      } else {
	        cards.sort(function (x, y) {
          let a = x.grouped_sort_order,
              b = y.grouped_sort_order;
          return a == b ? 0 : a > b ? 1 : -1;
        });

	        let group = cards.reduce((r, a) => {
          //console.log("a", a);
          //console.log('r', r);
          r[a.domain] = [...r[a.domain] || [], a];
          return r;
         }, {});
        //console.log("group", group);

        let sortedGroup = Object.keys(group).sort((x,y) => {
          let a = this.configuration['devices'][x] && this.configuration['devices'][x]['sort_order'] ? this.configuration['devices'][x]['sort_order'] : 99,
              b = this.configuration['devices'][y] && this.configuration['devices'][y]['sort_order'] ? this.configuration['devices'][y]['sort_order'] : 99;
          return a == b ? 0 : a > b ? 1 : -1;
         });

        //console.log("sortedgroup", sortedGroup);

        //console.log(group);

        return html`
        <div>
        ${sortedGroup.map((key) =>
          html`
            <div class="mb-5">
              <h3 class="font-semibold capitalize text-gray">${translateEngine(this._hass, 'device.'+key)}</h3>
              <div class="grid grid-flow-row-dense grid-cols-2 lg-grid-cols-3 xl-grid-cols-4 gap-4 sortable area-view-entity-sortable">
                ${Object.entries(group[key]).map(([k,v]) => html`${this._renderAreaViewCard(v)}`)}
              </div>
            </div>
          `
        )}
        </div>
        `;
      }
    }
    _renderEntityAreaVisibilityAction(entity) {
      const hiddenInArea = this.configuration?.entities?.[entity]?.hidden_in_area === true;
      return html`
        <ha-list-item
          graphic="icon"
          @click=${(ev) => this._handleEntityAreaVisibilityClick(
            ev,
            entity,
            !hiddenInArea,
          )}
        >
          <div slot="graphic">
            <ha-icon .icon=${hiddenInArea ? "mdi:eye" : "mdi:eye-off"}></ha-icon>
          </div>
          ${translateEngine(
            this._hass,
            hiddenInArea ? 'entity.unhide_in_area' : 'entity.hide_in_area',
          )}
        </ha-list-item>
      `;
    }

    _renderAreaViewCard(data){
      return html`
	      <div
            data-room-card-id="${this._roomCardKey(data)}"
	        data-entity='${data.entity}'
	        class="col-span-${data.colSpan} row-span-${data.rowSpan} lg-col-span-${data.colSpanLg} lg-row-span-${data.rowSpanLg} xl-col-span-${data.colSpanXl} xl-row-span-${data.rowSpanXl} relative"
	      >
	        <div>
	          <ddmore-dd-lazy-card .card=${data.card} .cardFactory=${data.cardFactory} .hass=${this._hass}></ddmore-dd-lazy-card>
	        </div>
        ${this.areaViewEditMode ? html`
        <ha-card>
          <div class="card-actions-multiple">
            <div class="sortable-move">
              <ha-icon
                .icon=${"mdi:cursor-move"}
              >
              </ha-icon>
            </div>
            <ha-dropdown
              class="ha-icon-overflow-menu-overflow"
              corner="BOTTOM_START"
              absolute
            >
              <ha-icon-button
                label=${this._hass.localize("ui.common.overflow_menu")}
                .path=${mdiDotsVertical}
                slot="trigger"
              ></ha-icon-button>
                <ha-list-item
                  graphic="icon"
                  .entity="${data.entity}"
                  .friendlyName="${data.friendlyName}"
                  .disableEntity=${data.disableEntity}
                  .hideEntity=${data.hideEntity}
                  .excludeEntity=${data.excludeEntity}
                  .rowSpan=${data.rowSpan}
                  .colSpan=${data.colSpan}
                  .rowSpanLg=${data.rowSpanLg}
                  .colSpanLg=${data.colSpanLg}
                  .rowSpanXl=${data.rowSpanXl}
                  .colSpanXl=${data.colSpanXl}
                  .customCard=${data.customCard}
                  .customPopup=${data.customPopup}
                  @click=${this._handleEntityEditClick}
                >
                  <div slot="graphic">
                    <ha-icon .icon=${"mdi:cog"}></ha-icon>
                  </div>
                  ${translateEngine(this._hass, 'entity.settings')}
                </ha-list-item>
                ${data.entity != 't' ? html `
                  <ha-list-item
                    graphic="icon"
                    .entity="${data.entity}"
                    @click="${this._handleEntityEditCardClick}"
                  >
                    <div slot="graphic">
                      <ha-icon .icon=${"mdi:pencil"}></ha-icon>
                    </div>
                    ${translateEngine(this._hass, 'entity.entity_card')}
                  </ha-list-item>` : ""
                }
                ${data.entity != 't' ? html `
                  <ha-list-item
                    graphic="icon"
                    .entity="${data.entity}"
                    @click="${this._handleEntityEditPopupClick}"
                  >
                    <div slot="graphic">
                      <ha-icon .icon=${"mdi:pencil-box-multiple"}></ha-icon>
                    </div>
                    ${translateEngine(this._hass, 'entity.popup_card')}
                  </ha-list-item>` : ""
                }
                ${!data.isFavorite ? html `
                  <ha-list-item
                    graphic="icon"
                    .entity="${data.entity}"
                    @click="${this._handleEntityAddToFavoritesClick}"
                  >
                    <div slot="graphic">
                      <ha-icon .icon=${"mdi:tag-heart"}></ha-icon>
                    </div>
                    ${translateEngine(this._hass, 'entity.add_to_favorites')}
                  </ha-list-item>` : ""
                }
                <ha-list-item
                  graphic="icon"
                  .entity="${data.entity}"
                  .key=${"excluded"}
                  .value=${true}
                  @click=${this._handleEntityEditBoolValueClick}
                >
                  <div slot="graphic">
                    <ha-icon .icon=${"mdi:table-eye-off"}></ha-icon>
                  </div>
                  ${translateEngine(this._hass, 'entity.exclude')}
                </ha-list-item>
                <ha-list-item
                  graphic="icon"
                  .entity="${data.entity}"
                  .key=${"hidden"}
                  .value=${true}
                  @click=${this._handleEntityEditBoolValueClick}
                >
                  <div slot="graphic">
                    <ha-icon .icon=${"mdi:eye-off"}></ha-icon>
                  </div>
                  ${translateEngine(this._hass, 'entity.hide')}
                </ha-list-item>
                ${this._renderEntityAreaVisibilityAction(data.entity)}
                <ha-list-item
                  graphic="icon"
                  .entity="${data.entity}"
                  .key=${"disabled"}
                  .value=${true}
                  @click=${this._handleEntityEditBoolValueClick}
                >
                  <div slot="graphic">
                    <ha-icon .icon=${"mdi:tray-remove"}></ha-icon>
                  </div>
                  ${translateEngine(this._hass, 'entity.disable')}
                </ha-list-item>
            </ha-dropdown>
          </div>
        </ha-card>` : ""}
      </div>
      `;
    }
    _renderAreaViewEntityCard(entity, type) {
      const recoveryActions = entityRecoveryActions(
        this.configuration,
        entity,
        type,
      );
      return html`
        <div>
          <ha-card class="p-2">
            ${translateEngine(this._hass, 'entity.title')}:<br>
            <span class="break-words">
            ${entity}
            </span>
          </ha-card>
          <ha-card>
            <div class="card-actions">
              ${recoveryActions.map((action) => html`
                <ha-button
                  .entity="${entity}"
                  .key=${action.key}
                  .value=${false}
                  @click=${this._handleEntityEditBoolValueClick}
                >
                  ${translateEngine(this._hass, action.translationKey)}
                </ha-button>
              `)}
              <ha-button
                .entity="${entity}"
                @click=${this._handleUnavailableEntityEditClick}
              >
                <ha-svg-icon .path=${mdiCog}></ha-svg-icon>
                ${translateEngine(this._hass, 'entity.settings')}
              </ha-button>
            </div>
          </ha-card>
        </div>
      `;
    }

    _renderAreaView(data){
        //Make the cards grid
        // var outObject = data.cards.reduce(function(a, e) {
        //   // GROUP BY estimated key (estKey), well, may be a just plain key
        //   // a -- Accumulator result object
        //   // e -- sequentally checked Element, the Element that is tested just at this itaration

        //   // new grouping name may be calculated, but must be based on real value of real field
        //   let estKey = (e['domain']);

        //   (a[estKey] ? a[estKey] : (a[estKey] = null || [])).push(e);
        //   return a;
        // }, {});
        // Object.keys(outObject).forEach((key, index) => {
        //     //console.log(`${key}: ${outObject[key]}`);
        //     outObject[key].map(child => console.log(child));
        // });

	        this.__ddVisited = this.__ddVisited || {};
	        if(this.selectedArea == data.area.area_id){
	          this.__ddVisited[data.area.area_id] = true;
	        }

	        if(!this.__ddVisited[data.area.area_id]){
	          return html``;
	        }

        const visible = this.selectedArea == data.area.area_id ? "block" : "hidden";

        data.cards.sort(function (x, y) {
          let a = x.domain,
              b = y.domain;
          return a == b ? 0 : a > b ? 1 : -1;
        });

        return html`
          <div class="dd-area-view w-full mb-12 ${visible}" id="${data.area.area_id}">
            <div class="dd-area-view-header dd-detail-view-header flex justify-between">
              <div class="dd-area-view-title dd-detail-view-title sticky top-0">
                <h2 class="font-semibold text-lg">
                  ${data.area.name}
                </h2>
                <span class="text-gray">
                  ${data.cards.length} ${translateEngine(this._hass, 'entity.title_plural')}
                </span>
              </div>
              <div>
                <ha-dropdown
                  class="ha-icon-overflow-menu-overflow"
                  corner="BOTTOM_START"
                  absolute
                >
                  <ha-icon-button
                    label=${this._hass.localize("ui.common.overflow_menu")}
                    .path=${mdiDotsVertical}
                    slot="trigger"
                  ></ha-icon-button>
                    ${this._areaViewGroupingMode() == 'client' ? html`
                      ${!this.areaViewDisplayGrouped ? html `
                        <ha-list-item
                          graphic="icon"
                          .value=${true}
                          @click=${this._handleAreaViewDisplayGroupedClicked}
                        >
                          <div slot="graphic">
                            <ha-icon .icon=${"mdi:format-list-group"}></ha-icon>
                          </div>
                          ${translateEngine(this._hass, 'entity.group')}
                        </ha-list-item>` : html `
                        <ha-list-item
                          graphic="icon"
                          .value=${false}
                          @click=${this._handleAreaViewDisplayGroupedClicked}
                        >
                          <div slot="graphic">
                          <ha-icon .icon=${"mdi:grid"}></ha-icon>
                          </div>
                          ${translateEngine(this._hass, 'entity.ungroup')}
                        </ha-list-item>
                        `
                      }
                    ` : ""}
                    ${this._hass.user.is_admin ? html`
                      ${this.areaViewEditMode ? html `
                        <ha-list-item
                          graphic="icon"
                          .value=${false}
                          @click=${this._handleAreaViewEditModeClicked}
                        >
                          <div slot="graphic">
                            <ha-svg-icon .path=${mdiCog}></ha-svg-icon>
                          </div>
                          ${translateEngine(this._hass, 'global.disable_edit_mode')}
                        </ha-list-item>` : html `
                        <ha-list-item
                          graphic="icon"
                          .value=${true}
                          @click=${this._handleAreaViewEditModeClicked}
                        >
                          <div slot="graphic">
                            <ha-svg-icon .path=${mdiCog}></ha-svg-icon>
                          </div>
                          ${translateEngine(this._hass, 'global.enable_edit_mode')}
                        </ha-list-item>
                        `
                      }
                    ` : ""}
                </ha-dropdown>
              </div>
            </div>

            ${this.areaViewEditMode ? html `
            <ha-card class="card-actions-centered">
              <ha-button
                .area=${data.area.area_id}
                .key=${"disabled"}
                .value=${true}
                @click=${this._handleAreaDisableAllEntitiesClicked}
              >
                ${translateEngine(this._hass, 'entity.disable_all')}
              </ha-button>
              <ha-button
                .area=${data.area.area_id}
                .key=${"hidden"}
                .value=${true}
                @click=${this._handleAreaDisableAllEntitiesClicked}
              >
                ${translateEngine(this._hass, 'entity.hide_all')}
              </ha-button>
            </ha-card>

            <button type="button"
              @click=${this._addLovelaceCard}
              .area=${data.area.area_id}
              .areaName=${data.area.name}
              .position=${"top"}
              class="cursor-pointer my-4 relative block w-full border-2 border-gray-300 border-dashed rounded-lg p-12 text-center hover:border-gray-400 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-indigo-500">
              <svg class="mx-auto h-12 w-12 text-gray" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M17 14v6m-3-3h6M6 10h2a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v2a2 2 0 002 2zm10 0h2a2 2 0 002-2V6a2 2 0 00-2-2h-2a2 2 0 00-2 2v2a2 2 0 002 2zM6 20h2a2 2 0 002-2v-2a2 2 0 00-2-2H6a2 2 0 00-2 2v2a2 2 0 002 2z" />
              </svg>
              <span class="mt-2 block text-sm font-medium text-gray">
                ${this._hass.localize("ui.panel.lovelace.editor.edit_card.add")}
              </span>
            </button>` : "" }

            ${this._renderRoomOrderReset(data)}
            ${this._renderRoomCardLayout(data)}

            ${this.areaViewEditMode ? html `
              ${data.entitiesNoState.length ? html`
                <div class="mb-5">
                  <h3 class="font-semibold capitalize text-gray">${translateEngine(this._hass, 'entity.unavailable')}</h3>
                  <div class="grid grid-flow-row-dense grid-cols-2 lg-grid-cols-3 gap-4">
                  ${data.entitiesNoState.map((entity) =>
                      html`${this._renderAreaViewEntityCard(entity, 'noState')}`
                  )}
                  </div>
                </div>` : ""
              }
              ${data.entitiesHidden.length ? html`
                <div class="mb-5">
                  <h3 class="font-semibold capitalize text-gray">${translateEngine(this._hass, 'entity.hidden')}</h3>
                  <div class="grid grid-flow-row-dense grid-cols-2 lg-grid-cols-3 gap-4">
                  ${data.entitiesHidden.map((entity) =>
                      html`${this._renderAreaViewEntityCard(entity, 'hidden')}`
                  )}
                  </div>
                </div>` : ""
              }
              ${data.entitiesDisabled.length ? html`
                <div class="mb-5">
                  <h3 class="font-semibold capitalize text-gray">${translateEngine(this._hass,'entity.disabled')}</h3>
                  <div class="grid grid-flow-row-dense grid-cols-2 lg-grid-cols-3 gap-4">
                  ${data.entitiesDisabled.map((entity) =>
                      html`${this._renderAreaViewEntityCard(entity, 'disabled')}`
                  )}
                  </div>
                </div>` : ""
              }
            `: ""}

            ${this.areaViewEditMode ? html `
            <button type="button"
              @click=${this._addLovelaceCard}
              .area=${data.area.area_id}
              .areaName=${data.area.name}
              .position=${"bottom"}
              class="cursor-pointer my-4 relative block w-full border-2 border-gray-300 border-dashed rounded-lg p-12 text-center hover:border-gray-400 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-indigo-500">
              <svg class="mx-auto h-12 w-12 text-gray" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M17 14v6m-3-3h6M6 10h2a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v2a2 2 0 002 2zm10 0h2a2 2 0 002-2V6a2 2 0 00-2-2h-2a2 2 0 00-2 2v2a2 2 0 002 2zM6 20h2a2 2 0 002-2v-2a2 2 0 00-2-2H6a2 2 0 00-2 2v2a2 2 0 002 2z" />
              </svg>
              <span class="mt-2 block text-sm font-medium text-gray">
                ${this._hass.localize("ui.panel.lovelace.editor.edit_card.add")}
              </span>
            </button>` : "" }
          </div>`;
    }

	    _renderFavoriteViewCard(data){
	      return html`
	      <div data-entity='${data.entity}' class="col-span-${data.colSpan} row-span-${data.rowSpan} lg-col-span-${data.colSpanLg} lg-row-span-${data.rowSpanLg}  relative">
	        <div>
	          <ddmore-dd-lazy-card .card=${data.card} .cardFactory=${data.cardFactory} .hass=${this._hass}></ddmore-dd-lazy-card>
	        </div>
        ${this.favoriteEditMode ? html`
        <ha-card>
          <div class="card-actions-multiple">
            <div class="sortable-move">
              <ha-icon
                .icon=${"mdi:cursor-move"}
              >
              </ha-icon>
            </div>
            <ha-dropdown
              class="ha-icon-overflow-menu-overflow"
              corner="BOTTOM_START"
              absolute
            >
              <ha-icon-button
                label=${this._hass.localize("ui.common.overflow_menu")}
                .path=${mdiDotsVertical}
                slot="trigger"
              ></ha-icon-button>
                <ha-list-item
                  graphic="icon"
                  .entity="${data.entity}"
                  .friendlyName="${data.friendlyName}"
                  .disableEntity=${data.disableEntity}
                  .hideEntity=${data.hideEntity}
                  .excludeEntity=${data.excludeEntity}
                  .rowSpan=${data.rowSpan}
                  .colSpan=${data.colSpan}
                  .rowSpanLg=${data.rowSpanLg}
                  .colSpanLg=${data.colSpanLg}
                  .rowSpanXl=${data.rowSpanXl}
                  .colSpanXl=${data.colSpanXl}
                  .customCard=${data.customCard}
                  .customPopup=${data.customPopup}
                  @click=${this._handleEntityEditClick}
                >
                  <div slot="graphic">
                    <ha-icon .icon=${"mdi:cog"}></ha-icon>
                  </div>
                  ${translateEngine(this._hass, 'entity.settings')}
                </ha-list-item>
                ${data.entity != 't' ? html `
                  <ha-list-item
                    graphic="icon"
                    .entity="${data.entity}"
                    @click="${this._handleEntityEditCardClick}"
                  >
                    <div slot="graphic">
                      <ha-icon .icon=${"mdi:pencil"}></ha-icon>
                    </div>
                    ${translateEngine(this._hass, 'entity.entity_card')}
                  </ha-list-item>` : ""
                }
                ${data.entity != 't' ? html `
                  <ha-list-item
                    graphic="icon"
                    .entity="${data.entity}"
                    @click="${this._handleEntityEditPopupClick}"
                  >
                    <div slot="graphic">
                      <ha-icon .icon=${"mdi:pencil-box-multiple"}></ha-icon>
                    </div>
                    ${translateEngine(this._hass, 'entity.popup_card')}
                  </ha-list-item>` : ""
                }
                <ha-list-item
                  graphic="icon"
                  .entity="${data.entity}"
                  @click="${this._handleEntityRemoveFromFavoritesClick}"
                >
                  <div slot="graphic">
                    <ha-icon .icon=${"mdi:tag-heart"}></ha-icon>
                  </div>
                  ${translateEngine(this._hass, 'entity.remove_from_favorites')}
                </ha-list-item>
                ${this._renderEntityAreaVisibilityAction(data.entity)}
            </ha-dropdown>
          </div>
        </ha-card>` : ""}
      </div>
      `;
    }
    _renderFavorites(){
      if(this.favorites.length == 0){
        return html``;
      }
      this.favorites.sort(function (x, y) {
        let a = x.favorite_sort_order,
            b = y.favorite_sort_order;
        return a == b ? 0 : a > b ? 1 : -1;
      });
      return html`
        <div id="favorites" class="mt-4">
          <div class="flex justify-between mb-2">
            <div>
              <h2 class="font-semibold text-lg">
                ${translateEngine(this._hass, 'favorite.title_plural')}
              </h2>
              <span class="text-gray">
                ${translateEngine(this._hass, 'favorite.all_favorites')}
              </span>
            </div>
            <div>
              ${this._hass.user.is_admin ? html`
              <ha-dropdown
                class="ha-icon-overflow-menu-overflow"
                corner="BOTTOM_END"
                absolute
              >
                <ha-icon-button
                  label=${this._hass.localize("ui.common.overflow_menu")}
                  .path=${mdiDotsVertical}
                  slot="trigger"
                ></ha-icon-button>
                  ${this.favoriteEditMode ? html `
                    <ha-list-item
                      graphic="icon"
                      .value=${false}
                      @click=${this._handleFavoriteEditModeClicked}
                    >
                      <div slot="graphic">
                        <ha-svg-icon .path=${mdiCog}></ha-svg-icon>
                      </div>
                      ${translateEngine(this._hass, 'global.disable_edit_mode')}
                    </ha-list-item>` : html `
                    <ha-list-item
                      graphic="icon"
                      .value=${true}
                      @click=${this._handleFavoriteEditModeClicked}
                    >
                      <div slot="graphic">
                        <ha-svg-icon .path=${mdiCog}></ha-svg-icon>
                      </div>
                      ${translateEngine(this._hass, 'global.enable_edit_mode')}
                    </ha-list-item>
                    `
                  }
              </ha-dropdown>
              `: ""}
            </div>
          </div>
          <div class="grid grid-flow-row-dense grid-cols-2 lg-grid-cols-3 gap-4 sortable">
            ${this.favorites.map((i) =>
              html`${this._renderFavoriteViewCard(i)}`
            )}
          </div>
        </div>
        `;
    }

    render() {
      //console.log('render()');
      if(this.data == null || this.data.length === 0 ){
        return html``;
      } else {
        //Clock
        const d = new Date();
        const h = (d.getHours() < 10 ? "0" : "") + d.getHours();
        const m = (d.getMinutes() < 10 ? "0" : "") + d.getMinutes();
        const dateNice = d.toLocaleDateString(this._hass.locale.language, { weekday: 'long', month: 'short', day: 'numeric' });
        const currTimeAmPm = h >= 12 ? `${h - 12}:${m} pm` : `${h}:${m} am`;
        let greeting;

        if(d.getHours() < 12){
          //Morning
          greeting = translateEngine(this._hass,'global.greeting_morning');
        } else if(d.getHours() < 18){
          //Afternoon
          greeting = translateEngine(this._hass,'global.greeting_afternoon');
        } else {
          //Evening
          greeting = translateEngine(this._hass,'global.greeting_evening');
        }

        //Weather
        let weatherEntity, weatherState, weatherIcon, weatherStateTranslated, weatherTemperature;
        if(this.configuration['homepage_header']['weather_entity']){
          weatherEntity = this.configuration['homepage_header']['weather_entity'];
          weatherState = this._hass.states[weatherEntity];
          if(weatherState){
            weatherIcon = WEATHER_ICONS[weatherState.state];

            const lang = this._hass.selectedLanguage || this._hass.language;
            const resources = this._hass.resources && this._hass.resources[lang] ? this._hass.resources[lang] : {};
            weatherStateTranslated = resources["component.weather.entity_component._.state." + weatherState.state]
              || this._hass.localize(`component.weather.entity_component._.state.${weatherState.state}`)
              || weatherState.state;

            weatherTemperature = weatherState.attributes.temperature + this._hass.config.unit_system['temperature'];
          }
        }

        //Alarm
        let alarmEntity, alarmState, alarmStateTranslated, alarmIcon;
        if(this.configuration['homepage_header']['alarm_entity']){
          alarmEntity = this.configuration['homepage_header']['alarm_entity'];
          alarmState = this._hass.states[alarmEntity].state;
          if(alarmState){
            alarmIcon = ALARM_ICONS[alarmState];
            //console.log(alarmIcon);
            alarmStateTranslated = this._hass.localize(`component.alarm_control_panel.state._.${alarmState}`);
          }
        }

        return html`
            <div class="dd-homepage-horizontal-scroll dd-dashboard-style-refresh">
            <div class="dd-homepage-columns flex flex-wrap ${window.location.hash && (window.location.hash.slice(1)==="dd-energy"||this.data.some(item => item.area.area_id === window.location.hash.slice(1))) ? "dd-more-selected" : ""}">
              <div class="dd-more-overview w-full ${this.configuration['homepage_header']['v2_mode'] ? "" : "lg-w-1-2 xl-w-1-3"} ${window.location.hash ? (this.configuration['homepage_header']['v2_mode'] ? "hidden" : "hidden lg-block") : ""} p-4">
                <div class="dd-more-home-summary"><div class="dd-more-alarm-row">
                  <div>
                    ${this.configuration['homepage_header']['alarm_entity'] ? html`
                      <div class="area-button py-1 px-2" .entity=${this.configuration['homepage_header']['alarm_entity']} @click=${this._handleMoreInfo}>
                        <ha-icon icon="${alarmIcon}"></ha-icon> ${alarmStateTranslated}
                      </div>`: ""
                    }
                  </div>

                  </div>
                ${this._moreWeatherHeader(html,weatherState,weatherIcon,weatherStateTranslated,this.configuration.homepage_header.am_pm_clock?currTimeAmPm:h+":"+m,dateNice,WEATHER_ICONS)}
                <div class="dd-more-welcome">${this.configuration['homepage_header']['disable_welcome_message'] ? '' : html`<h1 class="font-semibold text-xl">${greeting}, ${this._hass.user.name}</h1>`}
                    ${this.notificationCard}</div>
                ${this.badgesCard}

                ${this._renderFavorites()}</div>

                <div id="areas" class="mt-4">
                  <div class="flex justify-between mb-2">
                    <div>
                      <h2 class="font-semibold text-lg capitalize">
                        ${translateEngine(this._hass, 'area.title_plural')}
                      </h2>
                      <span class="text-gray">
                        ${this.data.length} ${translateEngine(this._hass, 'area.title_plural')}
                      </span>
                    </div>
                    <div>
                      <ha-dropdown
                        class="ha-icon-overflow-menu-overflow"
                        corner="BOTTOM_END"
                        absolute
                      >
                        <ha-icon-button
                          label=${this._hass.localize("ui.common.overflow_menu")}
                          .path=${mdiDotsVertical}
                          slot="trigger"
                        ></ha-icon-button>
                          ${this._areaFloorGroupingMode() == 'client' ? html`
                            ${!this.areaDisplayGrouped ? html `
                              <ha-list-item
                                graphic="icon"
                                .value=${true}
                                @click=${this._handleAreaDisplayGroupedClicked}
                              >
                                <div slot="graphic">
                                  <ha-icon .icon=${"mdi:format-list-group"}></ha-icon>
                                </div>
                                ${translateEngine(this._hass, 'area.group_by_floor')}
                              </ha-list-item>` : html `
                              <ha-list-item
                                graphic="icon"
                                .value=${false}
                                @click=${this._handleAreaDisplayGroupedClicked}
                              >
                                <div slot="graphic">
                                <ha-icon .icon=${"mdi:grid"}></ha-icon>
                                </div>
                                ${translateEngine(this._hass, 'area.ungroup_by_floor')}
                              </ha-list-item>
                              `
                            }
                          ` : ""}
                          ${this._hass.user.is_admin ? html`
                            ${!this.areaEditMode ? html `
                              <ha-list-item
                                graphic="icon"
                                .value=${true}
                                @click=${this._handleAreaEditModeClicked}
                              >
                                <div slot="graphic">
                                  <ha-svg-icon .path=${mdiCog}></ha-svg-icon>
                                </div>
                                ${translateEngine(this._hass, 'global.enable_edit_mode')}
                              </ha-list-item>` : html `
                              <ha-list-item
                                graphic="icon"
                                .value=${false}
                                @click=${this._handleAreaEditModeClicked}
                              >
                                <div slot="graphic">
                                  <ha-svg-icon .path=${mdiCog}></ha-svg-icon>
                                </div>
                                ${translateEngine(this._hass, 'global.disable_edit_mode')}
                              </ha-list-item>
                              `
                            }
                          ` : ""}
                      </ha-dropdown>
                    </div>
                  </div>

                  ${this._renderAreaButtons(this.data)}

                  ${this.areaEditMode ? html `
                    ${this.disabledAreas.length ? html`
                      <div class="mb-5">
                        <h3 class="font-semibold capitalize text-gray">${translateEngine(this._hass,'area.disabled')}</h3>
                        <div class="grid grid-flow-row-dense grid-cols-2 lg-grid-cols-3 gap-4">
                        ${this.disabledAreas.map((area) =>
                            html`${this._renderAreaButtonCard(area, 'disabled')}`
                        )}
                        </div>
                      </div>` : ""
                    }
                  `: ""}
                </div>
              </div>
              <div class="dd-more-detail w-full ${this.configuration['homepage_header']['v2_mode'] ? "" : "lg-w-1-2 xl-w-2-3"} ${!window.location.hash ? (this.configuration['homepage_header']['v2_mode'] ? "hidden" : "hidden lg-block") : ""} p-4">
                <nav class="dd-more-portrait-nav" aria-label="방 선택">${this.data.map(item => html`<button type="button" data-area-id=${item.area.area_id} aria-current=${window.location.hash.slice(1)===item.area.area_id?"true":"false"} @click=${this._handleAreaClick} title=${item.area.name}><ha-icon .hass=${this._hass} .icon=${this.configuration.areas?.[item.area.area_id]?.icon || item.area.icon || "mdi:texture-box"}></ha-icon><span>${item.area.name}</span></button>`)}${this._renderEnergyNav(html)}</nav>${this.data.map((i) => this._renderAreaView(i))}${this._renderEnergyDetail(html)}
              </div>
            </div>
            </div>
            <div class="dd-more-back sticky z-30 bottom-0 ${!window.location.hash ? "hidden" : ""} ${this.configuration['homepage_header']['v2_mode'] ? "" : "lg-hidden"} text-right">
              <div @click=${this._backButtonClick} class="back-button">
                  <div class="button">
                  <svg xmlns="http://www.w3.org/2000/svg" class="h-8 w-8" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 19l-7-7 7-7" />
                  </svg>
                  </div>
              </div>
            </div>
        `;
      }
    }

    static get styles() {
      return [css`
        :host {
          display: block;
          box-sizing: border-box;
          width: 100%;
          min-width: 0;
          max-width: 100%;
        }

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
        /* DD_MORE_AQI_SENSOR_V3: compact AQI column on the sensor row, not the title. */
        .dd-overview-grid > [data-area-id] { container-type: inline-size; }
        .room-sensor-readings { display: contents; }
        .dd-more-room-card .sensors.room-sensor-with-aqi {
          display: grid !important; grid-template-columns: minmax(0,1fr) max-content;
          align-items: baseline; column-gap: .32em; width: min(calc(76cqw - .65rem), 7.8rem);
          font-size: .85rem !important; white-space: nowrap !important;
        }
        .room-sensor-with-aqi .room-sensor-readings { display: block; min-width: 0; white-space: nowrap; }
        .room-sensor-with-aqi .room-sensor-aqi {
          font-size: inherit !important; font-weight: 700; font-variant-numeric: tabular-nums;
          white-space: nowrap; text-align: right; background: none; border: 0; padding: 0;
        }
        @media (orientation: landscape) and (min-width: 480px) {
          .dd-more-selected .dd-more-room-card .sensors.room-sensor-with-aqi {
            width: min(100%, calc(76cqw - .45rem), 7.8rem);
          }
        }
        @media (orientation: portrait) {
          .dd-more-room-card .info.room-aqi-info { padding-bottom: 1.47rem; }
        }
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
/* DD_MORE_PORTRAIT_TEXT_V1 */ @media (orientation: portrait), (max-width: 479px) { .dd-dashboard-style-refresh .dd-more-portrait-nav button { flex: 0 0 auto; min-width: 4.4rem; padding-inline: .45rem; font-size: .9rem; color: var(--primary-text-color) !important; } .dd-dashboard-style-refresh .dd-more-portrait-nav button span { color: var(--primary-text-color) !important; font-size: .9rem; font-weight: 500; line-height: 1.3; overflow: visible; text-overflow: clip; } .dd-dashboard-style-refresh .dd-more-portrait-nav button[aria-current="true"] { color: var(--primary-text-color) !important; } }
/* DD_MORE_EQUAL_ROOMS_V1 DD_MORE_BADGE_WIDTH_V2 */ @media (orientation: landscape) and (min-width: 480px) { .dd-dashboard-style-refresh .dd-more-selected .dd-overview-grid { grid-auto-rows: 1fr; align-items: stretch; } .dd-dashboard-style-refresh .dd-more-selected .dd-overview-grid > [data-area-id] { min-width: 0; min-height: 0; align-self: stretch; } .dd-dashboard-style-refresh .dd-more-selected .dd-overview-grid > [data-area-id] > .dd-more-room-card { flex: 1 0 auto; width: 100%; } .dd-dashboard-style-refresh .dd-more-selected .area-button.dd-more-room-card { grid-template-columns: minmax(0, 40%) minmax(0,1fr) !important; align-items: start; column-gap: .35rem; height: auto !important; } .dd-dashboard-style-refresh .dd-more-selected .dd-more-room-card > .dd-more-room-main { width: 100%; min-width: 0; } .dd-dashboard-style-refresh .dd-more-selected .dd-more-room-card > .info, .dd-dashboard-style-refresh .dd-more-selected .dd-more-room-card > .info.room-aqi-info { display: flex !important; flex-flow: row wrap; align-content: flex-start; align-items: flex-start; justify-content: flex-start; justify-self: stretch; align-self: start; grid-row: auto; grid-column: 2; width: 100%; min-width: 0; gap: .16rem; } .dd-dashboard-style-refresh .dd-more-selected .dd-more-room-card .info .info-badge, .dd-dashboard-style-refresh .dd-more-selected .dd-more-room-card .info .room-fan-aqi-pair > .info-badge { flex: 0 0 auto !important; width: max-content !important; min-width: 1.75rem !important; max-width: 100% !important; justify-content: center; } .dd-dashboard-style-refresh .dd-more-selected .dd-more-room-card .info .room-fan-aqi-pair { display: contents !important; } .dd-dashboard-style-refresh .dd-more-selected .dd-more-room-card .info br { display: none !important; } }
/* DD_MORE_LEFT_ROOM_FONT_V1 DD_MORE_ROOM_TITLE_MATCH_V3 DD_MORE_SENSOR_FIT_V1 */
@media (orientation: landscape) and (min-width: 480px) {
  .dd-dashboard-style-refresh .dd-more-selected .dd-more-room-card > .dd-more-room-main {
    grid-template-rows: 2.55rem auto;
    gap: .25rem;
  }
  .dd-dashboard-style-refresh .dd-more-selected .dd-more-room-card > .dd-more-room-main > .ha-icon {
    height: 2.55rem;
  }
  .dd-dashboard-style-refresh .dd-more-selected .dd-more-room-card > .dd-more-room-main > .ha-icon > ha-icon {
    width: 2.3rem !important;
    height: 2.3rem !important;
    --mdc-icon-size: 2.3rem !important;
  }
  .dd-dashboard-style-refresh .dd-more-selected .dd-more-room-card > .dd-more-room-main h3 {
    font-size: 1.125rem !important;
    line-height: 1.75rem !important;
    font-weight: 760 !important;
    letter-spacing: -0.02em;
    color: var(--primary-text-color) !important;
  }
  .dd-dashboard-style-refresh .dd-more-selected .dd-more-room-card > .dd-more-room-main .sensors,
  .dd-dashboard-style-refresh .dd-more-selected .dd-more-room-card > .dd-more-room-main .sensors > span {
    font-size: var(--dd-more-sensor-fit-size, 1.02rem) !important;
    white-space: nowrap !important;
    line-height: 1.28 !important;
    color: var(--secondary-text-color) !important;
  }
  .dd-dashboard-style-refresh .dd-more-selected .dd-more-room-card > .dd-more-room-main > .w-full > span.text-gray {
    font-size: .98rem !important;
    line-height: 1.25 !important;
    color: var(--secondary-text-color) !important;
  }
}
/* DD_MORE_ROOM_MOTION_V2 */
@media (orientation: landscape) and (min-width: 480px) {
 .dd-homepage-columns.flex { transition: none !important; }
 .dd-more-selected > .dd-more-detail, .dd-more-selected .dd-area-view.block { animation: none !important; }
 .dd-more-motion-layer { position: fixed !important; inset: 0 !important; z-index: 15; pointer-events: none !important; overflow: hidden !important; background: transparent !important; }
 .dd-more-motion-layer .dd-more-motion-ghost { position: absolute !important; transform-origin: top left !important; pointer-events: none !important; transition: none !important; will-change: transform,opacity; }
}

/* DD_MORE_ENERGY_V1 */
.dd-energy-wrapper{display:flex;min-width:0;min-height:0;align-self:stretch}
.dd-dashboard-style-refresh .area-button.dd-energy-room{display:flex!important;flex-direction:column;align-items:stretch;justify-content:flex-start;gap:.25rem;width:100%;flex:1;min-width:0;box-sizing:border-box;cursor:pointer}

.dd-co2-mini{font-variant-numeric:tabular-nums;overflow:hidden;text-overflow:ellipsis;min-width:0}
.dd-energy-mini-head h3.dd-co2-mini{font-size:clamp(.72rem,3.5vw,1rem)!important}
.dd-co2-mini small{font-size:.73em;font-weight:500;color:var(--secondary-text-color)}
.dd-co2-detail{padding:1rem;margin:0 0 .8rem;border-radius:var(--ha-card-border-radius,16px);box-sizing:border-box;min-width:0;border:1px solid var(--divider-color,rgba(128,128,128,.22))}
.dd-co2-head{display:flex;align-items:flex-start;gap:.55rem;flex-wrap:wrap}
.dd-co2-head>ha-icon{color:var(--primary-color);--mdc-icon-size:1.8rem;flex:none}
.dd-co2-head h3{font-size:1.05rem;margin:0;font-weight:700}
.dd-co2-head small,.dd-co2-stats small{color:var(--secondary-text-color);font-size:.76rem}
.dd-co2-current{margin-left:auto;text-align:right;white-space:nowrap}
.dd-co2-current strong{font-size:1.35rem;font-variant-numeric:tabular-nums}
.dd-co2-status{display:block;font-weight:600}
.dd-co2-chart{margin:.7rem 0 .3rem;color:var(--secondary-text-color)}
.dd-co2-chart>svg{display:block;width:100%;height:auto;overflow:visible}
.dd-co2-stats{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:.3rem;text-align:center}
.dd-co2-stats>div{display:flex;flex-direction:column;gap:.2rem;min-width:0}
.dd-co2-stats>div+div{border-left:1px solid var(--divider-color)}
.dd-co2-stats strong{font-size:clamp(.7rem,3.5vw,1rem);white-space:nowrap;font-variant-numeric:tabular-nums}

.dd-energy-mini-head{display:flex;align-items:center;gap:.3rem;min-width:0}
.dd-energy-mini-head>ha-icon{color:var(--primary-color);--mdc-icon-size:1.35rem;flex:none}
.dd-energy-mini-head h3{font-size:1rem!important;line-height:1.15;margin:0!important;white-space:nowrap}
.dd-energy-mini-head .dd-energy-chevron{margin-left:auto;color:var(--secondary-text-color);--mdc-icon-size:1rem}
.dd-energy-mini-table{display:grid;grid-template-columns: .9rem minmax(0,1fr) minmax(0,1.1fr) minmax(0,1.35fr);align-items:center;gap:.30rem .17rem;font-size:clamp(.6rem,2.65vw,.86rem);line-height:1.2;font-variant-numeric:tabular-nums;min-width:0}
.dd-energy-mini-table>span{text-align:right;white-space:nowrap}
.dd-energy-mini-table>span:nth-child(-n+4){font-size:.72em;color:var(--secondary-text-color)}
.dd-energy-mini-table>b{font-size:.88em;white-space:nowrap;font-weight:600}
.dd-energy-mini-table>ha-icon{--mdc-icon-size:.85rem;width:.85rem;height:.85rem}
.dd-energy-mini-note{color:var(--secondary-text-color);font-size:.58rem;text-align:right;margin-top:auto;white-space:nowrap}
.dd-energy-detail{min-width:0;box-sizing:border-box}
/* DD_MORE_ENERGY_SECTION_V1 */
.dd-energy-section{min-width:0;box-sizing:border-box;background:var(--ha-card-background,var(--card-background-color));border-radius:var(--ha-card-border-radius,16px);padding:.65rem;border:1px solid var(--divider-color,rgba(128,128,128,.22));display:flex;flex-direction:column;gap:.45rem}
.dd-energy-section>.dd-area-view-header{margin:0!important;padding:.55rem .45rem .35rem!important;background:transparent!important;box-shadow:none!important;border-radius:0!important}
.dd-energy-section .dd-detail-view-title>span{font-size:.82rem;opacity:.85}
.dd-energy-section>.dd-energy-tabs{margin:0!important;background:var(--secondary-background-color,rgba(128,128,128,.10));border-radius:10px}
.dd-energy-section>.dd-energy-rate-settings{margin:0!important;background:transparent!important;border-bottom:1px solid var(--divider-color);border-radius:0!important}
.dd-energy-section .dd-energy-detail-grid{gap:.45rem}
.dd-energy-section .dd-energy-graph{background:var(--secondary-background-color,var(--card-background-color));border:1px solid var(--divider-color,rgba(128,128,128,.2));box-shadow:none!important}

.dd-energy-detail .dd-area-view-title h2 ha-icon{color:var(--primary-color)}
.dd-energy-tabs{display:flex;gap:.3rem;padding:.25rem;margin:.6rem 0;background:var(--ha-card-background,var(--card-background-color));border-radius:12px}
.dd-energy-tabs button{flex:1;background:transparent;color:var(--secondary-text-color);font:inherit;border:0;border-radius:9px;min-height:2.25rem;cursor:pointer}
.dd-energy-tabs button[aria-pressed="true"]{background:var(--primary-color);color:var(--text-primary-color,#fff);font-weight:600}
.dd-energy-detail-grid{display:grid;grid-template-columns:minmax(0,1fr);gap:.65rem}
.dd-energy-graph{display:grid;gap:.55rem;padding:.8rem;min-width:0;box-sizing:border-box;border-radius:var(--dd-subtle-radius,16px)}
.dd-energy-graph-head{display:flex;gap:.4rem;align-items:center;min-width:0}
.dd-energy-graph-head h3{font-size:1.05rem;margin:0}
.dd-energy-graph-head ha-icon{color:var(--energy-color)}
.dd-energy-graph-head small{margin-left:auto;white-space:nowrap}
.dd-energy-graph small,.dd-energy-message{color:var(--secondary-text-color);font-size:.72rem}

.dd-energy-rate-settings{margin:0 0 .65rem;padding:.5rem .75rem;background:var(--ha-card-background,var(--card-background-color));border-radius:var(--dd-subtle-radius,16px);color:var(--secondary-text-color);font-size:.73rem}
.dd-energy-rate-settings summary{cursor:pointer;padding:.15rem 0}
.dd-energy-rate-fields{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,135px),1fr));gap:.55rem;margin:.5rem 0}
.dd-energy-rate-fields label{display:grid;gap:.25rem;min-width:0}
.dd-energy-rate-fields input,.dd-energy-rate-fields select{width:100%;box-sizing:border-box;border:1px solid var(--divider-color);border-radius:7px;background:var(--primary-background-color);color:var(--primary-text-color);font:inherit;padding:.4rem;min-width:0}
.dd-energy-rate-settings small{font-size:.67rem;line-height:1.45}
.dd-energy-graph .dd-energy-cost{font-size:.76rem;font-weight:600;color:var(--energy-color);white-space:nowrap;font-variant-numeric:tabular-nums}
.dd-energy-graph .dd-energy-cost-note{font-size:.62rem;font-weight:400;color:var(--secondary-text-color)}
.dd-energy-forecast{display:flex;align-items:center;justify-content:space-between;gap:.3rem;padding:.35rem .5rem;border-radius:8px;background:color-mix(in srgb,var(--energy-color) 9%,transparent);font-size:.74rem}
.dd-energy-forecast strong{color:var(--energy-color);font-size:.86rem;font-variant-numeric:tabular-nums;white-space:nowrap}

.dd-energy-totals{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:.4rem}
.dd-energy-totals>div{display:grid;gap:.15rem}
.dd-energy-totals strong{font-size:1.15rem;font-variant-numeric:tabular-nums;color:var(--primary-text-color)}
.dd-energy-totals>div:first-child strong{color:var(--energy-color)}
.dd-energy-chart{display:flex;gap:.3rem;min-width:0;height:6.4rem}
.dd-energy-axis{display:flex;flex-direction:column;justify-content:space-between;padding-bottom:1rem;align-items:flex-end;font-size:.58rem;color:var(--secondary-text-color);min-width:1.7rem}
.dd-energy-bars{display:flex;flex:1;min-width:0;gap:2px;background:repeating-linear-gradient(to top,transparent 0,transparent calc(50% - 1px),var(--divider-color) calc(50% - 1px),var(--divider-color) 50%)}
.dd-energy-bar-slot{display:flex;flex:1;min-width:0;flex-direction:column;justify-content:flex-end;align-items:center}
.dd-energy-bar-track{width:100%;height:calc(100% - .9rem);display:flex;align-items:flex-end;justify-content:center}
.dd-energy-bar-track span{display:block;width:78%;max-width:1.5rem;background:var(--energy-color);border-radius:3px 3px 0 0;opacity:.85}
.dd-energy-bar-track span.missing{background:transparent}
.dd-energy-bar-slot small{height:.9rem;font-size:.53rem;white-space:nowrap}
.dd-energy-graph .dd-energy-warning{color:#eac647}
@media (orientation:landscape) and (min-width:480px){.dd-dashboard-style-refresh .dd-more-selected .area-button.dd-energy-room{display:flex!important;gap:.15rem}.dd-more-selected .dd-energy-mini-table{font-size:.68rem;row-gap:.18rem}.dd-more-selected .dd-energy-mini-note{font-size:.53rem}.dd-energy-detail-grid{grid-template-columns:repeat(auto-fit,minmax(min(100%,260px),1fr))}}

/* DD_MORE_INDEPENDENT_SCROLL_V1 */
@media (orientation: landscape) and (min-width: 480px) {
  .dd-homepage-horizontal-scroll:has(> .dd-homepage-columns.dd-more-selected) {
    height: calc(100dvh - var(--dd-more-nav-height, 5rem) - .5rem - 1px - var(--safe-area-inset-top, env(safe-area-inset-top, 0px)));
    min-height: 0; overflow: hidden;
  }
  .dd-homepage-columns.dd-more-selected {
    height: 100%; min-height: 0; grid-template-rows: minmax(0,1fr);
    align-items: stretch !important; overflow: hidden;
  }
  .dd-homepage-columns.dd-more-selected > .dd-more-overview {
    position: relative; top: auto; height: 100%; max-height: none;
    min-height: 0; box-sizing: border-box; overflow: hidden;
  }
  .dd-more-selected .dd-more-overview > #areas {
    min-height: 0; overflow-y: auto; overscroll-behavior: contain;
  }
  .dd-homepage-columns.dd-more-selected > .dd-more-detail {
    height: 100%; min-height: 0; box-sizing: border-box;
    overflow-y: auto; overflow-x: hidden; overscroll-behavior: contain;
    scrollbar-width: thin;
  }
}
/* DD_MORE_WEATHER_HEADER_V1 */
.dd-more-weather-header {
 display:grid; grid-template-columns:minmax(8rem,max-content) minmax(0,1fr) minmax(7rem,max-content);
 align-items:center; gap:.75rem; padding:.7rem .85rem; margin:0 0 var(--dd-weather-summary-gap,.5rem);
 background:var(--dd-subtle-surface,var(--ha-card-background,var(--card-background-color)));
 border-radius:var(--dd-subtle-radius,var(--ha-card-border-radius,12px));
 box-shadow:var(--dd-subtle-shadow,none); color:var(--primary-text-color); box-sizing:border-box;
}
.dd-more-weather-header button {font:inherit;color:inherit;background:none;border:0;padding:0;cursor:pointer;text-align:inherit;min-width:0;}
.dd-more-weather-header button:focus-visible {outline:2px solid var(--primary-color);outline-offset:3px;border-radius:var(--dd-subtle-radius-small,8px);}
.dd-more-current-weather {display:flex;flex-direction:column;align-items:flex-start;gap:.14rem;justify-content:center;}
.dd-more-current-weather-main {display:flex;align-items:center;gap:.45rem;white-space:nowrap;}
.dd-more-current-weather-main ha-icon {--mdc-icon-size:2.1rem;color:var(--primary-color);}
.dd-more-current-temp {font-size:1.65rem;line-height:1.2;font-weight:600;}
.dd-more-current-condition {font-size:.85rem;}
.dd-more-current-meta {font-size:.73rem;color:var(--secondary-text-color);white-space:nowrap;}
.dd-more-weather-header .dd-more-forecast {display:flex;align-items:center;justify-content:space-evenly;gap:.2rem;overflow-x:auto;scrollbar-width:thin;}
.dd-more-forecast-day {display:flex;flex:1 0 2.2rem;flex-direction:column;align-items:center;gap:.13rem;font-size:.8rem;white-space:nowrap;}
.dd-more-forecast-day ha-icon {--mdc-icon-size:1.55rem;color:var(--primary-color);}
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
 .dd-more-weather-header ha-icon[data-weather-condition="exceptional"] {color:var(--warning-color,#e1a129);}
.dd-more-forecast-high {font-weight:600;}
.dd-more-forecast-low,.dd-more-forecast-label,.dd-more-forecast-empty {color:var(--secondary-text-color);}
 /* DD_MORE_WEATHER_WEEKEND_V1: muted weekday label accents only, in HA timezone. */
 .dd-more-weather-header .dd-more-forecast-label[data-weather-weekday="sat"] {color:color-mix(in srgb,#b88758 88%,var(--primary-text-color));}
 .dd-more-weather-header .dd-more-forecast-label[data-weather-weekday="sun"] {color:color-mix(in srgb,#bb7378 88%,var(--primary-text-color));}
.dd-more-forecast-empty {font-size:.8rem;}
.dd-more-weather-clock {align-self:center;text-align:right;white-space:nowrap;}
.dd-more-weather-clock h2 {font-size:1.8rem;line-height:1.15;margin:0;}
.dd-more-weather-clock span {font-size:.78rem;}
.dd-more-weather-no-entity {grid-template-columns:1fr;}
.dd-more-weather-no-clock {grid-template-columns:minmax(8rem,max-content) minmax(0,1fr);}
.dd-homepage-columns:not(.dd-more-selected) > .dd-more-overview.p-4 {padding-top:var(--dd-overview-top-padding,1rem);}
.dd-more-home-summary .dd-more-alarm-row:not(:has(.area-button)) {display:none;}
.dd-more-home-summary .dd-more-alarm-row {display:flex;margin-bottom:.3rem;}
.dd-more-home-summary .dd-more-welcome:empty {display:none;}
@media (orientation:portrait),(max-width:620px) {
 .dd-more-weather-header {grid-template-columns:minmax(0,1fr) auto;gap:.35rem .5rem;padding:.45rem .6rem;}
 .dd-more-current-weather {grid-row:1;grid-column:1;display:grid;grid-template-columns:max-content minmax(0,1fr);align-items:center;column-gap:.35rem;row-gap:.1rem;}
 .dd-more-current-weather-main {grid-row:1 / span 2;gap:.25rem;}
 .dd-more-current-weather-main ha-icon {--mdc-icon-size:1.55rem;}
 .dd-more-current-temp {font-size:1.25rem;}
 .dd-more-current-condition,.dd-more-current-meta {font-size:.69rem;}
 .dd-more-current-meta:last-child:not(:nth-child(3)) {display:none;}
 .dd-more-weather-clock {grid-row:1;grid-column:2;align-self:center;}
 .dd-more-weather-clock h2 {font-size:1.35rem;}
 .dd-more-weather-clock span {font-size:.68rem;}
 .dd-more-weather-header .dd-more-forecast {grid-row:2;grid-column:1/-1;gap:.1rem;justify-content:space-between;}
 .dd-more-forecast-day {flex:1 0 1.8rem;gap:.06rem;font-size:.7rem;}
 .dd-more-forecast-day ha-icon {--mdc-icon-size:1.15rem;}
 .dd-more-weather-no-entity .dd-more-weather-clock {grid-column:1/-1;}
 .dd-more-weather-no-clock .dd-more-current-weather {grid-column:1/-1;}
}

        @keyframes dd-more-reveal { from { opacity: .4; transform: translateX(8px); } to { opacity: 1; transform: translateX(0); } }
        @media (prefers-reduced-motion: reduce) { .dd-homepage-columns, .dd-more-detail, .dd-area-view.block { transition: none !important; animation: none !important; } }
        .dd-overview-grid {
          box-sizing: border-box;
          width: 100%;
          min-width: 0;
          max-width: 100%;
        }
        @media (max-width: 599px) {
          .w-full {
            box-sizing: border-box;
            max-width: 100%;
          }
          .grid.dd-overview-grid > * {
            min-width: 0;
            max-width: 100%;
          }
        }
        .back-button {
          margin-right: 1rem;
          margin-bottom: 3.4rem;
          display: inline-block;
        }
        .back-button .button {
          background-color: var(--secondary-background-color);
          padding: 0.75rem;
          border-radius: 9999px;
          margin-bottom: env(safe-area-inset-bottom);
        }
        .card-actions {
          text-align: right;
        }
        .card-actions-centered {
          display: flex;
          justify-content: space-around;
          padding: 0.25rem 0.5rem;
        }
        .card-actions-multiple {
          display: flex;
          justify-content: space-between;
          padding: 0.25rem 0.5rem;
        }
        .sortable-move {
          cursor: -webkit-grabbing;
          cursor: grab;
          margin: auto 0;
        }
        .area-button .info ha-icon, .ha-icon ha-icon {
          display: inline-block;
          margin: auto;
          --mdc-icon-size: 100% !important;
          --iron-icon-width: 100% !important;
          --iron-icon-height: 100% !important;
        }
        .area-button .info {
          position: absolute;
          top: 0.75rem;
          right: 0.75rem;
          left: 0.75rem;
          bottom: 4.25rem;
          z-index: 3;
          display: flex;
          flex-direction: column;
          flex-wrap: wrap-reverse;
          justify-content: flex-start;
          align-content: flex-start;
          align-items: flex-end;
          height: auto;
          max-height: calc(100% - 5rem);
          gap: 0 0.125rem;
          overflow: hidden;
          pointer-events: none;
        }
        .area-button .info.room-aqi-info {
          bottom: 0.75rem;
          max-height: calc(100% - 1.5rem);
        }
        .room-fan-aqi-pair {
          display: inline-grid;
          grid-template-columns: max-content;
          grid-auto-rows: 1fr;
          align-items: stretch;
          flex: none;
          gap: 0;
        }
        .room-fan-aqi-pair > .info-badge {
          width: 100%;
        }
        .area-button .info .room-aqi-badge {
          justify-content: center;
          min-width: 2.5rem;
          min-height: 1.75rem;
          font-variant-numeric: tabular-nums;
          font-weight: 700;
          flex-shrink: 0;
        }
        .area-button .info br {
          display: none;
        }
        .area-button .sensors {
          display: -webkit-box;
          box-sizing: border-box;
          width: 100%;
          white-space: normal;
          overflow: hidden;
          line-height: 1.18;
          max-height: 2.36em;
          -webkit-line-clamp: 2;
          -webkit-box-orient: vertical;
        }
        @media (max-width: 640px) {
          .area-button .sensors {
            font-size: 1rem;
            line-height: 1.15;
            max-height: 2.3em;
          }
        }
        #badges {
          cursor: pointer;
          background: var( --ha-card-background, var(--card-background-color, white) );
          box-shadow: var( --ha-card-box-shadow, 0px 2px 1px -1px rgba(0, 0, 0, 0.2), 0px 1px 1px 0px rgba(0, 0, 0, 0.14), 0px 1px 3px 0px rgba(0, 0, 0, 0.12) );
          color: var(--primary-text-color);
        }
        .area-button {
          position: relative;
          cursor: pointer;
          background: var( --ha-card-background, var(--card-background-color, white) );
          border-radius: var(--ha-card-border-radius, 4px);
          box-shadow: var( --ha-card-box-shadow, 0px 2px 1px -1px rgba(0, 0, 0, 0.2), 0px 1px 1px 0px rgba(0, 0, 0, 0.14), 0px 1px 3px 0px rgba(0, 0, 0, 0.12) );
          color: var(--test-primary-text-color, var(--primary-text-color));
        }
        .info-badge {
          /*background-color: var(--sidebar-icon-color); */
          color: var( --dwains-info-badge-color, var(--primary-text-color) );
          background-color: var(--dwains-info-badge-background, var(--secondary-background-color));
        }
        .area-button .info .toggle-badge,
        .area-button .info .room-device-badge {
          cursor: pointer;
          pointer-events: auto;
        }
        @media (min-width: 1024px) {
          .area-button.current {
            background: transparent;
            z-index: 1;
            position: relative;
          }
          .area-button.current::before {
            content: "";
            position: absolute;
            top: 0;
            left: 0;
            width: 100%;
            height: 100%;
            opacity: .12;
            z-index: -1;
            background: var(--sidebar-selected-icon-color);
            border-radius: var(--ha-card-border-radius, 4px);
          }
        }
        /*styling tailwind dwains version*/
        *, ::after, ::before {
          box-sizing: border-box;
        }
        h1,h2,h3 {
          margin: 0;
        }
        h3 {
          font-size: 1em;
        }
        .absolute {
          position: absolute
        }
        .break-words {
          overflow-wrap: break-word;
        }
        .relative {
            position: relative
        }
        .sticky {
            position: -webkit-sticky;
            position: sticky
        }
        .top-0 {
            top: 0px
        }
        .bottom-0 {
            bottom: 0px
        }
        .z-30 {
            z-index: 7;
        }
        .col-span-1 {
            grid-column: span 1 / span 1
        }
        .col-span-2 {
            grid-column: span 2 / span 2
        }
        .row-span-1 {
            grid-row: span 1 / span 1
        }
        .row-span-2 {
            grid-row: span 2 / span 2
        }
        .my-4 {
            margin-top: 1rem;
            margin-bottom: 1rem
        }
        .mx-auto {
          margin-left: auto;
          margin-right: auto
        }
        .mb-2 {
            margin-bottom: 0.5rem
        }
        .mb-4 {
            margin-bottom: 1rem
        }
        .mt-4 {
            margin-top: 1rem
        }
        .mr-0\.5 {
            margin-right: 0.125rem
        }
        .mr-0 {
            margin-right: 0px
        }
        .mb-12 {
            margin-bottom: 3rem
        }
        .mb-5 {
            margin-bottom: 1.25rem
        }
        .mb-16 {
            margin-bottom: 4rem
        }
        .ml-4 {
            margin-left: 1rem
        }
        .block {
            display: block
        }
        .inline-block {
            display: inline-block
        }
        .flex {
            display: flex
        }
        .inline-flex {
            display: inline-flex
        }
        .grid {
            display: grid
        }
        .hidden {
            display: none
        }
        .h-6 {
            height: 1.5rem
        }
        .h-44 {
            height: 11rem
        }
        .h-full {
            height: 100%
        }
        .h-14 {
            height: 3.5rem
        }
        .h-8 {
            height: 2rem
        }
        .w-full {
            width: 100%
        }
        .w-6 {
            width: 1.5rem
        }
        .w-14 {
            width: 3.5rem
        }
        .w-8 {
            width: 2rem
        }
        .w-12 {
          width: 3rem
        }
        .cursor-pointer {
            cursor: pointer
        }
        .grid-flow-row-dense {
            grid-auto-flow: row dense
        }
        .dd-masonry > div > div,
        .dd-masonry > div > div > ddmore-dd-lazy-card {
            display: block;
            height: 100%;
            min-height: 100%;
        }
        .grid-cols-1 {
            grid-template-columns: repeat(1, minmax(0, 1fr))
        }
        .grid-cols-2 {
            grid-template-columns: repeat(2, minmax(0, 1fr))
        }
        .flex-wrap {
            flex-wrap: wrap
        }
        .content-between {
            align-content: space-between
        }
        .items-center {
            align-items: center
        }
        .justify-between {
            justify-content: space-between
        }
        .dd-homepage-status {
            display: grid;
            grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
            align-items: start;
            gap: .5rem;
        }
        .dd-homepage-status > :first-child {
            justify-self: start;
            min-width: 0;
        }
        .dd-homepage-status #weather {
            justify-self: center;
        }
        .dd-homepage-horizontal-scroll {
            max-width: 100%;
            overflow-x: auto;
            -webkit-overflow-scrolling: touch;
            overscroll-behavior-x: contain;
            scrollbar-width: none;
            -ms-overflow-style: none;
        }
        .dd-homepage-horizontal-scroll::-webkit-scrollbar {
            display: none;
            width: 0;
            height: 0;
        }
        .gap-4 {
            gap: 1rem
        }
        .space-y-0.5 > :not([hidden]) ~ :not([hidden]) {
            --tw-space-y-reverse: 0;
            margin-top: calc(0.125rem * calc(1 - var(--tw-space-y-reverse)));
            margin-bottom: calc(0.125rem * var(--tw-space-y-reverse))
        }
        .space-y-0 > :not([hidden]) ~ :not([hidden]) {
            --tw-space-y-reverse: 0;
            margin-top: calc(0px * calc(1 - var(--tw-space-y-reverse)));
            margin-bottom: calc(0px * var(--tw-space-y-reverse))
        }
        .rounded {
            border-radius: 0.25rem
        }
        .rounded-md {
            border-radius: 0.375rem
        }
        .bg-gray-800 {
            --tw-bg-opacity: 1;
            background-color: rgb(31 41 55 / var(--tw-bg-opacity))
        }
        .rounded-lg {
          border-radius: 0.5rem
        }
        .border-2 {
            border-width: 2px
        }
        .border-dashed {
            border-style: dashed
        }
        .border-gray-300 {
            --tw-border-opacity: 1;
            border-color: rgb(209 213 219 / var(--tw-border-opacity))
        }
        .bg-gray-800 {
            --tw-bg-opacity: 1;
            background-color: rgb(31 41 55 / var(--tw-bg-opacity))
        }
        .bg-opacity-50 {
            --tw-bg-opacity: 0.5
        }
        .p-2 {
          padding: 0.5rem;
        }
        .p-4 {
            padding: 1rem
        }
        .p-1 {
            padding: 0.25rem
        }
        .p-3 {
            padding: 0.75rem
        }
        .px-1 {
            padding-left: 0.25rem;
            padding-right: 0.25rem
        }
        .p-12 {
          padding: 3rem
        }
        .py-0\.5 {
            padding-top: 0.125rem;
            padding-bottom: 0.125rem
        }
        .py-0 {
            padding-top: 0px;
            padding-bottom: 0px
        }
        .py-1 {
          padding-top: 0.25rem;
          padding-bottom: 0.25rem
        }
        .px-2 {
          padding-left: 0.5rem;
          padding-right: 0.5rem
        }
        .text-center {
          text-align: center
        }
        .text-right {
            text-align: right
        }
        .text-xl {
            font-size: 1.5rem;
            line-height: 2rem
        }
        .text-lg {
            font-size: 1.125rem;
            line-height: 1.75rem
        }
        .text-sm {
            font-size: 0.875rem;
            line-height: 1.25rem
        }
        .text-xs {
            font-size: 0.75rem;
            line-height: 1rem
        }
        .font-semibold {
            font-weight: 600
        }
        .font-medium {
            font-weight: 500
        }
        .capitalize {
            text-transform: capitalize
        }
        .text-gray {
            color: var(--paper-item-body-secondary-color, var(--secondary-text-color));
        }
        .text-white {
            --tw-text-opacity: 1;
            color: rgb(255 255 255 / var(--tw-text-opacity))
        }
        @media (min-width: 768px) {
            .md-grid-cols-3 {
                grid-template-columns: repeat(3, minmax(0, 1fr))
            }
        }
        @media (min-width: 1024px) {
            .lg-col-span-1 {
                grid-column: span 1 / span 1
            }
            .lg-col-span-3 {
                grid-column: span 3 / span 3
            }
            .lg-col-span-2 {
                grid-column: span 2 / span 2
            }
            .lg-row-span-1 {
                grid-row: span 1 / span 1
            }
            .lg-row-span-3 {
                grid-row: span 3 / span 3
            }
            .lg-row-span-2 {
                grid-row: span 2 / span 2
            }
            .lg-block {
                display: block
            }
            .lg-hidden {
                display: none
            }
            .lg-w-1-2 {
                width: 50%
            }
            .lg-grid-cols-2 {
                grid-template-columns: repeat(2, minmax(0, 1fr))
            }
            .lg-grid-cols-3 {
                grid-template-columns: repeat(3, minmax(0, 1fr))
            }
            .lg-grid-cols-4 {
              grid-template-columns: repeat(4, minmax(0, 1fr))
            }
        }
        @media (min-width: 1536px) {
          .xl-col-span-1 {
              grid-column: span 1 / span 1
          }
          .xl-col-span-4 {
              grid-column: span 4 / span 4
          }
          .xl-col-span-2 {
              grid-column: span 2 / span 2
          }
          .xl-row-span-1 {
              grid-row: span 1 / span 1
          }
          .xl-row-span-4 {
              grid-row: span 4 / span 4
          }
          .xl-row-span-2 {
              grid-row: span 2 / span 2
          }
          .xl-w-1-3 {
              width: 33.333333%
          }
          .xl-w-2-3 {
              width: 66.666667%
          }
          .xl-grid-cols-4 {
              grid-template-columns: repeat(4, minmax(0, 1fr))
          }
          .xl-grid-cols-5 {
            grid-template-columns: repeat(5, minmax(0, 1fr))
          }
      }
        `, subtleHomepageStyles(css), subtleDetailViewStyles(css)]
    }


  }
  defineDwainsElement("ddmore-homepage-card", HomepageCard);
