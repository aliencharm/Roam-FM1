// SPDX-License-Identifier: GPL-3.0-only
// Brick bit order A B X Y L1 R1 Start Select Left Right Down Up.
// Values in these rows are FM-1 panel roles, translated by the package.
export const rows=[[0,1,2,3],[4,5,6,7],[8,9,10,11],[6,4,0,5]];
export const printed=['FX','SEL','ENV','LFO','EDIT','GLO','HOME','SAVE','ARP','SEQ','PLAY','REC','OCT-','OCT+'];
export const knobs=[0,2,1,3,4,5,6,7];
export const keys=[7,9,11,14];
// Hardware panel key 0 is F3. Low to high across the two thumbs.
export const keyBits=[256,1024,2048,512,8,2,4,1];
export const scale=[7,9,11,12,14,16,18,19];
export function navigate(names,initials,index,rise){
    if(rise&12){
        if(rise&4)return initials.find(i=>i>index)??0;
        let g=initials.findIndex(i=>i>index);
        if(g<0)g=initials.length;
        return initials[(g-2+initials.length)%initials.length];
    }
    if(rise&768){
        const pages=Math.ceil(names.length/6);
        const page=(Math.floor(index/6)+(rise&512?1:-1)+pages)%pages;
        return Math.min(names.length-1,6*page+index%6);
    }
    return (index+names.length+(rise&2048?-1:rise&1024?1:0))%names.length;
}
export class Controls{
    constructor(midiKeys=true){
        this.midiKeys=midiKeys;this.octave=0;
        this.prev=0;this.blocked=0;this.selected=0;this.zoom=false;
        this.held=new Map();this.pulses=new Map();this.since=[0,0,0,0];
        this.used=0;this.exitAt=null;this.turning=0;this.fraction=0;
        // selected, zoom, layer, face keys, exit ms, list ms, eight knob positions
        this.ui=new Int32Array(44);this.keysMode=false;this.r2At=null;
    }
    reset(mask){
        this.turning=0;this.blocked=mask;this.prev=0;this.used=0;this.held.clear();this.pulses.clear();
        this.r2At=null;this.ui[40]=0;this.ui.fill(0,2,6);this.exitAt=null;
    }
    step(raw,now,shortcut=false){
        if(raw&4096)return 'exit';
        this.blocked&=raw;
        const mask=raw&~this.blocked, rise=mask&~this.prev,fall=this.prev&~mask;
        this.prev=mask;
        // Only a clean tap changes modes. A combo or held direction cancels the tap.
        if(rise&16384)this.r2At=now;
        if((mask|fall)&~16384)this.r2At=null;
        if((fall&16384)&&this.r2At!==null&&now-this.r2At<450){
            this.keysMode=!this.keysMode;this.zoom=false;this.r2At=null;
        }
        if(shortcut||((mask&128)&&(rise&768)))return 'browse';
        if((mask&48)===48){
            if(this.exitAt===null)this.exitAt=now;
            this.ui[4]=now-this.exitAt;
            if(this.ui[4]>=2000)return 'exit';
        }else{this.exitAt=null;this.ui[4]=0;}
        let dirty=false;
        for(const [role,end] of this.pulses)if(now>=end){this.pulses.delete(role);dirty=true;}
        this.ui[5]=0;
        for(let i=0;i<4;i++){
            const bit=16<<i;
            if(rise&bit){this.since[i]=now;this.used&=~bit;}
            if((mask&bit)&&(mask&~bit))this.used|=bit;
            const elapsed=now-this.since[i];
            if(!(this.used&bit)){
                if(i===3&&(mask&bit)){
                    this.ui[5]=elapsed;
                    if(elapsed>=1100)return 'browse';
                }
                if(fall&bit){
                    if(i===3)this.zoom=!this.zoom;
                    else if(elapsed<450){
                        if(i<2&&this.midiKeys){
                            this.octave=Math.max(-3,Math.min(3,this.octave+(i?1:-1)));
                            this.ui[43]=this.octave;
                        }else this.pulses.set([12,13,10][i],now+70);
                        dirty=true;
                    }
                }
            }
        }
        const layer=mask&8192?1:mask&16?2:mask&64?3:mask&128?4:0;
        this.ui[39]=+this.keysMode;
        if(this.keysMode){
            let pressed=0;
            for(let i=0;i<8;i++){
                const bit=keyBits[i];
                if(fall&bit){this.held.delete(bit);dirty=true;}
                if(rise&bit){
                    const face=bit<16?Math.log2(bit):-1;
                    this.held.set(bit,face>=0&&layer?['button',rows[layer-1][face]]:['key',scale[i]]);
                    dirty=true;
                }
                if(this.held.get(bit)?.[0]==='key')pressed|=1<<i;
            }
            this.ui[40]=pressed;
            this.ui[0]=this.selected;this.ui[1]=+this.zoom;this.ui[2]=layer;this.ui[3]=mask&15;
            this.turning=0;
            return dirty?'panel':null;
        }
        for(let i=0;i<4;i++){
            if(fall&(1<<i)){this.held.delete(i);dirty=true;}
            if(rise&(1<<i)){
                this.held.set(i,layer?['button',rows[layer-1][i]]:['key',keys[i]]);
                dirty=true;
            }
        }
        this.selected=(this.selected+8+!!(rise&512)-!!(rise&256))%8;
        let delta=0;
        // A tap is one detent. Integrate the hold speed against elapsed time,
        // keeping fractional movement between polls instead of repeating in bursts.
        const sign=!!(mask&2048)-!!(mask&1024);
        if(sign){
            if(this.turning!==sign){
                this.fraction=0;this.begin=now;this.last=now;delta=1;
            }else{
                const elapsed=now-this.begin;
                const dt=Math.max(0,Math.min(40,now-Math.max(this.last,this.begin+160)));
                const rate=12+40*Math.min(1,Math.max(0,(elapsed-160)/1050));
                this.fraction+=dt*rate*((mask&128)?3:1)/1000;
                delta=Math.floor(this.fraction);
                this.fraction-=delta;
                this.last=now;
            }
            delta*=sign;
            this.ui[6+this.selected]+=delta;
        }
        this.turning=sign;
        this.ui[0]=this.selected;this.ui[1]=+this.zoom;this.ui[2]=layer;this.ui[3]=mask&15;
        if(delta)return delta;
        return dirty?'panel':null;
    }
}
