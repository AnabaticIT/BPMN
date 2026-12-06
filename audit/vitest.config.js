import { defineConfig } from "vite";
export default defineConfig({
  test: { include: ["audit/**/*.audit.js"], testTimeout: 600000 },
});
