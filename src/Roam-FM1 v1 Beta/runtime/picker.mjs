// SPDX-License-Identifier: GPL-3.0-only
export function scroll(){
    let held=0,start=0,next=0;
    return (mask,rise,now=performance.now())=>{
        const dir=mask&3072;
        if(!dir||dir===3072||rise&780){held=0;return rise&~3072;}
        if(dir!==held){held=dir;start=now;next=now+350;return rise|dir;}
        if(now<next)return rise&~3072;
        next=now+(now-start>=1400?65:120);
        return rise|dir;
    };
}
