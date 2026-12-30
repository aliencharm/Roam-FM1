// SPDX-License-Identifier: GPL-3.0-only
// Build on aarch64 Linux: cc -shared -fPIC -O2 -I/usr/include/node mirror.c -lasound -o ../mirror111.node
#include <node_api.h>
#include <stdio.h>
#include <errno.h>
#include <stdint.h>
#include <string.h>
// Stable libasound.so.2 PCM ABI, no private structs.
typedef struct _snd_pcm snd_pcm_t;
extern int snd_pcm_open(snd_pcm_t**,const char*,int,int);
extern int snd_pcm_close(snd_pcm_t*);
extern int snd_pcm_drop(snd_pcm_t*);
extern int snd_pcm_prepare(snd_pcm_t*);
extern int snd_pcm_set_params(snd_pcm_t*,int,int,unsigned,unsigned,int,unsigned);
extern long snd_pcm_writei(snd_pcm_t*,const void*,unsigned long);
extern const char *snd_strerror(int);
static snd_pcm_t *dev;
static int16_t q[8192];
static unsigned count,xruns,dropped;
static void stop(void *arg){
    if(dev){
        snd_pcm_drop(dev);snd_pcm_close(dev);
        fprintf(stderr,"Roam USB audio closed, underruns %u, dropped frames %u\n",xruns,dropped);
    }
    dev=NULL;count=xruns=dropped=0;
}
static napi_value result(napi_env e,int v){
    napi_value n;napi_create_int32(e,v,&n);return n;
}
static napi_value error(napi_env e,int rc){
    fprintf(stderr,"Roam USB audio unavailable (%s)\n",snd_strerror(rc));
    stop(NULL);return result(e,rc);
}
static napi_value mirror(napi_env e,napi_callback_info info){
    size_t argc=1,len; napi_value a; napi_valuetype type;
    napi_get_cb_info(e,info,&argc,&a,NULL,NULL);
    if(!argc){stop(NULL);return result(e,0);}
    napi_typeof(e,a,&type);
    if(type==napi_string){
        char name[64];
        stop(NULL);
        if(napi_get_value_string_utf8(e,a,name,sizeof name,&len)||len>=63)return result(e,-1);
        int wide=!strncmp(name,"wide:",5);
        int low=!strncmp(name,"low:",4);
        int rc=snd_pcm_open(&dev,wide?name+5:low?name+4:name,0,1); // playback, nonblocking
        if(rc<0){dev=NULL;return error(e,rc);}
        rc=snd_pcm_set_params(dev,2,3,2,44100,1,wide?82000:low?24000:48000);
        if((wide||low)&&rc<0)rc=snd_pcm_set_params(dev,2,3,2,44100,1,48000); // S16_LE, RW_INTERLEAVED
        if(rc<0)return error(e,rc);
        fprintf(stderr,"Roam USB audio open %s 44100 stereo\n",name);
        return result(e,0);
    }
    napi_typedarray_type t;void *p;
    if(!dev||napi_get_typedarray_info(e,a,&t,&len,&p,NULL,NULL)||t!=napi_int16_array||!p||len!=256)return result(e,-1);
    if(count+128>4096){dropped+=count;count=0;}
    memcpy(q+count*2,p,512);count+=128;
    long n=snd_pcm_writei(dev,q,count);
    if(n==-EPIPE){xruns++;int rc=snd_pcm_prepare(dev);if(rc<0)return error(e,rc);}
    else if(n<0&&n!=-EAGAIN&&n!=-EINTR)return error(e,(int)n);
    else if(n>0){count-=n;if(count)memmove(q,q+n*2,count*4);}
    return result(e,0);
}
NAPI_MODULE_INIT(){
    napi_value fn;napi_create_function(env,"mirror",6,mirror,NULL,&fn);
    napi_add_env_cleanup_hook(env,stop,NULL);return fn;
}
