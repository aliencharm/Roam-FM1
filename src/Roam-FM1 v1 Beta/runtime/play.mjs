// SPDX-License-Identifier: GPL-3.0-only
import {microphone,fastMic} from "./microphone.mjs";
import {uptime} from "node:os";
import {Library} from "./library.mjs";
import {audioScan,mirror,closeMirror,cycleAudio,audioState,muteBrick,latencyMs} from "./audio.mjs";
import { Controls,rows,knobs,printed,navigate } from "./controls.mjs";
import { midiInput } from "./input.mjs";
import { createRequire } from "node:module";
import { readFile, writeFile, rename } from "node:fs/promises";
import { basename } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { createEngine } from "./engines/rfm1/engine.js";

const bridge = createRequire(import.meta.url)("./panel.node");
import { readdir, stat } from "node:fs/promises";
const preferred=process.argv[2]||"offworld-0.7.0.rfm1";

    const files=new Map();
    for(const dir of ["./firmwares"]){
        let entries;
        try{entries=await readdir(dir,{withFileTypes:true});}catch{continue;}
        for(const entry of entries){
            const name=entry.name;
            if(!entry.isFile()||name.startsWith(".")||!name.endsWith(".rfm1")||files.has(name))continue;
            const path=dir+"/"+name;
            if((await stat(path)).size>0)files.set(name,path);
        }
    }
