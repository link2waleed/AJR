// Module hooks: React / React Native / Expo / Firebase / RevenueCat → fakes,
// Metro-style extensionless imports inside src/ → ".js", and JSX in src/
// compiled with the project's Babel.
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const here = (f) => new URL(f, import.meta.url).href;
const MODULES = {
    react: here('./fake-react.mjs'),
    'react/jsx-runtime': here('./fake-react.mjs'),
    'react-native': here('./shims/react-native.mjs'),
    'expo-av': here('./shims/expo-av.mjs'),
    '@react-native-firebase/auth': here('./shims/auth.mjs'),
    '@react-native-firebase/firestore': here('./shims/firestore.mjs'),
    '@react-native-async-storage/async-storage': here('../prayer-times/harness/stubs/async-storage.mjs'),
};
const BY_PATH = {
    '/src/services/RevenueCatService.js': here('./shims/revenuecat.mjs'),
    '/src/services/FirebaseService.js': here('./shims/firebase-service.mjs'),
};

const require = createRequire(new URL('../../package.json', import.meta.url));
const babel = require('@babel/core');

export async function resolve(specifier, context, next) {
    if (MODULES[specifier]) return { url: MODULES[specifier], shortCircuit: true };
    const fromSrc = context.parentURL?.includes('/src/');
    if ((specifier.startsWith('./') || specifier.startsWith('../')) && fromSrc) {
        const url = new URL(/\.[cm]?js$/.test(specifier) ? specifier : `${specifier}.js`, context.parentURL);
        const stub = Object.entries(BY_PATH).find(([p]) => url.pathname.endsWith(p));
        if (stub) return { url: stub[1], shortCircuit: true };
        if (existsSync(fileURLToPath(url))) return { url: url.href, shortCircuit: true, format: 'module' };
    }
    return next(specifier, context);
}

export async function load(url, context, next) {
    if (url.startsWith('file:') && url.includes('/src/') && url.endsWith('.js')) {
        const file = fileURLToPath(url);
        const { code } = babel.transformSync(readFileSync(file, 'utf8'), {
            filename: file, babelrc: false, configFile: false, sourceType: 'module',
            plugins: [[require.resolve('@babel/plugin-transform-react-jsx'), { runtime: 'automatic' }]],
        });
        return { format: 'module', source: code, shortCircuit: true };
    }
    return next(url, context);
}
