import type { Dictionary } from "../dictionaries";

export const shell: Dictionary["shell"] = {
  skipToContent: "К содержанию",
  switchToThis: "Переключить на русский",
  modes: { system: "Как в системе", light: "Светлая", dark: "Тёмная" },
  currentMode: (mode) => `Тема: ${mode}`,
  sourceCode: "Исходный код, AGPL-3.0",
  licenses: "Лицензии",
  compatible: "Совместим с клиентами Bitwarden",
};
