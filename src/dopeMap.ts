import { dopeHash } from "./dopeHash.js";
import { HashedKey, HashFunction, DopeMapConfig, DopeKey } from "./types.js";

// Holds a non-primitive key. Primitive keys (string, number) are their own
// hash, so they are stored raw as `hash -> value` with no wrapper allocation
// and no extra pointer hop, keeping them at native Map speed. A user value can
// never be an Entry, so `instanceof` tells the two apart.
class Entry<K, V> {
  constructor(public k: K, public v: V, public h: HashedKey) {}
}

export class DopeMap<V, K = DopeKey> {
  // hash -> V (primitive keys) or Entry (everything else). Owns order.
  private dopeMap: Map<HashedKey, V | Entry<K, V>>;
  // Index only the current key of each entry. Equal lookup keys belong to
  // the caller and must not accumulate here for the lifetime of the map.
  private refs: Map<K, Entry<K, V>>;
  // True once any Entry exists. Until then primitive keys skip the Entry
  // check entirely. After, a primitive equal to some key's hash must resolve
  // to that same entry (custom hash functions can return such values).
  private mixed = false;

  private hashFunction: HashFunction = dopeHash;

  constructor(entries?: Iterable<[K, V]> | null, config?: DopeMapConfig) {
    this.handleConfig(config);
    this.dopeMap = new Map();
    this.refs = new Map();

    if (entries) {
      for (const [key, value] of entries) {
        this.set(key, value);
      }
    }
  }

  private handleConfig(config?: DopeMapConfig) {
    if (config?.hashFunction) {
      if (typeof config.hashFunction !== "function") {
        throw new Error(
          "[DOPE] Provided hashFunction must be a function.  Not dope!"
        );
      }

      this.hashFunction = config.hashFunction;
    }
  }

  // Live entry for a non-primitive key, or undefined.
  private findRef(key: K): Entry<K, V> | undefined {
    const entry = this.refs.get(key);
    if (entry !== undefined) return entry;
    const found = this.dopeMap.get(this.hashFunction(key));
    return found instanceof Entry ? found : undefined;
  }

  set(k: K, v: V) {
    const t = typeof k;
    if (t === "string" || t === "number") {
      if (this.mixed) {
        const found = this.dopeMap.get(k as HashedKey);
        if (found instanceof Entry) {
          found.v = v;
          return this;
        }
      }
      this.dopeMap.set(k as HashedKey, v);
      return this;
    }

    const entry = this.refs.get(k);
    if (entry !== undefined) {
      entry.v = v;
      return this;
    }

    const h = this.hashFunction(k);
    const found = this.dopeMap.get(h);
    if (found instanceof Entry) {
      this.refs.delete(found.k);
      found.k = k;
      found.v = v;
      this.refs.set(k, found);
    } else {
      this.mixed = true;
      const created = new Entry(k, v, h);
      this.dopeMap.set(h, created);
      this.refs.set(k, created);
    }
    return this;
  }

  get(k: K): V | undefined {
    const t = typeof k;
    if (t === "string" || t === "number") {
      const x = this.dopeMap.get(k as HashedKey);
      return (this.mixed && x instanceof Entry ? x.v : x) as V | undefined;
    }
    return this.findRef(k)?.v;
  }

  has(k: K) {
    const t = typeof k;
    if (t === "string" || t === "number") {
      return this.dopeMap.has(k as HashedKey);
    }
    return this.findRef(k) !== undefined;
  }

  delete(k: K) {
    const t = typeof k;
    if (t === "string" || t === "number") {
      if (this.mixed) {
        const x = this.dopeMap.get(k as HashedKey);
        if (x instanceof Entry) this.refs.delete(x.k);
      }
      return this.dopeMap.delete(k as HashedKey);
    }
    const entry = this.findRef(k);
    if (entry === undefined) return false;
    this.refs.delete(entry.k);
    return this.dopeMap.delete(entry.h);
  }

  get size() {
    return this.dopeMap.size;
  }

  clear() {
    this.refs.clear();
    this.mixed = false;
    return this.dopeMap.clear();
  }

  *entries(): IterableIterator<[K, V]> {
    for (const [h, x] of this.dopeMap) {
      yield x instanceof Entry ? [x.k, x.v] : [h as K, x];
    }
  }

  getEntries() {
    return Array.from(this.entries());
  }

  forEach(callback: (value: V, key: K, map: this) => void): void {
    for (const [h, x] of this.dopeMap) {
      if (x instanceof Entry) callback(x.v, x.k, this);
      else callback(x, h as K, this);
    }
  }

  *keys(): IterableIterator<K> {
    for (const [h, x] of this.dopeMap) {
      yield x instanceof Entry ? x.k : (h as K);
    }
  }

  getKeys() {
    return Array.from(this.keys());
  }

  *values(): IterableIterator<V> {
    for (const x of this.dopeMap.values()) {
      yield x instanceof Entry ? x.v : x;
    }
  }

  getValues() {
    return Array.from(this.values());
  }
}
