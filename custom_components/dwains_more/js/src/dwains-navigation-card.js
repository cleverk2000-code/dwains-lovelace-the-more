import { LitElement, html, css } from 'lit';
import { navigate } from './frontend-helpers';
import { fireEvent } from './card-tools-compat';
import translateEngine from './translate-engine';
import { subtleNavigationStyles } from './styles/dwains-subtle-style';
const { EventSubscriptionOwner } = require('./event-subscription-owner');
const { EventListenerOwner } = require('./event-listener-owner');
const { ReloadableLoadOwner } = require('./reloadable-load-owner');
const { hassConnectionIdentity, hasHassConnectionChanged } = require('./hass-connection');
const { websocketReadStore } = require('./websocket-read-store');
const { defineDwainsElement } = require('./custom-element-registration');
const { VisualViewportNavigationOwner } = require('./visual-viewport-navigation');
const {
  createNavigationActiveState,
  morePageRoutePath,
  navigationLocationPath,
} = require('./navigation-active-state');
const {
  MORE_PAGE_METADATA_CHANGED_EVENT,
  MORE_PAGE_SAVED_EVENT,
} = require('./more-page-events');
const navigationConfigurationCache = new WeakMap();
const navigationVisibilityOverrides = new WeakMap();

function navigationCacheScope(hass) {
  const scope = hass?.connection || hass;
  return scope && (typeof scope === 'object' || typeof scope === 'function')
    ? scope
    : undefined;
}
//Herschreven
class DwainsNavigationCard extends LitElement {
    static get styles() {
        return [css`
        :host {
            width: -webkit-fill-available;
            display: flex;
            flex-direction: column;
            background-color: var( --ha-card-background, var(--card-background-color, white) );
            height: auto;
            top: 0;
            z-index: 8;
            position: sticky;
        }
        .mainNavItems {
            flex-grow: 1;
            display: flex;
            align-items: stretch;
            padding: 0.25rem;
            justify-content: space-between;
            overflow-x: scroll;
            overscroll-behavior-x: contain;
            touch-action: pan-x;
            scrollbar-width: none;
        }
        .mainNavItems::-webkit-scrollbar {
            height: 0px;
        }
        .mainNavItems::before, .mainNavItems::after {
            content: ''; /* Insert space before the first item and after the last one */
        }
        .mainNavItems .nav-item {
            padding: 0.5rem;
            color: var(--primary-text-color);
            position: relative;
            text-align: center;
            display: grid;
            cursor: pointer;
            appearance: none;
            border: 0;
            outline: 0;
            background: transparent;
            font: inherit;
            line-height: normal;
            touch-action: pan-x;
            user-select: none;
            -webkit-tap-highlight-color: transparent;
        }
        .mainNavItems .nav-item span {
            text-transform: capitalize;
        }
        .mainNavItems .nav-item.active {
            color: var(--sidebar-selected-icon-color);
        }
        .mainNavItems .nav-item:focus-visible,
        .toggle-sidebar:focus-visible {
            outline: 2px solid var(--primary-color);
            outline-offset: -2px;
        }

        .dwains-dashboard-nav {
            display: flex;
            isolation: isolate;
            pointer-events: auto;
            touch-action: pan-x;
        }
        .toggle-sidebar {
            padding: 1.35rem;
            background: var(--secondary-background-color);
            display: none;
            cursor: pointer;
            appearance: none;
            border: 0;
            outline: 0;
            color: var(--primary-text-color);
            font: inherit;
            touch-action: manipulation;
            user-select: none;
            -webkit-tap-highlight-color: transparent;
        }
        
        /* DD_MORE_ALL_TABS_SIDEBAR_V1 */ .toggle-sidebar { display:block !important; }
.sidebar-always_hidden {
            /* User has the sidebar hidden so always show the button */
            display: block !important;
        }
        :host([compact-navigation]) .mainNavItems .nav-item span {
            display: none;
        }
        :host([compact-navigation]) .toggle-sidebar {
            display: block;
            padding: 0.75rem;
        }
        :host([mobile-navigation]) {
            position: relative;
            bottom: auto;
            top: auto;
            padding: 0 env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left);
        }
        :host([mobile-navigation]) .dwains-dashboard-nav {
            min-height: var(--dd-mobile-navigation-height, 2.75rem);
        }
        :host([mobile-navigation]) .mainNavItems {
            align-items: flex-start;
            padding: 0 0.125rem;
        }
        :host([mobile-navigation]) .mainNavItems .nav-item {
            box-sizing: border-box;
            min-width: var(--dd-mobile-navigation-height, 2.75rem);
            height: var(--dd-mobile-navigation-control-height, 2.375rem);
            margin-top: var(--dd-mobile-navigation-top-gap, 0.375rem);
            padding: 0.1875rem 0.5rem;
            place-items: center;
        }
        :host([mobile-navigation]) .mainNavItems ha-icon,
        :host([mobile-navigation]) .toggle-sidebar ha-icon {
            --mdc-icon-size: var(--dd-mobile-navigation-icon-size, 2rem);
            width: var(--dd-mobile-navigation-icon-size, 2rem);
            height: var(--dd-mobile-navigation-icon-size, 2rem);
        }
        :host([mobile-navigation]) .toggle-sidebar {
            box-sizing: border-box;
            width: var(--dd-mobile-navigation-height, 2.75rem);
            height: var(--dd-mobile-navigation-control-height, 2.375rem);
            margin-top: var(--dd-mobile-navigation-top-gap, 0.375rem);
            padding: 0.1875rem 0.375rem;
        }
        `, subtleNavigationStyles(css)];
      }

