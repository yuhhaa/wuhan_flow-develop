// Installed only by the isolated trial server after the pinned 6.10.0 worker has started.
// Count the source rings offline. The hints change buffer capacity alone; native populate
// still applies all filters, triangulation, feature indexing, and ownership decisions.
export function reserveBuildingBuffers(hints) {
  const w = self.worker;
  if (!w?._getWorkerSource) return;
  const getSource = w._getWorkerSource;
  const wrapped = new WeakSet();
  w._getWorkerSource = function (mapId, type, id) {
    const s = getSource.call(this, mapId, type, id);
    if (type !== "vector" || id !== "wuhan-lod1-first") return s;
    const families = this.layerIndexes[mapId]?.familiesBySource[id] ?? {};
    for (const [name, groups] of Object.entries(families))
      for (const [layer] of groups) {
        if (layer.type !== "fill-extrusion" || wrapped.has(layer)) continue;
        wrapped.add(layer);
        const make = layer.createBucket;
        layer.createBucket = function (...args) {
          const bucket = make.apply(this, args),
            populate = bucket.populate;
          bucket.populate = function (features, options, canonical) {
            // Native bucket serialization visits own enumerable properties.
            // Restore its prototype method before returning it to the main thread.
            delete this.populate;
            const points =
              hints[canonical.z + "/" + canonical.x + "/" + canonical.y]?.[
                name
              ];
            if (points && features.length >= 128) {
              const vertices = 6 * points;
              bucket.layoutVertexArray.reserve(vertices);
              bucket.centroidVertexArray.reserve(vertices);
              bucket.indexArray.reserve(4 * points);
              for (const conf of Object.values(
                bucket.programConfigurations.programConfigurations,
              ))
                for (const binder of Object.values(conf.binders))
                  binder.paintVertexArray?.reserve(vertices);
            }
            return populate.call(this, features, options, canonical);
          };
          return bucket;
        };
      }
    return s;
  };
}
