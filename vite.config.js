import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: {
    host: true,
    allowedHosts: ["all", "unclasp-zealous-thievish.ngrok-free.dev"],
  },
});
