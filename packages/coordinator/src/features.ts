type FeatureSource = { features?: Record<string, unknown> };

/** Missing flags (including pre-experiment rows) use the default. Only an explicit false opts out. */
export function featureOn(coordinator: FeatureSource, name: 'notify_router'): boolean {
  return coordinator.features?.[name] !== false;
}

/** Snapshot when creating, and expose the same defaults on reads without updating older rows. */
export function effectiveFeatures(coordinator: FeatureSource) {
  return { ...coordinator.features, notify_router: featureOn(coordinator, 'notify_router') };
}
