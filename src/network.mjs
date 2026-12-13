// Only retry idempotent metadata reads (including index searches), never uploads.
export async function readResponse(url,options,limit,{label,attempts=3,timeout=18000,request=fetch,
  pause=ms=>new Promise(resolve=>setTimeout(resolve,ms))}={}) {
  const host=new URL(url).hostname;
  for(let n=1;n<=attempts;n++) {
    let delay=1000*2**(n-1)+Math.floor(Math.random()*500);
    try {
      const response=await request(url,{...options,redirect:'error',signal:AbortSignal.timeout(timeout)});
      if(!response.ok) {
        const after=response.headers.get('retry-after');
        if(after) delay=Math.max(delay,(/^\d+$/.test(after)?Number(after)*1000:Date.parse(after)-Date.now())||0);
        await response.body?.cancel().catch(()=>{});
        throw Object.assign(Error('HTTP '+response.status),{status:response.status});
      }
      const reader=response.body.getReader(),parts=[];let bytes=0;
      try {
        if(Number(response.headers.get('content-length'))>limit)throw Error('Response too large');
        for(;;) {
          const {done,value}=await reader.read();if(done)break;
          bytes+=value.byteLength;if(bytes>limit)throw Error('Response too large');
          parts.push(Buffer.from(value));
        }
      } finally {await reader.cancel().catch(()=>{});}
      return Buffer.concat(parts);
    } catch(e) {
      const code=e.cause?.code||(typeof e.code==='string'?e.code:e.name);
      const transient=[408,425,429,500,502,503,504].includes(e.status) ||
        /^(TimeoutError|EAI_AGAIN|ENOTFOUND|ECONNRESET|ETIMEDOUT|ECONNREFUSED|EPIPE|EHOSTUNREACH|ENETUNREACH|UND_ERR_(CONNECT_TIMEOUT|BODY_TIMEOUT|HEADERS_TIMEOUT|SOCKET))$/.test(code) ||
        (e.message==='fetch failed'&&!e.cause);
      const reason=e.status||e.message==='Response too large'?e.message:String(code).replace(/[^a-zA-Z0-9_]/g,'').slice(0,48);
      const message=(label||'Metadaten')+' ('+host+'), Versuch '+n+': '+reason;
      if(!transient||n>=attempts||delay>30000)throw Object.assign(Error(message),{transient});
      console.warn(message+' – erneuter Abruf');await pause(delay);
    }
  }
}
