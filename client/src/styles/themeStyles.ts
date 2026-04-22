import type { CSSProperties } from "react";

export type ThemeId = "pixelart" | "dark-minimal";

/* ---- 9-slice helper (pixelart only) ---- */
function nineSlice(sprite: string, slice: number): CSSProperties {
  return {
    border: `${slice}px solid transparent`,
    borderImage: `url("/sprites/ui/${sprite}") ${slice} fill stretch`,
    imageRendering: "pixelated" as const,
  };
}

/* ---- Panel styles ---- */
export function panelStyle(theme: ThemeId): CSSProperties {
  if (theme === "pixelart") return {
    background: "var(--panel-bg)",
    border: "none",
    padding: "12px",
  };
  return {
    background: "var(--panel-bg)",
    border: "1px solid var(--panel-border)",
    borderRadius: "var(--radius-md)",
  };
}

export function panelBeigeStyle(theme: ThemeId): CSSProperties {
  if (theme === "pixelart") return {
    background: "var(--panel-bg)",
    border: "none",
    padding: "12px",
  };
  return {
    background: "var(--color-bg-element)",
    border: "1px solid var(--color-border-subtle)",
    borderRadius: "var(--radius-md)",
  };
}

export function panelBlueStyle(theme: ThemeId): CSSProperties {
  if (theme === "pixelart") return {
    background: "var(--panel-bg)",
    border: "none",
    padding: "12px",
  };
  return {
    background: "var(--color-bg-subtle)",
    border: "1px solid var(--color-border-default)",
    borderRadius: "var(--radius-md)",
  };
}

/* ---- Inset styles ---- */
export function insetStyle(theme: ThemeId): CSSProperties {
  if (theme === "pixelart") return {
    background: "var(--color-bg-base)",
    border: "1px solid var(--color-border-subtle)",
    padding: "8px",
  };
  return {
    background: "var(--color-bg-base)",
    border: "1px solid var(--color-border-subtle)",
    borderRadius: "var(--radius-sm)",
  };
}

export function insetBrownStyle(theme: ThemeId): CSSProperties {
  if (theme === "pixelart") return {
    background: "var(--color-bg-base)",
    border: "1px solid var(--color-border-subtle)",
    padding: "8px",
  };
  return {
    background: "var(--color-bg-base)",
    border: "1px solid var(--color-border-subtle)",
    borderRadius: "var(--radius-sm)",
  };
}

export function insetBlueStyle(theme: ThemeId): CSSProperties {
  if (theme === "pixelart") return {
    background: "var(--color-bg-base)",
    border: "1px solid var(--color-border-subtle)",
    padding: "8px",
  };
  return {
    background: "var(--color-bg-base)",
    border: "1px solid var(--color-border-default)",
    borderRadius: "var(--radius-sm)",
  };
}

/* ---- Button styles ---- */
export function buttonBrownStyle(theme: ThemeId): CSSProperties {
  if (theme === "pixelart") return {
    background: "var(--button-bg)",
    border: "none",
    color: "var(--button-text)",
    padding: "8px 16px",
    cursor: "pointer",
    fontFamily: "var(--font-family)",
    fontSize: "var(--font-size-base)",
    transition: "background 0.1s, color 0.1s",
  };
  return {
    background: "var(--button-bg)",
    color: "var(--button-text)",
    border: "1px solid var(--color-border-subtle)",
    borderRadius: "var(--radius-sm)",
    cursor: "pointer",
  };
}

export function buttonBeigeStyle(theme: ThemeId): CSSProperties {
  if (theme === "pixelart") return {
    background: "var(--button-bg)",
    border: "none",
    color: "var(--button-text)",
    padding: "8px 16px",
    cursor: "pointer",
    fontFamily: "var(--font-family)",
    fontSize: "var(--font-size-base)",
    transition: "background 0.1s, color 0.1s",
  };
  return {
    background: "var(--color-bg-element)",
    color: "var(--color-text-primary)",
    border: "1px solid var(--color-border-subtle)",
    borderRadius: "var(--radius-sm)",
    cursor: "pointer",
  };
}

