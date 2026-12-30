// SPDX-License-Identifier: GPL-3.0-only
#include <SDL.h>
#include <node_api.h>
#include <stdint.h>
#include <stdio.h>

static int make_font(void);
static SDL_Window *window;
static SDL_Renderer *renderer;
static SDL_Texture *lcd;
static SDL_Joystick *controller;
static SDL_AudioDeviceID audio;
static int lcd_width, lcd_height, audio_period;

static napi_value number(napi_env env, uint32_t value) {
    napi_value result;
    napi_create_uint32(env, value, &result);
    return result;
}

static napi_value fail(napi_env env, const char *reason) {
    napi_throw_error(env, NULL, reason);
    return NULL;
}

static void cleanup(void *unused) {
    (void)unused;
    if (audio) SDL_CloseAudioDevice(audio);
    if (controller) SDL_JoystickClose(controller);
    if (lcd) SDL_DestroyTexture(lcd);
    if (renderer) SDL_DestroyRenderer(renderer);
    if (window) SDL_DestroyWindow(window);
    audio = 0; controller = NULL; lcd = NULL; renderer = NULL; window = NULL;
    SDL_Quit();
}

static napi_value start(napi_env env, napi_callback_info cb) {
    (void)cb;
    if (SDL_Init(SDL_INIT_VIDEO | SDL_INIT_AUDIO | SDL_INIT_JOYSTICK) < 0)
        return fail(env, SDL_GetError());
    SDL_ShowCursor(SDL_DISABLE);
    window = SDL_CreateWindow("Roam-FM1 v1 Beta", SDL_WINDOWPOS_CENTERED, SDL_WINDOWPOS_CENTERED,
                              1024, 768, SDL_WINDOW_FULLSCREEN_DESKTOP);
    if (!window) return fail(env, SDL_GetError());
    renderer = SDL_CreateRenderer(window, -1, 0);
    if (!renderer) return fail(env, SDL_GetError());
    if (SDL_RenderSetLogicalSize(renderer, 1024, 768) < 0) return fail(env, SDL_GetError());
    if(make_font()<0)return fail(env,SDL_GetError());
    for (int i = 0; i < SDL_NumJoysticks() && !controller; i++) {
        const char *name=SDL_JoystickNameForIndex(i);
        if(name&&SDL_strcasestr(name,"brick"))controller=SDL_JoystickOpen(i);
    }
    if(!controller&&SDL_NumJoysticks())controller=SDL_JoystickOpen(0);
    if(controller)fprintf(stderr,"Controller %s\n",SDL_JoystickName(controller));
    return number(env,controller?1:0);
}
static napi_value open_audio(napi_env env,napi_callback_info cb){
    (void)cb;
    if(audio)return number(env,audio_period);
    SDL_AudioSpec want = {0}, got = {0};
    want.freq = 44100;
    want.format = AUDIO_S16SYS;
    want.channels = 2;
    want.samples = 512;
    audio = SDL_OpenAudioDevice(NULL, 0, &want, &got, 0);
    if (!audio) {
        want.samples = 1024;
        audio = SDL_OpenAudioDevice(NULL, 0, &want, &got, 0);
    }
    if (!audio) return fail(env, SDL_GetError());
    audio_period = got.samples;
    SDL_RendererInfo video;
    SDL_GetRendererInfo(renderer, &video);
    fprintf(stderr, "SDL: %s / %s, audio %s %d Hz, %d-frame period\n",
            SDL_GetCurrentVideoDriver(), video.name, SDL_GetCurrentAudioDriver(), got.freq, audio_period);
    return number(env,(uint32_t)audio_period);
}

static napi_value play(napi_env env, napi_callback_info cb) {
    (void)cb;
    SDL_PauseAudioDevice(audio, 0);
    return number(env, 0);
}

static void *typed(napi_env env, napi_value value, napi_typedarray_type want, size_t *len) {
    napi_typedarray_type type;
    void *data;
    if (napi_get_typedarray_info(env, value, &type, len, &data, NULL, NULL) != napi_ok || type != want)
        return NULL;
    return data;
}

static napi_value samples(napi_env env, napi_callback_info cb) {
    napi_value arg;
    size_t argc = 1, len;
    napi_get_cb_info(env, cb, &argc, &arg, NULL, NULL);
    if (argc) {
        const int16_t *pcm = typed(env, arg, napi_int16_array, &len);
        if (!pcm || len > 8192 || len % 2) return fail(env, "Expected stereo Int16Array");
        if (SDL_QueueAudio(audio, pcm, (Uint32)(len * sizeof *pcm)) < 0)
            return fail(env, SDL_GetError());
    }
    return number(env, SDL_GetQueuedAudioSize(audio) / 4);
}

