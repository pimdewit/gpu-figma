/**
 * The single allowed import site for `bitecs` in the workspace.
 *
 * Every other package consumes ECS primitives via `@promecs/core` re-exports.
 * Lint rule (see `eslint.config.js`, boundaries plugin) should reject `bitecs`
 * imports anywhere else.
 *
 * We re-export liberally for v0 — callers can use the full bitecs surface
 * through `@promecs/core`. Narrowing happens later, alongside the typed
 * `defineComponent` schema wrapper (deferred decision; see vault).
 */

export {
  // World
  createWorld,
  resetWorld,
  deleteWorld,
  getAllEntities,
  getWorldComponents,

  // Entity
  addEntity,
  removeEntity,
  entityExists,
  getEntityComponents,
  Prefab,
  addPrefab,

  // Component
  addComponent,
  addComponents,
  hasComponent,
  getComponent,
  removeComponent,
  removeComponents,
  registerComponent,
  registerComponents,
  setComponent,
  set,

  // Query
  query,
  registerQuery,
  removeQuery,
  observe,
  onAdd,
  onRemove,
  onGet,
  onSet,
  Or,
  And,
  Not,
  Any,
  All,
  asBuffer,
  None,
  Hierarchy,
  Cascade,

  // Relations
  createRelation,
  getRelationTargets,
  Wildcard,
  IsA,
  Pair,
  isRelation,
  isWildcard,
  withAutoRemoveSubject,
  withOnTargetRemoved,
  withStore,
  makeExclusive,

  // SoA / AoS helpers
  soa,
  aos,

  // Composition
  pipe,
} from 'bitecs';

export type {
  World,
  EntityId,
  ComponentRef,
  ComponentData,
  Query,
  QueryResult,
  QueryTerm,
  QueryOptions,
  QueryOperator,
  QueryOperatorType,
  HierarchyTerm,
  Relation,
  RelationTarget,
  ObservableHook,
  ObservableHookDef,
  OnTargetRemovedCallback,
} from 'bitecs';
