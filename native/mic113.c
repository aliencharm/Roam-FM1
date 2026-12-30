// SPDX-License-Identifier: GPL-3.0-only
// cc -shared -fPIC -O2 -I/usr/include/node mic112.c -lasound -o ../mic113.node
#include <node_api.h>
#include <stdio.h>
#include <stdint.h>
#include <string.h>
#include <errno.h>
#include <ctype.h>
// libasound.so.2 public ABI
typedef struct _snd_pcm pcm;
typedef struct _snd_ctl ctl;
typedef struct _snd_ctl_elem_info info;
typedef struct _snd_ctl_elem_value val;
extern int snd_pcm_open(pcm**,const char*,int,int),snd_pcm_close(pcm*),snd_pcm_start(pcm*),snd_pcm_prepare(pcm*);
extern int snd_pcm_set_params(pcm*,int,int,unsigned,unsigned,int,unsigned);
extern long snd_pcm_readi(pcm*,void*,unsigned long),snd_pcm_avail_update(pcm*);
extern const char *snd_strerror(int);
extern int snd_ctl_open(ctl**,const char*,int),snd_ctl_close(ctl*);
extern int snd_ctl_elem_info_malloc(info**),snd_ctl_elem_value_malloc(val**);
extern void snd_ctl_elem_info_free(info*),snd_ctl_elem_value_free(val*);
extern void snd_ctl_elem_info_set_numid(info*,unsigned),snd_ctl_elem_value_set_numid(val*,unsigned);
extern int snd_ctl_elem_info(ctl*,info*),snd_ctl_elem_read(ctl*,val*),snd_ctl_elem_write(ctl*,val*);
extern const char *snd_ctl_elem_info_get_name(const info*);
extern int snd_ctl_elem_info_get_type(const info*);
extern unsigned snd_ctl_elem_info_get_count(const info*);
extern long snd_ctl_elem_info_get_max(const info*),snd_ctl_elem_info_get_min(const info*);
extern void snd_ctl_elem_value_set_boolean(val*,unsigned,long),snd_ctl_elem_value_set_integer(val*,unsigned,long);
extern long snd_ctl_elem_value_get_integer(const val*,unsigned);
static pcm *dev;
static ctl *mix;
static val *saved[3];
static int primed;
static unsigned gaps,resets,skips;
static void route(int id){
    info *i=NULL;val *v=NULL,*old=NULL;
    if(snd_ctl_elem_info_malloc(&i)<0)return;
    snd_ctl_elem_info_set_numid(i,id);
    if(snd_ctl_elem_info(mix,i)<0)goto done;
    const char *name=snd_ctl_elem_info_get_name(i);
    char key[96]={0};int k=0;
    for(const unsigned char *p=(const unsigned char*)name;*p&&k<95;p++)if(isalnum(*p))key[k++]=tolower(*p);
    int type=snd_ctl_elem_info_get_type(i),slot=-1;
    unsigned n=snd_ctl_elem_info_get_count(i);
    if(!n||n>2)goto done;
    if(strstr(key,"mic")||strstr(key,"adc"))fprintf(stderr,"Mic mixer %d %s\n",id,name);
    if(type==1&&strstr(key,"mic1")&&strstr(key,"boost")&&strstr(key,"adc"))slot=0;
    if(type==2&&strstr(key,"mic1")&&strstr(key,"gain"))slot=1;
    if(type==2&&(!strcmp(key,"adcvolume")||!strcmp(key,"adccapturevolume")||!strcmp(key,"adcdigitalvolume")))slot=2;
    if(slot<0||saved[slot])goto done;
    if(snd_ctl_elem_value_malloc(&v)<0||snd_ctl_elem_value_malloc(&old)<0)goto done;
    snd_ctl_elem_value_set_numid(v,id);snd_ctl_elem_value_set_numid(old,id);
    if(snd_ctl_elem_read(mix,v)<0||snd_ctl_elem_read(mix,old)<0)goto done;
    for(unsigned a=0;a<n;a++){
        if(slot==0)snd_ctl_elem_value_set_boolean(v,a,1);
        else{
            long level=slot==1?24:160;
            if(level>snd_ctl_elem_info_get_max(i)||level<snd_ctl_elem_info_get_min(i))goto done;
            if(snd_ctl_elem_value_get_integer(v,a)<level)snd_ctl_elem_value_set_integer(v,a,level);
        }
    }
    if(snd_ctl_elem_write(mix,v)>=0){saved[slot]=old;old=NULL;fprintf(stderr,"Mic route enabled %s\n",name);}
done:
    if(old)snd_ctl_elem_value_free(old);
    if(v)snd_ctl_elem_value_free(v);
    snd_ctl_elem_info_free(i);
}
static void close_mic(void *unused){
    if(dev){
        snd_pcm_close(dev);dev=NULL;
        fprintf(stderr,"Mic closed gaps %u resets %u skipped %u\n",gaps,resets,skips);
    }
    if(mix){
        for(int j=2;j>=0;j--)if(saved[j]){
            if(snd_ctl_elem_write(mix,saved[j])<0)fprintf(stderr,"Mic restore failed %d\n",j);
            snd_ctl_elem_value_free(saved[j]);saved[j]=NULL;
        }
        snd_ctl_close(mix);mix=NULL;
    }
    gaps=resets=skips=primed=0;
}
static napi_value num(napi_env e,int x){napi_value v;napi_create_int32(e,x,&v);return v;}
static napi_value failmic(napi_env e,int rc){
    fprintf(stderr,"Mic unavailable %s\n",snd_strerror(rc));close_mic(NULL);return num(e,rc);
}
typedef struct _snd_pcm_hw_params hw;
extern int snd_pcm_hw_params_malloc(hw**),snd_pcm_hw_params_any(pcm*,hw*);
extern void snd_pcm_hw_params_free(hw*);
extern int snd_pcm_hw_params_set_access(pcm*,hw*,int),snd_pcm_hw_params_set_format(pcm*,hw*,int);
extern int snd_pcm_hw_params_set_channels(pcm*,hw*,unsigned),snd_pcm_hw_params_set_rate(pcm*,hw*,unsigned,int);
extern int snd_pcm_hw_params_set_period_size_near(pcm*,hw*,unsigned long*,int*);
extern int snd_pcm_hw_params_set_buffer_size_near(pcm*,hw*,unsigned long*);
extern int snd_pcm_hw_params(pcm*,hw*),snd_pcm_get_params(pcm*,unsigned long*,unsigned long*);
static unsigned rate,ch,phase,held,prime,limit;
static int16_t mono[512];
static int setup(unsigned sr,unsigned channels,unsigned period){
    hw *h=NULL;
    int rc=snd_pcm_hw_params_malloc(&h);
    if(rc<0)return rc;
    unsigned long per=period,buf=period*8;
    const char *why="";
#define TRY(step,fn) do{why=step;rc=(fn);if(rc<0)goto done;}while(0)
    TRY("init",snd_pcm_hw_params_any(dev,h));
    TRY("interleaved",snd_pcm_hw_params_set_access(dev,h,3));
    TRY("S16_LE",snd_pcm_hw_params_set_format(dev,h,2));
    TRY("channels",snd_pcm_hw_params_set_channels(dev,h,channels));
    TRY("rate",snd_pcm_hw_params_set_rate(dev,h,sr,0));
    TRY("period",snd_pcm_hw_params_set_period_size_near(dev,h,&per,NULL));
    buf=per*8;
    TRY("buffer",snd_pcm_hw_params_set_buffer_size_near(dev,h,&buf));
    TRY("apply",snd_pcm_hw_params(dev,h));
    TRY("actual",snd_pcm_get_params(dev,&buf,&per));
    TRY("prepare",snd_pcm_prepare(dev));
    rate=sr;ch=channels;
    prime=sr/45;
    if(prime<per*2)prime=per*2;
    if(prime>buf/2)prime=buf/2;
    limit=prime+prime/2+per;
    fprintf(stderr,"Mic accepted S16_LE %u Hz %u ch period %lu buffer %lu prime %u\n",rate,ch,per,buf,prime);
done:
    if(rc<0)fprintf(stderr,"Mic attempt %u Hz %u ch period %u failed at %s: %s\n",sr,channels,period,why,snd_strerror(rc));
    snd_pcm_hw_params_free(h);
    return rc;
#undef TRY
}
static int negotiate(int card){
    const unsigned rates[]={48000,44100,32000,16000};
    const unsigned periods[]={512,256,1024};
    char name[48];int rc=-EINVAL;
    primed=phase=held=0;
    for(unsigned mode=0;mode<2;mode++){
        snprintf(name,sizeof name,"%s:%d,0",mode?"plughw":"hw",card);
        fprintf(stderr,"Mic trying %s\n",name);
        for(unsigned i=0;i<4;i++)for(unsigned c=2;c>0;c--)for(unsigned j=0;j<3;j++){
            rc=snd_pcm_open(&dev,name,1,1);
            if(rc<0){dev=NULL;return rc;}
            rc=setup(rates[i],c,periods[j]);
            if(rc>=0)return 0;
            snd_pcm_close(dev);dev=NULL;
        }
    }
    return rc;
}
static napi_value mic(napi_env e,napi_callback_info cb){
    napi_value a;size_t argc=1,n; napi_valuetype t;
    napi_get_cb_info(e,cb,&argc,&a,NULL,NULL);
    if(!argc){close_mic(NULL);return num(e,0);}
    napi_typeof(e,a,&t);
    if(t==napi_string){
        char desc[64];napi_value v;
        snprintf(desc,sizeof desc,"%u Hz  /  %s  /  16-bit",rate,ch==2?"Stereo":"Mono");
        napi_create_string_utf8(e,desc,NAPI_AUTO_LENGTH,&v);return v;
    }
    if(t==napi_number){
        int card;close_mic(NULL);
        if(napi_get_value_int32(e,a,&card)||card<0||card>31)return num(e,-1);
        char name[48];int rc=negotiate(card);
        if(rc<0)return failmic(e,rc);
        snprintf(name,sizeof name,"hw:%d",card);
        if(snd_ctl_open(&mix,name,0)>=0){for(int i=1;i<=64;i++)route(i);}else mix=NULL;
        rc=snd_pcm_start(dev);
        if(rc<0)return failmic(e,rc);
        fprintf(stderr,"Mic capture card %d active\n",card);
        return num(e,1);
    }
    napi_typedarray_type type;void *p;
    if(!dev||napi_get_typedarray_info(e,a,&type,&n,&p,NULL,NULL)||type!=napi_int16_array||n!=128||!p)return num(e,-1);
    memset(p,0,256);
    long avail=snd_pcm_avail_update(dev);
    if(avail==-EPIPE)goto recover;
    if(avail==-EAGAIN)return num(e,0);
    if(avail<0)return failmic(e,avail);
    if(!primed&&avail<prime)return num(e,0);
    primed=1;
    int16_t in[512];
    for(int j=0;avail>(long)limit+256&&j<12;j++){
        long skip=snd_pcm_readi(dev,in,256);
        if(skip==-EPIPE)goto recover;
        if(skip<=0)break;
        skips+=skip;avail-=skip;
        held=phase=0;
    }
    unsigned need=(phase+127*rate)/44100+2;
    if(held<need){
        unsigned request=need-held;
        if(avail<request){gaps++;primed=0;return num(e,0);}
        long got=snd_pcm_readi(dev,in,request);
        if(got==-EPIPE)goto recover;
        if(got==-EAGAIN)return num(e,0);
        if(got<0)return failmic(e,got);
        for(int i=0;i<got;i++)mono[held++]=in[i*ch]; // MIC1 is ADCL
        if(held<need){gaps++;return num(e,0);}
    }
    int16_t *out=p;
    for(unsigned i=0;i<128;i++){
        unsigned ix=phase/44100;
        int frac=phase%44100;
        out[i]=(mono[ix]*(44100-frac)+mono[ix+1]*frac)/44100;
        phase+=rate;
    }
    unsigned consumed=phase/44100;
    phase%=44100;held-=consumed;
    memmove(mono,mono+consumed,held*sizeof(*mono));
    return num(e,128);
recover:
    held=phase=0;
    resets++;primed=0;
    if(snd_pcm_prepare(dev)<0||snd_pcm_start(dev)<0)return failmic(e,-EPIPE);
    return num(e,0);
}
NAPI_MODULE_INIT(){
    napi_value fn;napi_create_function(env,"mic",3,mic,NULL,&fn);
    napi_add_env_cleanup_hook(env,close_mic,NULL);return fn;
}
