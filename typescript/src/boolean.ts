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