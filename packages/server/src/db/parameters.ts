/** The most that D1 takes in one query: https://developers.cloudflare.com/d1/platform/limits/ */
export const MAX_PARAMETERS = 100;

export const inChunks = <Item>(items: Item[], size: number): Item[][] =>
  Array.from({ length: Math.ceil(items.length / size) }, (_, index) =>
    items.slice(index * size, (index + 1) * size),
  );
