import { createRequire } from "node:module";
import { defineConfig } from "vite";

const require = createRequire(import.meta.url);
const meshCore = require.resolve("@meshsdk/core").replace(/index\.cjs$/, "index.js");

export default defineConfig({
  resolve: { alias: { "@meshsdk/core": meshCore, crypto: require.resolve("pbkdf2/browser.js"), events: require.resolve("events/"), stream: require.resolve("stream-browserify") } },
});
