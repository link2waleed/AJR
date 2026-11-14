// Runs the app's real hooks / contexts in Node with fake React + native modules.
// Usage: node --import ./scripts/ui-harness/register.mjs <test>
import { register } from 'node:module';
register('./hooks.mjs', import.meta.url);
