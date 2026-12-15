export const ALL_GENRES = [
  "Фантастика",
  "Боевик",
  "Триллер",
  "Драма",
  "Детектив",
  "Фэнтези",
  "Приключения",
  "Комедия",
  "Криминал",
  "Анимация",
] as const;

export type GenreName = (typeof ALL_GENRES)[number];

export interface RatingFilterOption {
  id: string;
  label: string;
  shortLabel: string;
  minRating: number;
}

export const RATING_FILTERS: RatingFilterOption[] = [
  { id: "all", label: "Любой рейтинг", shortLabel: "Все", minRating: 0 },
  { id: "7.0", label: "От 7.0 и выше", shortLabel: "7.0+", minRating: 7.0 },
  { id: "8.0", label: "Высокий (8.0+)", shortLabel: "8.0+", minRating: 8.0 },
  { id: "8.5", label: "Шедевры (8.5+)", shortLabel: "8.5+", minRating: 8.5 },
  { id: "9.0", label: "Легендарные (9.0+)", shortLabel: "9.0+", minRating: 9.0 },
];

export interface RecencyFilterOption {
  id: string;
  label: string;
  badge?: string;
  yearFrom?: number;
  yearTo?: number;
}

export const RECENCY_FILTERS: RecencyFilterOption[] = [
  { id: "all", label: "За всё время" },
  {
    id: "new_2025_2026",
    label: "Новинки 2025–2026",
    badge: "NEW",
    yearFrom: 2025,
    yearTo: 2026,
  },
  {
    id: "fresh_2023_2024",
    label: "Свежие 2023–2024",
    yearFrom: 2023,
    yearTo: 2024,
  },
  {
    id: "2020_2022",
    label: "2020–2022 годы",
    yearFrom: 2020,
    yearTo: 2022,
  },
  {
    id: "2010_2019",
    label: "2010–2019 годы",
    yearFrom: 2010,
    yearTo: 2019,
  },
  {
    id: "classic",
    label: "Классика (до 2010)",
    yearTo: 2009,
  },
];

export type SortOptionId = "newest" | "rating" | "popular" | "title";

export interface SortOption {
  id: SortOptionId;
  label: string;
}

export const SORT_OPTIONS: SortOption[] = [
  { id: "newest", label: "По новизне (сначала новые)" },
  { id: "rating", label: "По рейтингу (высокий)" },
  { id: "popular", label: "По популярности (оценки)" },
  { id: "title", label: "По алфавиту (А–Я)" },
];

export const GENRE_COLLECTIONS: {
  genre: GenreName;
  title: string;
  subtitle: string;
}[] = [
  {
    genre: "Фантастика",
    title: "Захватывающая фантастика",
    subtitle: "Космические одиссеи, киберпанк и технологии будущего",
  },
  {
    genre: "Триллер",
    title: "На грани напряжения: Триллеры",
    subtitle: "Закрученные интриги, погони и неожиданные развязки",
  },
  {
    genre: "Боевик",
    title: "Адреналин и экшен: Боевики",
    subtitle: "Масштабные сражения, спецэффекты и бескомпромиссные герои",
  },
  {
    genre: "Детектив",
    title: "Тайны и расследования: Детективы",
    subtitle: "Головоломки, нуарные улицы и гениальные сыщики",
  },
  {
    genre: "Фэнтези",
    title: "Легенды других миров: Фэнтези",
    subtitle: "Древние королевства, магия и эпические саги",
  },
  {
    genre: "Драма",
    title: "Большое кино: Глубокие драмы",
    subtitle: "Сильные характеры, судьбоносные решения и эмоции",
  },
  {
    genre: "Комедия",
    title: "Отличное настроение: Комедии",
    subtitle: "Остроумный юмор, ирония и яркие приключения",
  },
  {
    genre: "Приключения",
    title: "Дух открытий: Приключения",
    subtitle: "Экспедиции на край света, океаны и неизведанные земли",
  },
  {
    genre: "Криминал",
    title: "Криминальные хроники",
    subtitle: "Подпольные синдикаты, дерзкие ограбления и закон улиц",
  },
  {
    genre: "Анимация",
    title: "Визуальные шедевры: Анимация",
    subtitle: "Красочные вселенные для зрителей любого возраста",
  },
];
