// SPDX-License-Identifier: GPL-3.0-only
import {createRequire} from 'node:module';
import {readFileSync,readdirSync,writeFileSync,renameSync} from 'node:fs';
let db=0,quick=false,dirty=false,clipUntil=0,rawUntil=0;
try{
    const v=JSON.parse(readFileSync('mic-settings.json','utf8'));
    if(Number.isInteger(v.db)&&v.db>=-24&&v.db<=24)db=v.db;
    quick=v.quick===true;
}catch{}
let scale=10**(db/20);
export const fastMic=()=>quick;
export function gainKey(key){
    if(key===4)quick=!quick;
    else db=key===8?0:Math.min(24,Math.max(-24,db+(key===512?1:-1)));
    scale=10**(db/20);dirty=true;clipUntil=rawUntil=0;
}
function save(){
    if(!dirty)return;
    try{writeFileSync('mic-settings.tmp',JSON.stringify({db,quick}));renameSync('mic-settings.tmp','mic-settings.json');dirty=false;}
    catch(e){console.log('Mic preferences not saved',e.message)}
}
export function gainText(){
    const now=performance.now();
    return 'Mic gain   '+(db>0?'+':'')+db+' dB    /    '+(now<rawUntil?'INPUT CLIP':now<clipUntil?'CLIP':quick?'Fast (experimental)':'Stable');
}
function onboard(){
    for(const f of readdirSync('/proc/asound')){
        const match=/^card(\d+)$/.exec(f);
        if(match&&readFileSync('/proc/asound/'+f+'/id','utf8').trim().toLowerCase()==='audiocodec')return Number(match[1]);
    }
    throw Error('Onboard audiocodec not found');
}
export function microphone(engine,device=onboard){
    const raw=new Int16Array(128),mono=new Float32Array(128);
    let read,on=false,failed=false,peak=0,level=0,count=0;
    function close(){
        save();
        if(on){log();engine?.audioIn(false);read();console.log('Mic off',engine?engine.audioInStats():'library test');}
        on=false;peak=level=count=0;
    }
    function toggle(){
        if(on){close();return}
        try{
            read??=createRequire(import.meta.url)('./mic.node');
            if(read(device())!==1)throw Error('ALSA capture unavailable');
            engine?.audioIn(true,1024/44100);on=true;failed=false;
            console.log('Brick microphone enabled');
        }catch(e){if(read)read();failed=true;console.log('Mic error',e.message)}
    }
    function feed(){
        if(!on)return;
        const n=read(raw);
        if(n<0){close();failed=true;return}
        let p=0,high=0;
        for(let i=0;i<128;i++){const x=i<n?raw[i]/32768:0;high=Math.max(high,Math.abs(x));mono[i]=Math.max(-1,Math.min(1,x*scale));p=Math.max(p,Math.abs(mono[i]))}
        if(high>=.999)rawUntil=performance.now()+700;
        if(p>=.999)clipUntil=performance.now()+700;
        level=Math.max(level*.97,p);peak=Math.max(peak,p);count+=n;
        engine?.audioInput(mono,mono);return n;
    }
    function log(){
        if(!on)return;
        console.log('Mic frames',count,'peak',peak.toFixed(5),engine?'engine input':'library test',engine?JSON.stringify(engine.audioInStats()):'');
        peak=count=0;
    }
    let last=0,report=0;
    function test(){
        if(!on)return;
        const now=performance.now();
        const blocks=Math.min(32,Math.floor((now-last)*44.1/128));
        if(blocks<1)return;
        last=blocks===32?now:last+blocks*128/44.1;
        for(let i=0;i<blocks&&on;i++)if(!feed())break;
        if(now>report&&on){log();report=now+2000;}
    }
    return {test,format:()=>on?read('format'):'',toggle,feed,close,log,state:()=>failed?-1:on?2:1,level:()=>Math.round(100*Math.sqrt(level))};
}
