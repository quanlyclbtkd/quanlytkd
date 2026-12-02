import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import {pathToFileURL} from 'node:url';

const [root, output, mode='fixed'] = process.argv.slice(2);
assert(path.isAbsolute(root || '') && output && ['baseline','fixed'].includes(mode));
const {loadPlaywright,browserExecutable}=await import(pathToFileURL(path.join(root,'tools/test-runtime.mjs')));
const results={mode,viewports:[]};
const deferred=()=>{let resolve;const done=new Promise(r=>resolve=r);return {done,resolve};};
let examModule;
const server=http.createServer(async (request,response)=>{
    const url=new URL(request.url,'http://127.0.0.1');
    const filename=path.resolve(root,url.pathname==='/'?'index.html':url.pathname.slice(1));
    if (!filename.startsWith(root+path.sep) || !fs.existsSync(filename) || !fs.statSync(filename).isFile()){
        response.writeHead(404).end();return;
    }
    if (url.pathname==='/js/modules/exam.js' && examModule) {
        examModule.entered.resolve();
        await examModule.release.done;
    }
    const type={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css'}[path.extname(filename)];
    response.writeHead(200,{'content-type':type||'application/octet-stream',
        'content-security-policy':"default-src 'self' data: blob:; script-src 'self' 'unsafe-inline' 'unsafe-eval'; style-src 'self' 'unsafe-inline'; connect-src 'self'; font-src 'self' data:; img-src 'self' data: blob:"});
    response.end(fs.readFileSync(filename));
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
let browser;
try {
    browser=await loadPlaywright().chromium.launch({executablePath:browserExecutable(),args:['--no-sandbox','--disable-background-networking','--disable-gpu']});
    for (const width of [320,390,430,1280]) {
        const mobile=width<500;
        const context=await browser.newContext({viewport:{width,height:900},isMobile:mobile,hasTouch:mobile,serviceWorkers:'block'});
        const page=await context.newPage();
        const warnings=[], errors=[];
        page.on('pageerror',e=>errors.push(e.message));
        const devtools=await context.newCDPSession(page);
        await devtools.send('Log.enable');
        devtools.on('Log.entryAdded',({entry})=>{if(entry.text.includes('Blocked aria-hidden'))warnings.push(entry.text);});
        await page.addInitScript(()=>{
            const state=window.__uxFixture={hiddenFocused:[],reads:[],listeners:0,writes:0,profileUpdates:0};
            const originalSet=Element.prototype.setAttribute;
            Element.prototype.setAttribute=function(key,value){
                if (this.id==='mobileMenuSheet' && key==='aria-hidden' && value==='true' && this.contains(document.activeElement)) {
                    state.hiddenFocused.push(document.activeElement.className);
                }
                return originalSet.call(this,key,value);
            };
            const empty={empty:true,size:0,docs:[],metadata:{fromCache:false,hasPendingWrites:false},forEach(){}};
            const make=(_db,...parts)=>({parts});
            const auth={currentUser:null};
            const write=()=>{state.writes++;throw Error('fixture: unexpected write');};
            window._fb_init={
                initializeApp:()=>({}),getFirestore:()=>({}),getAuth:()=>auth,onAuthStateChanged:()=>()=>{},
                collection:make,doc:make,query:(ref,...constraints)=>({...ref,constraints}),where:(...args)=>args,
                orderBy:(...args)=>args,limit:n=>n,startAfter:cursor=>cursor,
                getDoc:async ref=>{
                    if(ref?.parts?.length===2 && ref.parts[0]==='clubs' && window.__store?.currentUser){
                        state.reads.push('club');
                        if (state.readBarrier) await state.readBarrier.wait;
                    }
                    return {metadata:empty.metadata, exists:()=>false,data:()=>null};
                },
                getDocs:async ref=>{
                    if(ref?.parts?.[2]==='transactions' && ref.constraints?.some(c=>Array.isArray(c) &&
                        ['examPeriod','examTitle'].includes(c[0]) || Array.isArray(c)&&c[0]==='type'&&c[1]==='in')) state.reads.push('quarter');
                    return empty;
                },
                onSnapshot(){state.listeners++;return()=>{};},
                setDoc:write,addDoc:write,updateDoc:write,deleteDoc:write,writeBatch:write,runTransaction:write,
                arrayUnion:(...args)=>args,Timestamp:{now:()=>0},serverTimestamp:()=>0,
            };
        });
        await page.goto('http://127.0.0.1:'+server.address().port+'/',{waitUntil:'load'});
        await page.waitForFunction(()=>window.__appLoaded && window.ensureProfilesForTab &&
            window.getCurrentActiveTabId && window.getAppContext && window.openMultiItemModal);
        const id='fixture-club', oldKey='Lê Minh An', newName='Bùi Lê Minh An';
        await page.evaluate(({id, oldKey, newName, mobile})=>{
            const st=window.__store, actor={uid:'fixture-user'}, db={synthetic:true};
            const profiles=window.getAppContext().allProfiles;
            profiles[oldKey]={displayName:newName,name:oldKey,memberId:'VS001',belt:'Đai đỏ - Cấp 4',
                status:'active',branch:'CS1',tuitionFee:420000,paidUntil:'2026-10'};
            profiles['other-key']={displayName:'Võ sinh B',memberId:'VS002',belt:'Đai vàng - Cấp 7',
                status:'active',branch:'CS2',tuitionFee:310000,paidUntil:'2026-11'};
            Object.assign(st,{db,clubId:id,currentClubId:id,auth:{currentUser:actor},currentUser:actor,userRole:'admin',
                profiles,clubConfig:{branchCount:2},selectedMonth:'2026-12',transactions:[],allTransactions:[],
                _globalSearchTerm:'',tabHtmlCache:mobile?{}:{examExpenseList:''}});
            Object.assign(window,{currentClubId:id,currentUser:actor,userRole:'admin',
                __verifiedAuthContextState:{uid:actor.uid,clubId:id,role:'admin',ready:true,generation:1,authGeneration:1,sessionEpoch:1}});
            window.RoleReadBoundary.setContext({role:'admin',clubId:id,coachBranch:''});
            document.getElementById('loginOverlay').style.display='none';
            const app=document.getElementById('mainApp');
            app.classList.remove('hidden');
            if (getComputedStyle(app).display==='none') app.style.display='block';
            document.getElementById('filterMonth').value='2026-12';
        },{id,oldKey,newName,mobile});

        if (mobile) {
            const opener=page.locator('#mobileNavMore');
            await opener.click();
            const close=page.locator('.ui-more-close');
            if(mode==='baseline') await close.focus(); // the shipped dialog never focuses on open
            else await page.waitForFunction(()=>document.activeElement.classList.contains('ui-more-close'));
            await close.click();
            await page.waitForFunction(()=>!document.getElementById('mobileMenuSheet').classList.contains('open'));
            const focus=await page.evaluate(()=>({id:document.activeElement.id,violations:window.__uxFixture.hiddenFocused.length,
                inert:!!document.getElementById('mobileMenuSheet').inert,
                expanded:document.getElementById('mobileNavMore').getAttribute('aria-expanded')}));
            if(mode==='baseline') assert(focus.violations>0,'baseline closes a focused dialog by aria-hidden');
            else assert.deepEqual(focus,{id:'mobileNavMore',violations:0,inert:true,expanded:'false'});
            await opener.click();
            await page.keyboard.press('Escape');
            if(mode==='fixed') assert.equal(await page.evaluate(()=>document.activeElement.id),'mobileNavMore');
        }

        examModule={entered:deferred(),release:deferred()};
        const pending=page.evaluate(()=>window.switchTab('exam'));
        await examModule.entered.done;
        await page.evaluate(()=>window.switchTab('expense'));
        assert.equal(await page.evaluate(()=>window.getCurrentActiveTabId()),'expense');
        examModule.release.resolve();
        await pending;
        examModule=null;
        const afterSlowTab=await page.evaluate(()=>window.getCurrentActiveTabId());
        assert.equal(afterSlowTab,mode==='baseline'?'exam':'expense');
        if (mobile) {
            await page.locator('#mobileNavMore').click();
            await page.locator('#mobileMoreExam').click();
        } else await page.locator('#btn_exam').click();
        await page.waitForFunction(()=>window.getCurrentActiveTabId()==='exam');
        await page.waitForFunction(()=>document.getElementById('examList').children.length>0);
        const cold=await page.evaluate(()=>({choice:document.getElementById('exam_filter_belt').value,
            rows:[...document.querySelectorAll('#examList tr[data-exam-profile-id]')].map(row=>row.dataset.examProfileId).sort(),
            message:document.getElementById('examList').textContent}));
        if(mode==='baseline') {
            assert.equal(cold.choice,'Đai trắng - Cấp 10');
            assert.deepEqual(cold.rows,[]);
        } else {
            assert.deepEqual(cold.rows,[oldKey,'other-key'].sort());
            assert.equal(await page.locator('#examList input:enabled').count(),0);
            assert(await page.locator('#btnBatchUpgrade').isDisabled());
        }
        await page.selectOption('#exam_filter_belt','Đai vàng - Cấp 7');
        await page.waitForFunction(()=>document.querySelector('#examList tr[data-exam-profile-id="other-key"]'));
        await page.locator('#searchInput').fill('bui le minh an');
        await page.waitForFunction(key=>[...document.querySelectorAll('#examList [data-exam-profile-id]')].some(row=>row.dataset.examProfileId===key),oldKey);
        assert(await page.locator('#examList tr[data-exam-profile-id="Lê Minh An"] input').isDisabled());
        await page.locator('#searchInput').fill('');
        await page.waitForFunction(()=>document.querySelectorAll('#examList tr[data-exam-profile-id]').length===1
            &&document.querySelector('#examList tr[data-exam-profile-id="other-key"]'));

        await page.waitForFunction(()=>window.FinanceService.getExamQuarterView()?.state==='PARTIAL');
        const calls=await page.evaluate(async()=>{
            const state=window.__uxFixture;
            const before=state.reads.filter(type=>type==='club').length;
            let release;
            state.readBarrier={wait:new Promise(r=>{release=r;})};
            const loads=Array.from({length:3},()=>window.FinanceService.loadExamQuarterEvidence({refresh:true}));
            const issued=state.reads.filter(type=>type==='club').length-before;
            release();
            await Promise.all(loads);
            state.readBarrier=null;
            return issued;
        });
        assert.equal(calls,mode==='baseline'?3:1);

        let remoteFollowupReads;
        if (mode==='fixed') {
            remoteFollowupReads = await page.evaluate(async () => {
                const state = window.__uxFixture;
                const before = state.reads.filter(type => type==='club').length;
                let release;
                state.readBarrier = {wait:new Promise(resolve => {release = resolve;})};
                const pending = window.FinanceService.loadExamQuarterEvidence({refresh:true});
                const committed = Array.from({length:3}, () => window.FinanceService.loadExamQuarterEvidence({
                    refresh:true, afterPending:true,
                }));
                release();
                await Promise.all([pending,...committed]);
                state.readBarrier = null;
                return state.reads.filter(type => type==='club').length-before;
            });
            assert.equal(remoteFollowupReads,2);
        }

        await page.evaluate(()=>window.openMultiItemModal());
        const searchBox=page.locator('#multiItemModal input[placeholder*="Gõ tên để tìm võ sinh"]');
        await searchBox.fill(newName);
        const options=page.locator('#mi-autocomplete-list');
        if(mode==='baseline') {
            assert.equal(await options.textContent(),'');
            await searchBox.fill(oldKey);
            assert.match(await options.textContent(),new RegExp(oldKey));
            assert(!(await options.textContent()).includes(newName));
        } else {
            assert.match(await options.textContent(),new RegExp(newName));
            const suggestion = options.getByRole('button',{name:new RegExp(newName)});
            if (mobile) await suggestion.tap();
            else await suggestion.click();
            assert.equal(await searchBox.inputValue(),newName);
            assert.equal(await page.locator('#mi_name').inputValue(),oldKey);
            assert.match(await page.locator('#mi_profile_fee').textContent(),/420\.000/);
            await page.waitForFunction(()=>!window._miRefreshingBadges);
            await searchBox.fill('Võ sinh bất kỳ');
            assert.equal(await page.locator('#mi_name').inputValue(),'');
            assert.equal(await page.locator('#mi_inv_debt_list .mi-inv-debt-check').count(),0);
            await page.evaluate(name => {
                window.__store.profiles['same-label'] = {displayName:name,memberId:'VS003',status:'active',tuitionFee:280000};
            },newName);
            await searchBox.fill('bui le minh an');
            assert.equal(await options.getByRole('button',{name:new RegExp(newName)}).count(),2,
                JSON.stringify(await options.evaluate(list => ({
                    display:list.style.display,text:list.textContent,normalize:typeof window.normalizeVNForSearch,
                    search:document.getElementById('mi_name_search').value,
                }))));
            assert.equal(await page.locator('#mi_name').inputValue(),'');
            await page.evaluate(() => { delete window.__store.profiles['same-label']; });
            await searchBox.fill('Võ sinh bất kỳ');
        }
        await page.waitForFunction(()=>!window._miRefreshingBadges);
        await page.evaluate(()=>{
            const state=window.__uxFixture;
            window.__store.profiles['other-key'].paidUntil='2027-12';
            let release;
            const pending=new Promise(r=>{release=r;});
            state.releaseInventory=release;
            state.inventoryCalls=0;
            window.ensureMultiItemInventoryReady=()=>++state.inventoryCalls===1 ? pending : Promise.resolve({ready:true});
        });
        await searchBox.fill(mode==='baseline'?oldKey:newName);
        await page.waitForFunction(()=>window.__uxFixture.inventoryCalls===1 && window._miRefreshingBadges);
        await searchBox.fill('other-key');
        await page.evaluate(()=>window.__uxFixture.releaseInventory({ready:true}));
        await page.waitForFunction(()=>!window._miRefreshingBadges);
        const staleBadges=await page.evaluate(()=>({tuition:document.getElementById('mi_tuition_enabled').checked,
            selected:document.getElementById('mi_name').value, calls:window.__uxFixture.inventoryCalls}));
        assert.equal(staleBadges.selected,'other-key');
        assert.equal(staleBadges.tuition,mode==='baseline','previous student must not control current tuition checkbox');
        assert.equal(staleBadges.calls,mode==='baseline'?1:2);

        const recorded=await page.evaluate(()=>({writes:window.__uxFixture.writes,listeners:window.__uxFixture.listeners,
            focusViolations:window.__uxFixture.hiddenFocused.length}));
        if (mode==='fixed') {
            assert.equal(warnings.length,0);
            assert.equal(recorded.focusViolations,0);
            assert.deepEqual(errors,[]);
        }
        assert.equal(recorded.writes,0);
        results.viewports.push({width,cold,afterSlowTab,concurrentForcedCoverageRequests:calls,remoteFollowupReads,
            staleBadges,renamedLookup:mode==='fixed'?'DISPLAY_NAME_AND_STABLE_KEY':'OLD_DOCUMENT_KEY_ONLY',...recorded,
            chromeWarnings:warnings.length,pageErrors:errors});
        await context.close();
    }
    results.status='PASS';
    fs.writeFileSync(output,JSON.stringify(results,null,2)+'\n');
    console.log(JSON.stringify({status:results.status,mode,widths:results.viewports.map(row=>row.width)}));
} finally {
    examModule?.release.resolve();
    if(browser)await browser.close();
    await new Promise(resolve=>server.close(resolve));
}
