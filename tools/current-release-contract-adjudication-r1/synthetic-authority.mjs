export function installVerifiedAdmin(w, {uid='fixture-admin',clubId='fixture-club',generation=1}={}) {
  const currentUser={uid};
  const db=Object.freeze({fixtureDatabase:true,clubId});
  const state={uid,clubId,generation,sessionEpoch:1,authGeneration:1,role:'admin',ready:true,branchSelectionPending:false};
  const store={...(w.__store??{}),db,clubId,currentUser,auth:{currentUser},userRole:'admin'};
  Object.assign(w,{__store:store,__verifiedAuthContextState:state,currentClubId:clubId,userRole:'admin',currentUser});
  return {state,store,db,actor:currentUser};
}
export async function withFixtureWindow(w,run) {
  const prior=globalThis.window;
  globalThis.window=w;
  try {return await run();}
  finally {if(prior===undefined)delete globalThis.window;else globalThis.window=prior;}
}

