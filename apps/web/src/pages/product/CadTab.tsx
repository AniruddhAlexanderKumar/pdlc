import { useRef, useState, type ChangeEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowRight,
  Box,
  CheckCircle,
  Clock,
  Coins,
  Download,
  Eye,
  FileCode,
  FileUp,
  History,
  Maximize2,
  Plus,
  Printer,
  Scale
} from 'lucide-react';
import type { DesignDetail, DesignDocument, ModelSource, Product, ProductCadModel, Project } from '@sv/shared';
import { StlViewer } from '../../cad/StlViewer';
import { Button, Card, CardHeader, Input, Select, cx } from '../../components/ui';
import { useToast } from '../../components/Toast';
import { get, post, put } from '../../api/client';
import { useSession } from '../../api/hooks';
import { recordsKey } from '../../api/journeyRecords';
import { useMoney } from '../../lib/money';

interface CadTabProps {
  product: Product;
}

interface CadApiResponse {
  model: ProductCadModel | null;
  revisions: Array<{
    revision: number;
    byteSize: number;
    authorId: string | null;
    summary: string;
    createdAt: string;
  }>;
}

// Convert Blob to Base64 string
function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const base64 = (reader.result as string).split(',')[1];
      resolve(base64);
    };
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

function ProductModelStudio({ product }: CadTabProps) {
  const { workspace } = useSession();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [title, setTitle] = useState('');
  const [projectId, setProjectId] = useState('');
  const modelsKey = ['designs', workspace.id, 'product-models', product.id];
  const projects = useQuery({ queryKey: ['projects'], queryFn: () => get<Project[]>('/projects') });
  const models = useQuery({
    queryKey: modelsKey,
    queryFn: () => get<DesignDocument[]>(`/designs?productId=${product.id}&kind=model`)
  });
  const create = useMutation({
    mutationFn: (name: string) => post<DesignDetail<ModelSource>>('/designs', {
      title: name, kind: 'model', productId: product.id, projectId: projectId || null
    }),
    onSuccess: ({ document }) => {
      void queryClient.invalidateQueries({ queryKey: modelsKey });
      if (document.projectId) void queryClient.invalidateQueries({ queryKey: recordsKey(document.projectId) });
      navigate(`/designs/${document.id}`);
    }
  });

  return <Card className="space-y-5 p-5">
    <header className="space-y-2">
      <Link className="text-sm font-medium text-blue-700 underline dark:text-blue-300" to={`/products/${product.id}/cad`}>Back to 3D CAD</Link>
      <h2 className="text-xl font-semibold">3D Design Studio</h2>
      <p className="text-sm text-zinc-600 dark:text-zinc-400">
        Build a box, cylinder, or triangular prism. Set its dimensions, inspect the 3D preview, and save a version for {product.name}.
      </p>
    </header>
    <form className="flex flex-wrap items-end gap-3" onSubmit={event => {
      event.preventDefault();
      if (title.trim() && !create.isPending) create.mutate(title.trim());
    }}>
      <label className="min-w-0 flex-1 text-sm sm:max-w-xs">
        Model name
        <Input value={title} onChange={event => setTitle(event.target.value)} maxLength={120} required />
      </label>
      {Boolean(projects.data?.length) && <label className="block w-full text-sm sm:max-w-xs">
        Journey project (optional)
        <Select value={projectId} onChange={event => setProjectId(event.target.value)}>
          <option value="">Product only</option>
          {projects.data?.map(project => <option key={project.id} value={project.id}>{project.name}</option>)}
        </Select>
      </label>}
      <Button type="submit" disabled={!title.trim() || create.isPending}>{create.isPending ? 'Creating…' : 'Create 3D model'}</Button>
    </form>
    {create.error && <p role="alert" className="text-sm text-rose-700 dark:text-rose-300">{create.error.message}</p>}
    <section className="space-y-2" aria-label="Editable product models">
      <h3 className="font-semibold">Editable models</h3>
      {models.isPending && <p role="status" className="text-sm">Loading models…</p>}
      {models.error && <p role="alert" className="text-sm text-rose-700 dark:text-rose-300">{models.error.message}</p>}
      {models.data?.length === 0 && <p className="text-sm text-zinc-600 dark:text-zinc-400">Create your first editable model above.</p>}
      {models.data && models.data.length > 0 && <ul className="divide-y divide-zinc-200 dark:divide-zinc-800">
        {models.data.map(model => <li key={model.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
          <Link className="min-w-0 break-words font-medium text-blue-700 underline dark:text-blue-300" to={`/designs/${model.id}`}>{model.title}</Link>
          <span className="text-zinc-600 dark:text-zinc-400">Version {model.headRevision}</span>
        </li>)}
      </ul>}
    </section>
  </Card>;
}

export function CadTab({ product }: CadTabProps) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const { fmt } = useMoney();
  const [searchParams, setSearchParams] = useSearchParams();
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Mode check: ?mode=studio launches the edge-to-edge dedicated 3D CAD studio
  const isStudio = searchParams.get('mode') === 'studio';

  // 3D Printing material estimator states
  const [materialType, setMaterialType] = useState<'pla' | 'petg' | 'abs' | 'resin'>('pla');
  const [infillDensity, setInfillDensity] = useState<number>(20);
  const [activePreviewRevision, setActivePreviewRevision] = useState<number | null>(null);

  // 1. Fetch persistent 3D model metadata from database
  const cadQuery = useQuery<CadApiResponse>({
    queryKey: ['product-cad', product.id],
    queryFn: () => get<CadApiResponse>(`/products/${product.id}/cad-model`),
    refetchOnWindowFocus: false
  });

  // 2. Mutation to persist exported STL to database
  const saveMutation = useMutation({
    mutationFn: async ({ filename, blob, summary }: { filename: string; blob: Blob; summary?: string }) => {
      const stlBase64 = await blobToBase64(blob);
      return post<{ model: ProductCadModel }>(`/products/${product.id}/cad-model`, {
        filename,
        stlBase64,
        summary
      });
    },
    onSuccess: (data) => {
      void queryClient.invalidateQueries({ queryKey: ['product-cad', product.id] });
      void queryClient.invalidateQueries({ queryKey: ['products'] });
      setActivePreviewRevision(null);
      toast.success(`Saved revision ${data.model.headRevision} of “${data.model.filename}” to ${product.name}`);
    },
    onError: (err: any) => {
      toast.error(err?.message || 'Failed to persist CAD model to database');
    }
  });

  // 3. Mutation to add estimated filament to product Bill of Materials (BOM)
  const addBomMutation = useMutation({
    mutationFn: async ({ name, costPerKg, grams }: { name: string; costPerKg: number; grams: number }) => {
      const catalog = await get<Array<{ id: string; name: string }>>('/materials');
      let matId = catalog.find((m) => m.name.toLowerCase() === name.toLowerCase())?.id;
      if (!matId) {
        const created = await post<{ id: string }>('/materials', {
          name,
          category: '3D Printing',
          unit: 'kg',
          unitPrice: costPerKg,
          description: 'Automated entry generated from 3D CAD physical model estimator.'
        });
        matId = created.id;
      }
      const qtyKg = Math.max(0.01, Number((grams / 1000).toFixed(3)));
      await put(`/products/${product.id}/materials/${matId}`, { quantity: qtyKg });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['products'] });
      void queryClient.invalidateQueries({ queryKey: ['product', product.id] });
      toast.success(`Added 3D Print Filament to ${product.name} Bill of Materials`);
    },
    onError: (err: any) => {
      toast.error(err?.message || 'Failed to add filament to BOM');
    }
  });

  const handleFileUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.stl')) {
      toast.error('Currently only .stl files are supported for direct 3D mesh import.');
      return;
    }
    await saveMutation.mutateAsync({
      filename: file.name,
      blob: file,
      summary: `Direct upload: ${file.name} (${(file.size / 1024).toFixed(0)} KB)`
    });
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const model = cadQuery.data?.model;
  const revisions = cadQuery.data?.revisions || [];

  // Material densities in g/cm³ and approx cost per kg
  const materialsConfig = {
    pla: { label: 'PLA (Standard)', density: 1.24, costPerKg: 20 },
    petg: { label: 'PETG (Durable)', density: 1.27, costPerKg: 24 },
    abs: { label: 'ABS (Heat Resistant)', density: 1.04, costPerKg: 22 },
    resin: { label: 'Standard Resin', density: 1.15, costPerKg: 38 }
  };

  const estimatedGrams = model
    ? Math.max(12, Math.round((model.fileSize / 1024 / 28) * (0.3 + (infillDensity / 100) * 0.7)))
    : 35;
  const estimatedCost = (estimatedGrams / 1000) * materialsConfig[materialType].costPerKg;
  const estimatedHours = Math.max(0.5, Number((estimatedGrams / 18).toFixed(1)));

  if (isStudio) return <ProductModelStudio key={product.id} product={product} />;

  const currentPreviewRev = activePreviewRevision ?? model?.headRevision;
  const previewDownloadUrl = model
    ? `/api/products/${product.id}/cad-model/download?revision=${currentPreviewRev}`
    : null;

  return (
    <div className="space-y-6">
      {/* Hidden file input for direct STL upload */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".stl"
        onChange={handleFileUpload}
        className="hidden"
      />

      {/* 3D CAD Hero Banner & Studio Launch Callout */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200/80 bg-gradient-to-r from-blue-50/60 via-white to-slate-50/80 p-6 shadow-sm dark:border-zinc-800 dark:from-zinc-900/80 dark:via-zinc-900 dark:to-zinc-900/50">
        <div className="max-w-2xl">
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-blue-500/20 bg-blue-500/10 px-2.5 py-0.5 text-xs font-semibold text-blue-700 dark:text-blue-400">
              <Box className="h-3 w-3" />
              CAD &amp; Physical Modeling
            </span>
            {model && (
              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/20 bg-emerald-500/10 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                <CheckCircle className="h-3 w-3" />
                Revision {model.headRevision} Active
              </span>
            )}
          </div>

          <h2 className="mt-2.5 text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            3D Physical Modeling &amp; Enclosures
          </h2>
          <p className="mt-1.5 text-sm text-slate-600 dark:text-zinc-400">
            Create parts in the built-in 3D Design Studio or upload STL files. Preview saved revisions and estimate prototyping costs for your Bill of Materials.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {model && (
            <a
              href={`/api/products/${product.id}/cad-model/download`}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3.5 py-2.5 text-xs font-semibold text-slate-700 shadow-sm transition hover:bg-slate-50 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700"
            >
              <Download className="h-4 w-4" />
              Download STL ({(model.fileSize / 1024).toFixed(0)} KB)
            </a>
          )}

          <Button
            size="md"
            variant="secondary"
            onClick={() => fileInputRef.current?.click()}
            icon={<FileUp className="h-4 w-4" />}
            className="text-xs font-medium"
            disabled={saveMutation.isPending}
          >
            {saveMutation.isPending ? 'Uploading…' : 'Upload STL'}
          </Button>

          <Button
            size="md"
            variant="primary"
            onClick={() => setSearchParams({ mode: 'studio' })}
            icon={<Maximize2 className="h-4 w-4" />}
            className="shadow-md font-semibold text-sm px-5 py-2.5"
          >
            Open 3D Design Studio <ArrowRight className="h-4 w-4 ml-1" />
          </Button>
        </div>
      </div>

      {/* 3D Viewport / Interactive Preview */}
      {model && previewDownloadUrl ? (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-semibold text-slate-800 dark:text-zinc-200">
                {model.filename}
              </h3>
              {currentPreviewRev !== model.headRevision && (
                <span className="rounded bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                  Viewing Revision {currentPreviewRev}
                </span>
              )}
            </div>

            <div className="flex items-center gap-2">
              {currentPreviewRev !== model.headRevision && (
                <button
                  type="button"
                  onClick={() => setActivePreviewRevision(null)}
                  className="text-xs text-blue-600 hover:underline dark:text-blue-400"
                >
                  Back to Latest (Rev {model.headRevision})
                </button>
              )}
              <Button
                size="sm"
                variant="secondary"
                onClick={() => setSearchParams({ mode: 'studio' })}
                icon={<Maximize2 className="h-3.5 w-3.5" />}
              >
                Edit product models
              </Button>
            </div>
          </div>

          <StlViewer url={previewDownloadUrl} height={380} autoRotate={true} />
        </div>
      ) : (
        /* Empty State Callout when no 3D model is saved yet */
        <div className="group relative flex h-72 w-full flex-col items-center justify-center overflow-hidden rounded-xl border-2 border-dashed border-slate-300 bg-slate-900 text-center transition-all hover:border-blue-500 hover:shadow-lg dark:border-zinc-700">
          <div className="absolute inset-0 bg-[radial-gradient(#3b82f6_1px,transparent_1px)] [background-size:24px_24px] opacity-25 group-hover:opacity-40 transition-opacity" />
          <div className="relative z-10 flex flex-col items-center gap-3 p-6 text-white">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-blue-600 shadow-lg shadow-blue-500/40 transition-transform group-hover:scale-110">
              <Box className="h-7 w-7 text-white" />
            </div>
            <div>
              <h3 className="text-lg font-bold">
                No 3D Model Attached to {product.name}
              </h3>
              <p className="mt-1 text-xs text-slate-300 max-w-md">
                Create a model in the 3D Design Studio or upload an STL file.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3 mt-2">
              <Button
                size="sm"
                variant="primary"
                onClick={() => setSearchParams({ mode: 'studio' })}
                icon={<Maximize2 className="h-3.5 w-3.5" />}
                className="font-medium"
              >
                Create or open a model
              </Button>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => fileInputRef.current?.click()}
                icon={<FileUp className="h-3.5 w-3.5" />}
                className="font-medium bg-white/10 hover:bg-white/20 text-white border-white/20"
              >
                Upload STL File
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Estimator and Revision History */}
      <div className="grid gap-6 lg:grid-cols-2">
        {/* Rapid Prototyping / 3D Printing Cost Estimator */}
        <Card className="p-5 flex flex-col justify-between">
          <div>
            <CardHeader
              title="3D Print Cost Estimator"
              subtitle="Calculates material consumption and prototyping costs"
              icon={<Printer className="h-4 w-4 text-blue-600" />}
            />
            <div className="mt-4 space-y-4">
              <div className="grid grid-cols-2 gap-3 text-xs">
                <div>
                  <label className="font-medium text-slate-700 dark:text-zinc-300">Material Type</label>
                  <select
                    value={materialType}
                    onChange={(e) => setMaterialType(e.target.value as any)}
                    className="mt-1.5 w-full rounded-md border border-slate-300 bg-white p-2 text-slate-800 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200"
                  >
                    {Object.entries(materialsConfig).map(([key, item]) => (
                      <option key={key} value={key}>
                        {item.label} (${item.costPerKg}/kg)
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="font-medium text-slate-700 dark:text-zinc-300">
                    Infill Density: {infillDensity}%
                  </label>
                  <input
                    type="range"
                    min="10"
                    max="100"
                    step="5"
                    value={infillDensity}
                    onChange={(e) => setInfillDensity(Number(e.target.value))}
                    className="mt-3 w-full"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3 rounded-lg border border-slate-100 bg-slate-50 p-3 text-center dark:border-zinc-800 dark:bg-zinc-800/50">
                <div>
                  <div className="flex items-center justify-center gap-1 text-[11px] text-slate-500 dark:text-zinc-400">
                    <Scale className="h-3 w-3" /> Mass
                  </div>
                  <div className="mt-1 text-sm font-semibold tabular-nums text-slate-900 dark:text-white">
                    ~{estimatedGrams}g
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-center gap-1 text-[11px] text-slate-500 dark:text-zinc-400">
                    <Coins className="h-3 w-3" /> Filament Cost
                  </div>
                  <div className="mt-1 text-sm font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                    ~{fmt(estimatedCost)}
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-center gap-1 text-[11px] text-slate-500 dark:text-zinc-400">
                    <Clock className="h-3 w-3" /> Print Time
                  </div>
                  <div className="mt-1 text-sm font-semibold tabular-nums text-slate-900 dark:text-white">
                    ~{estimatedHours}h
                  </div>
                </div>
              </div>

              <p className="text-[11px] text-slate-500 dark:text-zinc-500">
                *Estimates are calculated using standard FDM deposition parameters (0.2mm layer height, 2 walls) and mesh density.
              </p>
            </div>
          </div>

          <div className="mt-5 border-t border-slate-100 pt-4 dark:border-zinc-800">
            <Button
              size="sm"
              variant="secondary"
              onClick={() =>
                addBomMutation.mutate({
                  name: `3D Print Filament (${materialsConfig[materialType].label})`,
                  costPerKg: materialsConfig[materialType].costPerKg,
                  grams: estimatedGrams
                })
              }
              loading={addBomMutation.isPending}
              icon={<Plus className="h-3.5 w-3.5" />}
              className="w-full font-medium"
            >
              Add Filament to Product BOM (~{estimatedGrams}g · {fmt(estimatedCost)})
            </Button>
          </div>
        </Card>

        {/* Database Revision History Card */}
        <Card className="p-5 flex flex-col justify-between">
          <div>
            <CardHeader
              title="CAD Revisions &amp; Artifacts"
              subtitle="Database-persisted versions accessible by the team"
              icon={<History className="h-4 w-4 text-purple-600" />}
            />
            <div className="mt-4">
              {cadQuery.isLoading ? (
                <p className="text-xs text-slate-400">Loading CAD revisions…</p>
              ) : revisions.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-6 text-center">
                  <FileCode className="h-8 w-8 text-slate-300 dark:text-zinc-700" />
                  <p className="mt-2 text-xs font-medium text-slate-600 dark:text-zinc-400">
                    No 3D models saved yet.
                  </p>
                  <p className="text-[11px] text-slate-400">
                    Launch the 3D Studio and click <strong>“Export &amp; Save STL”</strong> or upload a file.
                  </p>
                </div>
              ) : (
                <ul className="divide-y divide-slate-100 text-xs dark:divide-zinc-800">
                  {revisions.map((rev) => {
                    const isSelected = (activePreviewRevision ?? model?.headRevision) === rev.revision;
                    return (
                      <li key={rev.revision} className="flex items-center justify-between py-2.5">
                        <div className="flex items-center gap-2">
                          <span
                            className={cx(
                              'flex h-5 w-5 items-center justify-center rounded-full font-mono text-[10px] font-bold',
                              isSelected
                                ? 'bg-blue-600 text-white'
                                : 'bg-slate-100 text-slate-700 dark:bg-zinc-800 dark:text-zinc-300'
                            )}
                          >
                            {rev.revision}
                          </span>
                          <div>
                            <div className="flex items-center gap-1.5">
                              <p className="font-medium text-slate-800 dark:text-zinc-200">
                                {rev.summary || `Revision ${rev.revision}`}
                              </p>
                              {rev.revision === model?.headRevision && (
                                <span className="rounded bg-emerald-100 px-1.5 py-0.2 text-[9px] font-semibold text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                                  HEAD
                                </span>
                              )}
                            </div>
                            <p className="text-[10px] text-slate-400">
                              {(rev.byteSize / 1024).toFixed(1)} KB · {new Date(rev.createdAt).toLocaleString()}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setActivePreviewRevision(rev.revision)}
                            className={cx(
                              'inline-flex items-center gap-1 rounded border px-2 py-1 text-[11px] font-medium transition-colors',
                              isSelected
                                ? 'border-blue-500 bg-blue-50 text-blue-700 dark:border-blue-700 dark:bg-blue-950/60 dark:text-blue-300'
                                : 'border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800'
                            )}
                            title="Preview this 3D revision in the viewport"
                          >
                            <Eye className="h-3 w-3" />
                            Preview
                          </button>

                          <a
                            href={`/api/products/${product.id}/cad-model/download?revision=${rev.revision}`}
                            className="inline-flex items-center gap-1 rounded border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
                            title={`Download revision ${rev.revision} STL binary`}
                          >
                            <Download className="h-3 w-3" />
                            STL
                          </a>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
}
