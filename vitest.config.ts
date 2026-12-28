import { defineConfig } from "vitest/config";
export default defineConfig({ resolve: { alias: { "@": import.meta.dirname } }, test: { testTimeout: 60000, hookTimeout: 60000, fileParallelism: false } });
