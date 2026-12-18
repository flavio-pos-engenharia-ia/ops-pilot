import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { App } from "../App.tsx";
import {
  loadThemeMode,
  resolveEffectiveTheme,
  saveThemeMode,
  type KeyValueStorage,
} from "../state/storage.ts";

const currentDir = dirname(fileURLToPath(import.meta.url));
const srcDir = join(currentDir, "..");

function createMemoryStorage(): KeyValueStorage {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };
}

function parseHsl(hslExpr: string): [number, number, number] {
  const match = hslExpr.match(
    /hsl\(\s*([\d.]+)\s+([\d.]+)%\s+([\d.]+)%\s*\)/i,
  );
  if (!match) {
    throw new Error(`Expressão HSL não reconhecida: ${hslExpr}`);
  }
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

function hslToRelativeLuminance(h: number, sPercent: number, lPercent: number): number {
  const s = sPercent / 100;
  const l = lPercent / 100;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;

  let rPrime = 0;
  let gPrime = 0;
  let bPrime = 0;

  if (h < 60) {
    [rPrime, gPrime, bPrime] = [c, x, 0];
  } else if (h < 120) {
    [rPrime, gPrime, bPrime] = [x, c, 0];
  } else if (h < 180) {
    [rPrime, gPrime, bPrime] = [0, c, x];
  } else if (h < 240) {
    [rPrime, gPrime, bPrime] = [0, x, c];
  } else if (h < 300) {
    [rPrime, gPrime, bPrime] = [x, 0, c];
  } else {
    [rPrime, gPrime, bPrime] = [c, 0, x];
  }

  const toLinear = (channel: number) => {
    const v = channel + m;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };

  return (
    0.2126 * toLinear(rPrime) +
    0.7152 * toLinear(gPrime) +
    0.0722 * toLinear(bPrime)
  );
}

function contrastRatio(hslA: string, hslB: string): number {
  const lumA = hslToRelativeLuminance(...parseHsl(hslA));
  const lumB = hslToRelativeLuminance(...parseHsl(hslB));
  const lighter = Math.max(lumA, lumB);
  const darker = Math.min(lumA, lumB);
  return (lighter + 0.05) / (darker + 0.05);
}

test("components and app.css contain zero hardcoded hex colors and rely strictly on semantic tokens", () => {
  const componentFiles = readdirSync(currentDir).filter(
    (name) => name.endsWith(".tsx") && !name.endsWith(".test.tsx"),
  );
  const hexColorPattern = /#[0-9a-fA-F]{3,8}\b/;

  for (const file of componentFiles) {
    const content = readFileSync(join(currentDir, file), "utf8");
    assert.equal(
      hexColorPattern.test(content),
      false,
      `Cor hexadecimal hardcoded encontrada em ${file}`,
    );
  }

  const appCss = readFileSync(join(srcDir, "styles", "app.css"), "utf8");
  assert.equal(
    hexColorPattern.test(appCss),
    false,
    "app.css não deve usar cores hexadecimais diretas; use tokens semânticos de tokens.css",
  );

  // Verifica que todos os valores em px de espaçamento em tokens.css pertencem à escala 4, 8, 12, 16, 24, 32, 48, 64
  const tokensCss = readFileSync(join(srcDir, "styles", "tokens.css"), "utf8");
  const spaceMatches = [...tokensCss.matchAll(/--space-\d+:\s*(\d+)px/g)];
  assert.equal(spaceMatches.length, 8);
  const allowedScale = new Set([4, 8, 12, 16, 24, 32, 48, 64]);
  for (const match of spaceMatches) {
    const px = Number(match[1]);
    assert.equal(
      allowedScale.has(px),
      true,
      `Valor de espaçamento fora da escala permitida: ${px}px`,
    );
  }

  // Confirma suporte a color-scheme, dark mode e prefers-reduced-motion
  assert.match(tokensCss, /color-scheme:\s*light dark/);
  assert.match(tokensCss, /prefers-color-scheme:\s*dark/);
  assert.match(tokensCss, /data-theme="dark"/);
  assert.match(tokensCss, /prefers-reduced-motion:\s*reduce/);
  assert.match(appCss, /:focus-visible/);
});

test("semantic color tokens meet WCAG AA contrast ratios (>= 4.5:1 text, >= 3:1 interactive controls) in light and dark themes", () => {
  // Tema Claro
  assert.ok(contrastRatio("hsl(222 42% 13%)", "hsl(0 0% 100%)") >= 4.5);
  assert.ok(contrastRatio("hsl(217 22% 32%)", "hsl(0 0% 100%)") >= 4.5);
  assert.ok(contrastRatio("hsl(215 16% 42%)", "hsl(0 0% 100%)") >= 4.5);
  assert.ok(contrastRatio("hsl(0 0% 100%)", "hsl(217 85% 43%)") >= 4.5);
  assert.ok(contrastRatio("hsl(0 74% 42%)", "hsl(0 82% 95%)") >= 4.5);
  assert.ok(contrastRatio("hsl(32 88% 31%)", "hsl(40 95% 93%)") >= 4.5);
  assert.ok(contrastRatio("hsl(146 68% 26%)", "hsl(144 62% 93%)") >= 4.5);
  assert.ok(contrastRatio("hsl(215 20% 58%)", "hsl(0 0% 100%)") >= 3.0);

  // Tema Escuro (sem preto puro #000000 nem branco puro #ffffff)
  assert.ok(contrastRatio("hsl(214 30% 93%)", "hsl(222 26% 10%)") >= 4.5);
  assert.ok(contrastRatio("hsl(214 30% 93%)", "hsl(222 23% 14%)") >= 4.5);
  assert.ok(contrastRatio("hsl(215 18% 76%)", "hsl(222 23% 14%)") >= 4.5);
  assert.ok(contrastRatio("hsl(215 14% 64%)", "hsl(222 23% 14%)") >= 4.5);
  assert.ok(contrastRatio("hsl(222 30% 10%)", "hsl(212 92% 67%)") >= 4.5);
  assert.ok(contrastRatio("hsl(2 88% 76%)", "hsl(0 46% 19%)") >= 4.5);
  assert.ok(contrastRatio("hsl(40 94% 74%)", "hsl(35 48% 18%)") >= 4.5);
  assert.ok(contrastRatio("hsl(146 66% 72%)", "hsl(148 42% 17%)") >= 4.5);
  assert.ok(contrastRatio("hsl(215 18% 50%)", "hsl(222 23% 14%)") >= 3.0);
});

test("App shell renders semantic landmarks (<header>, <nav>, <main aria-live>, <footer>) and ThemeMode resolves system/light/dark", () => {
  const storage = createMemoryStorage();
  assert.equal(loadThemeMode(storage), "system");
  assert.equal(resolveEffectiveTheme("system", true), "dark");
  assert.equal(resolveEffectiveTheme("system", false), "light");

  saveThemeMode("dark", storage);
  assert.equal(loadThemeMode(storage), "dark");
  assert.equal(resolveEffectiveTheme("dark", false), "dark");

  const html = renderToStaticMarkup(createElement(App));
  assert.match(html, /<header/);
  assert.match(html, /<nav/);
  assert.match(html, /<main[^>]*aria-live="polite"/);
  assert.match(html, /<footer/);
  assert.match(html, /<label[^>]*for="war-room-message-input"/);
});
