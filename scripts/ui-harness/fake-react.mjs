/**
 * Minimal React stand-in for running the app's real hooks and context
 * providers in Node (no device, no renderer). Supports the hooks the app
 * code under test uses: useState, useRef, useEffect, useCallback, useMemo,
 * useContext, createContext, and JSX (elements are plain objects).
 *
 * renderHook(fn) calls fn like a component, re-renders on state changes
 * (batched in a microtask, like React), runs effects after each render and
 * cleans them up on unmount().
 */

let current = null;

const depsChanged = (a, b) => !a || !b || a.length !== b.length || a.some((v, i) => !Object.is(v, b[i]));

export function renderHook(fn) {
    const inst = { hooks: [], pending: [], scheduled: false, mounted: true, renders: 0 };
    inst.render = () => {
        if (!inst.mounted) return;
        current = inst;
        inst.i = 0;
        try { inst.result = fn(); } finally { current = null; }
        inst.renders++;
        const effects = inst.pending; inst.pending = [];
        for (const h of effects) {
            if (typeof h.cleanup === 'function') h.cleanup();
            h.cleanup = h.effect();
        }
    };
    inst.schedule = () => {
        if (inst.scheduled || !inst.mounted) return;
        inst.scheduled = true;
        queueMicrotask(() => { inst.scheduled = false; inst.render(); });
    };
    inst.unmount = () => {
        for (const h of inst.hooks) if (h && typeof h.cleanup === 'function') h.cleanup();
        inst.mounted = false;
    };
    inst.render();
    return {
        get current() { return inst.result; },
        get renders() { return inst.renders; },
        unmount: inst.unmount,
    };
}

const slot = (init) => {
    if (!current) throw new Error('Hook called outside renderHook');
    const i = current.i++;
    if (!(i in current.hooks)) current.hooks[i] = init();
    return current.hooks[i];
};

export function useState(initial) {
    const inst = current;
    const h = slot(() => ({ value: typeof initial === 'function' ? initial() : initial }));
    if (!h.set) {
        h.set = (v) => {
            const next = typeof v === 'function' ? v(h.value) : v;
            if (Object.is(next, h.value)) return;
            h.value = next;
            inst.schedule();
        };
    }
    return [h.value, h.set];
}

export function useRef(initial) {
    return slot(() => ({ current: initial }));
}

export function useEffect(effect, deps) {
    const inst = current;
    const h = slot(() => ({}));
    if (depsChanged(h.deps, deps)) {
        h.deps = deps;
        h.effect = effect;
        inst.pending.push(h);
    }
}
export const useLayoutEffect = useEffect;

export function useMemo(factory, deps) {
    const h = slot(() => ({}));
    if (!('value' in h) || depsChanged(h.deps, deps)) { h.deps = deps; h.value = factory(); }
    return h.value;
}

export function useCallback(fn, deps) {
    return useMemo(() => fn, deps);
}

export function createContext(defaultValue) {
    const ctx = { _default: defaultValue };
    ctx.Provider = { $$provider: ctx };
    return ctx;
}

export function useContext(ctx) {
    return ctx._default;
}

export function createElement(type, props, ...children) {
    const p = { ...(props || {}) };
    if (children.length) p.children = children.length === 1 ? children[0] : children;
    return { type, props: p };
}
export const jsx = (type, props) => ({ type, props: props || {} });
export const jsxs = jsx;
export const Fragment = 'Fragment';

const React = {
    useState, useRef, useEffect, useLayoutEffect, useMemo, useCallback,
    createContext, useContext, createElement, Fragment,
};
export default React;
