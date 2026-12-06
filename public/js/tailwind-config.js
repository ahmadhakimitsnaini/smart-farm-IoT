/**
 * Tailwind CSS CDN runtime configuration — Smart Farming Cabai Design System
 * Muat script ini tepat setelah <script src="https://cdn.tailwindcss.com"></script>.
 */
if (typeof tailwind !== "undefined") {
  tailwind.config = {
    theme: {
      extend: {
        fontFamily: {
          sans: ["Inter", "-apple-system", "BlinkMacSystemFont", "Segoe UI", "Roboto", "sans-serif"],
        },
        colors: {
          forest: "#246B45",
          "dark-green": "#18392B",
          "deep-leaf": "#143D2A",
          sage: "#ABC7A5",
          "light-green": "#E8F3E9",
          "off-white": "#F8FAF8",
          "sf-border": "#E5ECE7",
          "sf-secondary": "#5E7064",
          "sf-muted": "#84968A",
          "sf-warning": "#FFF3D9",
          "sf-warning-text": "#9A6700",
          "sf-error": "#FDECEB",
          "sf-error-text": "#B74736",
          chili: "#B74736",
        },
        borderRadius: {
          sf: "12px",
          "sf-lg": "16px",
          "sf-xl": "20px",
        },
      },
    },
  };
}
