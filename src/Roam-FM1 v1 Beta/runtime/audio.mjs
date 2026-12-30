// SPDX-License-Identifier: GPL-3.0-only
import {createRequire} from 'node:module';
import {readdirSync,existsSync,readFileSync,writeFileSync,renameSync} from 'node:fs';
import {candidate} from './input.mjs';
let send,active=false,next=0,last='';
function log(s){if(s!==last)console.log(last=s)}
const profiles=['stable','fast','balanced'];
let profile=({24:1,46:2,65:0})[process.env.RFM1_LATENCY_MS]??2;
let saveError=false;
export function latencyMs(){return [65,24,46][profile]}
export function cycleLatency(){
    profile=(profile+1)%3;
    try{
        writeFileSync('./mode.tmp',profiles[profile]+'\n');
        renameSync('./mode.tmp','./mode.txt');
        saveError=false;
    }catch(e){saveError=true;console.log('Latency save failed',e.code)}
    console.log('Audio latency',profiles[profile],latencyMs());
}
const choices=['Both','Brick only','Audio USB'];
let mode=existsSync('./brick-only.txt')?1:0;
try{
    const label=readFileSync('./audio-output.txt','utf8').trim();
    const saved=label==='FM-1 only'?2:choices.indexOf(label);
    if(saved>=0)mode=saved;
}catch{}
let unsaved=false;
export function cycleAudio(live){
    mode=(mode+1)%3;
    if(mode===1)closeMirror();
    else if(live){next=0;audioScan(performance.now());}
    try{
        writeFileSync('./audio-output.tmp',choices[mode]+'\n');
        renameSync('./audio-output.tmp','./audio-output.txt');
        unsaved=false;
    }catch(e){unsaved=true;console.log('Audio preference not saved',e.message)}
    console.log('Audio output',choices[mode]);
}
export function audioState(live){
    return mode+(live&&mode!==1&&!active?4:0)+((unsaved||saveError)?8:0)+(profile<<4);
}
export function muteBrick(){return mode===2&&!!active;}
{
    try{send=createRequire(import.meta.url)('./mirror.node')}
    catch(e){log('USB audio disabled '+e.message)}
}
let wide=false,short=false;
function read(path){try{return readFileSync(path,'utf8').trim()}catch{return ''}}
// Keep MIDI discovery independent. Only real playback endpoints qualify.
export function outputs(ports,root='/proc/asound'){
    const cards=read(root+'/cards').split('\n');
    const fm=new Set(ports.filter(p=>candidate(p,root)).map(p=>Number(p.match(/C(\d+)/)[1])));
    const list=[];
    for(const node of ports){
        const m=/^pcmC(\d+)D(\d+)p$/.exec(node);
        if(!m)continue;
        const card=Number(m[1]),device=Number(m[2]),dir=root+'/card'+card;
        const line=cards.find(l=>parseInt(l,10)===card)||'';
        const id=read(dir+'/id');
        const usb=read(dir+'/usbid')||read(dir+'/usbbus')||/USB-Audio/i.test(line);
        if(!usb&&!fm.has(card))continue;
        const name=line.split(' - ').slice(1).join(' - ')||id||'USB';
        const priority=fm.has(card)?0:/iRig Keys 2 Mini/i.test(name)?1:2;
        list.push({node,card,device,name,priority});
    }
    return list.sort((a,b)=>a.priority-b.priority||a.card-b.card||a.device-b.device);
}
export function audioScan(now,vox=wide,low=short){
    const changed=wide!==vox||short!==low;short=low;
    wide=vox;
    if(mode===1||!send||(!changed&&now<next))return;
    next=now+3000;
    try{
        const ports=readdirSync('/dev/snd');
        const dest=outputs(ports)[0];
        const key=dest&&dest.node+' '+dest.name;
        if(active&&(active!==key||changed)){send();active=false;last='';}
        if(active)return;
        if(!dest){log('Brick fallback. No USB playback endpoint. '+ports.filter(p=>p.endsWith('p')).join(' '));return;}
        const suffix=dest.card+','+dest.device;
        const formats=dest.priority===1?['hw:','plughw:']:['plughw:','hw:'];
        for(const format of formats){
            const pcm=format+suffix;
            if(send((wide?'wide:':short?'low:':'')+pcm)===0){
                active=key;log('USB ready '+key+' '+pcm+' output '+choices[mode]);return;
            }
        }
        log('Brick fallback. Cannot open '+key+', retrying');
    }catch(e){if(active)closeMirror();next=now+3000;log('USB audio scan '+e.message)}
}
export function mirror(pcm){
    if(active&&send(pcm)<0){
        send();active=false;next=performance.now()+1200;log('USB write failed. Brick fallback');
    }
}
export function closeMirror(){if(active)send();active=false;next=0;last='';}