export function buttonGreyStyle(theme: ThemeId): CSSProperties {
  if (theme === "pixelart") return {
    background: "var(--button-bg)",
    border: "none",
    color: "var(--button-text)",
    padding: "8px 16px",
    cursor: "pointer",
    fontFamily: "var(--font-family)",
    fontSize: "var(--font-size-base)",
    transition: "background 0.1s, color 0.1s",
  };
  return {
    background: "var(--color-bg-element-active)",
    color: "var(--color-text-secondary)",
    border: "1px solid var(--color-border-subtle)",
    borderRadius: "var(--radius-sm)",
    cursor: "pointer",
  };
}

export function buttonSquareBeigeStyle(theme: ThemeId): CSSProperties {
  if (theme === "pixelart") return {
    background: "var(--button-bg)",
    border: "none",
    color: "var(--button-text)",
    padding: "8px",
    cursor: "pointer",
    aspectRatio: "1",
    fontFamily: "var(--font-family)",
    fontSize: "var(--font-size-base)",
    transition: "background 0.1s, color 0.1s",
  };
  return {
    background: "var(--color-bg-element)",
    color: "var(--color-text-primary)",
    border: "1px solid var(--color-border-subtle)",
    borderRadius: "var(--radius-sm)",
    cursor: "pointer",
    aspectRatio: "1",
  };
}

export function buttonSquareBrownStyle(theme: ThemeId): CSSProperties {
  if (theme === "pixelart") return {
    background: "var(--button-bg)",
    border: "none",
    color: "var(--button-text)",
    padding: "8px",
    cursor: "pointer",
    aspectRatio: "1",
    fontFamily: "var(--font-family)",
    fontSize: "var(--font-size-base)",
    transition: "background 0.1s, color 0.1s",
  };
  return {
    background: "var(--button-bg)",
    color: "var(--button-text)",
    border: "1px solid var(--color-border-subtle)",
    borderRadius: "var(--radius-sm)",
    cursor: "pointer",
    aspectRatio: "1",
  };
}

export function insetBeigeLightStyle(theme: ThemeId): CSSProperties {
  if (theme === "pixelart") return {
    background: "var(--color-bg-base)",
    border: "1px solid var(--color-border-subtle)",
    padding: "8px",
  };
  return {
    background: "var(--color-bg-element)",
    border: "1px solid var(--color-border-subtle)",
    borderRadius: "var(--radius-sm)",
  };
}

/* ---- Input wrapper ---- */
export function inputWrapperStyle(theme: ThemeId): CSSProperties {
  if (theme === "pixelart") return {
    background: "var(--input-bg)",
    border: "none",
    padding: "8px",
  };
  return {
    background: "var(--input-bg)",
    border: "1px solid var(--input-border)",
    borderRadius: "var(--radius-md)",
  };
}

/* ---- Message bubbles ---- */
export function msgUserStyle(theme: ThemeId): CSSProperties {
  if (theme === "pixelart") {
    return {
      background: "var(--color-bg-element)",
      border: "none",
      borderRadius: "8px",
      padding: "8px 12px",
      color: "var(--color-text-primary)",
    };
  }
  return {
    background: "var(--color-bg-element)",
    border: "1px solid var(--color-border-subtle)",
    borderRadius: "var(--radius-md)",
    padding: "var(--space-3)",
  };
}

export function msgAssistantStyle(theme: ThemeId): CSSProperties {
  if (theme === "pixelart") {
    return {
      background: "var(--color-bg-base)",
      border: "none",
      padding: "8px 12px",
      color: "var(--color-text-primary)",
    };
  }
  return {
    background: "transparent",
    borderRadius: "var(--radius-md)",
    padding: "var(--space-3)",
  };
}
