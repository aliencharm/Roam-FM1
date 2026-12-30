import {install} from '../src/Roam-FM1 v1 Beta/runtime/cloud.mjs';
import {mkdtempSync,writeFileSync,readFileSync,readdirSync,rmSync,mkdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
const file='fmini-2.6.0.rfm1', old='fmini-2.5.0.rfm1', prev='fmini-2.4.0.rfm1';
const b=readFileSync(process.argv[2]);
const row={file,url:'https://remotefm1.com/'+file,size:b.length,hash:createHash('sha256').update(b).digest('hex')};
const wd=process.cwd(),test=mkdtempSync(join(tmpdir(),'roam-test-'));
try{
 process.chdir(test);mkdirSync('firmwares');
 const put=(n,v)=>writeFileSync('firmwares/'+n,v), read=n=>readFileSync('firmwares/'+n),files=()=>readdirSync('firmwares').sort();
 put(old,b);put(prev,b);
 await assert.rejects(install(row,b.subarray(1),[old]),/Integrity/);
 assert.deepEqual(read(old),b);
 await install(row,b,[old,prev]);assert.deepEqual(files(),[file]);assert.deepEqual(read(file),b);
 put(file,'same-version');await install(row,b);assert.deepEqual(files(),[file]);assert.deepEqual(read(file),b);
 put(old,b);put(file,'existing');put('custom.old','keep');
 await assert.rejects(install(row,b,[old,'different-1.rfm1']),/Invalid previous/);
 assert.deepEqual(read(old),b);assert.equal(read(file).toString(),'existing');
 assert.deepEqual(files(),['custom.old',old,file].sort());
 await install(row,b,[old]);assert.equal(read('custom.old').toString(),'keep');assert.deepEqual(files(),['custom.old',file]);
 console.log('Passed integrity rejection, upgrade, rebuild, rollback, cleanup and old-file preservation');
}finally{process.chdir(wd);rmSync(test,{recursive:true,force:true})}
