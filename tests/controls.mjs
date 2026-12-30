import {Controls} from '../src/Roam-FM1 v1 Beta/runtime/controls.mjs';
import assert from 'node:assert/strict';
const c=new Controls();let t=0;
function step(mask,dt=60){t+=dt;return c.step(mask,t)}
step(1);assert.deepEqual([...c.held.values()],[['key',7]]);step(0);
step(8192);step(8193);step(8192);step(0);assert(!c.keysMode)
step(8192);step(0);assert(!c.keysMode)
step(16384);step(16385);step(0);assert(!c.keysMode)
step(16384);step(0,600);assert(!c.keysMode)
step(16384);step(0);assert(c.keysMode)
for(const [i,b] of [256,1024,2048,512,8,2,4,1].entries()){
 step(b);assert.deepEqual([...c.held.values()],[['key',[7,9,11,12,14,16,18,19][i]]]);assert.equal(c.ui[40],1<<i);step(0);assert.equal(c.held.size,0)
}
assert.equal(c.selected,0);assert(!c.turning)
step(256|8);assert.equal(c.held.size,2);step(8);assert.equal(c.held.size,1);step(0)
step(8192);step(8192|4);assert.deepEqual([...c.held.values()],[['button',2]]);step(4);step(0);assert(c.keysMode)
step(16);step(0);assert.equal(c.ui[43],-1);assert(!c.pulses.has(12))
step(16);step(17);step(16);step(0);assert.equal(c.octave,-1)
for(let i=0;i<6;i++){step(32);step(0)}assert.equal(c.ui[43],3)
for(let i=0;i<8;i++){step(16);step(0)}assert.equal(c.ui[43],-3)
step(48);step(0);assert.equal(c.octave,-3)
const legacy=new Controls(false);legacy.step(16,0);legacy.step(0,100);assert(legacy.pulses.has(12))
step(128);assert.equal(step(128,1150),'browse');c.reset(128);step(0)
step(16384);step(0);assert(!c.keysMode)
step(512);assert.equal(c.selected,1);step(0);assert.equal(step(2048),1);step(0);
step(48);assert.equal(step(48,2100),'exit');console.log('mapping checks passed')