#include <math.h>
#include <string.h>
#define r renderer
#include <poll.h>
#include <unistd.h>
#include <errno.h>
static int connected,activity;
static Uint32 lastMidi;
static napi_value midi(napi_env env,napi_callback_info cb){
    napi_value args[2],result;
    size_t argc=2,len;
    int32_t fd;
    napi_get_cb_info(env,cb,&argc,args,NULL,NULL);
    if(argc!=2||napi_get_value_int32(env,args[0],&fd)!=napi_ok)return fail(env,"Bad MIDI device");
    uint8_t *buf=typed(env,args[1],napi_uint8_array,&len);
    if(!buf||!len)return fail(env,"Bad MIDI buffer");
    connected=fd>=0;
    int n=0;
    if(connected){
        struct pollfd f={fd,POLLIN,0};
        int rc=poll(&f,1,0);
        if(rc<0&&errno!=EINTR)n=-1;
        else if(rc>0 && (f.revents&(POLLHUP|POLLERR|POLLNVAL)))n=-1;
        else if(rc>0 && (f.revents&POLLIN)){
            n=read(fd,buf,len);
            if(n==0)n=-1;
            else if(n<0&&(errno==EAGAIN||errno==EINTR))n=0;
        }
    }
    if(n>0){lastMidi=SDL_GetTicks();activity=1;}
    if(n<0)connected=0;
    napi_create_int32(env,n,&result);
    return result;
}

