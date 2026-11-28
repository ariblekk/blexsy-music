/** @type {import('tailwindcss').Config} */
export default {
  darkMode: ["class"],
  content: ["./index.html", "./src/**/*.{ts,tsx,js,jsx}"],
  theme: {
    extend: {
      fontFamily: {
        sans: ["BlexsySans", "-apple-system", "BlinkMacSystemFont", "Segoe UI", "sans-serif"],
        heading: ["BlexsyHeading", "BlexsySans", "sans-serif"],
        lyrics: ["BlexsyLyrics", "BlexsySans", "sans-serif"],
        mono: ["BlexsyMono", "JetBrains Mono", "monospace"],
      },
      colors: {
        border: "var(--border-subtle)",
        input: "var(--border-subtle)",
        ring: "var(--primary)",
        background: "var(--bg)",
        foreground: "var(--text-primary)",
        primary: {
          DEFAULT: "var(--primary)",
          foreground: "#000000",
        },
        secondary: {
          DEFAULT: "var(--surface-high)",
          foreground: "var(--text-primary)",
        },
        destructive: {
          DEFAULT: "var(--danger)",
          foreground: "#ffffff",
        },
        muted: {
          DEFAULT: "var(--surface-container)",
          foreground: "var(--text-secondary)",
        },
        accent: {
          DEFAULT: "var(--surface-high)",
          foreground: "var(--text-primary)",
        },
        popover: {
          DEFAULT: "var(--surface-container)",
          foreground: "var(--text-primary)",
        },
        card: {
          DEFAULT: "var(--surface)",
          foreground: "var(--text-primary)",
        },
      },
      borderRadius: {
        lg: "var(--radius, 0.5rem)",
        md: "calc(var(--radius, 0.5rem) - 2px)",
        sm: "calc(var(--radius, 0.5rem) - 4px)",
      },
    },
  },
  plugins: [require("tailwindcss-animate")],
};
