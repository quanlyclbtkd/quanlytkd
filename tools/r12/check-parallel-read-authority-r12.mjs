import fs from 'node:fs';
const stats = fs.readFileSync('js/core/clubStatsAutoCache.js','utf8');
const dash = fs.readFileSync('js/modules/dashboard.js','utf8');
let pass=0,fail=0; const check=(n,v)=>{if(v){pass++;console.log('✅',n)}else{fail++;console.error('❌',n)}};
function statsInvariant(src){return src.includes('sameClub && sameMonth && projection') && src.includes('proof?.complete === true') && src.includes('proof.context?.clubId === clubId');}
function dashInvariant(src){
  const a=src.indexOf('export async function fetchHistoricalDashboardFallback');
  const b=src.indexOf('export function scheduleDashboardHistoryFetch',a);
  const block=src.slice(a,b);
  return a>=0&&b>a&&block.includes('Promise.all(monthsToFetch.map')&&(block.match(/readConfirmedServerSnapshot\s*\(/g)||[]).length===1;
}
check('Stats writer requires same-club/month complete server proof',statsInvariant(stats));
check('Negative control: removing complete proof fails stats invariant',!statsInvariant(stats.replace('proof?.complete === true','true')));
check('Negative control: removing same-month binding fails stats invariant',!statsInvariant(stats.replace('sameClub && sameMonth && projection','sameClub && projection')));
check('Dashboard dirty refresh stays on one canonical point-read owner',dashInvariant(dash));
check('Negative control: adding a second confirmed point read fails dashboard invariant',!dashInvariant(dash.replace('const statResults = await Promise.all(monthsToFetch.map', 'readConfirmedServerSnapshot();\n        const statResults = await Promise.all(monthsToFetch.map')));
console.log(`PASS ${pass}/${pass+fail}`); if(fail) process.exit(1);