    static get properties() {
        return {
          _hass: { type: Object },
          config: { type: Object },
          currentPath: { type: String },
          configuration: { type: Object },
          isLoading: { type: Boolean },
        };
      }

      set hass(hass) {
        const connectionChanged = hasHassConnectionChanged(this._hass, hass);
        this._hass = hass;
        if(this.isConnected)this._moreSidebarSync();
        const cached = navigationConfigurationCache.get(navigationCacheScope(hass));
        if (cached) {
          this.configuration = cached;
          this.isLoading = false;
        }
        if (connectionChanged && this.isConnected) {
          this._subscriptions.disconnect();
          this._subscriptions.connect();
          this.isLoading = true;
        }
        if (this.isConnected && (this.isLoading || connectionChanged)) {
          this._startNavigation(connectionChanged);
        }
      }

      constructor() {
        super();
        this.currentPath = navigationLocationPath(document.location);
        this.isLoading = true; // Start met laden aangeven
        this._subscriptions = new EventSubscriptionOwner();
        this._listeners = new EventListenerOwner();
        this._viewportNavigation = new VisualViewportNavigationOwner();
        this._loads = new ReloadableLoadOwner((context) => this._loadConfiguration(context));
        this._navigationGeneration = 0;
        this._morePageMetadataChanged = (event) => {
          const page = event.detail?.page;
          if (!page?.foldername) return;
          const cacheScope = navigationCacheScope(this._hass);
          if (cacheScope && typeof page.show_in_navbar === 'boolean') {
            let overrides = navigationVisibilityOverrides.get(cacheScope);
            if (!overrides) {
              overrides = new Map();
              navigationVisibilityOverrides.set(cacheScope, overrides);
            }
            overrides.set(page.foldername, page.show_in_navbar);
          }
          const configuration = this.configuration || { devices: {}, more_pages: {} };
          this.configuration = {
            ...configuration,
            more_pages: {
              ...(configuration.more_pages || {}),
              [page.foldername]: {
                ...(configuration.more_pages?.[page.foldername] || {}),
                ...page,
              },
            },
          };
          if (cacheScope) {
            navigationConfigurationCache.set(cacheScope, this.configuration);
          }
          this.isLoading = false;
          this.requestUpdate();
        };
        this._routeChanged = () => {
          this.currentPath = navigationLocationPath(
            document.location,
            this.currentPath,
          );
          this.requestUpdate();
        };
      }


