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
const list=(rows,start=d,end=d+48*h)=>c._energyHourlyDays(rows,start,end);
// Reconcile the stable physical meter across a skipped interval and Recorder restart.
const sameDay=list([hour(11,1004.8,-745.5),hour(23,1014.9,10.1),hour(-1,999,0),hour(3,1000,.4),hour(0,999.6,.6)]);
approx(sameDay[0].change,15.9); assert.equal(sameDay[0].repaired,true);
// Same event, no actual utility consumption during the interruption.
const zero=list([hour(-1,400,0),hour(0,400,0),hour(3,400,0),hour(11,400,-246),hour(15,400,0)]);
assert.equal(zero[0].change,0);assert.equal(zero[0].repaired,true);
// End-to-end daily -> month total uses both sides of the cut, not only the gains after it.
const two=list([hour(-1,100,0),hour(0,101,1),hour(3,103,2),hour(11,109,-310),hour(23,118,9),hour(24,120,2)]);
approx(c._energyCompleteTotal(two,2),20);
assert.equal(c._energyCompleteTotal(two,3),null);
// An actual rollover can use Recorder's valid positive usage, never the negative meter difference.
const reset=list([hour(-1,999,0),hour(0,2,2)]);
assert.equal(reset[0].change,2);
// When a rollback has no trustworthy delta, do not display invented zero or a final total.
const unproved=list([hour(-1,999,0),hour(0,2,-997),hour(1,3,1)]);
assert.equal(unproved[0].change,null);assert.equal(c._energyCompleteTotal(unproved,1),null);
// Usage bridging a long gap over midnight cannot be attributed to a day from endpoints.
assert.equal(list([hour(-1,100,1),hour(3,107,7)])[0].change,null);
// A duplicate timestamp does not double-count, and a missing change can use raw cumulative states.
const dup=list([hour(-1,100,0),hour(0,100.5,null),hour(0,100.5,null),hour(1,101,.5)]);
approx(dup[0].change,1);assert.equal(dup[0].repaired,true);
// Keep a verified zero separate from missing statistics.
assert.equal(c._energyCompleteTotal(list([hour(-1,100,0),hour(0,100,0)]),1),0);
assert.equal(c._energyCompleteTotal(list([]),1),null);
// Handle the already-completed days before the first new hourly bucket after midnight.
c._energyDate=()=>({y:2026,m:11,d:16});
c._energyStart=(y,m,j=1)=>new Date(Date.UTC(y,m,j)-9*h).toISOString();
c._energyId=k=>k;
const month=Date.parse(c._energyStart(2026,11));
const past=Array.from({length:15},(_,i)=>({start:month+i*24*h,change:1}));
c._energyCache={day:{rows:{electric:past}},month:{rows:{electric:[]}}};
assert.equal(c._energySummary('electric').month,15);
assert.equal(c._energySummary('electric').day,null);
assert.equal(c._energyRows('electric','month').at(-1).change,15);
console.log('BESTIN tests passed: normal, reset at unchanged/increasing reading, real rollover, missing, duplicate and midnight');
