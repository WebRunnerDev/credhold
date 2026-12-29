import type { Dictionary } from "../dictionaries";

export const shell: Dictionary["shell"] = {
  skipToContent: "К содержанию",
  sections: "Разделы",
  menu: "Меню",
  closeMenu: "Закрыть меню",
  language: "Язык",
  switchToThis: "Переключить на русский",
  mode: "Тема",
  modes: { system: "Как в системе", light: "Светлая", dark: "Тёмная" },
  currentMode: (mode) => `Тема: ${mode}`,
  sourceCode: "Исходный код, AGPL-3.0",
  licenses: "Лицензии",
  compatible: "Совместим с клиентами Bitwarden",
};
