// Measured consumption and physical relay are separate states.
// This card never writes an optimistic relay state or actuates on render.
(() => {
  const tag = "ddmore-dual-plug-card";
  if (typeof customElements === "undefined" || typeof window === "undefined") return;
  const runtime=(window[Symbol.for("dwains-more.runtime")] ||= {});
  if(runtime.originalConstructors?.[tag]) return;
  const devices = {
    "switch.anbang_mat_power_active": ["switch.mein_cimsil_anbang_peulreogeu_socket","sensor.mein_cimsil_anbang_peulreogeu_power"],
    "switch.haneulibang_mat_power_active": ["switch.haneulibang_haneulibang_peulreogeu_socket","sensor.haneulibang_haneulibang_peulreogeu_power"],
    "switch.setagsil_plug_power_active": ["switch.zigbee_switch_switch_2","sensor.zigbee_switch_power_2"],
    "switch.setagsil_washer_power_active": ["switch.setaggi_switch","sensor.setaggi_power"]
  };
  const matCycle = {
    "switch.anbang_mat_power_active": "anbang_mat_power_cycle",
    "switch.haneulibang_mat_power_active": "haneulibang_mat_power_cycle"
  };
  class DDMoreDualPlugCard extends HTMLElement {
    constructor() {
      super();
      this.attachShadow({mode:"open"});
      this.shadowRoot.innerHTML = `<style>
        :host{display:block;height:100%;--dual-plug-on:var(--state-switch-active-color,var(--state-active-color,#ffc107));--dual-plug-off:var(--disabled-text-color,var(--state-inactive-color,#999))}
        ha-card{height:100%;min-height:58px;box-sizing:border-box;display:flex;align-items:center}
        .body{width:100%;box-sizing:border-box;display:flex;align-items:center;gap:7px;padding:9px 8px}
        .icons{display:flex;align-items:center;gap:4px;flex:none}
        .plug{width:32px;height:32px;display:grid;place-items:center;position:relative;box-sizing:border-box;border:0;border-radius:50%;padding:0;color:var(--dual-plug-off);background:color-mix(in srgb,currentColor 16%,transparent)}
        .plug[data-state="on"]{color:var(--dual-plug-on);background:color-mix(in srgb,currentColor 20%,transparent)}
        .plug[data-state="unavailable"]{color:var(--disabled-text-color,#888);opacity:.55}
        .plug ha-icon{--mdc-icon-size:21px;display:flex;pointer-events:none}
        .relay{cursor:pointer;touch-action:manipulation}
        .relay:active:not(:disabled){transform:scale(.94)}
        .relay:focus-visible{outline:2px solid var(--primary-color);outline-offset:2px}
        .relay:disabled{cursor:default;opacity:.55}
        .info{min-width:0;flex:1;display:flex;flex-direction:column;gap:3px}
        .name{font-size:var(--ha-font-size-m,14px);font-weight:500;line-height:1.2;color:var(--primary-text-color);overflow-wrap:anywhere;word-break:keep-all}
        .state{font-size:var(--ha-font-size-s,12px);line-height:1.2;color:var(--secondary-text-color);white-space:nowrap}
        @media(max-width:360px){.body{gap:5px;padding:8px 6px}.icons{gap:3px}.plug{width:29px;height:29px}.plug ha-icon{--mdc-icon-size:20px}}
      </style><ha-card><div class="body"><div class="icons">
        <span class="plug usage" data-state="unavailable" role="img"><ha-icon icon="mdi:power-plug-off"></ha-icon></span>
        <button class="plug relay" data-state="unavailable" type="button" disabled><ha-icon icon="mdi:power-plug-off"></ha-icon></button>
      </div><div class="info"><span class="name"></span><span class="state">사용 불가</span></div></div></ha-card>`;
      this._relayButton = this.shadowRoot.querySelector(".relay");
      this._relayButton.addEventListener("click", e => this._toggleRelay(e));
    }
    setConfig(config) {
      const target=devices[config?.entity];
      if(!target || config.relay!==target[0] || config.power_sensor!==target[1]) throw new Error("Invalid measured plug mapping");
      this._config={...config};
      this._renderState();
    }
    set hass(value){this._hass=value;this._renderState();}
    get hass(){return this._hass;}
    getCardSize(){return 1;}
    getGridOptions(){return {columns:6,rows:1,min_columns:3,min_rows:1};}
    _renderState(){
      if(!this._config)return;
      const states=this._hass?.states||{};
      const measured=states[this._config.entity]?.state;
      const relay=states[this._config.relay]?.state;
      const raw=states[this._config.power_sensor]?.state;
      const status=value=>value==="on"||value==="off"?value:"unavailable";
      const Korean=value=>value==="on"?"켜짐":value==="off"?"꺼짐":"사용 불가";
      const usage=status(measured),physical=status(relay);
      const power=(typeof raw==="string"||typeof raw==="number")&&String(raw).trim()!==""&&Number.isFinite(Number(raw))?Number(raw):null;
      const left=this.shadowRoot.querySelector(".usage"),right=this._relayButton;
      left.dataset.state=usage;right.dataset.state=physical;
      const icon=s=>s==="on"?"mdi:power-plug":"mdi:power-plug-off";
      const cycle=matCycle[this._config.entity];
      left.querySelector("ha-icon").icon=cycle?"mdi:heating-coil":icon(usage);
      right.querySelector("ha-icon").icon=icon(physical);
      const usageLabel="소비전력 기준 "+Korean(usage)+(power===null?"":" · "+power+"W");
      left.title=usageLabel;left.setAttribute("aria-label",usageLabel);
      const relayLabel="실제 플러그 "+Korean(physical)+(physical==="on"?(cycle?" · 눌러 2초 후 다시 켜기":" · 눌러 끄기"):physical==="off"?" · 눌러 켜기":"");
      right.title=relayLabel;right.setAttribute("aria-label",relayLabel);
      right.setAttribute("aria-pressed",String(physical==="on"));
      right.disabled=physical==="unavailable"||!!this._pending;
      this.shadowRoot.querySelector(".name").textContent=this._config.name||states[this._config.entity]?.attributes?.friendly_name||"플러그";
      this.shadowRoot.querySelector(".state").textContent=Korean(usage);
    }
    async _toggleRelay(event){
      event.preventDefault();event.stopPropagation();
      if(this._pending||!this._config||!this._hass||!["on","off"].includes(this._hass.states?.[this._config.relay]?.state))return;
      this._pending=true;this._renderState();
      try{
        const cycle=matCycle[this._config.entity];
        if(cycle)await this._hass.callService("script",cycle,{});
        else await this._hass.callService("switch","toggle",{entity_id:this._config.relay});
      }
      catch(error){this.dispatchEvent(new CustomEvent("hass-notification",{bubbles:true,composed:true,detail:{message:"플러그 전원 변경 실패"}}));}
      finally{this._pending=false;this._renderState();}
    }
  }
  (runtime.constructors ||= {})[tag]=DDMoreDualPlugCard;
  (runtime.originalConstructors ||= {})[tag]=DDMoreDualPlugCard;
  if(!customElements.get(tag))customElements.define(tag,DDMoreDualPlugCard);
})();