  _moreSidebarSync() {
    const key=Symbol.for("dwains-more.sidebar-owner");
    const route=()=>/^\/dwains-more(?:\/|$)/.test(window.location.pathname);
    let state=window[key];
    if(!this.isConnected||!route()){if(state?.owner===this)state.release();return;}
    let main=this;
    for(let depth=0;main&&depth<40;depth++){if(main.localName==="home-assistant-main")break;main=main.parentNode||main.getRootNode?.().host;}
    if(main?.localName!=="home-assistant-main")return;
    const drawer=main.shadowRoot?.querySelector("ha-drawer"),sidebar=drawer?.querySelector("ha-sidebar");
    const native=()=>main.narrow||main.hass?.dockedSidebar==="always_hidden"||main.hass?.kioskMode||main.hass?.auth?.external?.config?.hasSidebar;
    if(state&&(state.main!==main||state.drawer!==drawer||native())){state.release();state=undefined;}
    if(!drawer||!sidebar||native()||!("type" in drawer)||!("open" in drawer))return;
    if(state){state.owner=this;state.sync();return;}
    if(drawer.type==="modal")return;
    const saved={width:drawer.style.getPropertyValue("--ha-sidebar-width"),priority:drawer.style.getPropertyPriority("--ha-sidebar-width"),type:drawer.type,narrow:sidebar.narrow,expand:sidebar.alwaysExpand};
    state={owner:this,main,drawer,path:window.location.pathname,open:false};
    const sync=()=>{
      if(window[key]!==state)return;
      if(!route()||native()){state.release();return;}
      if(drawer.type!=="modal")drawer.type="modal";
      if(drawer.open!==state.open)drawer.open=state.open;
      if(!sidebar.narrow)sidebar.narrow=true;
      if(!sidebar.alwaysExpand)sidebar.alwaysExpand=true;
    };
    const menu=e=>{if(!route()||main._sidebarEditMode)return;e.stopImmediatePropagation();state.open=e.detail?.open??!state.open;sync();};
    const closed=()=>{state.open=false;sync();};
    const changed=()=>{if(!route()){state.release();return;}if(state.path!==window.location.pathname){state.path=window.location.pathname;state.open=false;}sync();};
    const observer=window.MutationObserver?new window.MutationObserver(sync):null;
    state.sync=sync;
    state.release=()=>{
      if(window[key]!==state)return;
      delete window[key];observer?.disconnect();
      main.removeEventListener("hass-toggle-menu",menu,true);
      drawer.removeEventListener("hass-drawer-closed",closed);
      window.removeEventListener("location-changed",changed);window.removeEventListener("popstate",changed);
      if(saved.width)drawer.style.setProperty("--ha-sidebar-width",saved.width,saved.priority);else drawer.style.removeProperty("--ha-sidebar-width");
      drawer.open=false;drawer.type=native()?"modal":saved.type;sidebar.narrow=!!native()||saved.narrow;sidebar.alwaysExpand=!!native()||saved.expand;
    };
    window[key]=state;
    main.addEventListener("hass-toggle-menu",menu,true);drawer.addEventListener("hass-drawer-closed",closed);
    window.addEventListener("location-changed",changed);window.addEventListener("popstate",changed);
    drawer.style.setProperty("--ha-sidebar-width","calc(256px + var(--safe-area-inset-left, 0px))");
    observer?.observe(drawer,{attributes:true,attributeFilter:["type"]});observer?.observe(main,{attributes:true,attributeFilter:["modal","expanded"]});
    sync();
  }
  _moreSidebarConnect(){this._moreSidebarResize=()=>this._moreSidebarSync();window.addEventListener("resize",this._moreSidebarResize);this._moreSidebarSync();queueMicrotask(()=>this._moreSidebarSync());}
  _moreSidebarDisconnect(){window.removeEventListener("resize",this._moreSidebarResize);const key=Symbol.for("dwains-more.sidebar-owner");queueMicrotask(()=>{const state=window[key];if(state?.owner===this&&!this.isConnected)state.release();});}
      connectedCallback() {
        super.connectedCallback();
        this._moreSidebarConnect();
        this._viewportNavigation.connect(this);
        this._subscriptions.connect();
        this._listeners.listen('location-changed', window, 'location-changed', this._routeChanged);
        this._listeners.listen('popstate', window, 'popstate', this._routeChanged);
        this._listeners.listen(
          'more-page-metadata',
          window,
          MORE_PAGE_METADATA_CHANGED_EVENT,
          this._morePageMetadataChanged,
        );
        this._listeners.listen(
          'more-page-saved',
          window,
          MORE_PAGE_SAVED_EVENT,
          this._morePageMetadataChanged,
        );
        this._listeners.connect();
        if (this._hass) {
          this._startNavigation();
        }
      }

