// SPDX-License-Identifier: GPL-3.0-only
import {createHash,randomUUID} from 'node:crypto';
import {readFile,writeFile,rename,unlink,mkdir,copyFile,lstat,constants} from 'node:fs/promises';
import {parentPort,workerData} from 'node:worker_threads';
import {inspect} from './engines/rfm1/engine.js';
const gh='https://api.github.com/repos/Quixotic7/RemoteFM1FW/releases/latest',site='https://remotefm1.com/catalog.json';
const sha=b=>createHash('sha256').update(b).digest('hex');
const allowed=['github.com','api.github.com','release-assets.githubusercontent.com','objects.githubusercontent.com','remotefm1.com','www.remotefm1.com'];
function safe(s){
    const u=new URL(s);
    if(u.protocol!=='https:'||!allowed.includes(u.hostname)||u.username||u.password||u.port)throw Error('Unexpected source');
    return u;
}
export function entry(file,url,size,digest){
    try{
        const u=safe(url);
        if(u.hostname==='github.com'&&!u.pathname.startsWith('/Quixotic7/RemoteFM1FW/releases/download/'))return;
        if(!['github.com','remotefm1.com','www.remotefm1.com'].includes(u.hostname))return;
        if(typeof file!=='string'||!/^([A-Za-z0-9_][A-Za-z0-9_+.]{0,80})-([a-zA-Z0-9_.+-]{1,90})\.rfm1$/.test(file)||decodeURIComponent(u.pathname.split('/').pop())!==file)return;
        const hash=String(digest).toLowerCase().replace(/^sha256:/,'');
        if(!/^[a-f0-9]{64}$/.test(hash)||!Number.isSafeInteger(size)||size<=0||size>67108864)return;
        return {file,id:file.split('-')[0].toLowerCase(),version:file.slice(file.indexOf('-')+1,-5),url:u.href,size,hash};
    }catch{}
}
export function parse(json){
    let out=[];
    for(const a of json.assets||[])out.push(entry(a.name,a.browser_download_url,a.size,a.digest));
    for(const item of json.firmwares||[]){
        const a=item.rfm1;if(!a)continue;
        try{const u=new URL(a.url||a.file,site);out.push(entry(decodeURIComponent(u.pathname.split('/').pop()),u.href,a.size,a.sha256));}catch{}
    }
    return out.filter(Boolean);
}
export function valid(rows){return rows.map(a=>entry(a.file,a.url,a.size,a.hash)).filter(Boolean)}
async function get(url,limit,ms){
    const signal=AbortSignal.timeout(ms);
    for(let i=0;i<6;i++){
        const r=await fetch(safe(url),{redirect:'manual',signal,headers:{'User-Agent':'Roam-FM1/1.0-beta'}});
        if([301,302,303,307,308].includes(r.status)){
            await r.body?.cancel();url=new URL(r.headers.get('location'),url).href;continue;
        }
        if(!r.ok){await r.body?.cancel();throw Error('HTTP '+r.status)}
        let n=0,parts=[];
        for await(const b of r.body){
            n+=b.length;if(n>limit)throw Error('Size mismatch');
            parts.push(b);
        }
        return Buffer.concat(parts);
    }
    throw Error('Too many redirects');
}
async function atomic(path,bytes){
    const tmp=path+'.'+randomUUID()+'.part';
    try{await writeFile(tmp,bytes,{flag:'wx'});await rename(tmp,path)}
    finally{await unlink(tmp).catch(()=>{})}
}
async function existing(path){
    return lstat(path).catch(e=>{if(e.code!=='ENOENT')throw e});
}
export async function install(a,b,previous=[]){
    const row=entry(a.file,a.url,a.size,a.hash);
    if(!row||b.length!==row.size||sha(b)!==row.hash)throw Error('Integrity check failed');
    const info=inspect(b);
    if(info.needs.length||!WebAssembly.validate(b))throw Error('Unsupported firmware');
    await mkdir('firmwares',{recursive:true});
    const dest='firmwares/'+row.file;
    const tmp='firmwares/.'+randomUUID()+'.part';
    const archived=[];
    async function archive(file){
        if(!/^[a-zA-Z0-9_+.][a-zA-Z0-9_.+-]*[.]rfm1$/.test(file)||file.startsWith('.')||file.split('-')[0].toLowerCase()!==row.id)throw Error('Invalid previous filename');
        const src='firmwares/'+file,st=await existing(src);
        if(!st)return;
        if(!st.isFile())throw Error('Destination unavailable');
        const backup='firmwares/.'+randomUUID()+'.part';
        await rename(src,backup);
        archived.push({file,src,backup});
    }
    let published=false;
    try{
        await writeFile(tmp,b,{flag:'wx'});
        await archive(row.file);
        await rename(tmp,dest);published=true;
        for(const file of previous)if(file.toLowerCase()!==row.file.toLowerCase())await archive(file);
        // Commit first. A cleanup error must never undo a successful update.
        for(const x of archived)await unlink(x.backup).catch(e=>console.warn('Temporary file cleanup',x.backup,e.code));
        return archived.map(x=>x.file);
    }catch(e){
        if(published)await unlink(dest);
        for(const x of archived.reverse())await rename(x.backup,x.src);
        throw e;
    }finally{await unlink(tmp).catch(()=>{})}
}
async function run(){
    if(workerData.action==='get'){
        const a=workerData.row;
        const archived=await install(a,await get(a.url,a.size,60000),workerData.previous);
        return {file:a.file,archived};
    }
    const feeds=await Promise.allSettled([gh,site].map(async url=>{
        const rows=parse(JSON.parse((await get(url,12582912,14000)).toString()));
        if(!rows.length)throw Error('Empty feed');return rows;
    }));
    const byId=new Map();
    for(const f of feeds)if(f.value)for(const a of f.value)if(!byId.has(a.id))byId.set(a.id,a);
    for(const f of feeds)if(f.reason)console.log('Cloud source',f.reason.message,f.reason.cause?.code);
    if(!byId.size)throw feeds[0].reason;
    const rows=[...byId.values()];
    const data={rows,date:new Date().toISOString().slice(11,16)+' UTC',partial:feeds.some(f=>f.reason)};

    data.changed=[];
    const local=new Set(workerData.local);
    let known={};
    try{known=JSON.parse(await readFile('cloud-digests.json','utf8'))}catch{}
    const digests={};
    for(const a of rows){
        if(!local.has(a.file))continue;
        try{
            const path='firmwares/'+a.file,st=await lstat(path);
            if(!st.isFile()||st.size!==a.size){data.changed.push(a.file);continue}
            const key=st.size+'-'+st.mtimeMs;
            const hash=known[a.file]?.key===key?known[a.file].hash:sha(await readFile(path));
            digests[a.file]={key,hash};
            if(hash!==a.hash)data.changed.push(a.file);
        }catch{}
    }
    try{await atomic('cloud-digests.json',JSON.stringify(digests))}catch{}
    return data;
}
if(parentPort&&workerData?.cloud)run().then(data=>parentPort.postMessage(data)).catch(e=>{
    console.error('Cloud',e.message,e.cause?.code);
    parentPort.postMessage({error:String(e.cause?.code||e.message).slice(0,38)});
});
