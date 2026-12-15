import {useRef,useState} from 'react';
import {frameControls,type DesignLevel,type DiagramSource,type FrameControl,type Screen} from '@sv/shared';
import {Button,Input,Select} from '../components/ui';
import {exportDraft} from './export';

const bounds=(s:Screen)=>[s.width??(s.size==='mobile'?390:1280),s.height??(s.size==='mobile'?844:800)];
function fit(e:FrameControl,s:Screen){
  const [w,h]=bounds(s);
  const width=Math.min(w,Math.max(16,Math.round(e.width))),height=Math.min(h,Math.max(16,Math.round(e.height)));
  return {...e,width,height,x:Math.max(0,Math.min(w-width,Math.round(e.x))),y:Math.max(0,Math.min(h-height,Math.round(e.y)))};
}
const newId=()=>crypto.randomUUID();

export function Wireframes({source,change,disabled=false,level='beginner'}:{level?:DesignLevel;source:DiagramSource;change?:(s:DiagramSource)=>void;disabled?:boolean}){
  const screens=source.screens!;
  const [screenId,selectScreen]=useState(screens[0].id);
  const screen=screens.find(s=>s.id===screenId)??screens[0];
  const [w,h]=bounds(screen);
  const [selected,select]=useState('');
  const item=screen.elements.find(e=>e.id===selected);
  const [zoom,setZoom]=useState(1);
  const [preview,setPreview]=useState(!change);
  const [snap,setSnap]=useState(true);
  const [library,store]=useState<FrameControl>();
  const [error,setError]=useState('');
  const svg=useRef<SVGSVGElement>(null);
  const drag=useRef<{x:number;y:number;item:FrameControl;record:boolean}|null>(null);
  const undo=useRef<DiagramSource[]>([]),redo=useRef<DiagramSource[]>([]);
  function update(next:Screen[],record=true){
    if(disabled||!change)return;
    const value={...source,screens:next};
    if(new Blob([JSON.stringify(value)]).size>185000){setError('Document limit reached. Use fewer or smaller images.');return;}
    if(record){undo.current=[...undo.current.slice(-29),source];redo.current=[];}
    setError('');change(value);
  }
  function travel(back:boolean){
    const [from,to]=back?[undo,redo]:[redo,undo];
    if(!from.current.length||!change||disabled)return;
    to.current.push(source);change(from.current.pop()!);select('');
  }
  function edit(part:Partial<Screen>,record=true){
    const next={...screen,...part};
    update(screens.map(s=>s===screen?{...next,elements:next.elements.map(e=>fit(e,next))}:s),record);
  }
  function patch(part:Partial<FrameControl>,record=true){
    edit({elements:screen.elements.map(e=>e===item?{...e,...part}:e)},record);
  }
  function add(type:FrameControl['type'],copy?:FrameControl){
    const element={type,label:type,x:24,y:24+screen.elements.length*56%700,width:180,height:44,...copy,id:newId()};
    edit({elements:[...screen.elements,element]});select(element.id);
  }
  function insert(copy:boolean){
    const next:Screen={id:newId(),name:'Screen '+(screens.length+1),size:screen.size,width:screen.width,height:screen.height,elements:copy?screen.elements.map(e=>({...e,id:newId()})):[]};
    update([...screens,next]);selectScreen(next.id);select('');
  }
  function resize(width:number,height:number,size=screen.size){
    if(![width,height].every(n=>Number.isInteger(n)&&n>=160&&n<=4096)){
      setError('Use whole pixels from 160 to 4096.');return;
    }
    if(screen.elements.some(el=>el.x+el.width>width||el.y+el.height>height)){
      setError('Move or resize elements inside the new bounds first.');return;
    }
    edit({size,width,height});
  }
  function starter(){
    edit({elements:[
      {id:newId(),type:'Text',label:'Welcome',x:12,y:12,width:w-24,height:40,fontSize:20,bold:true},
      {id:newId(),type:'Input',label:'Your name',x:12,y:58,width:w-24,height:36},
      {id:newId(),type:'Button',label:'Continue',x:12,y:104,width:w-24,height:40}
    ]});
  }
  function exportScreen(){
    if(!svg.current)return;
    const clone=svg.current.cloneNode(true) as SVGSVGElement;
    clone.setAttribute('width',String(w));clone.setAttribute('height',String(h));
    clone.querySelectorAll('[data-selection]').forEach(el=>el.remove());
    const url=URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(clone)],{type:'image/svg+xml'}));
    const a=document.createElement('a');a.href=url;a.download='screen.svg';a.click();setTimeout(()=>URL.revokeObjectURL(url),500);
  }
  return <div className="space-y-3 text-sm" onKeyDown={e=>{
    if(disabled||preview||['INPUT','SELECT','TEXTAREA'].includes((e.target as HTMLElement).tagName))return;
    if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'){e.preventDefault();travel(!e.shiftKey);}
    if(item&&e.key==='Delete')edit({elements:screen.elements.filter(el=>el!==item)});
  }}>
    <div className="flex flex-wrap items-center gap-2">
      <label>Screen<Select aria-label="Screen" value={screen.id} onChange={e=>{selectScreen(e.target.value);select('');}}>
        {screens.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</Select></label>
      {change&&<Button type="button" variant="secondary" onClick={()=>setPreview(!preview)}>{preview?'Edit screens':'Play prototype'}</Button>}
      <label className="flex items-center gap-2">Zoom <span className="tabular-nums">{Math.round(zoom*100)}%</span><input aria-label="Zoom" type="range" min=".25" max="2" step=".25" value={zoom} onChange={e=>setZoom(+e.target.value)}/></label>
      <Button type="button" variant="secondary" onClick={exportScreen}>Export screen SVG</Button>
      <Button type="button" variant="secondary" onClick={()=>exportDraft(source,'screens')}>Export JSON</Button>
    </div>
    {!preview&&<>
      {level==='beginner'&&<p>Add a button, then choose a destination under Navigate to. Use Play prototype to try the path.</p>}
      {!screen.elements.length&&<Button type="button" onClick={starter}>Start welcome form</Button>}
      <details open={level!=='beginner'}><summary>Custom screen size · {w} × {h} px</summary>
        <div className="flex flex-wrap gap-2" key={screen.id+w+','+h}>
          <label>Screen width (px)<Input type="number" defaultValue={w} onBlur={e=>resize(+e.target.value,h)}/></label>
          <label>Screen height (px)<Input type="number" defaultValue={h} onBlur={e=>resize(w,+e.target.value)}/></label>
        </div>
      </details>
      <div className="flex flex-wrap items-end gap-2">
        <label>Screen name<Input value={screen.name} maxLength={60} onChange={e=>edit({name:e.target.value})}/></label>
        <label>Frame<Select value={w===390&&h===844?'mobile':w===1280&&h===800?'desktop':'custom'} onChange={e=>e.target.value==='mobile'?resize(390,844,'mobile'):resize(1280,800,'desktop')}><option value="custom" disabled>Custom</option><option value="mobile">Mobile 390 × 844</option><option value="desktop">Desktop 1280 × 800</option></Select></label>
        <Button type="button" disabled={screens.length>=20} onClick={()=>insert(false)}>Add screen</Button>
        <Button type="button" disabled={screens.length>=20} onClick={()=>insert(true)}>Duplicate screen</Button>
        <Button type="button" disabled={screens.length===1} onClick={()=>update(screens.filter(s=>s!==screen).map(s=>({...s,elements:s.elements.map(e=>e.target===screen.id?{...e,target:undefined}:e)})))}>Delete screen</Button>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {frameControls.map(type=><Button type="button" size="sm" variant="secondary" disabled={screen.elements.length>=80} key={type} onClick={()=>add(type)}>Add {type}</Button>)}
        <Button type="button" size="sm" disabled={!undo.current.length} onClick={()=>travel(true)}>Undo</Button>
        <Button type="button" size="sm" disabled={!redo.current.length} onClick={()=>travel(false)}>Redo</Button>
        {library&&<Button type="button" disabled={screen.elements.length>=80} onClick={()=>add(library.type,{...library,target:screens.some(s=>s.id===library.target)?library.target:undefined})}>Place copied control</Button>}
        <label><input type="checkbox" checked={snap} onChange={e=>setSnap(e.target.checked)}/> Snap 8 px</label>
      </div>
    </>}
    {error&&<p role="alert">{error}</p>}
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_16rem]">
      <div tabIndex={0} role="region" aria-label="Screen viewport" className="min-w-0 max-h-[65vh] overflow-auto rounded-lg bg-slate-200 p-4">
        <svg ref={svg} role="group" aria-label="Screen canvas" className="mx-auto shadow" width={w*zoom} height={h*zoom} viewBox={`0 0 ${w} ${h}`}
          onPointerMove={e=>{
            const d=drag.current;if(!d||disabled||preview)return;
            const grid=snap?8:1;
            patch({x:Math.round((d.item.x+(e.clientX-d.x)/zoom)/grid)*grid,y:Math.round((d.item.y+(e.clientY-d.y)/zoom)/grid)*grid},d.record);
            d.record=false;
          }} onPointerUp={()=>drag.current=null} onPointerCancel={()=>drag.current=null}>
          <rect width={w} height={h} fill="white"/>
          {screen.elements.map(el=>{
            const {width,height}=el;
            function activate(){if(preview){if(el.target)selectScreen(el.target);}else select(el.id);}
            return <g key={el.id} role="button" aria-pressed={preview ? undefined : el===item} tabIndex={0} aria-label={el.label} transform={`translate(${el.x} ${el.y})`}
              style={{touchAction:preview?'auto':'none',cursor:preview?'pointer':'move'}}
              onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();activate();}}}
              onPointerDown={e=>{if(preview||disabled)return;select(el.id);e.currentTarget.setPointerCapture(e.pointerId);drag.current={item:el,x:e.clientX,y:e.clientY,record:true};}}
              onClick={activate}>
              <rect width={width} height={height} rx={el.radius??(el.type==='Card'?14:5)}
                fill={el.fill??(el.type==='Button'?'#155e97':el.type==='Input'?'white':el.type==='Text'?'transparent':'#eef2f7')}
                stroke={el.type==='Text'?'none':'#a1b4cb'}/>
              {el.type==='Image'&&el.image?<image href={el.image} width={width} height={height}/>:
                <text x={el.type==='Button'?width/2:8} y={height/2+5} fontSize={el.fontSize??14} fontWeight={el.bold?'bold':'normal'} fontFamily="sans-serif"
                  textAnchor={el.type==='Button'?'middle':'start'} fill={el.ink??(el.type==='Button'?'white':el.type==='Input'?'#64748b':'#132d42')}>
                  {el.label.slice(0,Math.max(1,Math.floor((width-12)/((el.fontSize??14)*.56))))}</text>}
              {!preview&&el===item&&<rect data-selection="1" width={width} height={height} fill="none" stroke="#0284c7" strokeWidth="3"/>}
            </g>;
          })}
        </svg>
      </div>
      {!preview?<div className="space-y-2">
        <p className="break-words rounded-md bg-blue-50 p-2 dark:bg-blue-950">
          {item ? <><strong>{item.type}</strong> · {item.width} × {item.height} px · X {item.x}, Y {item.y}</> : 'Select a control on the canvas or choose one below to edit it.'}
        </p>
        <label>Element<Select value={selected} onChange={e=>select(e.target.value)}><option value="">Choose element</option>
          {screen.elements.map(e=><option key={e.id} value={e.id}>{e.type} · {e.label}</option>)}</Select></label>
        {item&&<>
          <label>Element text<Input maxLength={120} value={item.label} onChange={e=>patch({label:e.target.value})}/></label>
          {item.type==='Image'&&<input type="file" disabled title="Images disabled pending security review" aria-label="PNG image" accept="image/png" className="w-full" onChange={e=>{
            const file=e.target.files?.[0];if(!file)return;
            if(file.size>44000||file.type!=='image/png'){setError('Choose a PNG under 44 KB.');return;}
            const reader=new FileReader();reader.onload=()=>{const image=String(reader.result);
              const bytes=atob(image.split(',')[1]);const view=new DataView(Uint8Array.from(bytes,c=>c.charCodeAt(0)).buffer);
              if(!image.startsWith('data:image/png;base64,iVBORw0KGgo')||bytes.length<33||view.getUint32(16)>1024||view.getUint32(20)>1024){setError('Use PNG up to 1024 × 1024.');return;}
              patch({image});};reader.readAsDataURL(file);
          }}/>}
          <details open={level!=='beginner'}><summary>Size and position</summary><p className="py-2 text-xs">Pixels from the top left of the screen. X moves right and Y moves down.</p><div className="grid grid-cols-2 gap-2">{(['x','y','width','height'] as const).map(k=><label key={k}>{k}<Input type="number" value={item[k]} onChange={e=>patch({[k]:Number(e.target.value)})}/></label>)}</div>
          </details><label>Navigate to<Select value={item.target??''} onChange={e=>patch({target:e.target.value||undefined})}><option value="">No link</option>
            {screens.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</Select></label>
          <details open={level!=='beginner'}><summary>Appearance and layers</summary>
          <label>Fill color<input type="color" value={item.fill??(item.type==='Button'?'#155e97':'#eef2f7')} onChange={e=>patch({fill:e.target.value})}/></label>
          <label>Text color<input type="color" value={item.ink??(item.type==='Button'?'#ffffff':'#132d42')} onChange={e=>patch({ink:e.target.value})}/></label>
          <label>Font size (px)<Input type="number" min="8" max="96" value={item.fontSize??14} onChange={e=>patch({fontSize:Math.min(96,Math.max(8,Math.round(+e.target.value)))})}/></label>
          <label><input type="checkbox" checked={!!item.bold} onChange={e=>patch({bold:e.target.checked})}/> Bold</label>
          <Button type="button" onClick={()=>edit({elements:[...screen.elements.filter(e=>e!==item),item]})}>Bring to front</Button>
          <Button type="button" onClick={()=>edit({elements:[item,...screen.elements.filter(e=>e!==item)]})}>Send to back</Button>
          <Button type="button" onClick={()=>patch({x:(w-item.width)/2})}>Center horizontally</Button>
          <Button type="button" onClick={()=>patch({y:(h-item.height)/2})}>Center vertically</Button>
          </details>
          <details open={level==='advanced'}><summary>Reuse and spacing</summary>
            <p>Right {w-item.width-item.x} px · Bottom {h-item.height-item.y} px</p>
            <label>Corner radius<Input type="number" value={item.radius??(item.type==='Card'?14:5)} onChange={e=>patch({radius:Math.max(0,Math.min(128,Math.round(+e.target.value)))})}/></label>
            <Button type="button" onClick={()=>store(item)}>Copy for another screen</Button>
          </details>
          <Button type="button" disabled={screen.elements.length>=80} onClick={()=>add(item.type,{...item,x:item.x+16,y:item.y+16})}>Duplicate element</Button>
          <Button type="button" variant="secondary" onClick={()=>edit({elements:screen.elements.filter(el=>el!==item)})}>Delete element</Button>
        </>}
      </div>:<p>Choose a linked control to change screens. Inputs are visual examples.</p>}
    </div>
  </div>;
}
