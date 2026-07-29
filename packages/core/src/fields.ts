/**
 * Capacity-defaulted typed-array factories. These are the entire promecs
 * sugar layer for declaring components — bitecs 0.4 components are plain
 * objects, and the helpers below cut the per-call `new Float32Array(N)`
 * noise without hiding what's actually allocated.
 *
 * Usage:
 *
 *   import { f32, u8, tag } from '@promecs/core';
 *
 *   const Position = { x: f32(), y: f32(), z: f32() };
 *   const Mesh     = { geometry: u8(), material: u8() };
 *   const Active   = tag();
 *
 * See vault/decisions/components-plain-objects.md for the rationale.
 */

/**
 * Default per-component capacity (entity slots). Override per call:
 * `f32(custom)` allocates a typed array of `custom` length.
 *
 * Sized to match a reasonable upper bound for most components without
 * paying for one big-array-per-component allocation per type. 8192 *
 * Float32Array = 32 KB per array, ~96 KB for a vec3 component.
 */
export const DEFAULT_CAPACITY = 8192;

export function f32(capacity = DEFAULT_CAPACITY): Float32Array {
  return new Float32Array(capacity);
}

export function f64(capacity = DEFAULT_CAPACITY): Float64Array {
  return new Float64Array(capacity);
}

export function i8(capacity = DEFAULT_CAPACITY): Int8Array {
  return new Int8Array(capacity);
}

export function i16(capacity = DEFAULT_CAPACITY): Int16Array {
  return new Int16Array(capacity);
}

export function i32(capacity = DEFAULT_CAPACITY): Int32Array {
  return new Int32Array(capacity);
}

export function u8(capacity = DEFAULT_CAPACITY): Uint8Array {
  return new Uint8Array(capacity);
}

export function u16(capacity = DEFAULT_CAPACITY): Uint16Array {
  return new Uint16Array(capacity);
}

export function u32(capacity = DEFAULT_CAPACITY): Uint32Array {
  return new Uint32Array(capacity);
}

/**
 * SAB-backed variants. Identical layout to the regular factories, but the
 * backing buffer is a `SharedArrayBuffer` — meaning a Worker holding the
 * same view sees writes from the main thread (and vice versa) with **zero
 * copy**. The component arrays become a shared memory region; a query +
 * pack loop running on a Worker reads them directly.
 *
 * Requires the page to be cross-origin-isolated (COOP `same-origin` +
 * COEP `require-corp`); otherwise `SharedArrayBuffer` constructor throws.
 *
 * Usage:
 *
 *   import { f32Shared } from '@promecs/core';
 *   const Position = { x: f32Shared(1_048_576), y: f32Shared(1_048_576) };
 *   // Position.x.buffer instanceof SharedArrayBuffer === true
 */

export function f32Shared(capacity = DEFAULT_CAPACITY): Float32Array {
  return new Float32Array(new SharedArrayBuffer(capacity * 4));
}

export function f64Shared(capacity = DEFAULT_CAPACITY): Float64Array {
  return new Float64Array(new SharedArrayBuffer(capacity * 8));
}

export function i8Shared(capacity = DEFAULT_CAPACITY): Int8Array {
  return new Int8Array(new SharedArrayBuffer(capacity));
}

export function i16Shared(capacity = DEFAULT_CAPACITY): Int16Array {
  return new Int16Array(new SharedArrayBuffer(capacity * 2));
}

export function i32Shared(capacity = DEFAULT_CAPACITY): Int32Array {
  return new Int32Array(new SharedArrayBuffer(capacity * 4));
}

export function u8Shared(capacity = DEFAULT_CAPACITY): Uint8Array {
  return new Uint8Array(new SharedArrayBuffer(capacity));
}

export function u16Shared(capacity = DEFAULT_CAPACITY): Uint16Array {
  return new Uint16Array(new SharedArrayBuffer(capacity * 2));
}

export function u32Shared(capacity = DEFAULT_CAPACITY): Uint32Array {
  return new Uint32Array(new SharedArrayBuffer(capacity * 4));
}

/**
 * Tag component — no per-entity data. bitecs treats `{}` as a tag; this is
 * the explicit, semantic name for the same shape. Use whenever you want a
 * marker component with no payload (`KeyboardInput`, `Active`, `Static`).
 *
 *   export const KeyboardInput = tag();
 */
export function tag(): Record<string, never> {
  return {};
}
