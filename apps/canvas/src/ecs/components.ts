/**
 * Scene-graph components. Each shape is an entity; each "mixin" (Transform,
 * Fill, Corner, Stroke …) is a component. This is the architectural argument:
 * Figma's mixin-per-node pattern *is* ECS, structurally — the engine just
 * makes the layout honest. Storage = typed arrays = upload directly as
 * GPU instance data, no marshalling step.
 *
 * Capacity is sized for 1 048 576 (2^20) shapes — the per-component array
 * is 4 MB × number-of-fields, which is fine and beats the bitecs default
 * 8 192 cap by a wide margin.
 */
import { f32Shared, tag, u8Shared, u32Shared } from '@gpu-figma/core';

/** Target shape count for the seed. */
export const SHAPE_CAPACITY = 1_048_576;

/**
 * Component-array capacity. bitecs `addEntity` returns eid ≥ 1, so the
 * highest eid we ever see is up to `SHAPE_CAPACITY` itself — meaning the
 * arrays must hold `SHAPE_CAPACITY + 1` slots. We add slack on top to be
 * defensive against future bitecs versions reserving more low eids.
 */
export const COMPONENT_CAPACITY = SHAPE_CAPACITY + 16;

/** Centre point + full extents in world units (pixels at zoom 1). */
export const Transform2D = {
  x: f32Shared(COMPONENT_CAPACITY),
  y: f32Shared(COMPONENT_CAPACITY),
  w: f32Shared(COMPONENT_CAPACITY),
  h: f32Shared(COMPONENT_CAPACITY)
};

/** Solid fill colour, straight RGBA. Premultiplied in the shader. */
export const Fill = {
  r: f32Shared(COMPONENT_CAPACITY),
  g: f32Shared(COMPONENT_CAPACITY),
  b: f32Shared(COMPONENT_CAPACITY),
  a: f32Shared(COMPONENT_CAPACITY)
};

/** Corner radius in world units. Clamped by `min(halfW, halfH)` in the shader. */
export const Corner = {
  radius: f32Shared(COMPONENT_CAPACITY)
};

/** Which synthetic "artboard cluster" this shape belongs to. Reserved for filter chips. */
export const Cluster = {
  id: u32Shared(COMPONENT_CAPACITY)
};

/** Tag — render this shape. Present by default; absent when a filter hides it. */
export const Visible = tag();

/** Tag — included in the current selection. */
export const Selected = tag();

/**
 * Sentinel: no texture assigned. Stored in `instanceData[base + 10]` (the
 * `params.z` slot of the per-instance struct) so the shader can branch
 * on `layerIndex >= 0`.
 */
export const NO_TEXTURE_LAYER = -1;

/**
 * Texture assignment. `layerIndex` is the atlas array-texture layer
 * (`u8`, 0..ATLAS_CAPACITY-1). Presence of the `Textured` tag indicates
 * "this shape samples a texture"; the layer index says which one. We keep
 * them separate so a `query([Textured])` is cheap and the tag survives
 * a `clearTexture` op even if the layer field is dirty.
 */
export const TexturedFill = {
  layerIndex: u8Shared(COMPONENT_CAPACITY)
};
export const Textured = tag();

/**
 * Shape kind. Mutually exclusive — each shape gets exactly one. Tags (not
 * an enum field) so filter chips can express themselves as bitecs queries:
 * `query(world, [Transform2D, KindCard])`.
 *
 * The chip UI uses these names verbatim — keep the order in sync with
 * KIND_TAG_BY_INDEX below.
 */
export const KindIcon = tag();
export const KindCard = tag();
export const KindSidebar = tag();
export const KindRow = tag();

export const KIND_TAG_BY_INDEX = [KindIcon, KindCard, KindSidebar, KindRow] as const;
export const KIND_LABEL_BY_INDEX = ['Icon', 'Card', 'Sidebar', 'Row'] as const;