      disconnectedCallback() {
        super.disconnectedCallback();
        this._moreSidebarDisconnect();
        this._viewportNavigation.disconnect();
        this._subscriptions.disconnect();
        this._listeners.disconnect();
        this._navigationGeneration += 1;
        this._loads.invalidate();
        this._navigationPromise = undefined;
        this._navigationConnection = undefined;
        this.isLoading = true;
      }

      _startNavigation(reload = false) {
        const connection = hassConnectionIdentity(this._hass);
        if (this._navigationConnection === connection && this._navigationPromise) {
          return this._navigationPromise;
        }
        const generation = ++this._navigationGeneration;
        this._navigationConnection = connection;
        const load = reload ? this._loads.reload() : this.loadConfig();
        const pending = load
          .then(() => {
            if (!this.isConnected
              || generation !== this._navigationGeneration
              || hassConnectionIdentity(this._hass) !== connection) return undefined;
            return this._subscribeNavigation();
          })
          .catch((error) => {
            console.error('Error loading navigation:', error);
            if (generation === this._navigationGeneration) this.isLoading = false;
          })
          .finally(() => {
            if (this._navigationPromise === pending) this._navigationPromise = undefined;
          });
        this._navigationPromise = pending;
        return pending;
      }

      loadConfig() {
        return this._loads.load();
      }

      async _loadConfiguration({ isCurrent = () => true } = {}) {
        const hass = this._hass;
        const connection = hassConnectionIdentity(hass);
        const loadedConfiguration = await websocketReadStore.readPreferred(
          hass,
          { type: 'dwains_more/navigation/get' },
          { type: 'dwains_more/configuration/get' },
          { capability: "dashboard-read-slices" },
        );
        if (!isCurrent() || hassConnectionIdentity(this._hass) !== connection) return;
        let configuration = loadedConfiguration;
        const cacheScope = navigationCacheScope(hass);
        const overrides = cacheScope && navigationVisibilityOverrides.get(cacheScope);
        for (const [foldername, visible] of overrides || []) {
          const page = configuration.more_pages?.[foldername] || {};
          if (page.show_in_navbar === visible) {
            overrides.delete(foldername);
          } else {
            configuration = {
              ...configuration,
              more_pages: {
                ...(configuration.more_pages || {}),
                [foldername]: { ...page, foldername, show_in_navbar: visible },
              },
            };
          }
        }
        if (overrides && !overrides.size) navigationVisibilityOverrides.delete(cacheScope);
        this.configuration = configuration;
        if (cacheScope) navigationConfigurationCache.set(cacheScope, configuration);
        this.isLoading = false; // Configuratie is geladen
        this.requestUpdate(); // Vraag een update van de render-functie aan
      }

      _subscribeNavigation() {
        return this._subscriptions.subscribeEvent(
          'navigation',
          this._hass,
          "dwains_more_navigation_card_reload",
          () => {
              websocketReadStore.invalidate(this._hass, {
                type: 'dwains_more/configuration/get',
              });
              websocketReadStore.invalidate(this._hass, {
                type: 'dwains_more/navigation/get',
              });
            this._reloadCard().catch((error) => {
              console.error('Error reloading navigation:', error);
            });
          },
        );
      }

      async _reloadCard(){
        console.log('Reloading navigation card');

        await this._loads.reload();
        this.requestUpdate();
      }

      _stopNavigationEvent(ev) {
        ev.stopPropagation();
      }

