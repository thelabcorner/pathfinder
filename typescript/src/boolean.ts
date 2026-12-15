import type { Cubic, Point } from "./index.js";

/** Ordered back-to-front, with explicit geometry and paint. */
export type BooleanContour =
  | { kind: "polygon"; points: readonly Point[] }
  | { kind: "cubic"; segments: readonly Cubic[] };
export type BooleanOperation = "union" | "difference" | "intersection" | "xor" |
  "minusBack" | "divide" | "trim" | "merge" | "crop" | "outline";
export type RGB = readonly [number, number, number];
export interface BooleanOperand {
  contours: readonly BooleanContour[];
  winding?: "nonZero" | "evenOdd";
  fill: RGB | null;
}
export interface BooleanRequest {
  operation: BooleanOperation;
  operands: readonly BooleanOperand[];
  grid_size?: number;
  /** Required for cubic inputs; permits linearized output, not curve preservation. */
  curve_tolerance?: number;
}
export type GridPoint = readonly [number, number];
export interface BooleanRegion {
  contours: GridPoint[][];
  fill: RGB | null;
  /** Twice the area, in squared grid units; parse using BigInt. */
  area2_grid: string;
}
export interface BooleanResult {
  operation: BooleanOperation;
  grid_size: number;
  geometry: "polygon" | "linearized";
  curve_tolerance: number | null;
  collapsed_vertices: number;
  regions: BooleanRegion[];
  edges: { start: GridPoint; end: GridPoint; stroke: RGB; width: 0 }[];
  outline_chains: { points: GridPoint[]; stroke: RGB; width: 0; closed: boolean }[];
  outline_experimental: boolean;
  overlay_calls: number;
}
/** The wasm-bindgen module is injected explicitly. No runtime network load. */
export interface BooleanBackend {
  boolean_wasm(input: string): string;
}
function encode(request: unknown): string {
  const input = JSON.stringify(request, (_key, value) => {
    if (typeof value === "number" && !Number.isFinite(value)) throw new TypeError("Non-finite number");
    return value;
  });
  if (typeof input !== "string" || input.length > 2 * 1024 * 1024) throw new RangeError("Boolean request too large");
  return input;
}
export function createBooleanEngine(backend: BooleanBackend): (request: BooleanRequest) => BooleanResult {
  if (typeof backend?.boolean_wasm !== "function") throw new TypeError("Expected initialized Pathfinder WASM module");
  return (request) => {
    // JSON serialization would silently turn NaN and Infinity into null.
    // Refuse invalid numbers before sending them to the shared Rust contract.
    return JSON.parse(backend.boolean_wasm(encode(request))) as BooleanResult;
  };
}
export interface CurveRequest {
  operation: BooleanOperation;
  operands: readonly BooleanOperand[];
  epsilon: number;
}
export interface CurveResult {
  operation: BooleanOperation;
  geometry: "curve-preserving-experimental";
  epsilon: number;
  regions: { contours: Cubic[][]; fill: RGB | null; area: number }[];
  edges: { segments: Cubic[]; stroke: RGB; width: 0 }[];
  outline_chains: { segments: Cubic[]; stroke: RGB; width: 0; closed: boolean }[];
  topology_edges: number;
  extraction_labels: number;
  outline_experimental: boolean;
}
export interface CurveBackend { curves_wasm(input: string): string }
/** Experimental curved sweep. Use an isolated worker for untrusted input. */
export function createCurveEngine(backend: CurveBackend): (request: CurveRequest) => CurveResult {
  if (typeof backend?.curves_wasm !== "function") throw new TypeError("Expected initialized Pathfinder WASM module");
  return request => JSON.parse(backend.curves_wasm(encode(request))) as CurveResult;
}
/** Convert a returned integer coordinate to document points. */
export const fromGrid = (point: GridPoint, gridSize: number): Point =>
  [point[0] * gridSize, point[1] * gridSize];

export interface SliceRequest {
  subject: BooleanOperand;
  /** Finite, open polygonal or cubic centerlines. */
  cutters: readonly BooleanContour[];
  grid_size?: number;
  curve_tolerance?: number;
}
export interface SliceResult {
  grid_size: number;
  geometry: "polygon" | "linearized";
  regions: BooleanRegion[];
  before_area2_grid: string;
  after_area2_grid: string;
  collapsed_vertices: number;
}
export interface StrokeRequest {
  paths: readonly { segments: readonly Cubic[]; closed: boolean }[];
  width: number;
  tolerance: number;
  cap?: "butt" | "round" | "square";
  join?: "miter" | "round" | "bevel";
  miter_limit?: number;
  dash_pattern?: readonly number[];
  dash_offset?: number;
  normalize?: boolean;
}
export interface StrokeResult {
  contours: Cubic[][];
  winding: "nonZero";
  geometry: "stroke-expanded";
  tolerance: number;
  normalized: boolean;
}
export interface IsolationRequest {
  /** Integer-valued controls with |coordinate| <= 1e6. */
  a: Cubic;
  b: Cubic;
  depth: number;
}
export interface IsolationResult {
  classification: "identical-parameterization" | "certified-disjoint" | "candidate-cover";
  exact_hull_arithmetic: true;
  boxes: { a_index: number; b_index: number; depth: number }[];
  visited: number;
}
export interface RootCell {
  lo: number; hi: number; depth: number; distinct_roots: number;
}
export interface AlgebraicResult {
  classification: "certified-disjoint" | "algebraic-projection-candidates" | "unresolved-common-component-or-degeneracy";
  resultant_a: string[];
  resultant_b: string[];
  a_roots: RootCell[];
  b_roots: RootCell[];
  candidate_pairs: [number, number][];
  certified_pairs: [number, number][];
}
export interface GeometryBackend { geometry_wasm(input: string): string }
/** All actions use the same Rust implementation and explicit WASM backend. */
export function createGeometryEngine(backend: GeometryBackend) {
  if (typeof backend?.geometry_wasm !== "function") throw new TypeError("Expected initialized Pathfinder WASM module");
  const invoke = <T>(action: string, request: unknown): T =>
    JSON.parse(backend.geometry_wasm(encode({ action, request }))) as T;
  return {
    slice: (request: SliceRequest) => invoke<SliceResult>("slice", request),
    expandStroke: (request: StrokeRequest) => invoke<StrokeResult>("expandStroke", request),
    isolate: (request: IsolationRequest) => invoke<IsolationResult>("isolate", request),
    algebraicProject: (request: IsolationRequest) => invoke<AlgebraicResult>("algebraicProject", request),
  };
}
/** SVG solid-fill adapter: one SVG element per Boolean operand, in paint order. */
export interface SvgRequest {
  svg: string;
  operation: BooleanOperation;
  backend: "grid" | "curves";
  grid_size?: number;
  curve_tolerance?: number;
  epsilon?: number;
}
export interface SvgResult { svg: string; result: BooleanResult | CurveResult }
export interface SvgBackend { svg_wasm(input: string): string }
export function createSvgEngine(backend: SvgBackend): (request: SvgRequest) => SvgResult {
  if (typeof backend?.svg_wasm !== "function") throw new TypeError("Expected initialized Pathfinder SVG WASM module");
  return request => JSON.parse(backend.svg_wasm(encode(request))) as SvgResult;
}
