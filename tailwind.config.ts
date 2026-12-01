import type { Config } from "tailwindcss";

const config: Config = {
  darkMode: "class",
  content: ["./src/**/*.{js,ts,jsx,tsx,mdx}"],
  theme: {
    extend: {
      colors: {
        ink: "#111827",
        muted: "#667085",
        canvas: "#f6f7fb"
      },
      boxShadow: {
        soft: "0 12px 40px rgba(16, 24, 40, 0.08)"
      }
    }
  },
  plugins: []
};
export default config;