static void box(int x,int y,int w,int h,unsigned c){
    SDL_SetRenderDrawColor(r,c>>16,c>>8,c,255);
    SDL_RenderFillRect(r,&(SDL_Rect){x,y,w,h});
}
static void disc(int x,int y,int radius,unsigned c){
    for(int i=-radius;i<=radius;i++){
        int dx=sqrt(radius*radius-i*i);
        box(x-dx,y+i,2*dx+1,1,c);
    }
}
#include "font.h"
static SDL_Texture *atlas;
static const unsigned ink=0xf5f6f7,mint=0x6ee5bf,dim=0xabbccb,base=0x101820,panel=0x1b2834,amber=0xffbb60;
static void roundbox(int x,int y,int w,int h,int radius,unsigned color){
    box(x,y+radius,w,h-2*radius,color);
    for(int i=1;i<=radius;i++){
        int dx=radius-(int)sqrt(radius*radius-i*i);
        box(x+dx,y+radius-i,w-2*dx,1,color);
        box(x+dx,y+h-radius+i-1,w-2*dx,1,color);
    }
}
static int make_font(void){
    static Uint32 pixels[288][640];
    for(int g=0;g<95;g++)for(int y=0;y<48;y++)for(int x=0;x<40;x++)
        pixels[g/16*48+y][g%16*40+x]=0xffffffu|((Uint32)glyphs[g][y][x]<<24);
    atlas=SDL_CreateTexture(r,SDL_PIXELFORMAT_ARGB8888,SDL_TEXTUREACCESS_STATIC,640,288);
    if(!atlas)return -1;
    SDL_SetTextureBlendMode(atlas,SDL_BLENDMODE_BLEND);
    SDL_SetTextureScaleMode(atlas,SDL_ScaleModeLinear);
    return SDL_UpdateTexture(atlas,NULL,pixels,640*4);
}
static int glyph(unsigned char c){return c>=32&&c<=126?c-32:31;}
static void text(int x,int y,const char *s,int size,unsigned c,int center){
    int width=0;
    for(const char *p=s;*p;p++)width+=advance[glyph(*p)];
    if(center)x-=width*size/(center==2?36:72);
    SDL_SetTextureColorMod(atlas,c>>16,c>>8,c);
    int dx=0;
    for(;*s;s++){
        int g=glyph(*s);
        SDL_Rect src={g%16*40,g/16*48,40,48},dst={x+dx*size/36,y,40*size/36,48*size/36};
        SDL_RenderCopy(r,atlas,&src,&dst);
        dx+=advance[g];
    }
}
static char legend[22][32];
static int controls[44];
#include "remote111.h"
static float angles[8];
static Uint32 lastDraw;
static int libraryActive;
static const char *outputName(int state){
    return (state&3)==2?"Audio USB":(state&3)==1?"Brick only":"Both";
}
static int dialSeq;
static Uint32 dialAt;
static int fit(const char *s,int size,int limit){
    int w=0;for(const char *p=s;*p;p++)w+=advance[glyph(*p)];
    return w*size>36*limit?36*limit/w:size;
}
static void button(int id,int x,int y){
    static const char *names[]={"FX","SEL","ENV","LFO","EDIT","GLO","HOME","SAVE","ARP","SEQ","PLAY","REC","OCT-","OCT+"};
    static const char *chords[]={"L2 A","L2 B","L2 X","L2 Y","L1 A","L1 B","L1 X","L1 Y","ST A","ST B","ST X","ST Y","L1","R1"};
    int pressed=controls[14]&(1<<id),lit=controls[15+id];
    int hint=id<12&&controls[2]==id/4+1;
    unsigned color=pressed?base:ink;
    const char *alias=legend[id];
    roundbox(x,y,224,70,10,pressed?mint:hint?0x304656:0x213340);
    roundbox(x+10,y+18,61,34,6,pressed?0xc1ffeb:base);
    text(x+40,y+21,chords[id],19,pressed?base:hint?amber:mint,1);
    text(x+137,y+(*alias?1:14),names[id],27,color,1);
    if(*alias)text(x+139,y+36,alias,fit(alias,19,130),pressed?base:dim,1);
    disc(x+209,y+14,5,lit?(id==10&&controls[29]?mint:amber):0x0d1822);
}
static void draw(SDL_Texture *tex){
    static const char *knobs[]={"Select","Presets","Algorithm","Knob 1","Knob 2","Knob 3","Knob 4","Master"};
    Uint32 now=SDL_GetTicks();
    float blend=lastDraw?1.f-expf(-(float)(now-lastDraw)/48.f):1;
    lastDraw=now;
    box(0,0,1024,768,base);
    if(!controls[1]){
        text(16,13,"Roam-FM1",25,mint,0);
        char octave[16];
        snprintf(octave,sizeof octave,controls[43]?"Oct %+d":"Oct %d",controls[43]);
        text(156,16,octave,20,controls[43]?amber:ink,0);
        int active=linkState==2;
        const char *status=active?"FM-1 linked":linkState?"Linking FM-1":connected?(controls[35]?"MIDI + CC":"USB MIDI"):"Brick only";
        unsigned light=active?mint:linkState?amber:connected?mint:dim;
        disc(805,32,8,active&&now-lastPanel<140?amber:!active&&activity&&now-lastMidi<120?amber:light);
        text(826,14,status,24,light,0);
        for(int j=0;j<6;j++){
            button(j+6,16,56+j*78);
            button(j,784,56+j*78);
        }
        button(12,16,524);button(13,784,524);
        SDL_RenderCopy(r,tex,NULL,&(SDL_Rect){256,8,512,512});
        char route[64];
        snprintf(route,sizeof route,"%s",(controls[36]&4)?"Brick (USB offline)":(controls[36]&3)==2?"Audio USB":(controls[36]&3)==1?"Brick only":"Brick + USB");
        text(257,529,route,20,controls[36]&4?amber:mint,0);
        if(!controls[37])text(767,529,"Hold Select for list",20,dim,2);
        else text(767,529,"Select + Start   Mic",20,amber,2);
        keyCount=__builtin_popcount((unsigned)controls[34]);
        if(connected&&!active&&controls[41]>=0){
            char msg[54];snprintf(msg,sizeof msg,"Note %d   Vel %d",controls[41],controls[42]);
            text(766,559,msg,20,mint,2);
            if(!controls[37])text(256,559,"Tap R2   Keys",20,dim,0);
        }else if(active){
            char notes[48];snprintf(notes,sizeof notes,"FM-1   /   %u key%s held",keyCount,keyCount==1?"":"s");
            text(256,559,notes,21,mint,0);text(766,559,"Select   Zoom",20,dim,2);
        }else{
            text(257,559,"L/R Pick    U/D Turn",20,ink,0);
            text(766,559,"Tap R2   Keys",20,ink,2);
        }
        box(16,601,992,2,0x354552);
        if(controls[39]){
            static const char *names[]={"C","D","E","F","G","A","B","C+"};
            static const char *pads[]={"LEFT","DOWN","UP","RIGHT","Y","B","X","A"};
            box(251,555,522,42,base);
            text(766,559,"Tap R2   Knobs",20,mint,2);
            if(!controls[37])text(256,559,"Keys   /   C major",21,mint,0);
            for(int i=0;i<8;i++){
                int x=64+128*i,down=controls[40]&(1<<i);
                roundbox(x-56,619,112,130,10,down?mint:panel);
                text(x,632,pads[i],21,down?base:dim,1);
                text(x,671,names[i],36,down?base:ink,1);
                box(x-31,727,62,4,down?base:(i<4?mint:amber));
            }
        }else
        for(int i=0;i<8;i++){
            int x=64+128*i,y=654,sel=controls[0]==i;
            if(dialSeq!=controls[33]){dialSeq=controls[33];lastDial=controls[32];dialAt=now;}
            int hot=active&&lastDial==i&&now-dialAt<650;
            unsigned color=hot?amber:sel?mint:ink;
            float target=i==7?-2.4f+4.8f*controls[30]/1023.f:controls[6+i]*.145f;
            angles[i]+=(target-angles[i])*blend;
            float a=angles[i];

            disc(x,y,39,hot?amber:sel?mint:0x465b6c);disc(x,y,35,0x192631);disc(x,y,29,0x304656);
            disc(x+22*sin(a),y-22*cos(a),6,color);
            text(x,696,knobs[i],i==2?21:23,color,1);
            const char *label=legend[14+i];
            if(i==7&&controls[31]){
                char buf[16];snprintf(buf,sizeof buf,"%d%%",(controls[30]*100+511)/1023);
                text(x,729,buf,20,dim,1);
            }else if(*label&&SDL_strcasecmp(label,knobs[i]))text(x,729,label,fit(label,18,119),dim,1);
        }
    }else SDL_RenderCopy(r,tex,NULL,&(SDL_Rect){128,0,768,768});
    if(controls[37]){
        int m=controls[37],x=controls[1]?8:256,y=controls[1]?8:558;
        if(!controls[1])box(251,555,282,42,base);
        roundbox(x,y,controls[1]?113:250,34,6,panel);
        text(x+9,y+3,m<0?"Mic error":m==2?"Mic on":"Mic off",20,m==2?mint:m<0?amber:dim,0);
        if(m==2){
            int bx=controls[1]?x:x+94,by=controls[1]?y+37:y+12,w=controls[1]?113:144;
            box(bx,by,w,10,0x40525c);
            if(controls[38])box(bx,by,w*controls[38]/100,10,controls[38]>95?amber:mint);
        }
    }
    if(controls[5]>240||controls[4]){
        int leave=controls[4]>0;
        roundbox(238,320,548,116,12,base);
        text(512,340,leave?"Hold L1 + R1 to exit":"Firmware list",34,ink,1);
        box(260,408,504*(leave?controls[4]:controls[5])/(leave?2000:1100),7,mint);
    }
    SDL_RenderPresent(r);
}
static napi_value menu(napi_env env,napi_callback_info cb){
    napi_value args[12],item;size_t argc=12,n;
    uint32_t rows;int32_t sel,count,cloud,state,filter;
    napi_get_cb_info(env,cb,&argc,args,NULL,NULL);
    if(argc!=12||napi_get_array_length(env,args[0],&rows)!=napi_ok||rows>6)return fail(env,"Bad list");
    napi_get_value_int32(env,args[2],&sel);napi_get_value_int32(env,args[3],&count);
    napi_get_value_int32(env,args[4],&cloud);napi_get_value_int32(env,args[5],&libraryActive);
    napi_get_value_int32(env,args[6],&state);napi_get_value_int32(env,args[9],&filter);
    int32_t mic=0,level=0;
    napi_get_value_int32(env,args[10],&mic);napi_get_value_int32(env,args[11],&level);
    char summary[82]={0},action[32]={0},buf[160];
    napi_get_value_string_utf8(env,args[7],summary,sizeof summary,&n);
    napi_get_value_string_utf8(env,args[8],action,sizeof action,&n);
    box(0,0,1024,768,base);
    text(40,19,"Roam-FM1 v1 Beta",29,mint,0);text(318,22,"Firmware Library",26,ink,0);
    roundbox(620,16,364,49,10,panel);
    text(638,26,"START   Audio",21,dim,0);text(964,23,outputName(state),24,mint,2);
    roundbox(40,82,186,52,10,cloud?panel:mint);
    roundbox(237,82,240,52,10,cloud?mint:panel);
    text(133,92,"LOCAL",24,cloud?dim:base,1);
    text(357,92,"ONLINE RFM1",24,cloud?base:dim,1);
    if(!cloud){
        text(505,94,mic==2?"SELECT   Stop mic":mic<0?"SELECT   Retry mic":"SELECT   Test mic",21,mic==2?mint:amber,0);
        if(mic==2){
            for(int j=0;j<20;j++)roundbox(719+j*13,149,10,20,2,level>j*5?(j>16?amber:mint):0x304656);
        }
    }
    if(cloud&&filter<3)text(506,94,filter==1?"SELECT   Updates":filter==2?"SELECT   New":"SELECT   All",21,amber,0);
    snprintf(buf,sizeof buf,"%d / %d",count?sel+1:0,count);
    text(978,90,buf,25,ink,2);
    text(44,146,summary,fit(summary,21,mic==2?655:925),mic==2?(strstr(summary,"CLIP")?amber:ink):dim,0);
    if(!rows)text(512,373,cloud?(filter==4?"Offline   /   Check Wi-Fi and retry":filter==3?"Fetching live releases...":"No matching releases"):"Open Online RFM1 to install firmware",28,dim,1);
    for(int i=0;i<(int)rows;i++){
        char tag[32]={0};
        napi_get_element(env,args[0],i,&item);
        if(napi_get_value_string_utf8(env,item,buf,sizeof buf,&n)!=napi_ok)continue;
        napi_get_element(env,args[1],i,&item);napi_get_value_string_utf8(env,item,tag,sizeof tag,&n);
        if(n>44){buf[41]=0;strcat(buf,"...");}
        int y=187+i*75,hi=i==sel%6;
        roundbox(40,y,944,66,10,hi?mint:panel);
        text(62,y+13,buf,fit(buf,28,720),hi?base:ink,0);
        unsigned accent=!strcmp(tag,"Installed")||!strcmp(tag,"Previous")?dim:!strcmp(tag,"New")?mint:amber;
        text(956,y+17,tag,22,hi?base:accent,2);
    }
    text(44,649,"L1 / R1   Tabs",22,mint,0);
    text(275,649,mic==2?"Left / Right   Gain":"Left / Right   Page",21,mic==2?mint:dim,0);
    text(556,649,mic==2?"Y   Reset":"Y / X   Letter",21,dim,0);
    if(mic==2)text(975,649,"X   Latency",22,amber,2);
    if(!cloud&&mic!=2){
        const char *label=(state&48)==16?"L2  Latency  Fast (experimental)":(state&48)==32?"L2  Latency  Balanced":"L2  Latency  Stable";
        text(975,649,label,fit(label,22,280),(state&48)==16?0xff927d:amber,2);
    }
    if(cloud)text(975,649,"L2   Refresh",22,amber,2);
    box(40,692,944,2,0x354552);
    text(44,709,libraryActive?"B   Back":"B   Exit",24,ink,0);
    if(state&12)text(480,712,state&8?"Audio setting not saved":"USB offline   /   Brick playing",19,amber,1);
    text(975,708,action,25,mint,2);
    SDL_RenderPresent(r);
    return number(env,0);
}
static napi_value notice(napi_env env,napi_callback_info cb){
    napi_value args[3];size_t n=3;
    char line[3][128];
    napi_get_cb_info(env,cb,&n,args,NULL,NULL);
    if(n!=3)return fail(env,"Need three lines");
    for(int i=0;i<3;i++){
        size_t used=0;
        if(napi_get_value_string_utf8(env,args[i],line[i],sizeof line[i],&used)!=napi_ok)return fail(env,"Bad text");
    }
    box(0,0,1024,768,base);
    roundbox(55,156,914,456,24,panel);
    text(512,227,line[0],30,mint,1);
    text(512,332,line[1],strlen(line[1])>28?28:40,ink,1);
    text(512,469,line[2],25,dim,1);
    SDL_RenderPresent(r);
    return number(env,0);
}
static napi_value silence(napi_env env,napi_callback_info cb){
    if(audio){SDL_PauseAudioDevice(audio,1);SDL_ClearQueuedAudio(audio);}
    memset(angles,0,sizeof angles);lastDraw=0;connected=activity=0;
    return number(env,0);
}
static napi_value input(napi_env env,napi_callback_info cb){
    napi_value arg;
    size_t argc=1,len;
    napi_get_cb_info(env,cb,&argc,&arg,NULL,NULL);
    int32_t *out=argc?typed(env,arg,napi_int32_array,&len):NULL;
    if(!out||len<32)return fail(env,"Bad input buffer");
    out[0]=out[1]=out[2]=0;
    SDL_Event e;
    while(SDL_PollEvent(&e)){
        if(e.type==SDL_QUIT || (e.type==SDL_KEYDOWN&&e.key.keysym.sym==SDLK_ESCAPE))return number(env,4096);
        if(e.type==SDL_JOYBUTTONDOWN&&controller&&e.jbutton.which==SDL_JoystickInstanceID(controller))
            out[2]=1+e.jbutton.button;
        if(!out[2]&&e.type==SDL_KEYDOWN&&!e.key.repeat)out[2]=1024+e.key.keysym.scancode;
    }
    if(!controller)return number(env,0);

    int map[]={6,5,7,8,9,10,14,15};
    int hat=SDL_JoystickGetHat(controller,0),x=SDL_JoystickGetAxis(controller,0),y=SDL_JoystickGetAxis(controller,1);
    int mask=0;
    for(int i=0;i<8;i++)mask|=SDL_JoystickGetButton(controller,map[i])<<i;
    if(SDL_JoystickGetButton(controller,11))mask|=8192;
    if(SDL_JoystickGetButton(controller,12))mask|=16384;
    if((hat&8)||x<-16000)mask|=1<<8;
    if((hat&2)||x>16000)mask|=1<<9;
    if((hat&4)||y>16000)mask|=1<<10;
    if((hat&1)||y<-16000)mask|=1<<11;
    return number(env,mask);
}
static napi_value screen(napi_env env, napi_callback_info cb) {
    napi_value argv[6];
    size_t argc = 6, len;
    uint32_t w, h;
    napi_get_cb_info(env, cb, &argc, argv, NULL, NULL);
    if (argc != 6 || napi_get_value_uint32(env, argv[1], &w) != napi_ok ||
        napi_get_value_uint32(env, argv[2], &h) != napi_ok || !w || !h || w > 1024 || h > 1024)
        return fail(env, "Invalid LCD dimensions");
    const uint16_t *pixels = typed(env, argv[0], napi_uint16_array, &len);
    if (!pixels || len != w * h) return fail(env, "Invalid LCD pixels");
    if (!lcd || lcd_width != (int)w || lcd_height != (int)h) {
        if (lcd) SDL_DestroyTexture(lcd);
        lcd = SDL_CreateTexture(renderer, SDL_PIXELFORMAT_RGB565, SDL_TEXTUREACCESS_STREAMING, (int)w, (int)h);
        if (!lcd) return fail(env, SDL_GetError());
        SDL_SetTextureScaleMode(lcd,SDL_ScaleModeLinear);
        lcd_width = (int)w; lcd_height = (int)h;
    }
    if (SDL_UpdateTexture(lcd, NULL, pixels, (int)(w * 2)) < 0) return fail(env, SDL_GetError());
    int32_t *ui=typed(env,argv[3],napi_int32_array,&len);
    if(!ui||len<44)return fail(env,"Bad panel state");
    memcpy(controls,ui,sizeof controls);
    for(int i=0;i<22;i++){
        napi_value v;
        if(napi_get_element(env,argv[4],i,&v)!=napi_ok||napi_get_value_string_utf8(env,v,legend[i],32,&len)!=napi_ok)legend[i][0]=0;
    }
    uint8_t *levels=typed(env,argv[5],napi_uint8_array,&len);
    if(levels&&len>=44)feedback(pixels,w,h,levels,controls[29]);
    draw(lcd);
    return number(env,0);
}
static napi_value init(napi_env env, napi_value exports) {
    const napi_property_descriptor api[] = {
        { .utf8name = "vox", .method = voxMode },
        { .utf8name = "link", .method = link10 },
        { .utf8name = "notice", .method = notice }, { .utf8name = "silence", .method = silence },
        { .utf8name = "menu", .method = menu }, { .utf8name = "audio", .method = open_audio },
        { .utf8name = "start", .method = start }, { .utf8name = "play", .method = play },
        { .utf8name = "samples", .method = samples }, { .utf8name = "input", .method = input },
        { .utf8name = "midi", .method = midi }, { .utf8name = "screen", .method = screen }
    };
    napi_define_properties(env, exports, sizeof api / sizeof api[0], api);
    napi_add_env_cleanup_hook(env, cleanup, NULL);
    return exports;
}

NAPI_MODULE(NODE_GYP_MODULE_NAME, init)
