// SPDX-License-Identifier: GPL-3.0-only
// One nonblocking raw MIDI session. JS owns the device descriptor.
#include "rfm/session.h"
#include <string.h>
static rfm_session_t *session;
extern void brick_budget(rfm_session_t *, unsigned);
static unsigned vox, samplesV, pendingV, highV, lastAckV, timeoutsV, budgetV=3072;
static napi_value voxMode(napi_env env,napi_callback_info cb){
    napi_value arg;size_t argc=1;int32_t mode;
    napi_get_cb_info(env,cb,&argc,&arg,NULL,NULL);
    if(!argc||napi_get_value_int32(env,arg,&mode))return fail(env,"Bad profile");
    if(mode==2){
        fprintf(stderr,"Voxborg LCD samples %u mean pending tiles %.1f max %u last ack %u ms budget %u\n",
            samplesV,(double)pendingV/(samplesV?samplesV:1),highV,lastAckV,budgetV);
    }else{
        vox=mode==1;budgetV=vox?8192:3072;
        samplesV=pendingV=highV=lastAckV=timeoutsV=0;
        if(session){rfm_session_stats_t st;rfm_session_stats(session,&st);timeoutsV=st.ack_timeouts;brick_budget(session,budgetV);}
    }
    return number(env,0);
}
static int linkid;
static uint8_t pending[32768];
static unsigned used;
static int failed;
static int32_t *events10;
static unsigned linkState, keyCount;
static Uint32 lastPanel;
static int lastDial=-1;
static int transmit(void *ctx,const uint8_t *p,uint32_t n){
    if(n>sizeof pending-used){failed=1;return -1;}
    memcpy(pending+used,p,n);used+=n;return 0;
}
static void onControl(void *ctx,const rfm_event_t *ev){
    if(!events10||events10[1]>=1024){failed=1;return;}
    int32_t *p=events10+4+4*events10[1]++;
    p[0]=ev->type;p[1]=ev->index;p[2]=ev->value;p[3]=ev->vel;
    lastPanel=SDL_GetTicks();
}
static void onTrs(void *ctx,const uint8_t *m,uint32_t n){
    if(!events10||n>4096-events10[2]){failed=1;return;}
    for(unsigned i=0;i<n;i++)events10[4100+events10[2]++]=m[i];
    lastPanel=SDL_GetTicks();
}
static void report(void *ctx,const char *msg){fprintf(stderr,"RemoteFM1: %s\n",msg);}
static void destroy_link(void){
    if(session)rfm_session_free(session);
    session=NULL;used=failed=linkState=keyCount=0;lastDial=-1;lastPanel=0;
}
static napi_value link10(napi_env env,napi_callback_info cb){
    napi_value a[5];size_t argc=5,len,cap;int32_t op,fd,n;
    napi_get_cb_info(env,cb,&argc,a,NULL,NULL);
    if(argc!=5||napi_get_value_int32(env,a[0],&op)||napi_get_value_int32(env,a[1],&fd)||
       napi_get_value_int32(env,a[3],&n))return fail(env,"Bad link parameters");
    uint8_t *rx=typed(env,a[2],napi_uint8_array,&len);
    int32_t *out=typed(env,a[4],napi_int32_array,&cap);
    if(!rx||!out||cap<8196||n<0||(size_t)n>len||n>1024)return fail(env,"Bad link buffers");
    out[0]=out[1]=out[2]=out[3]=0;
    if(op==3){destroy_link();return number(env,0);}
    if(op==1){
        destroy_link();
        rfm_session_cfg_t cfg;rfm_session_cfg_default(&cfg);
        cfg.transport=RFM_T_MIDI;cfg.host_name="Roam-FM1";cfg.fps=15;cfg.budget=budgetV;
        rfm_session_cb_t callbacks={.event=onControl,.log=report,.midi_in=onTrs};
        session=rfm_session_new(&cfg,&callbacks);
        if(session&&(linkid=rfm_session_add_link(session,RFM_LINK_SX,transmit,NULL,"Brick USB MIDI"))<0)destroy_link();
    }
    if(!session)return number(env,1);
    events10=out;
    uint32_t now=SDL_GetTicks();
    if(n)rfm_session_rx(session,linkid,rx,n,now);
    if(op==2)rfm_session_stop(session,now);
    rfm_session_poll(session,now);
    events10=NULL;
    if(used){
        ssize_t w=write(fd,pending,used);
        if(w>0){used-=w;memmove(pending,pending+w,used);}
        else if(w<0&&errno!=EAGAIN&&errno!=EINTR)failed=1;
    }
    out[0]=rfm_session_state(session);out[3]=used;
    linkState=out[0]==RFM_S_ACTIVE?2:1;
    return number(env,failed);
}
static uint16_t wireFrame[240*240];
static void feedback(const uint16_t *pixels,int w,int h,const uint8_t *levels,int green){
    if(!session||linkState!=2)return;
    if(vox){
        rfm_session_stats_t st;rfm_session_stats(session,&st);
        samplesV++;pendingV+=st.pending;if(st.pending>highV)highV=st.pending;
        lastAckV=st.last_ack_ms;
        if(budgetV>3072&&(st.ack_timeouts>timeoutsV||used>10000||lastAckV>130)){
            budgetV=3072;brick_budget(session,budgetV);
            fprintf(stderr,"Voxborg LCD using conservative USB rate\n");
        }
    }
    for(int y=0;y<240;y++){
        const uint16_t *row=pixels+(y*h/240)*w;
        for(int x=0;x<240;x++){
            unsigned pix=row[x*w/240];wireFrame[240*y+x]=(pix>>8)|(pix<<8);
        }
    }
    rfm_session_set_frame(session,wireFrame);
    rfm_leds_t leds={0};
    for(int i=0;i<44;i++){
        unsigned v=levels[i];
        if(v)(v>=160?leds.lit:v>=64?leds.mid:v>=16?leds.dim:leds.faint)[i/4]|=2u<<(i%4);
    }
    if(green)leds.flags=RFM_LEDS_F_PLAY_GREEN;
    rfm_session_set_leds(session,&leds);
}
