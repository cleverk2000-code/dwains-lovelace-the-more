import { LitElement, html, css } from "lit";
const { defineDwainsElement } = require('./custom-element-registration');
const { LovelaceHeaderOwner } = require('./lovelace-header-owner');
const VERSION = "3.10.1";
//Herschreven
class DwainsDashboardLayout extends LitElement {
  constructor() {
    super();
    this._headerOwner = new LovelaceHeaderOwner();
    this._compactTopChanged = () => this.toggleAttribute("compact-android-top", /Android/i.test(window.navigator.userAgent) && ["/dwains-more", "/dwains-more/home"].includes(window.location.pathname.replace(/\/$/, "")));
  }

  connectedCallback() {
    super.connectedCallback();
    this._compactTopChanged();
    window.addEventListener("location-changed", this._compactTopChanged);
    window.addEventListener("popstate", this._compactTopChanged);
    this._headerOwner.connect(this);
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    window.removeEventListener("location-changed", this._compactTopChanged);
    window.removeEventListener("popstate", this._compactTopChanged);
    this._headerOwner.disconnect();
  }

  setConfig(_config) {}

  static get properties() {
    return {
      hass: { attribute: false },
      cards: { type: Array },
    };
  }

  static get styles() {
    return css`
      :host {
        display: block;
        --dd-mobile-navigation-height: 2.75rem;
        --dd-mobile-navigation-content-gap: 0.5rem;
        margin-top: calc(-1 * var(--dd-lovelace-header-offset, 0px));
      }
      @media (orientation:portrait) and (max-width:768px){:host([compact-android-top]){margin-top:calc(-1 * var(--dd-lovelace-header-offset,0px) - min(20px,calc(var(--safe-area-inset-top,0px) * .6)))}}
      #dwains_more {
        margin: 0 auto;
        font-family: "Open Sans", sans-serif;
        padding-top: 10px;
        padding-bottom: 50px;
      }
      #dwains_navigation {
        position: sticky;
        top: 0;
        z-index: 8;
      }

      :host([mobile-navigation]) #dwains_more {
        padding-top: 1px;
        padding-bottom: calc(
          var(--dd-mobile-navigation-height) +
          var(--dd-mobile-navigation-content-gap) +
          env(safe-area-inset-bottom)
        );
      }
      :host([mobile-navigation]) #dwains_navigation {
        position: fixed;
        left: 0;
        right: 0;
        top: auto;
        bottom: 0;
        z-index: 30;
      }
/* DD_MORE_BOTTOM_NAV_V1 */ :host(:not([mobile-navigation])) #dwains_navigation{position:fixed;left:var(--dd-more-nav-left,0px);right:var(--dd-more-nav-right,0px);top:auto;bottom:0;z-index:30;padding-bottom:env(safe-area-inset-bottom,0px);background:var(--ha-card-background,var(--card-background-color))} :host(:not([mobile-navigation])) #dwains_more{padding-top:1px;padding-bottom:calc(var(--dd-more-nav-height,5rem) + .5rem)}
    `;
  }

  render() {
    return html`
      <div id="dwains_navigation">
        <ddmore-dwainsboard-navigation-card .hass=${this.hass}></ddmore-dwainsboard-navigation-card>
      </div>
      <div id="dwains_more">
        ${this.cards ? this.cards.map((card) => html`${card}`) : ''}
      </div>
    `;
  }
}

if (!customElements.get("ddmore-dwains-dashboard-layout")) {
  defineDwainsElement("ddmore-dwains-dashboard-layout", DwainsDashboardLayout);
  console.info(
    `%c DWAINS-DASHBOARD-JS \n%c Version ${VERSION}`,
    "color: #2fbae5; font-weight: bold; background: black",
    "color: white; font-weight: bold; background: dimgray"
  );
}
