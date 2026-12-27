import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  const target = new URL(env.KOTOBA_API_URL || "https://localhost:7043");
  return {
    plugins: [react()],
    server: {
      port: 5174,
      strictPort: true,
      headers: {
        "Referrer-Policy": "no-referrer-when-downgrade",
        "Cross-Origin-Opener-Policy": "same-origin-allow-popups",
      },
      proxy: {
        "/api": {
          target: target.origin,
          secure: !["localhost", "127.0.0.1", "[::1]"].includes(
            target.hostname,
          ),
          timeout: 60000,
          proxyTimeout: 60000,
        },
      },
    },
  };
});
