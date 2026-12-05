// Unit meshes for SimpleMeshLayer. Every bridge part, cone, barrier and car is one of
// these, placed by a 4x4 transform. All are centred on the origin, z up, size 1.
import type { V3 } from "./geo";

export interface MeshData {
  positions: { value: Float32Array; size: 3 };
  normals: { value: Float32Array; size: 3 };
}

function build(tris: [V3, V3, V3][]): MeshData {
  const p = new Float32Array(tris.length * 9);
  const n = new Float32Array(tris.length * 9);
  // Shapes are convex, so point every normal away from the centroid whatever the winding.
  const all = tris.flat();
  const m = [0, 1, 2].map((k) => all.reduce((s, p) => s + p[k], 0) / all.length);
  tris.forEach(([a, b, c], i) => {
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    let nx = u[1] * v[2] - u[2] * v[1];
    let ny = u[2] * v[0] - u[0] * v[2];
    let nz = u[0] * v[1] - u[1] * v[0];
    const cx = (a[0] + b[0] + c[0]) / 3 - m[0];
    const cy = (a[1] + b[1] + c[1]) / 3 - m[1];
    const cz = (a[2] + b[2] + c[2]) / 3 - m[2];
    if (nx * cx + ny * cy + nz * cz < 0) [nx, ny, nz] = [-nx, -ny, -nz];
    const l = Math.hypot(nx, ny, nz) || 1;
    [a, b, c].forEach((pt, k) => {
      p.set(pt, i * 9 + k * 3);
      n.set([nx / l, ny / l, nz / l], i * 9 + k * 3);
    });
  });
  return { positions: { value: p, size: 3 }, normals: { value: n, size: 3 } };
}

function quad(a: V3, b: V3, c: V3, d: V3): [V3, V3, V3][] {
  return [
    [a, b, c],
    [a, c, d],
  ];
}

/** Box from -0.5 to 0.5 on every axis, flat-shaded. */
export function boxMesh(): MeshData {
  const h = 0.5;
  const P = (x: number, y: number, z: number): V3 => [x * h, y * h, z * h];
  return build([
    ...quad(P(-1, -1, 1), P(1, -1, 1), P(1, 1, 1), P(-1, 1, 1)), // top
    ...quad(P(-1, 1, -1), P(1, 1, -1), P(1, -1, -1), P(-1, -1, -1)), // bottom
    ...quad(P(-1, -1, -1), P(1, -1, -1), P(1, -1, 1), P(-1, -1, 1)), // -y
    ...quad(P(1, 1, -1), P(-1, 1, -1), P(-1, 1, 1), P(1, 1, 1)), // +y
    ...quad(P(1, -1, -1), P(1, 1, -1), P(1, 1, 1), P(1, -1, 1)), // +x
    ...quad(P(-1, 1, -1), P(-1, -1, -1), P(-1, -1, 1), P(-1, 1, 1)), // -x
  ]);
}

/** Ramp wedge: x from -0.5 (full height) to 0.5 (zero height), z from -0.5 to 0.5. */
export function wedgeMesh(): MeshData {
  const A: V3 = [-0.5, -0.5, -0.5];
  const B: V3 = [0.5, -0.5, -0.5];
  const C: V3 = [-0.5, -0.5, 0.5];
  const A2: V3 = [-0.5, 0.5, -0.5];
  const B2: V3 = [0.5, 0.5, -0.5];
  const C2: V3 = [-0.5, 0.5, 0.5];
  return build([
    [A, B, C], // -y side
    [A2, C2, B2], // +y side
    ...quad(C, B, B2, C2), // sloped top
    ...quad(A, C, C2, A2), // back
    ...quad(A, A2, B2, B), // bottom
  ]);
}

/** Cylinder (n sides) or cone (top radius 0) of height 1 and radius 0.5. */
export function prismMesh(sides: number, topRadius = 0.5): MeshData {
  const tris: [V3, V3, V3][] = [];
  const r0 = 0.5;
  for (let i = 0; i < sides; i++) {
    const a0 = (i / sides) * Math.PI * 2;
    const a1 = ((i + 1) / sides) * Math.PI * 2;
    const b0: V3 = [Math.cos(a0) * r0, Math.sin(a0) * r0, -0.5];
    const b1: V3 = [Math.cos(a1) * r0, Math.sin(a1) * r0, -0.5];
    const t0: V3 = [Math.cos(a0) * topRadius, Math.sin(a0) * topRadius, 0.5];
    const t1: V3 = [Math.cos(a1) * topRadius, Math.sin(a1) * topRadius, 0.5];
    if (topRadius > 0) tris.push(...quad(b0, b1, t1, t0));
    else tris.push([b0, b1, [0, 0, 0.5]]);
    tris.push([[0, 0, -0.5], b1, b0]);
    if (topRadius > 0) tris.push([[0, 0, 0.5], t0, t1]);
  }
  return build(tris);
}

/**
 * Column-major 4x4 for a unit mesh: centre `c`, horizontal heading `dir` (unit, local x of the
 * mesh), pitch in radians (positive lifts the +x end), and size [length, width, height].
 */
export function placeMatrix(c: V3, dir: [number, number], pitch: number, size: V3): number[] {
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);
  const e1: V3 = [cp * dir[0], cp * dir[1], sp];
  const e2: V3 = [-dir[1], dir[0], 0];
  const e3: V3 = [-sp * dir[0], -sp * dir[1], cp];
  return [
    e1[0] * size[0], e1[1] * size[0], e1[2] * size[0], 0,
    e2[0] * size[1], e2[1] * size[1], e2[2] * size[1], 0,
    e3[0] * size[2], e3[1] * size[2], e3[2] * size[2], 0,
    c[0], c[1], c[2], 1,
  ];
}
