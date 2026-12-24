import assert from 'node:assert/strict';import test from 'node:test';import {sourceModule} from './helpers/source-module.mjs';
function fixture(){const stores=new Map();const indexedDB={open(){const request={};setImmediate(()=>{request.result={createObjectStore:name=>stores.set(name,new Map()),close(){},transaction(){let pending=0,ended=false;const tx={abort(){ended=true;tx.onabort?.();},objectStore(name){const store=stores.get(name);const run=action=>{pending++;const req={};setImmediate(()=>{if(ended)return;req.result=action();req.onsuccess?.();pending--;if(!pending)setImmediate(()=>{if(!pending&&!ended){ended=true;tx.oncomplete?.();}});});return req;};return {get:key=>run(()=>store.get(key)),getAll:()=>run(()=>[...store.values()]),put:(value,key)=>run(()=>store.set(key,value)),delete:key=>run(()=>store.delete(key))};}};return tx;}};if(!stores.size)request.onupgradeneeded?.();request.onsuccess?.();});return request;}};return sourceModule('src/features/publishing/firstProjectDraft.ts',{}, {indexedDB,File,Blob});}
const record=(id,stage)=>({version:1,accountId:'account',profileId:'profile',draft:{id,profileId:'profile',categoryId:'c',createdAt:'2026-10-01'},updatedAt:'2026-10-02',metadata:{title:id,summary:''},location:'',stage,media:[{id:'file',order:0,family:'image',fileName:'work.png',mimeType:'image/png',file:new File(['art'], 'work.png',{type:'image/png'}),previewUrl:'blob:temporary',isCover:true}],persisted:[],attachments:[]});
test('per-draft checkpoints preserve independent files and exact steps across recovery',async()=>{const db=fixture();await db.saveFirstProjectDraft(record('one','details'),'one');await db.saveFirstProjectDraft(record('two','review'),'two');const first=await db.readFirstProjectDraft('account','profile','one'),second=await db.readFirstProjectDraft('account','profile','two');assert.equal(first.stage,'details');assert.equal(second.stage,'review');assert.equal(await second.media[0].file.text(),'art');assert.equal(second.media[0].previewUrl,null);assert.equal((await db.listDeviceDrafts('account','profile')).length,2);assert.equal((await db.listDeviceDrafts('other','profile')).length,0);assert.equal(await db.readFirstProjectDraft('other','profile','one'),null);});
test('clearing a checkpoint removes its matching legacy alias without deleting another draft',async()=>{const db=fixture();await db.saveFirstProjectDraft(record('one','files'));await db.saveFirstProjectDraft(record('one','details'),'one');await db.saveFirstProjectDraft(record('two','review'),'two');await db.clearDraftWorkspace('account','profile','one');assert.equal(await db.readFirstProjectDraft('account','profile'),null);assert.equal(await db.readFirstProjectDraft('account','profile','one'),null);assert.equal((await db.readFirstProjectDraft('account','profile','two')).stage,'review');});

test('discard cleans persisted uploads first, retains recoverable files on failure, and refuses committed work',async()=>{const db=fixture(),calls=[];const saved={...record('one','review'),persisted:[{objectId:'o1',storagePath:'path1'},{objectId:'o2',storagePath:'path2'}],attachments:[{id:'o1'},{id:'o2'}]};await db.saveFirstProjectDraft(saved,'one');let fail=true;const services={projects:{getDraft:async()=>saved.draft,discardDraft:async()=>calls.push('discard')},media:{deleteMedia:async id=>{calls.push(id);if(id==='o2'&&fail)throw Error('network');}}};const {discardStudioDraft}=sourceModule('src/features/studio/discardStudioDraft.ts',{'../publishing/firstProjectDraft':db});await assert.rejects(discardStudioDraft(services,'account','profile','one'),/network/);assert.deepEqual(calls,['o1','o2']);assert.equal((await db.readFirstProjectDraft('account','profile','one')).persisted.length,1);fail=false;await discardStudioDraft(services,'account','profile','one');assert.deepEqual(calls,['o1','o2','o2','discard']);assert.equal(await db.readFirstProjectDraft('account','profile','one'),null);await db.saveFirstProjectDraft({...saved,draft:{...saved.draft,id:'committed'},committed:{projectId:'published'}},'committed');await assert.rejects(discardStudioDraft(services,'account','profile','committed'),/published/);assert.equal(calls.length,4);});

