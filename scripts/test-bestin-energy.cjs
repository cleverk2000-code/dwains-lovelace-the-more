const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const bundle=fs.readFileSync(__dirname+'/../custom_components/dwains_more/js/dwains-dashboard.js','utf8');
new vm.Script(bundle);
const methods=bundle.slice(bundle.indexOf('    _energyHourlyDays('),bundle.indexOf('    _energyOpen()'));
const c=vm.runInNewContext('({'+methods.trim().replace(/\n    (?=_energy\w+\()/g,',\n    ')+'})');
const d=Date.parse('2026-12-14T15:00:00Z'),h=3600000;
const hour=(i,state,change)=>({start:d+i*h,state,change});
const approx=(a,b)=>assert(Math.abs(a-b)<1e-7,`${a} vs ${b}`);
const list=(rows,start=d,end=d+24*h)=>c._energyHourlyDays(rows,start,end);
const original=[hour(11,1004.8,-745.5),hour(23,1014.9,10.1),hour(-1,999,0),hour(3,1000,.4),hour(0,999.6,.6)];
const sameDay=list(original);
approx(sameDay.total,15.9);approx(sameDay.days[0].change,15.9);
assert.equal(sameDay.incomplete,false);assert.equal(sameDay.days[0].repaired,true);
// An unavailable row can carry an erroneous Recorder delta. Ignore it, hold the last value,
// and then use the difference between the two actual readings exactly once.
const missing=list([...original,hour(24,'unavailable',-900),hour(25,null,8000),hour(26,'unknown',0)],d,d+27*h);
approx(missing.total,15.9);assert.equal(missing.incomplete,true);
const resumes=list([...original,hour(24,'unavailable',-900),hour(25,null,8000),hour(26,1017.3,-752),hour(27,1019,1.7)],d,d+28*h);
approx(resumes.total,20);assert.equal(resumes.incomplete,false);
assert.equal(resumes.days[0].change,null);assert.equal(resumes.days[1].change,null);
const sameDate=list([hour(-1,99,0),hour(0,100,1),hour(1,'unavailable',-80),hour(2,102,-100)],d,d+3*h);
approx(sameDate.total,3);approx(sameDate.days[0].change,3);
// Missing cycle boundary: new month starts with only increments actually measured within it.
const noBoundary=list([hour(-1,100,0),hour(0,'unavailable',0),hour(1,200,100),hour(2,202,2)],d,d+3*h);
assert.equal(noBoundary.total,2);assert.equal(noBoundary.incomplete,true);
const realRollover=list([hour(-1,999,0),hour(0,2,2)],d,d+h);
assert.equal(realRollover.total,2);
// Unverified physical reset: leave the earlier confirmed usage in place.
const unproved=list([hour(-1,998,0),hour(0,999,1),hour(1,'unknown',0),hour(2,2,2),hour(3,3,1)],d,d+4*h);
assert.equal(unproved.total,2);assert.equal(unproved.incomplete,true);
const duplicate=list([hour(-1,100,0),hour(0,100.5,null),hour(0,100.5,null),hour(1,101,.5)],d,d+2*h);
approx(duplicate.total,1);
assert.equal(list([]).total,null);
assert.equal(list([hour(-1,100,0),hour(0,100,0)],d,d+h).total,0);
c._energyDate=()=>({y:2026,m:11,d:15});
c._energyStart=(y,m,j=1)=>new Date(Date.UTC(y,m,j)-9*h).toISOString();
c._energyId=k=>k;
c._energyCache={day:{rows:{electric:sameDay}},month:{rows:{electric:[]}}};
c._hass={states:{electric:{state:'unavailable'}}};
assert.equal(c._energySummary('electric').offline,true);
approx(c._energySummary('electric').month,15.9);
approx(c._energyRows('electric','month').at(-1).change,15.9);
console.log('BESTIN tests pass: Recorder reset, unavailable hold/recovery, overnight gap, month boundary, rollover, duplicate and verified zero');
