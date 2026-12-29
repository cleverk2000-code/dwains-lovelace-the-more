const fs=require('node:fs'),assert=require('node:assert/strict'),path=require('node:path');
const {chromium}=require('playwright');
const root=path.join(__dirname,'..','custom_components','dwains_more','js');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']});
 try{
  const page=await browser.newPage();
  for(const file of ['src/dwains-homepage-card.js','dwains-dashboard.js']){
   const src=fs.readFileSync(path.join(root,file),'utf8');
   const css=src.slice(src.indexOf('/* DD_MORE_AQI_TITLE_V2:'),src.indexOf('@media (orientation: portrait)',src.indexOf('/* DD_MORE_AQI_TITLE_V2:')));
   for(const width of [164,174,220,280]){
    const rooms=[['거실','6'],['안방','28'],['해담이방','22'],['하늘이방','53']];
    await page.setContent('<style>html{font-size:16px}body{font:18px sans-serif}.dd-overview-grid{display:grid;grid-template-columns:repeat(2,'+width+'px);gap:16px}.dd-more-room-card{box-sizing:border-box;width:100%;padding:.65rem;display:grid;grid-template-columns:minmax(0,1fr) auto;gap:.3rem}.room-title-with-aqi{margin:0;font-size:18px}.dd-more-room-main{min-width:0}.info{width:28px}'+css+'</style><div class="dd-overview-grid">'+rooms.map(([name,val])=>'<div data-area-id="room"><div class="dd-more-room-card"><div class="dd-more-room-main"><h3 class="room-title-with-aqi"><span class="room-title-label">'+name+'</span><span class="room-title-aqi">'+val+'</span></h3></div><div class="info"></div></div></div>').join('')+'</div>');
    const positions=await page.locator('.dd-more-room-card').evaluateAll(cards=>cards.map(card=>{const c=card.getBoundingClientRect(),n=card.querySelector('.room-title-aqi').getBoundingClientRect(),l=card.querySelector('.room-title-label').getBoundingClientRect();return {ratio:(n.right-c.left)/c.width,gap:n.left-l.right}}));
    assert(positions.every(p=>Math.abs(p.ratio-2/3)<.005&&p.gap>=0),file+' '+width+' '+JSON.stringify(positions));
   }
  }
  console.log('32 room alignment fixtures passed, exact 2/3 width and no label overlap');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