test('reopening a checkpoint does not count temporary URL restoration as another edit',()=>{const db=fixture(),saved=record('one','details');const {metadata,location,stage,media,persisted,attachments,committed}=saved;const content={metadata,location,stage,media,persisted,attachments,committed};assert.equal(db.draftWorkspaceFingerprint(content),db.draftWorkspaceFingerprint({...content,media:media.map(item=>({...item,previewUrl:null}))}));assert.notEqual(db.draftWorkspaceFingerprint(content),db.draftWorkspaceFingerprint({...content,stage:'review'}));});

test('discarding a pending local draft clears only its account-scoped device files and never calls server or Storage',async()=>{
 const db=fixture(),pending={...record('pending','files'),draft:{...record('pending','files').draft,categoryId:'',localOnly:true}};
 await db.saveFirstProjectDraft(pending,'pending');await db.saveFirstProjectDraft(record('other','files'),'other');
 const forbidden=()=>assert.fail('Pending local work has no server draft or uploaded media.');
 const services={projects:{getDraft:forbidden,discardDraft:forbidden},media:{deleteMedia:forbidden}};
 const {discardStudioDraft}=sourceModule('src/features/studio/discardStudioDraft.ts',{'../publishing/firstProjectDraft':db});
 await discardStudioDraft(services,'account','profile','pending');
 assert.equal(await db.readFirstProjectDraft('account','profile','pending'),null);
 assert.equal((await db.readFirstProjectDraft('account','profile','other')).draft.id,'other');
});

test('malformed pending records with possible persisted media are retained without server cleanup',async()=>{
 const db=fixture(),pending={...record('pending-unsafe','files'),draft:{...record('pending-unsafe','files').draft,categoryId:'',localOnly:true},persisted:[{objectId:'stored',storagePath:'path'}]};
 await db.saveFirstProjectDraft(pending,'pending-unsafe');
 const forbidden=()=>assert.fail('Malformed local markers cannot authorize server work.');
 const {discardStudioDraft}=sourceModule('src/features/studio/discardStudioDraft.ts',{'../publishing/firstProjectDraft':db});
 await assert.rejects(discardStudioDraft({projects:{getDraft:forbidden,discardDraft:forbidden},media:{deleteMedia:forbidden}},'account','profile','pending-unsafe'),/safely removed/);
 assert.equal((await db.readFirstProjectDraft('account','profile','pending-unsafe')).persisted.length,1);
});

test('local-only discard opts in to preserving the editable workspace after a failed device clear',async()=>{
 const pending={...record('pending-retry','files'),draft:{...record('pending-retry','files').draft,categoryId:'',localOnly:true}},calls=[];
 let saved=pending;
 const local={readFirstProjectDraft:async()=>saved,clearDraftWorkspace:async(...args)=>{calls.push(args);if(calls.length===1)throw Error('Device storage failed');saved=null;}};
 const forbidden=()=>assert.fail('A local-only retry cannot contact the server or Storage.');
 const services={projects:{getDraft:forbidden,discardDraft:forbidden},media:{deleteMedia:forbidden}};
 const {discardStudioDraft}=sourceModule('src/features/studio/discardStudioDraft.ts',{'../publishing/firstProjectDraft':local});
 await assert.rejects(discardStudioDraft(services,'account','profile','pending-retry'),/Device storage failed/);
 assert.equal(saved,pending);await discardStudioDraft(services,'account','profile','pending-retry');
 assert.equal(saved,null);assert.deepEqual(calls,[['account','profile','pending-retry',true],['account','profile','pending-retry',true]]);
});
