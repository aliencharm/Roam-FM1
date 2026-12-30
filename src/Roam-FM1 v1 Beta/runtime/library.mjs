// SPDX-License-Identifier: GPL-3.0-only
import {microphone,gainKey,gainText} from './microphone.mjs';
import {Worker} from 'node:worker_threads';
import {navigate} from './controls.mjs';
import {scroll} from './picker.mjs';
import {audioState,cycleAudio,cycleLatency} from './audio.mjs';
const fsId=f=>f.split('-')[0].toLowerCase();
const byName=(a,b)=>a.toLowerCase().localeCompare(b.toLowerCase(),'en');
const clean=s=>s.replace(/[^ -~]/g,'?');
function newer(v,w){
    if(v===w)return false;
    const a=v.match(/^v?(\d+(?:\.\d+)*)/i),b=w.match(/^v?(\d+(?:\.\d+)*)/i);
    if(!a||!b)return null;
    const x=a[1].split('.'),y=b[1].split('.');
    for(let i=0;i<Math.max(x.length,y.length);i++){
        const d=Number(x[i]||0)-Number(y[i]||0);if(d)return d>0;
    }
    return null;
}
export class Library{
    constructor(files,names,bridge){
        this.probe=microphone(null);this.files=files;this.names=names;this.bridge=bridge;
        this.online=false;this.filter=0;this.rows=[];this.note='';this.date='';
        this.trace=0;this.revisions=new Map();this.changed=new Set();
        this.until=0;this.offline=false;
        this.pos=[0,0];this.rebuild();
    }
    rebuild(){
        const local=new Map(),catalog=new Map(this.rows.map(a=>[a.id,a]));
        for(const f of this.names){
            const id=fsId(f);if(!local.has(id))local.set(id,[]);
            local.get(id).push(f);
        }
        for(const a of this.rows){
            const versions=local.get(a.id)||[];
            const compare=versions.map(f=>newer(a.version,f.slice(f.indexOf('-')+1,-5)));
            a.previous=versions.filter((f,i)=>compare[i]===true&&f!==a.file);
            a.status=this.files.has(a.file)?(this.changed.has(a.file)?'Rebuild':'Installed'):
              !versions.length?'New':compare.includes(false)?'Older':compare.includes(null)?'Different':'Update';
        }
        this.rows.sort((a,b)=>byName(a.file,b.file));
        this.list=this.online?this.rows.filter(a=>!this.filter||(this.filter===1?['Update','Rebuild','Different'].includes(a.status):a.status==='New')):
          this.names.map(file=>{
              const a=catalog.get(fsId(file));
              return {file,status:a&&['Update','Rebuild'].includes(a.status)?a.status:a&&a.file!==file&&this.files.has(a.file)?'Previous':''};
          });
        this.items=this.list.map(a=>a.file);
        this.initials=[];
        for(let i=0;i<this.list.length;i++)if(!i||this.items[i][0].toLowerCase()!==this.items[i-1][0].toLowerCase())this.initials.push(i);
        this.at=Math.max(0,Math.min(this.at,this.list.length-1));this.trace++;
    }
    get at(){return this.pos[+this.online]}
    set at(i){this.pos[+this.online]=i}
    open(index,live){
        this.live=live;this.online=false;this.at=index;this.repeat=scroll();this.rebuild();this.shown='';
    }
    work(row){
        if(this.busy)return;
        const download=!!row;
        if(!download){
            this.offline=false;this.anchor=this.list[this.at]?.file||this.anchor;
            this.rows=[];this.rebuild();
        }
        this.busy=download?'Downloading '+row.file:'Checking Wi-Fi for releases...';
        this.note='';this.trace++;
        const done=data=>{
            if(!this.busy)return;
            const keep=this.items[this.at]||this.anchor;this.busy='';
            if(data.error){
                if(!download){this.offline=true;this.until=Date.now()+60000;}
                this.note=(download?'Download failed  ':'Refresh failed  ')+clean(data.error);
            }else if(download){
                for(const old of data.archived||[]){
                    this.files.delete(old);
                    const i=this.names.indexOf(old);if(i>=0)this.names.splice(i,1);
                }
                if(!this.files.has(row.file)){this.names.push(row.file);this.names.sort(byName);}
                this.files.set(row.file,'./firmwares/'+row.file);
                this.changed.delete(row.file);
                this.filter=0;
                this.revisions.set(row.file,(this.revisions.get(row.file)||0)+1);
                this.note='Installed '+row.file;
                this.pos[0]=this.names.indexOf(row.file);
            }else{
                this.rows=data.rows;this.changed=new Set(data.changed||[]);
                this.until=Date.now()+300000;this.date=(data.partial?'Live (one feed) ':'Live ')+data.date;
                this.note='';
            }
            this.rebuild();
            const ix=this.items.indexOf(download&&this.online?row.file:keep);
            if(ix>=0)this.at=ix;
            else if(this.online&&keep&&!this.filter){const k=this.list.findIndex(a=>a.id===fsId(keep));if(k>=0)this.at=k;}
        };
        try{
            const w=new Worker(new URL('./cloud.mjs',import.meta.url),{workerData:{cloud:true,action:download?'get':'refresh',row,previous:row?.previous,local:this.names}});
            
            let ended=false;
            w.once('message',d=>{ended=true;done(d)});
            w.once('error',e=>{console.error(e);ended=true;done({error:'Worker failed'})});
            w.once('exit',()=>{if(!ended)done({error:'Worker stopped'})});
            if(!download)w.unref();
        }catch(e){done({error:e.message})}
    }
    key(mask,rise){
        if(rise&2){this.probe.close();return 'back';}
        if(!this.online&&(rise&128)){this.probe.toggle();this.trace++;return;}
        if(!this.online&&this.probe.state()===2){
            const d=mask&768,now=performance.now();
            if(rise&12){gainKey(rise&4?4:8);this.trace++;return;}
            if(d&&d!==768){
                if((rise&d)||now>=this.gainNext){gainKey(d);this.trace++;this.gainNext=now+(rise&d?340:95);}
                return;
            }
        }
        if(!this.online&&(rise&8192)){cycleLatency();this.trace++;return;}
        if(rise&64){cycleAudio(this.live);this.trace++;}
        if(rise&48){
            this.probe.close();
            const keep=this.list[this.at]?.file;
            this.online=!this.online;this.repeat=scroll();this.rebuild();
            if(this.online&&keep&&!this.filter){const ix=this.list.findIndex(a=>a.id===fsId(keep));if(ix>=0)this.at=ix;}
            if(this.online&&!this.busy){this.anchor=keep;this.work()}
            return;
        }
        if(this.online&&rise&8192){this.work();return}
        if(this.online&&rise&128&&!this.offline){this.note='';this.filter=(this.filter+1)%3;this.at=0;this.rebuild();return}
        if(!this.list.length){if(this.online&&this.offline&&rise&1)this.work();return;}
        if(rise&1){
            const item=this.list[this.at];
            if(this.online&&item.status!=='Installed'){
                if(!this.busy)this.work(item);
                return;
            }
            return item.file;
        }
        const prev=this.at;
        this.at=navigate(this.items,this.initials,this.at,this.repeat(mask,rise));
        if(this.at!==prev&&this.note?.startsWith('Installed '))this.note='';
    }
    endTest(){
        const enabled=this.probe.state()===2;
        this.probe.close();
        return enabled;
    }
    draw(){
        if(this.online&&!this.busy&&Date.now()>=this.until)this.work();
        const state=audioState(this.live);
        const mic=this.online?0:this.probe.state(),meter=this.probe.level();
        const stamp=[this.trace,this.at,state,mic,mic===2?Math.floor(performance.now()/65):0].join('/');
        if(stamp===this.shown)return;
        this.shown=stamp;
        const first=Math.floor(this.at/6)*6, page=this.list.slice(first,first+6);
        const row=this.list[this.at],action=!row?(this.online&&this.offline?'A   Retry':''):!this.online||row.status==='Installed'?'A   Load':this.busy?'':'A   Install';
        const counts=this.rows.filter(a=>a.status==='Update'||a.status==='Rebuild').length+' updates   '+this.rows.filter(a=>a.status==='New').length+' new';
        const hint=this.online?['All','Updates','New'][this.filter]+'    /    '+this.date+'    /    '+counts:(state&48)===16?'Fast (experimental)   /   May cause clicks and pops':(state&48)===32?'Balanced   /   Default latency':'Stable   /   More delay, fewer dropouts';
        const updateHint=this.online&&row?.previous?.length&&row.status==='Update'?'Replaces '+row.previous[0]+'   /   '+this.date:'';
        const summary=mic===2?gainText()+'    /    '+this.probe.format():mic<0?'Mic error   /   Select to retry   /   See midi.log':this.busy||this.note||updateHint||hint;
        this.bridge.menu(page.map(a=>clean(a.file.slice(0,-5))),page.map(a=>a.status),this.at,this.list.length,
          +this.online,+this.live,state,summary,action,this.offline?4:this.busy&&!this.rows.length?3:this.filter,mic,meter);
    }
}
