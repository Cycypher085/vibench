type FeatureSource = { features?: Record<string, unknown> };

/** Missing flags (including pre-experiment rows) use the default. */
export function featureOn(
  coordinator: FeatureSource,
  name: 'notify_router' | 'worker_messages' | 'quota_alerts',
): boolean {
  return name === 'notify_router' ? coordinator.features?.[name] === true : coordinator.features?.[name] !== false;
}

/** Snapshot when creating, and expose the same defaults on reads without updating older rows. */
export function effectiveFeatures(coordinator: FeatureSource) {
  return {
    ...coordinator.features,
    worker_messages: featureOn(coordinator, 'worker_messages'),
    notify_router: featureOn(coordinator, 'notify_router'),
    quota_alerts: featureOn(coordinator, 'quota_alerts'),
  };
}