      _menuClick(ev){
        ev.preventDefault();
        ev.stopPropagation();
        const path = ev.currentTarget.path;
        if (navigate(window, path)) {
          this.currentPath = navigationLocationPath(document.location, path);
        }
        this.requestUpdate();
    }

      _toggleSidebarClick() {
        fireEvent('hass-toggle-menu', { open: true }, this);
      }

      render() {
        const configuration = this.configuration || { devices: {}, more_pages: {} };
        const more_pages = Object.entries(configuration.more_pages || {}).sort(function (x, y) {
            let a = x[1] && x[1].sort_order ? x[1].sort_order : 99,
                b = y[1] && y[1].sort_order ? y[1].sort_order : 99;
            return a == b ? 0 : a > b ? 1 : -1;
          });
        const activeState = createNavigationActiveState({
          currentPath: navigationLocationPath(document.location, this.currentPath),
          fallbackHash: window.location.hash,
          devices: configuration.devices,
          morePages: configuration.more_pages,
        });

        return html`
            <div
                class="dwains-dashboard-nav"
                @pointerdown=${this._stopNavigationEvent}
                @pointerup=${this._stopNavigationEvent}
                @pointercancel=${this._stopNavigationEvent}
                @click=${this._stopNavigationEvent}
            >
                <button
                    type="button"
                    @click=${this._toggleSidebarClick}
                    class="toggle-sidebar sidebar-${this._hass.dockedSidebar}"
                    aria-label=${this._hass.localize?.('ui.common.menu') || 'Menu'}
                >
                    <ha-icon icon="${"mdi:menu"}"></ha-icon>
                </button>
                <div class="mainNavItems">
                    <button
                        type="button"
                        class="nav-item ${activeState.home ? 'active' : ''}"
                        @click=${this._menuClick}
                        .path=${"/dwains-more/home"}
                    >
                        <ha-icon icon="${"mdi:home"}"></ha-icon>
                        <span>${translateEngine(this._hass, 'home.title')}</span>
                    </button>
                    <button
                        type="button"
                        class="nav-item ${activeState.devices ? 'active' : ''}"
                        @click=${this._menuClick}
                        .path=${"/dwains-more/devices"}
                    >
                        <ha-icon icon="${"mdi:format-list-bulleted-type"}"></ha-icon>
                        <span>${translateEngine(this._hass, 'device.title_plural')}</span>
                    </button>
                    ${Object.entries(configuration.devices || {}).map(([k,v]) =>
                        //, v["icon"]);
                        // k = path
                        html`
                            ${v["show_in_navbar"] ? html`
                                <button
                                    type="button"
                                    class="nav-item ${activeState.device(k) ? 'active' : ''}"
                                    @click=${this._menuClick}
                                    .path=${"/dwains-more/devices#"+k}
                                >
                                    <ha-icon icon="${v["icon"]}"></ha-icon>
                                    <span>${translateEngine(this._hass,'device.'+k)}</span>
                                </button>`: ""}
                        `
                    )}
                    ${more_pages.map(([key, page]) =>
                        html`
                            ${page["show_in_navbar"] ? html`
                                <button
                                    type="button"
                                    class="nav-item ${activeState.morePage(key) ? 'active' : ''}"
                                    @click=${this._menuClick}
                                    .path=${morePageRoutePath(key)}
                                >
                                    <ha-icon icon="${page["icon"]}"></ha-icon>
                                    <span>${page["name"]}</span>
                                </button>`: ""}
                        `
                    )}
                    <button
                        type="button"
                        class="nav-item ${activeState.morePages ? 'active' : ''}"
                        @click=${this._menuClick}
                        .path=${"/dwains-more/more_page"}
                    >
                        <ha-icon icon="${"mdi:view-grid-outline"}"></ha-icon>
                        <span>${translateEngine(this._hass, 'more.title')}</span>
                    </button>
                </div>
            </div>
        `;
      }
}

defineDwainsElement('ddmore-dwainsboard-navigation-card', DwainsNavigationCard);
window.dispatchEvent(new CustomEvent("dwains-more-runtime-ready"));
