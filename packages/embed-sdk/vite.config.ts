import { defineConfig } from "vite";

// Build a single self-contained IIFE the Hugo site can drop in via <script>.
export default defineConfig({
  build: {
    lib: {
      entry: "src/index.ts",
      name: "Chonk",
      formats: ["iife"],
      fileName: () => "chonk-embed.js",
    },
    outDir: "dist",
    emptyOutDir: true,
  },
});
