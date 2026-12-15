import type { Map as GLMap, VectorTileSource } from "maplibre-gl";

type Tile = Parameters<VectorTileSource["loadTile"]>[0];
type Bucket = Tile["buckets"][string];
type DrawContext = Parameters<Bucket["upload"]>[0];
type Create = DrawContext["createVertexBuffer"];
type ArrayData = Parameters<Create>[0];
type Buffer = ReturnType<Create>;

// In 6.10's solid extrusion shader a_normal_ed.w is never read. Patterned buckets
// keep all four components. Positions, lighting normals and the top/bottom bit stay exact.
export function solidVertices(input: Int16Array) {
  const output = new Int16Array((input.length / 6) * 5);
  for (let i = 0, j = 0; i < input.length; i += 6) {
    for (let k = 0; k < 5; k++) output[j++] = input[i + k];
  }
  return output;
}

function lazyCentroid(make: () => Buffer, array: ArrayData) {
  let native: Buffer | undefined;
  return new Proxy({} as Buffer, {
    get(_target, key) {
      if (key === "lod1Deferred") return !native;
      if (key === "length") return array.length;
      if (key === "itemSize") return array.bytesPerElement;
      if (key === "destroy") return () => native?.destroy();
      native ??= make();
      const value = Reflect.get(native, key, native);
      return typeof value === "function" ? value.bind(native) : value;
    },
  });
}

export function exactIntegerPaint(values: Float32Array) {
  let high = 0;
  for (const v of values) {
    if (!Number.isInteger(v) || v < 0 || v > 65535 || Object.is(v, -0)) return;
    high = Math.max(high, v);
  }
  return high <= 255 ? new Uint8Array(values) : new Uint16Array(values);
}

export function installBuildingBuffers(
  map: GLMap,
  id: string,
  integerPaint = false,
) {
  const source = map.getSource<VectorTileSource>(id)!;
  const load = source.loadTile;
  const prepared = new WeakSet<Bucket>();
  source.loadTile = async function (tile) {
    const result = await load.call(this, tile);
    for (const bucket of Object.values(tile.buckets ?? {})) {
      if (prepared.has(bucket) || !("centroidVertexArray" in bucket)) continue;
      prepared.add(bucket);
      const upload = bucket.upload;
      bucket.upload = function (context) {
        const create: Create = (array, attributes, dynamic) => {
          const actual = () =>
            context.createVertexBuffer(array, attributes, dynamic);
          if (array === bucket.centroidVertexArray && !map.getTerrain())
            return lazyCentroid(actual, array);
          const attr = attributes[0];
          if (
            integerPaint &&
            !dynamic &&
            attributes.length === 1 &&
            attr.type === "Float32" &&
            attr.offset === 0 &&
            array.bytesPerElement === attr.components * 4 &&
            ["a_color", "a_height", "a_base"].includes(attr.name)
          ) {
            const values = new Float32Array(
              array.arrayBuffer,
              0,
              array.length * attr.components,
            );
            const packed = exactIntegerPaint(values);
            if (packed) {
              const data = {
                length: array.length,
                bytesPerElement: attr.components * packed.BYTES_PER_ELEMENT,
                arrayBuffer: packed.buffer,
                freeBufferAfterUpload: () => array.freeBufferAfterUpload(),
              } as ArrayData;
              // vertexAttribPointer converts unsigned integers to the shader's original float values.
              return context.createVertexBuffer(
                data,
                [
                  {
                    ...attr,
                    type: packed.BYTES_PER_ELEMENT === 1 ? "Uint8" : "Uint16",
                  },
                ],
                false,
              );
            }
          }
          if (
            !dynamic &&
            array.bytesPerElement === 12 &&
            attributes.length === 2 &&
            attributes[0].name === "a_pos" &&
            attributes[1].name === "a_normal_ed" &&
            attributes[1].components === 4 &&
            "hasDependencies" in bucket &&
            !bucket.hasDependencies
          ) {
            const packed = solidVertices(
              new Int16Array(array.arrayBuffer, 0, array.length * 6),
            );
            // Native static upload consumes these four fields and releases the source backing.
            const data = {
              length: array.length,
              bytesPerElement: 10,
              arrayBuffer: packed.buffer,
              freeBufferAfterUpload: () => array.freeBufferAfterUpload(),
            } as ArrayData;
            return context.createVertexBuffer(
              data,
              [attributes[0], { ...attributes[1], components: 3 }],
              false,
            );
          }
          return actual();
        };
        const local = new Proxy(context, {
          get(target, key) {
            if (key === "createVertexBuffer") return create;
            const value = Reflect.get(target, key, target);
            return typeof value === "function" ? value.bind(target) : value;
          },
        });
        upload.call(bucket, local);
      };
    }
    return result;
  };
  return () => {
    source.loadTile = load;
  };
}
