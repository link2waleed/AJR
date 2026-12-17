// Module resolution hooks: React Native / Expo / Firebase imports → stubs,
// and Metro-style extensionless relative imports inside src/ → ".js".
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const stub = (f) => new URL(`./stubs/${f}`, import.meta.url).href;
const STUBS = {
    '@react-native-async-storage/async-storage': stub('async-storage.mjs'),
    'expo-notifications': stub('expo-notifications.mjs'),
    'react-native': stub('react-native.mjs'),
    '@react-native-firebase/messaging': stub('messaging.mjs'),
    'expo-location': stub('expo-location.cjs'),
};

export async function resolve(specifier, context, next) {
    if (STUBS[specifier]) return { url: STUBS[specifier], shortCircuit: true };
    if (specifier === './FirebaseService' && context.parentURL?.includes('/src/services/')) {
        return { url: stub('firebase-service.mjs'), shortCircuit: true };
    }
    if ((specifier.startsWith('./') || specifier.startsWith('../')) && context.parentURL?.includes('/src/') && !/\.[cm]?js$/.test(specifier)) {
        const url = new URL(`${specifier}.js`, context.parentURL);
        if (existsSync(fileURLToPath(url))) return { url: url.href, shortCircuit: true, format: 'module' };
    }
    return next(specifier, context);
}

// Metro lets app code `import data from './x.json'`; Node needs an import
// attribute for that, so serve JSON files under src/ as plain ES modules.
export async function load(url, context, next) {
    if (url.startsWith('file:') && url.includes('/src/') && url.endsWith('.json')) {
        const { readFileSync } = await import('node:fs');
        return { format: 'module', source: `export default ${readFileSync(fileURLToPath(url), 'utf8')};`, shortCircuit: true };
    }
    return next(url, context);
}
