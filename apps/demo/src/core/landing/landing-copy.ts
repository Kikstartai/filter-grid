interface Principle {
  title: string;
  body: string;
}

export const PRINCIPLES: Principle[] = [
  {
    title: "Composition, not a monolith",
    body: "The filter bar, sidebar, chips, facets, count, total, table, list and board are separate parts around one query state. None owns it.",
  },
  {
    title: "Agent-friendly by design",
    body: "Fields, filters and sorts are plain data, and a refusal from the application reaches the user as a code with its message.",
  },
  {
    title: "The application owns its data",
    body: "A client grid is given rows and does the rest in memory; a server grid is given the application's functions. What runs, and how fast, is the application's call.",
  },
];
