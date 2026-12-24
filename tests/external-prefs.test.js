// Attribution for original additions in NITC PR #33: see repository-root NOTICE.md (GPLv3 section 7(b)).
import { test } from 'node:test';
import assert from 'node:assert/strict';

test('external catalogue preference is off until explicitly enabled, restores and persists alongside map filters', async () => {
  let saved=null, serial=0;
  globalThis.localStorage={
    getItem:(key)=>{assert.equal(key,'nitc.prefs');return saved;},
    setItem:(key,value)=>{assert.equal(key,'nitc.prefs');saved=value;},
  };
  const reload=()=>import('../src/state/prefs.js?reload='+ ++serial).then(m=>m.prefs);
  let p=await reload();
  assert.equal(p.externalPortals,false);
  assert.equal(p.externalPhotosOnly,true);
  assert.equal(saved,null);
  p.set({externalPortals:true});
  p.filters.show.portals.enl=false;
  p.filters.minLevel=3;
  p.save();
  p=await reload();
  assert.equal(p.externalPortals,true);
  assert.equal(p.filters.show.portals.enl,false);
  assert.equal(p.filters.minLevel,3);
  assert.equal(p.filters.maxLevel,8);
  p.set({externalPortals:false,externalPhotosOnly:false});
  p=await reload();
  assert.equal(p.externalPortals,false);
  assert.equal(p.externalPhotosOnly,false);
  assert.equal(p.filters.show.portals.enl,false);
  assert.equal(p.filters.minLevel,3);
  saved=JSON.stringify({externalPortals:'true',externalPhotosOnly:'false'});
  p=await reload();
  assert.equal(p.externalPortals,false);
  assert.equal(p.externalPhotosOnly,true);
  delete globalThis.localStorage;
});