const names=[...files.keys()].sort((a,b)=>a.toLowerCase().localeCompare(b.toLowerCase(),"en"));
const library=new Library(files,names,bridge);
for(const [name,path] of files)console.log("Firmware",name,"from",path);
const pad=bridge.start();
const events=new Int32Array(128);
const config="./middle7.json";
let pair=[],stopping=false;
process.once("SIGTERM",()=>{stopping=true;});
process.once("SIGINT",()=>{stopping=true;});
function eligible(id){
    return Number.isInteger(id)&&id>0&&id<1536&&![6,7,8,9,10,11,12,13,15,16].includes(id);
}
async function learn(){
    try{
        const saved=JSON.parse(await readFile(config,"utf8"));
        if(Array.isArray(saved)&&saved.length===2&&saved.every(eligible)&&saved[0]!==saved[1]){pair=saved;return;}
    }catch{}
    bridge.input(events);
    while(pair.length<2&&!stopping){
        bridge.notice("Firmware switching   /   "+(pair.length+1)+" of 2",
          pair.length?"Press the right middle button":"Press the left middle button",
          pair.length?"R3   /   Open list      B   /   Skip":"L3   /   Open list      B   /   Skip");
        while(!stopping){
            await sleep(12);
            const mask=bridge.input(events),id=events[2];
            if(mask&4096){stopping=true;return;}
            if(mask&2){pair=[];while(!stopping&&(bridge.input(events)&2))await sleep(12);return;}
            if(eligible(id)&&!pair.includes(id)){
                pair.push(id);
                break;
            }
        }
    }
    if(!stopping)await writeFile(config,JSON.stringify(pair)).catch(e=>console.log("Mapping not saved",e.code));
}
let index=Math.max(0,names.indexOf(preferred));
let remembered='';
if(!process.env.RFM1_SMOKE_MS){
    try{remembered=(await readFile('last-loaded.txt','utf8')).trim()}catch{}
    const exact=names.indexOf(remembered);
    const family=names.findIndex(n=>n.split('-')[0]===remembered.split('-')[0]);
    if(exact>=0||family>=0)index=exact>=0?exact:family;
    console.log('Library selection',names[index]);
}
async function remember(name){
    if(remembered===name||process.env.RFM1_SMOKE_MS)return;
    try{
        await writeFile('last-loaded.tmp',name+'\n');
        await rename('last-loaded.tmp','last-loaded.txt');
        remembered=name;
    }catch(e){console.log('Could not save library position',e.message)}
}
if(pad&&!process.env.RFM1_SMOKE_MS)await learn();
console.log("Switch controls",pair);
function middle(){return !!events[2]&&pair.includes(events[2]);}
let startMic=false;
async function pick(){
    library.open(index,false);
    let last=bridge.input(events);
    while(!stopping){
        library.probe.test();library.draw();
        await sleep(12);
        const mask=bridge.input(events),rise=mask&~last;
        last=mask;
        if(mask&4096)return false;
        const chosen=library.key(mask,rise);
        if(chosen==='back')return false;
        if(chosen){
            startMic=library.endTest();index=names.indexOf(chosen);
            while(!stopping&&(bridge.input(events)&1))await sleep(12);
            return !stopping;
        }
    }
    return false;
}
let carry=null;
let menu=pad&&!process.env.RFM1_SMOKE_MS;
while(!stopping){
    if(menu&&!await pick())break;
    const name=names[index];
    bridge.notice("Loading firmware",name.slice(0,36),"Roam-FM1 v1 Beta");
    let move;
    try{move=await session(files.get(name));}
    catch(e){
        startMic=false;console.error(e);
        if(carry){await carry.stop();carry=null;}
        bridge.silence();
        bridge.notice("Could not run firmware",name.slice(0,36),"See midi.log");
        await sleep(1500);
        if(!pad){process.exitCode=1;break;}
        menu=true;continue;
    }

    if(!move)break;
    index=names.indexOf(move.file);
    menu=false;
}
library.endTest();
if(carry)await carry.stop();
async function session(firmware){
let move=0;
const revision=library.revisions.get(basename(firmware));
console.log("Selected",firmware);

if (!firmware || !firmware.endsWith(".rfm1")) throw new Error("Pass an .rfm1 package");
const smokeMs = Number(process.env.RFM1_SMOKE_MS || 0);
const save = "./"+basename(firmware)+".flash";
const flash = await readFile(save).catch(error => {
    if (error.code !== "ENOENT") throw error;
    return null;
});
const wasm = new Uint8Array(await readFile(firmware));
const engine = await createEngine({ sampleRate: 44100, files: { wasm }, flash });
const { id, version, flashSize, panelTable } = engine.info();
const vox=id==='voxborg';
const multi=/^multiverse[12]$/.test(id);
if(multi){
    console.log("Multiverse start",uptime(),"player",process.pid);
}
let latency=latencyMs();
if (!Number.isInteger(latency) || latency < 12 || latency > 200) throw new Error("Use a queue target of 12–200 ms");
if (flash && flash.length !== flashSize) throw new Error(`Invalid flash size for ${basename(save)}`);
const left = new Float32Array(128), right = new Float32Array(128), pcm = new Int16Array(256);
const turns = new Int32Array(7);
const keyVel = new Uint8Array(27).fill(100);
const ctrl=new Controls(engine.desc.has.midiIn);
const sounding=new Set();
const mic=vox&&engine.info().ain?microphone(engine):null;

let micChord=false;
const held=ctrl.held;
let quit=false, remoteButtons=0, master;
const remote=process.env.FM1_PANEL==="1";
console.log("Roam-FM1 v1 Beta | Auto RemoteFM1 v2 | MIDI fallback",remote?"legacy CC":"standard");
function cc(num,v){
    if(!remote)return false;
    if(num===-1){remoteButtons=0;panelInput();return true;}
    const idx=num>=20&&num<=31?num-20:num===85?12:num===86?13:-1;
    if(idx>=0){
        const bit=1<<panelTable.btnId[idx];
        remoteButtons=v>=64?remoteButtons|bit:remoteButtons&~bit;
    }else if(num>=102&&num<=108){
        const role=num-102;
        ctrl.ui[6+knobs.indexOf(role)]+=v>=64?v-128:v;
        turns[panelTable.encId[role]]=(v>=64?v-128:v)*panelTable.encDir[role];
    }else if(num===109){
        if(master===undefined){master=v?0:1;panelInput();}
        master=Math.round(v*1023/127);
    }else return false;
    panelInput();return true;
}
let remoteKeys=0;
const keyLean=new Uint8Array(27);
function physical(type,i,value,velocity){
    // RemoteFM1 sends hardware matrix indices directly. Do not remap twice.
    if(type===0){
        remoteKeys=remoteButtons=0;keyLean.fill(0);keyVel.fill(100);
    }else if(type===1){
        remoteKeys=value?remoteKeys|(1<<i):remoteKeys&~(1<<i);
        if(value)keyVel[i]=velocity||100;
        else {keyVel[i]=100;keyLean[i]=0;}
    }else if(type===2){
        remoteButtons=value?remoteButtons|(1<<i):remoteButtons&~(1<<i);
    }else if(type===3){
        const role=panelTable.encId.indexOf(i),dial=knobs.indexOf(role);
        if(dial>=0){
            ctrl.ui[6+dial]+=value*panelTable.encDir[role];
            ctrl.ui[32]=dial;ctrl.ui[33]++;
        }
        turns[i]=value;
    }else if(type===4){
        if(master===undefined){master=value?0:1;panelInput();}
        master=value;ctrl.ui[32]=7;ctrl.ui[33]++;
    }else if(type===5)keyLean[i]=Math.round(value*100/127);
    panelInput();
}
const midi=carry||midiInput(bridge,engine,cc,physical);
if(carry){carry=null;midi.attach(engine,cc,physical);}
let lastSeq = -1, nextDraw = 0, nextLog = 0;
let emptyQueues = 0, lateBlocks = 0, blocks = 0;
let peak=0;
let maxBlock = 0, minQueue = Infinity;
let renderMs=0,renderCount=0,slowUntil=0;
const started = performance.now();




function panelInput() {
    let keys = 0, buttons = 0;
    // Keep the original FM-1 panel at octave zero. Shifted notes can
    // extend beyond the 27-key panel, so send those via MIDI instead.
    const shifted = ctrl.octave ? new Set() : null;
    for (const [type, index] of held.values()) {
        if (type === "key" && shifted) shifted.add(53+index+12*ctrl.octave);
        else if (type === "key") keys |= 1 << index;
        else buttons |= 1 << panelTable.btnId[index];
    }
    for(const role of ctrl.pulses.keys())buttons|=1<<panelTable.btnId[role];
    for(const n of sounding)if(!shifted?.has(n)){
        engine.midiIn([0x80,n,0]);sounding.delete(n);
    }
    if(shifted)for(const n of shifted)if(!sounding.has(n)){
        engine.midiIn([0x90,n,100]);sounding.add(n);
    }
    engine.setPanel({ keys:keys|remoteKeys,keyLean, buttons:buttons|remoteButtons, enc: turns, keyVel, master });
    turns.fill(0);
}

const ledMap=Array(14).fill(-1);
for(const [row,arr] of (engine.info().keymap||[]).entries()){
    if(row<1||row>4)continue;
    arr.forEach((v,col)=>{const slot=panelTable.btnId.indexOf(v);if(slot>=0)ledMap[slot]=col*4+row-1;});
}
function panelState(){
    const ui=ctrl.ui,leds=engine.leds();
    ui[14]=0;
    for(let i=0;i<14;i++){
        if(remoteButtons&(1<<panelTable.btnId[i]))ui[14]|=1<<i;
        ui[15+i]=leds.levels[ledMap[i]]||0;
    }
    for(const [type,role] of held.values())if(type==='button')ui[14]|=1<<role;
    for(const role of ctrl.pulses.keys())ui[14]|=1<<role;
    ui[29]=leds.playGreen;
    if(ui[29])ui[25]=255;
    ui[30]=master??700;ui[31]=+(master!==undefined);
    ui[34]=remoteKeys;ui[41]=midi.lastNote();ui[42]=midi.lastVelocity();
    ui[35]=+remote;ui[36]=audioState(true);ui[37]=mic?.state()??0;ui[38]=mic?.level()??0;
    return ui;
}
let cursor=-1,lastMenu=0;
let labels=[],labelEpoch=-1;
function updateLabels(){
    const live=engine.labels?.(),epoch=live?.seq??0;
    if(epoch===labelEpoch)return;
    labelEpoch=epoch;
    labels=printed.map((_,i)=>{
        const custom=live?.buttons?.[i]||engine.info().buttonNames[i]||'';
        return custom.toUpperCase()===printed[i]?'':custom.slice(0,10);
    });
    labels.push(...knobs.map(i=>live?.knobs?.[i]||''));
}
function readControls(mask){
    if(mask&4096){quit=true;return;}
    if(cursor>=0){
        library.probe.test();
        const rise=mask&~lastMenu;
        lastMenu=mask;
        const chosen=library.key(mask,rise);
        if(chosen)startMic=library.endTest();
        if(chosen==='back'||(chosen===basename(firmware)&&revision===library.revisions.get(chosen))){
            if(startMic&&mic)mic.toggle();startMic=false;cursor=-1;ctrl.reset(mask);nextDraw=0;console.log("Resuming current firmware");return;
        }
        if(chosen)move={file:chosen};
        return;
    }
    if(mic){
        const chord=(mask&192)===192;
        if(chord&&!micChord&&!(ctrl.blocked&192)){mic.toggle();nextDraw=0;}
        micChord=chord;
    }
    const result=ctrl.step(mask,performance.now(),middle());
    if(result==='exit'){quit=true;return;}
    if(result==='browse'){
        mic?.close();micChord=false;ctrl.reset(mask);panelInput();cursor=Math.max(0,names.indexOf(basename(firmware)));library.open(cursor,true);lastMenu=mask;
        console.log("Browsing with current engine active");return;
    }
    if(typeof result==="number"){
        const role=knobs[ctrl.selected];
        if(role===7){
            if(master===undefined){master=700;panelInput();}
            master=Math.max(0,Math.min(1023,master+result*8));
        }else turns[panelTable.encId[role]]=panelTable.encDir[role]*result;
    }
    if(result!==null)panelInput();
}
const silence=new Int16Array(256);
function renderBlock(queue) {
    const before = performance.now();
    if(queue&&mic)mic.feed();
    engine.render(left, right);
    const elapsed = performance.now() - before;
    if((vox||multi)&&queue){renderMs+=elapsed;renderCount++;}
    if (elapsed > 128000 / 44100) lateBlocks++;
    blocks++;
    maxBlock = Math.max(maxBlock, elapsed);
    if (queue) {
        for (let i = 0; i < 128; i++) {
            peak=Math.max(peak,Math.abs(left[i]),Math.abs(right[i]));
            pcm[i * 2] = Math.max(-32768, Math.min(32767, Math.round(left[i] * 32768)));
            pcm[i * 2 + 1] = Math.max(-32768, Math.min(32767, Math.round(right[i] * 32768)));
        }
        mirror(pcm);
        bridge.samples(muteBrick()?silence:pcm);
    }
}

try {
    bridge.vox(+vox);
    const period = bridge.audio();
    let fast=vox&&fastMic();
    const queueTarget=()=>fast?Math.max(period*2,2304):Math.max(vox?3584:multi?2048:0,period*2,Math.ceil((vox?65:latency)*44.1));
    audioScan(performance.now(),vox&&!fast,!vox&&!multi&&latency===24);
    let target=queueTarget();
    console.log(`RemoteFM1 ${id} ${version}, queue target ${(target / 44.1).toFixed(1)} ms (${target} frames)`);
    const warmUntil = engine.deviceMs() + 700;
    const warmStart = performance.now();
    while (engine.deviceMs() < warmUntil && !engine.halted()) {
        if (performance.now() - warmStart > 10000) throw new Error("Firmware warm-up did not advance");
        renderBlock(false);
    }
    blocks = lateBlocks = maxBlock = 0;
    for (let at = 0; at < target; at += 128) renderBlock(true);
    bridge.play();
    if(startMic&&mic)mic.toggle();startMic=false;
    ctrl.reset(bridge.input(events));
    if(!engine.halted())void remember(basename(firmware));
    let wasEmpty = false;
    while (!quit && !stopping && !engine.halted()) {
        let mask=bridge.input(events);
        
        readControls(mask);
        if(move||quit)break;
        midi.pump(performance.now());
        if(!vox&&cursor<0&&latency!==latencyMs()){
            latency=latencyMs();
            target=queueTarget();
            console.log("New queue target",target,"frames");
        }
        if(vox&&cursor<0&&fast!==fastMic()){
            fast=fastMic();target=queueTarget();
            bridge.silence();closeMirror();audioScan(performance.now(),!fast,false);
            for(let at=0;at<target;at+=128)renderBlock(true);
            bridge.play();
            console.log("Voxborg latency changed",target);
        }
        audioScan(performance.now(),vox&&!fast,!vox&&!multi&&latency===24);
        let queued = bridge.samples();
        if (queued === 0 && !wasEmpty) emptyQueues++;
        wasEmpty = queued === 0;
        minQueue = Math.min(minQueue, queued);

        // Bound each pass so a slow firmware still polls controls and can quit.
        const deadline=(multi||vox)?performance.now()+12:Infinity;
        if(multi&&queued<target*.32)slowUntil=performance.now()+1500;
        for (let i = 0; i < 32 && queued < target; i++) {
            renderBlock(true);
            queued = bridge.samples();
            if((multi||vox)&&performance.now()>=deadline)break;
        }
        const now = performance.now();
        if (now >= nextDraw && (queued >= target * (vox ? 0.80 : 0.50) || ((multi||vox)&&(cursor>=0||now-nextDraw>250)))) {
            nextDraw = now + (multi?(now<slowUntil?160:100):vox?67:ctrl.turning && queued>=target*.8?33:67);
            if(cursor>=0){
                library.draw();
            }else{
            updateLabels();
            const screen = engine.screen();
            if (screen.pixels?.length) {
                bridge.screen(screen.pixels, screen.width || 240, screen.height || 240,panelState(),labels,engine.leds().levels);
                lastSeq = screen.seq;
            }
            }
        }
        if (now >= nextLog) {
            nextLog = now + 2000;
            mic?.log();
            if((vox||multi)&&renderCount){
                console.log(vox?"Voxborg":"Multiverse",id,"uptime",uptime(),"render ms/block",(renderMs/renderCount).toFixed(3),"budget 2.902 ms","render load",Math.round(100*renderMs*44.1/(128*renderCount))+"%","audio mode",audioState(true));
                renderMs=renderCount=0;
            }
            console.log(`MIDI bytes ${midi.count()} queue ${(queued / 44.1).toFixed(1)} ms, low ${(minQueue / 44.1).toFixed(1)} ms, empty ${emptyQueues}, slow blocks ${lateBlocks}/${blocks}, max block ${maxBlock.toFixed(2)} ms`);
            minQueue = Infinity;
        }
        if (smokeMs && now - started >= smokeMs) break;
        if((multi||vox)&&queued<target)await new Promise(resolve=>setImmediate(resolve));
        else await sleep(2);
    }
    if(quit&&pad){
        const end=performance.now()+1200;
        while((bridge.input(events)&48)&&performance.now()<end)await sleep(12);
    }
    const halted = engine.halted();
    if (halted) throw new Error(`Firmware halted: ${halted}`);
    if (!smokeMs && process.env.SAVE_EDITS==="1") {
        const data = engine.flash().bytes;
        if (data?.length === flashSize) {
            await writeFile(`${save}.${process.pid}.tmp`, data, { mode: 0o600, flag: "wx" });
            await rename(`${save}.${process.pid}.tmp`, save);
        }
    }
} finally {
    library.endTest();mic?.close();
    if(multi)console.log("Multiverse stop",id,uptime(),move?"switch":quit?"exit":stopping?"signal":"end");
    if(vox)bridge.vox(2);
    console.log(`Final peak ${peak.toFixed(4)} empty queues ${emptyQueues}, slow blocks ${lateBlocks}/${blocks}, max block ${maxBlock.toFixed(2)} ms`);
    bridge.silence();
    closeMirror();
    if(move&&midi.linked()&&!stopping)carry=midi;
    else await midi.stop();
    engine.dispose();
}

return move;
}
