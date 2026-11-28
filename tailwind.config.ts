import type { Config } from "tailwindcss";

const v = (name: string) => `rgb(var(--${name}) / <alpha-value>)`;

const config: Config = {
  darkMode: ["class", '[data-theme="dark"]'],
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        bg: v("bg"),
        surface: v("surface"),
        elevated: v("elevated"),
        fg: v("fg"),
        muted: v("muted"),
        line: v("line"),
        accent: v("accent"),
        "accent-fg": v("accent-fg"),
        "accent-ink": v("accent-ink"),
        success: v("success"),
        danger: v("danger"),
        warning: v("warning"),
      },
      fontFamily: {
        sans: ["var(--font-sans)", "Inter", "-apple-system", "BlinkMacSystemFont", "SF Pro Text", "Segoe UI", "Roboto", "sans-serif"],
      },
      fontSize: {
        title: ["32px", { lineHeight: "40px", letterSpacing: "-0.02em", fontWeight: "700" }],
        section: ["24px", { lineHeight: "32px", letterSpacing: "-0.015em", fontWeight: "650" }],
        card: ["18px", { lineHeight: "26px", letterSpacing: "-0.01em", fontWeight: "600" }],
        body: ["14px", { lineHeight: "22px" }],
        label: ["12px", { lineHeight: "16px" }],
        figure: ["32px", { lineHeight: "36px", letterSpacing: "-0.02em", fontWeight: "700" }],
      },
      spacing: { 1: "4px", 2: "8px", 3: "12px", 4: "16px", 6: "24px", 8: "32px", 12: "48px" },
      borderRadius: { xl: "14px", "2xl": "18px" }, // 18px = the brand card radius
      boxShadow: {
        card: "var(--shadow-card)",
        float: "var(--shadow-float)",
      },
      transitionDuration: { DEFAULT: "180ms" },
    },
  },
  plugins: [],
};
export default config;
