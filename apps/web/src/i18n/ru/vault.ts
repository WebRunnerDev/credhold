import type { Dictionary } from "../dictionaries";

export const vault: Dictionary["vault"] = {
  allRecords: "Все записи",
  opened: "Хранилище открыто",
  sections: "Разделы",
  menu: "Меню",
  closeMenu: "Закрыть меню",
  empty: {
    title: "В хранилище пока нет записей",
    next: "На этом сайте создавать записи пока нельзя. Создайте первую в совместимом приложении.",
  },
  notShown: {
    title: (count) => `Записей в хранилище: ${count}`,
    next: "Этот сайт их пока не показывает. Для работы с ними нужно совместимое приложение.",
  },
  record: "Запись",
  noRecordOpen: "Здесь откроется выбранная запись.",
};
