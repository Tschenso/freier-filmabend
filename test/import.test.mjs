import test from 'node:test';
import assert from 'node:assert/strict';
import {readResponse} from '../src/network.mjs';
import {normalizeMediathek,safeDirectUrl,matchesRecord,buildQuery} from '../src/free_catalog.mjs';
import {parsePreviewMetadata} from '../src/free_preview_metadata.mjs';
const endpoint='https://example.org/api?secret=hidden';
const pause=async()=>{};
test('Temporary network error and 503 recover on the third attempt',async()=>{
  let n=0;
  const bytes=await readResponse(endpoint,{method:'POST'},10,{pause,request:async()=>{
    n++;
    if(n===1)throw new TypeError('fetch failed',{cause:{code:'ECONNRESET'}});
    return n===2?new Response(null,{status:503}):new Response('ok');
  }});
  assert.equal(bytes.toString(),'ok');assert.equal(n,3);
});
test('Do not repeat upload, rejected read, excessive retry-after or invalid payload',async()=>{
  for(const [status,attempts,delay] of [[503,1,0],[404,3,0],[429,3,120],[200,3,0]]){
    let n=0;
    await assert.rejects(readResponse(endpoint,{},2,{pause,attempts,request:async()=>{
      n++;return new Response('123',{status,headers:{'retry-after':String(delay)}});
    }}),e=>e.message.includes('example.org')&&!e.message.includes('hidden'));
    assert.equal(n,1);
  }
});
test('A persistent timeout ends with its source and attempt number',async()=>{
  await assert.rejects(readResponse(endpoint,{},5,{pause,label:'arte/film',request:async()=>{throw new DOMException('timeout','TimeoutError')}}),/arte\/film \(example.org\), Versuch 3: TimeoutError/);
});
test('3sat only accepts official title pages, retains explicit age and German end of day',()=>{
  const url='https://www.3sat.de/film/spielfilm/beispiel-100.html',now='2026-12-13T11:00:00Z';
  const record=normalizeMediathek({url_website:url,channel:'3Sat',topic:'Spielfilm',title:'Beispiel',duration:4500},now);
  assert.equal(record.provider,'3sat');
  assert(buildQuery({provider:'3sat'}).queries.some(q=>q.query==='3Sat'));
  for(const other of [url+'.mp4',url.replace('.de/','.de.example.org/'),'https://www.3sat.de/film'])assert.equal(safeDirectUrl('3sat',other),null);
  const html='<meta property="og:title" content="Beispiel"><dt>Verfügbar bis: </dt><dd>bis 09.01.2027</dd><dt>FSK </dt><dd>FSK 16</dd>';
  const data=parsePreviewMetadata(html,record,url,now);
  assert.equal(data.age,16);assert.equal(data.expiresAt,Date.parse('2027-01-09T23:00:00Z'));
  assert.equal(matchesRecord({...record,...data},{},data.expiresAt),false);
  assert.equal(parsePreviewMetadata(html.replace('Beispiel','Andere'),record,url,now).age,undefined);
});
