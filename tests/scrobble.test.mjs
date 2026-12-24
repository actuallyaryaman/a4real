import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {createMusicService} from '../workers/now-playing.mjs';

function setup(){
  const db=new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('../workers/music.sql',import.meta.url),'utf8'));
  const env={SCROBBLE_TOKEN:crypto.randomUUID(),MUSIC_DB:{prepare(sql){
    const stmt=db.prepare(sql);
    return {bind:(...args)=>({first:()=>stmt.get(...args),run:()=>stmt.run(...args)})};
  }}};
  let time=1800000000000;
  const worker=createMusicService({now:()=>time,appleMusicLookup:false,artworkFallback:false,
    fetchImpl:()=>assert.fail('Unexpected remote lookup')});
  const req=(path,options)=>worker.fetch(new Request('https://example.org'+path,options),env);
  const send=(type,payload,token=env.SCROBBLE_TOKEN,path='/1/submit-listens?return_msid=true')=>
    req(path,{method:'POST',headers:{authorization:'token '+token,'content-type':'application/json'},
      body:JSON.stringify({listen_type:type,payload})});
  return {db,env,req,send,tick:ms=>time+=ms,read:async()=> (await req('/api/now-playing')).json()};
}
const row=(track_name,listened_at,duration_ms=120000)=>({listened_at,track_metadata:{
  track_name,artist_name:'東京 & Co',release_name:'Album',additional_info:{duration_ms,media_player:'private'}}});

test('Pano validation, auth, malformed requests and limits',async()=>{
  const {req,send,env,read}=setup();
  const validate='/1/validate-token';
  assert.equal((await req(validate+'?token=ignored')).status,401);
  const r=await req(validate,{headers:{authorization:'Token '+env.SCROBBLE_TOKEN}});
  assert.equal((await r.json()).user_name,'listener');
  assert.equal((await send('playing_now',[row('song')],'bad')).status,401);
  assert.equal((await send('single',[row('missing date')])).status,400);
  assert.equal((await send('playing_now',[row('wrong',1800000000)])).status,400);
  assert.equal((await send('import',[row('future',1900000000)])).status,400);
  assert.equal((await send('import',[row('x'.repeat(600000))])).status,413);
  assert.equal((await read()).status,'empty');
});
test('expiry, skips, backfill, duplicate events and two-row storage',async()=>{
  const {db,send,read,tick}=setup();
  assert.deepEqual(await (await send('playing_now',[row('one')])).json(),{status:'ok'});
  tick(1000);
  await send('playing_now',[row('two')]);
  await send('single',[row('one',1800000000)]);
  await send('import',[row('old',1799999900),row('older',1799999800)]);
  await send('single',[row('duplicate',1800000000)]);
  const live=await read();
  assert.equal(live.status,'playing');
  assert.equal(live.track.title,'two');
  assert.equal(Date.parse(live.expiresAt),1800000121000);
  assert(!JSON.stringify(live).includes('private'));
  tick(120000);
  assert.equal((await read()).status,'recent');
  assert.equal((await read()).track.title,'one');
  assert.equal(db.prepare('select count(*) n from music_state').get().n,2);
});
test('stop, missing duration, SVG escaping and no stale live status',async()=>{
  const {req,send,read,tick}=setup();
  await send('playing_now',[row('<script>',undefined,null)]);
  const svg=await req('/api/now-playing.svg');
  assert.equal(svg.headers.get('cache-control'),'no-store');
  const body=await svg.text();
  assert(body.includes('&lt;script&gt;')&&!body.includes('Last.fm'));
  tick(90000);
  assert.equal((await read()).status,'empty');
  await send('playing_now',[row('another')]);
  await send(null,[],undefined,'/1/playing-now/delete');
  assert.equal((await read()).status,'empty');
});
test('unsorted offline batch selects latest without claiming it is playing', async()=>{
  const {send,read,tick}=setup();
  await send('playing_now',[row('earlier')]);
  tick(40000);
  await send('import',[row('newest',1800000030),row('older',1799999999)]);
  const data=await read();
  assert.equal(data.status,'recent');
  assert.equal(data.track.title,'newest');
});
