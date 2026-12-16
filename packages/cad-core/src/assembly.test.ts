import {test} from 'node:test';
import assert from 'node:assert/strict';
import {makeModelStl} from './model-stl.js';
test('multi-part STL coordinates match translation, rotation and millimetre lengths',()=>{
  const base={profile:'rectangle' as const,width:25.4,depth:12,height:6};
  const view=new DataView(makeModelStl({...base,parts:[{...base,x:100,y:10,z:-3,rotation:90}]}));
  assert.equal(view.getUint32(80,true),24);
  for(const [start,expected] of [[0,[0,25.4,0,12,0,6]],[12,[88,100,10,35.4,-3,3]]] as const){
    const bounds=[Infinity,-Infinity,Infinity,-Infinity,Infinity,-Infinity];
    for(let i=start;i<start+12;i++)for(let j=0;j<9;j++){
      const n=view.getFloat32(84+50*i+12+4*j,true),k=(j%3)*2;
      bounds[k]=Math.min(bounds[k],n);bounds[k+1]=Math.max(bounds[k+1],n);
    }
    expected.forEach((v,i)=>assert(Math.abs(bounds[i]-v)<0.00001));
  }
  assert.throws(()=>makeModelStl({...base,parts:Array(32).fill(base)}));
  assert.throws(()=>makeModelStl({...base,x:NaN}));
});
