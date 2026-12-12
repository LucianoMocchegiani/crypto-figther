import { createRequire } from "node:module";
import { defineConfig } from "vite";

const require = createRequire(import.meta.url);

export default defineConfig({
  resolve: { alias: { crypto: require.resolve("pbkdf2/browser.js"), events: require.resolve("events/"), stream: require.resolve("stream-browserify") } },
});
