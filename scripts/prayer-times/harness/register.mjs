// Loads the React Native stubs so app services can run in Node.
// Usage: node --experimental-detect-module --import ./scripts/prayer-times/harness/register.mjs <test>
import { register } from 'node:module';
register('./hooks.mjs', import.meta.url);
