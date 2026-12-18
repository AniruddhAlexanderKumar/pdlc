import type { ModelSource } from '@sv/shared';

// Materializr ProjectIO v2 accepts plain text with no BREP bodies. Studio stores
// millimetres regardless of display units. Use a local plane per closed profile.
export function materializrProject(source: ModelSource): string {
  const parts = [source, ...source.parts ?? []];
  if (parts.length > 32) throw Error('Use at most 32 parts.');
  const rows = ['MATERIALIZR_PROJECT v2', 'BODY_COUNT 0', `SKETCH_COUNT ${parts.length}`];
  for (const [index, part] of parts.entries()) {
    const { x = 0, y = 0, z = 0, rotation = 0, width, depth, height, profile } = part;
    if (![x, y, z, rotation, width, depth, height].every(Number.isFinite) ||
        Math.min(width, depth, height) <= 0 || !['rectangle', 'circle', 'triangle'].includes(profile)) {
      throw Error('Invalid model geometry.');
    }
    // Names are quoted, line-delimited fields with no escape syntax.
    const name = part.name?.replace(/["\\\p{C}\p{Zl}\p{Zp}]/gu, ' ').trim() || `Part ${index + 1}`;
    const radians = rotation * Math.PI / 180;
    const c = +Math.cos(radians).toFixed(15), s = +Math.sin(radians).toFixed(15);
    rows.push(`SKETCH_START ${index + 1} "${name} - extrude ${height} mm" 1 -1 0`,
      `PLANE ${x} ${y} ${z} 0 0 1 ${c} ${s} 0 ${-s} ${c} 0`);
    if (profile === 'circle') {
      rows.push('POINT_COUNT 1', 'P 1 0 0 0 0 -1', 'LINE_COUNT 0', 'CIRCLE_COUNT 1', `C 2 1 ${width / 2} 0`);
    } else {
      const points = profile === 'triangle'
        ? [[0, 0], [width, 0], [width / 2, depth]]
        : [[0, 0], [width, 0], [width, depth], [0, depth]];
      const n = points.length;
      rows.push(`POINT_COUNT ${n}`, ...points.map(([u, v], i) => `P ${i + 1} ${u} ${v} 0 0 -1`),
        `LINE_COUNT ${n}`, ...points.map((_, i) => `L ${n + i + 1} ${i + 1} ${(i + 1) % n + 1} 0 0`),
        'CIRCLE_COUNT 0');
    }
    rows.push('SKETCH_END');
  }
  return [...rows, 'END', ''].join('\n');
}
