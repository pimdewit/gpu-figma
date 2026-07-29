// @gpu-figma/core — the ECS substrate.
//
// Trimmed from the original promecs `core` to exactly what the canvas app
// consumes: the typed-array field factories + the single `bitecs` re-export
// site. The promecs engine framework (createApp/defineSystem/scheduler/bridge)
// was not used by the app and is intentionally omitted — add it back here if a
// future app needs it.

// Component-declaration sugar — plain bitecs-0.4 components, capacity-defaulted.
export {
  DEFAULT_CAPACITY,
  f32,
  f32Shared,
  f64,
  f64Shared,
  i8,
  i8Shared,
  i16,
  i16Shared,
  i32,
  i32Shared,
  u8,
  u8Shared,
  u16,
  u16Shared,
  u32,
  u32Shared,
  tag
} from './fields';

// ECS substrate — single re-export site for `bitecs`.
export * from './bitecs';
