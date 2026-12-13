import fs from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {collect} from './collect_free_catalog.mjs';
import {validateCatalogue} from './validate_catalogue.mjs';
import {PROVIDERS,rtlUnavailable} from './free_catalog.mjs';

import {readResponse} from './network.mjs';
const SITE='https://freier-filmabend.jens-jung95.chatgpt.site';
async function jsonResponse(url,options={},limit=4500000){
  const write=options.method==='POST';
  const label=write?'Upload':new URL(url).origin===SITE?new URL(url).pathname:'GitHub-Identität';
  const bytes=await readResponse(url,options,limit,{label,attempts:write?1:3,timeout:60000});
  try{return JSON.parse(bytes);}catch{throw Error(label+' liefert kein gültiges JSON.');}
}

async function main(){
  if(process.env.GITHUB_REPOSITORY!=='Tschenso/freier-filmabend'||process.env.GITHUB_REF!=='refs/heads/main'||!['schedule','workflow_dispatch'].includes(process.env.GITHUB_EVENT_NAME))throw Error('Only the configured GitHub workflow may upload.');
  const previous=await jsonResponse(SITE+'/api/catalogue');validateCatalogue(previous);
  const day=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Berlin',year:'numeric',month:'2-digit',day:'2-digit'});
  const current=await jsonResponse(SITE+'/api/status');
  const stamp=Date.parse(previous.fetchedAt);
  if(current.status!=='passed'||!['cloud','initial-snapshot'].includes(current.storage)||current.updatedAt!==previous.fetchedAt||current.titles!==previous.records.length||stamp>Date.now())throw Error('Unclear public catalogue state');
  if(current.storage==='cloud'&&day.format(stamp)===day.format(Date.now())){
    console.log('Bereits aktuell, kein Upload.');
    if(process.env.GITHUB_STEP_SUMMARY)await fs.appendFile(process.env.GITHUB_STEP_SUMMARY,'Bereits aktuell, kein Upload.\n');
    return;
  }
  const next=await collect({persist:false,previousRecords:previous.records});validateCatalogue(next);
  if(next.records.length<100||next.records.length>5000||next.records.length<previous.records.length*.6)throw Error('Unexpected catalogue loss; no upload.');
  const body=JSON.stringify(next);if(Buffer.byteLength(body)>4500000)throw Error('Catalogue too large; no upload.');
  const oidcURL=new URL(process.env.ACTIONS_ID_TOKEN_REQUEST_URL);
  if(oidcURL.protocol!=='https:'||!oidcURL.hostname.endsWith('.actions.githubusercontent.com'))throw Error('Unexpected GitHub identity endpoint.');
  oidcURL.searchParams.set('audience',SITE);
  const {value:token}=await jsonResponse(oidcURL,{headers:{authorization:'Bearer '+process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN}},20000);
  if(typeof token!=='string'||token.length>16000)throw Error('Missing GitHub identity.');
  const hash=createHash('sha256').update(body).digest('hex');
  try {
    const uploaded=await jsonResponse(SITE+'/api/catalogue',{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+token},body});
    if(uploaded.dataSHA256!==hash)throw Error('Upload hash mismatch.');
  } catch(error) {
    if(!error.transient)throw error;
    const stored=await jsonResponse(SITE+'/api/catalogue');
    if(createHash('sha256').update(JSON.stringify(stored)).digest('hex')!==hash)throw error;
    console.warn('Uploadantwort ausgeblieben, gespeicherter Hash bestätigt.');
  }
  const status=await jsonResponse(SITE+'/api/status');
  const counts=Object.fromEntries(Object.keys(PROVIDERS).map(id=>[id,next.records.filter(record=>record.provider===id).length]));
  const unavailable=rtlUnavailable(next);
  if(status.storage!=='cloud'||status.updatedAt!==next.fetchedAt||status.titles!==next.records.length||Object.keys(status.providers??{}).length!==Object.keys(counts).length||Object.keys(counts).some(id=>status.providers[id]!==counts[id])||(status.providerAvailability?.rtl==='temporarily-unavailable')!==unavailable)throw Error('Public readback mismatch.');
  console.log(JSON.stringify({status:'passed',site:SITE,...status,dataSHA256:hash},null,2));
  if(process.env.GITHUB_STEP_SUMMARY)await fs.appendFile(process.env.GITHUB_STEP_SUMMARY,'### Online-Katalog geprüft\n\nDatenstand: '+status.updatedAt+' · '+status.titles+' Titel · '+(unavailable?'sieben Anbieter; RTL+ Free vorübergehend ohne Filme/Dokus':'alle acht Anbieter')+'. Upload-Hash und öffentlicher Readback stimmen überein.\n');
}
main().catch(error=>{console.error('Update fehlgeschlagen. '+error.message);process.exitCode=1;});
