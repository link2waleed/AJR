export const store = new Map();
const AsyncStorage = {
    getItem: async (k) => (store.has(k) ? store.get(k) : null),
    setItem: async (k, v) => { store.set(k, String(v)); },
    removeItem: async (k) => { store.delete(k); },
    multiRemove: async (keys) => { keys.forEach((k) => store.delete(k)); },
    clear: async () => store.clear(),
};
export default AsyncStorage;
