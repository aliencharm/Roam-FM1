// SPDX-License-Identifier: GPL-3.0-only
import {readdirSync,readFileSync,openSync,closeSync,constants as F} from "node:fs";
import {MidiParser,packetBytes} from "./engines/common/shared.js";
import {setTimeout as wait} from "node:timers/promises";
function read(p){try{return readFileSync(p,'utf8').trim()}catch{return ''}}
export function candidate(p,root='/proc/asound'){
    const m=/^midiC(\d+)D0$/.exec(p);
    if(!m)return false;
    const base=root+'/card'+m[1],usb=read(base+'/usbid').toLowerCase();
    const name=read(base+'/id')+' '+read(base+'/midi0').split('\n')[0];
    if(/updat|bootloader/i.test(name))return false;
    return usb==='1209:0001'||/\b(FM-?1|RemoteFM1)\b/i.test(name);
}
export function midiInput(bridge,engine,control,panel,dir='/dev/snd'){
    let fd=-1,next=0,status='',parser=new MidiParser(),total=0,notes=0,ccs=0,events=0;
    let link=false,live=false,since=0,ever=false;
    let lastNote=-1,lastVelocity=0;
    let masterValue,retry=0;
    function attach(nextEngine,nextControl,nextPanel){
        engine=nextEngine;control=nextControl;panel=nextPanel;
        channels.clear();parser=new MidiParser();
        total=notes=ccs=events=0;lastNote=-1;lastVelocity=0;
        if(live&&masterValue!==undefined)panel(4,0,masterValue);
        console.log('RemoteFM1 session retained',live?'active':'connecting');
    }
    const buf=new Uint8Array(1024),out=new Int32Array(8196),packets=[],bytes=[],channels=new Set();
    function log(s){if(s!==status){console.log('MIDI '+s);status=s;}}
    function scan(now){
        try{
            const ports=readdirSync(dir).filter(p=>/^midiC\d+D\d+$/.test(p)).sort();
            const fm=ports.find(p=>candidate(p));
            if(ports.length&&fd<0)log('Ports '+ports.join(' ')+' FM-1 '+(fm||'not identified'));
            if(fm&&!read('./midi-only.txt').match(/^on$/i)){
                try{
                    fd=openSync(dir+'/'+fm,F.O_NONBLOCK|F.O_RDWR|F.O_NOFOLLOW);
                    retry=0;link=true;since=now;ever=live=false;
                    log('Probing RemoteFM1 '+fm);
                    if(bridge.link(1,fd,buf,0,out))disconnect();
                    return;
                }catch(e){
                    if(fd>=0)disconnect();
                    log('Remote unavailable '+e.code);
                    if(e.code==='EBUSY'&&retry++<3){next=now+350;return}
                }
            }
            for(const p of ports){
                try{fd=openSync(dir+'/'+p,F.O_NONBLOCK|F.O_RDONLY|F.O_NOFOLLOW)}
                catch{continue}
                log('IN '+p);return;
            }
            log('waiting for MIDI');
        }catch(e){log(dir+' '+e.code)}
    }
    function release(){
        lastNote=-1;lastVelocity=0;panel(0);
        for(const ch of channels)engine.midiIn([0xb0|ch,64,0,0xb0|ch,123,0,0xe0|ch,0,64]);
        channels.clear();parser=new MidiParser();
    }
    function disconnect(){
        if(fd<0)return;
        if(link)bridge.link(3,fd,buf,0,out);
        masterValue=undefined;link=live=ever=false;retry=0;
        closeSync(fd);fd=-1;release();bridge.midi(-1,buf);log('disconnected');
    }
    function forward(data,offset,n,legacy){
        for(let i=0;i<n;i++)parser.push(data[i+offset],packets);
        for(const p of packets){
            const st=(p>>>8)&255,type=st&240,d=(p>>>16)&127,v=(p>>>24)&127;
            if(type===144&&v){notes++;lastNote=d;lastVelocity=v;}
            if(type===176)ccs++;
            if(legacy&&type===176&&control(d,v))continue;
            if(st<240&&st>=128)channels.add(st&15);
            packetBytes(p,bytes);
        }
        if(bytes.length)engine.midiIn(bytes);
        packets.length=bytes.length=0;
    }
    function pump(now){
        if(fd<0&&now>=next){next=now+1200;scan(now)}
        if(fd<0)return;
        const n=bridge.midi(fd,buf);
        if(n<0){disconnect();return}
        total+=n;
        if(!link){if(n)forward(buf,0,n,true);return}
        if(bridge.link(0,fd,buf,n,out)){disconnect();return}
        if(out[0]===2){
            if(!live){live=ever=true;log('RemoteFM1 active')}
            for(let i=4;i<4+out[1]*4;i+=4){
                if(out[i]===4)masterValue=out[i+2];
                panel(out[i],out[i+1],out[i+2],out[i+3]);
            }
            events+=out[1];
            if(out[2])forward(out,4100,out[2],false);
        }else{
            if(live){release();live=false;log('RemoteFM1 reconnecting')}
            if(!ever&&out[0]===0){
                if(n)forward(buf,0,n,true);
                if(now-since>5500){
                    bridge.link(3,fd,buf,0,out);link=false;log('Standard MIDI fallback');
                }
            }
        }
    }
    async function stop(){
        if(link&&fd>=0){
            let err=bridge.link(2,fd,buf,0,out);
            const end=performance.now()+150;
            while(!err&&(out[3]||out[0]!==4)&&performance.now()<end){
                await wait(3);
                const n=bridge.midi(fd,buf);
                if(n<0)break;
                err=bridge.link(0,fd,buf,n,out);
            }
        }
        disconnect();
    }
    return {pump,stop,attach,lastNote:()=>lastNote,lastVelocity:()=>lastVelocity,linked:()=>link&&live,count:()=>total+' notes '+notes+' CC '+ccs+' panel '+events};
}
