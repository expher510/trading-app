/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      colors: {
        border: "var(--tt-border)",
        input: "var(--tt-secondary-bg)",
        ring: "var(--tt-accent)",
        background: "var(--tt-bg)",
        foreground: "var(--tt-text)",
        primary: {
          DEFAULT: "var(--tt-accent)",
          hover: "#229ED9",
          foreground: "#FFFFFF",
        },
        secondary: {
          DEFAULT: "var(--tt-secondary-bg)",
          foreground: "var(--tt-text)",
        },
        destructive: {
          DEFAULT: "#E53935",
          foreground: "#FFFFFF",
        },
        muted: {
          DEFAULT: "#1E2C3A",
          foreground: "var(--tt-hint)",
        },
        accent: {
          DEFAULT: "var(--tt-accent)",
          foreground: "#FFFFFF",
        },
        card: {
          DEFAULT: "var(--tt-secondary-bg)",
          foreground: "var(--tt-text)",
        },
        success: "#31B545",
        warning: "#F59E0B",
        buy: "#31B545",
        sell: "#E53935",
        tg: {
          bg: "#0E1621",
          card: "#17212B",
          border: "#232E3C",
          blue: "#2AABEE",
          blueHover: "#229ED9",
          green: "#31B545",
          red: "#E53935",
        },
      },
      borderRadius: {
        lg: "var(--radius)",
        md: "calc(var(--radius) - 2px)",
        sm: "calc(var(--radius) - 4px)",
      },
      fontFamily: {
        sans: ["Cairo", "IBM Plex Sans Arabic", "system-ui", "-apple-system", "sans-serif"],
        mono: ["JetBrains Mono", "Fira Code", "SF Mono", "monospace"],
      },
      keyframes: {
        "skeleton-pulse": {
          "0%, 100%": { opacity: "0.4" },
          "50%": { opacity: "0.1" },
        },
        "slide-up": {
          "0%": { transform: "translateY(100%)" },
          "100%": { transform: "translateY(0)" },
        },
        "fade-in": {
          "0%": { opacity: "0" },
          "100%": { opacity: "1" },
        },
        "pulse-ring": {
          "0%": { transform: "scale(0.9)", opacity: "0.8" },
          "50%": { transform: "scale(1.1)", opacity: "0.4" },
          "100%": { transform: "scale(0.9)", opacity: "0.8" },
        },
      },
      animation: {
        "skeleton-pulse": "skeleton-pulse 2s ease-in-out infinite",
        "slide-up": "slide-up 0.28s cubic-bezier(0.32, 0.72, 0, 1)",
        "fade-in": "fade-in 0.2s ease-out",
        "pulse-ring": "pulse-ring 2s ease-in-out infinite",
      },
    },
  },
  plugins: [],
};
