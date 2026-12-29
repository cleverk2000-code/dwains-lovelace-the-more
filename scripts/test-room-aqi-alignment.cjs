const fs=require('node:fs'),assert=require('node:assert/strict'),path=require('node:path');
const {chromium}=require('playwright');
const root=path.join(__dirname,'..','custom_components','dwains_more','js');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']});
 try{
  const page=await browser.newPage();
  for(const file of ['src/dwains-homepage-card.js','dwains-dashboard.js']){
   const src=fs.readFileSync(path.join(root,file),'utf8');
   const css=src.slice(src.indexOf('/* DD_MORE_AQI_SENSOR_V3:'),src.indexOf('@media (orientation: portrait)',src.indexOf('/* DD_MORE_AQI_SENSOR_V3:')));
   for(const width of [152,164,174,220]){
    const rooms=[['거실','6','20.1°C - 46%'],['안방','28','19.9°C - 45.3%'],['해담이방','22','20°C - 52.5%'],['하늘이방','53','18.8°C - 47.5%']];
    await page.setContent('<style>html{font-size:14px}body{font:18px sans-serif}.dd-overview-grid{display:grid;grid-template-columns:repeat(2,'+width+'px);gap:16px}.dd-more-room-card{box-sizing:border-box;width:100%;padding:.65rem;display:grid;grid-template-columns:minmax(0,1fr) auto;gap:.3rem}.dd-more-room-main{min-width:0}.info{width:28px}'+css+'</style><div class="dd-overview-grid">'+rooms.map(([name,val,reading])=>'<div data-area-id="room"><div class="dd-more-room-card"><div class="dd-more-room-main"><h3>'+name+'</h3><div class="sensors room-sensor-with-aqi"><span class="room-sensor-readings">'+reading+'</span><span class="room-sensor-aqi">'+val+'</span></div></div><div class="info"></div></div></div>').join('')+'</div>');
    const positions=await page.locator('.dd-more-room-card').evaluateAll(cards=>cards.map(card=>{const c=card.getBoundingClientRect(),n=card.querySelector('.room-sensor-aqi').getBoundingClientRect(),l=card.querySelector('.room-sensor-readings'),r=document.createRange();r.selectNodeContents(l);const b=r.getBoundingClientRect();return {ratio:(n.right-c.left)/c.width,font:getComputedStyle(card.querySelector(".room-sensor-aqi")).fontSize,readingFont:getComputedStyle(l).fontSize,gap:n.left-b.right,overlap:Math.abs(n.bottom-b.bottom)}}));
    assert(positions.every(p=>Math.abs(p.ratio-Math.min(.76,(7.8*14+.65*14)/width))<.005&&p.gap>=0&&p.overlap<3&&p.font==="11.9px"&&p.readingFont==="11.9px"),file+' '+width+' '+JSON.stringify(positions));
   }
  }
  console.log('32 room alignment fixtures passed, fixed compact column and no sensor overlap; 11.9px fixed');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
