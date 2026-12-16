import {useRef} from 'react';
import type {ModelPart,ModelSource} from '@sv/shared';
import {Button} from '../components/ui';
export const factors={mm:1,cm:10,m:1000,in:25.4};
export type Unit=keyof typeof factors;
export const display=(n:number,u:Unit)=>Number((n/factors[u]).toPrecision(10));
export function downloadText(text:string,name:string,type:string){
  const url=URL.createObjectURL(new Blob([text],{type}));
  const link=document.createElement('a');link.href=url;link.download=name;link.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}
export function PartDrawing({part:p,unit,revision,title,dirty,source}:{part:ModelPart;unit:Unit;revision:number;title:string;dirty:boolean;source:ModelSource}){
  const drawing=useRef<SVGSVGElement>(null);
  const depth=p.profile==='circle'?p.width:p.depth;
  const scale=160/Math.max(depth,p.height,p.width);
  return <details className="mb-2 text-sm"><summary>Dimensioned projections · {unit}</summary>
    <div className="overflow-auto rounded bg-white" role="region" aria-label="Part projections" tabIndex={0}><svg ref={drawing} xmlns="http://www.w3.org/2000/svg" width="810" height="380" viewBox="0 0 810 380" fill="#123456" fontSize="13" fontFamily="sans-serif">
      <rect width="810" height="380" fill="white"/>
      <text x="12" y="21">{title.slice(0,45)} · {p.name.slice(0,30)} · {dirty?'Draft from ':''}Version {revision}</text>
      {['Top','Front','Side'].map((view,i)=>{
        const a=i===2?depth:p.width,b=i===0?depth:p.height,w=a*scale,h=b*scale;
        return <g key={view} transform={'translate('+(12+i*268)+' 54)'} aria-label={view+' projection'}>
          <text y="-9">{view} · {display(a,unit)} × {display(b,unit)} {unit}</text>
          <g fill="#d6e8fa" stroke="#12598c">
            {i===0&&p.profile==='circle'?<circle cx={w/2} cy={w/2} r={w/2}/>:i===0&&p.profile==='triangle'?
              <polygon points={'0,'+h+' '+w+','+h+' '+w/2+',0'}/>:<rect width={w} height={h}/>}
            <path d={'M0 '+(h+4)+'v14m0 -7h'+w+'m0 -7v14 M'+(w+4)+' 0h14m-7 0v'+h+'m-7 0h14'} fill="none"/>
          </g>
          <text y={h+36}>{p.profile==='circle'?'Ø ':''}{display(a,unit)} {unit}</text>
          <text transform={'translate('+(w+33)+' 0) rotate(90)'}>{display(b,unit)} {unit}</text>
        </g>;
      })}
      <text x="12" y="278">Local dimensions · Position {([p.x,p.y,p.z]).map(n=>display(n,unit)).join(', ')} {unit} · Z rotation {p.rotation}° · {p.material?.slice(0,30)}</text>
      <text x="12" y="303">{p.note?.slice(0,98)}</text>
      <text x="12" y="330">Intended tolerance · {p.tolerance||'Unspecified'}</text>
      <text x="12" y="360">Concept reference only · scaled to fit · verify dimensions before fabrication</text>
    </svg></div>
    <Button type="button" onClick={()=>drawing.current&&downloadText(new XMLSerializer().serializeToString(drawing.current),'part.svg','image/svg+xml')}>Export drawing SVG</Button>
    <Button type="button" onClick={()=>downloadText(JSON.stringify(source),'model.json','application/json')}>Export model JSON</Button>
  </details>;
}
