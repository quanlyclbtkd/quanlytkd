import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import {parse} from '../v11r2/vendor/acorn.mjs';

const root=path.resolve(process.argv[2]??process.cwd());
const main=fs.readFileSync(path.join(root,'js/main.js'),'utf8');
const tree=parse(main,{ecmaVersion:'latest',sourceType:'module'});
const owners=tree.body.filter(node=>node.type==='FunctionDeclaration'&&node.id?.name==='_installExamFeeSettingBridges');
assert.equal(owners.length,1);
const use=main.slice(owners[0].start,owners[0].end);
function deferred() {
    let resolve;
    const promise=new Promise(done=>{resolve=done;});
    return {promise,resolve};
}
function fixture() {
    const defaultSetting=250000;
    const firebaseA={club:'a'},firebaseB={club:'b'};
    const settings=new Map([['a',340000],['b',410000]]);
    const ui={};
    let getBarrier=null,writeBarrier=null;
    const operations=[];
    const window={
        _fb_init:{
            doc:(db,_clubs,club)=>{assert.equal(db.club,club);return club;},
            async getDoc(club){
                operations.push(['read',club]);
                const examFee=settings.get(club);
                if(getBarrier){const gate=getBarrier;getBarrier=null;await gate.promise;}
                return {exists:()=>examFee!==undefined,data:()=>({examFee})};
            },
            async setDoc(club,value,options){
                operations.push(['write',club,value.examFee,options.merge]);
                settings.set(club,value.examFee);
                if(writeBarrier){const gate=writeBarrier;writeBarrier=null;await gate.promise;}
            },
        },
    };
    const document={getElementById(id){return ui[id]??={style:{},value:'',textContent:'',
        listeners:{},addEventListener(type,callback){this.listeners[type]=callback;}}},querySelector:()=>null};
    vm.runInNewContext(use+'\n_installExamFeeSettingBridges();',{window,document,
        console:{info(){},warn(){},error(){},table(){}},setTimeout:()=>0});
    const setContext=(club,generation)=>{
        const uid='fixture-'+club;
        Object.assign(window.__store??={},{
            db:club==='a'?firebaseA:firebaseB,clubId:club,currentUser:{uid},
        });
        window.__verifiedAuthContextState={uid,clubId:club,role:'admin',generation,
            sessionEpoch:generation,authGeneration:generation,ready:true,branchSelectionPending:false};
    };
    return {window,ui,operations,settings,setContext,defaultSetting,
        holdGet(){getBarrier=deferred();return getBarrier;},
        holdWrite(){writeBarrier=deferred();return writeBarrier;}};
}

const f=fixture();
f.setContext('a',1);
assert.equal(f.window.getClubExamFee(),f.defaultSetting);
await f.window.loadClubExamFeeSetting('baseline');
assert.equal(f.window.getClubExamFee(),340000);
const firstGate=f.holdGet();
const old=f.window.loadClubExamFeeSetting('old-first-club');
f.setContext('b',2);
assert.equal(f.window.getClubExamFee(),250000,'STALE_FEE_CACHE_REUSED');
await f.window.loadClubExamFeeSetting('current-second-club');
firstGate.resolve();
assert.equal(await old,null,'STALE_FEE_READ_ACCEPTED');
assert.equal(f.window.getClubExamFee(),410000);

const sameGate=f.holdGet();
const same=f.window.loadClubExamFeeSetting('old-same-uid');
f.settings.set('b',415000);
f.setContext('b',3);
await f.window.loadClubExamFeeSetting('new-same-uid');
sameGate.resolve();
assert.equal(await same,null,'STALE_FEE_SESSION_ACCEPTED');
assert.equal(f.window.getClubExamFee(),415000);

f.window.initExamFeeSettingUI();
f.ui.examFeeInput.value='430.000';
const writerGate=f.holdWrite();
const submit=f.ui.saveExamFeeBtn.listeners.click({preventDefault(){}});
assert.equal(f.window.getClubExamFee(),415000,'FEE_SETTING_PROJECTED_BEFORE_ACK');
f.setContext('a',4);
await f.window.loadClubExamFeeSetting('current-first-club');
writerGate.resolve();
await submit;
assert.equal(f.window.getClubExamFee(),340000,'STALE_FEE_ACK_OVERWROTE_CURRENT_CLUB');
assert.equal(f.settings.get('b'),430000);
assert.equal(f.ui.examFeeStatus.textContent,'');
assert.deepEqual(f.operations.filter(x=>x[0]==='write'),[['write','b',430000,true]]);
console.log(JSON.stringify({status:'PASS',isolatedSettingsWrites:1,scope:'actual fee read/save handlers and verified context'}));
