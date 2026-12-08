import { useRef, useState } from 'react';
import { parseStl, StlViewer } from '../cad/StlViewer';
import { Card } from '../components/ui';

export function InspectStl() {
  const [file,setFile] = useState<{name:string;bytes:ArrayBuffer}|null>(null);
  const [error,setError] = useState('');
  const generation = useRef(0);
  return <Card className="space-y-4 p-4">
    <div><h2 className="font-semibold">Inspect an STL file</h2>
      <p className="text-sm text-zinc-600 dark:text-zinc-400">Open an STL exported by your CAD tool. The file stays in this browser tab.</p></div>
    <label className="block text-sm">STL file<input className="mt-1 block max-w-full" type="file" accept=".stl" onChange={async event => {
      const input = event.currentTarget;
      const selected = input.files?.[0];
      const request = ++generation.current;
      setError('');setFile(null);
      if (!selected) return;
      try {
        if (!/\.stl$/i.test(selected.name) || !selected.size || selected.size > 5*1024*1024) throw new Error('Choose a non-empty STL file up to 5 MB.');
        const bytes = await selected.arrayBuffer();
        const mesh = parseStl(bytes);
        if (!mesh.triangleCount || mesh.positions.length !== mesh.triangleCount*9 ||
          !mesh.positions.every(Number.isFinite) || !mesh.normals.every(Number.isFinite) ||
          !mesh.bounds.size.every(Number.isFinite) || !mesh.bounds.size.some(size => size>0)) throw new Error('This file does not contain a readable STL mesh.');
        if (request === generation.current) setFile({name:selected.name,bytes});
      } catch (failure) {
        if (request === generation.current) {
          input.value = '';
          setError(failure instanceof Error ? failure.message : 'Could not open that file.');
        }
      }
    }} /></label>
    {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
    {file && <><h3 className="break-words text-sm font-medium">{file.name}</h3>
      <p className="text-xs text-zinc-600 dark:text-zinc-400">STL has no stored units. The viewer assumes millimetres.</p>
      <StlViewer bytes={file.bytes} inspect autoRotate={false} /></>}
  </Card>;
}
