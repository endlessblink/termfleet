import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";

// The phone app is served as plain files with no build step, so this page's output is committed under termcontrol/app.
// Fixed file names: a rebuild changes the same files. Run `npm run build:phone-watchpost` after changing the panel.
export default defineConfig({
  root: fileURLToPath(new URL("./src/phone-watchpost", import.meta.url)),
  base: "./",
  publicDir: false,
  plugins: [react()],
  build: {
    outDir: fileURLToPath(new URL("./termcontrol/app/watchpost", import.meta.url)),
    emptyOutDir: true,
    modulePreload: false,
    rollupOptions: { output: { entryFileNames: "watchpost.js", chunkFileNames: "[name].js", assetFileNames: "[name][extname]" } },
  },
});
