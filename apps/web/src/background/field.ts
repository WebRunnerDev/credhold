/** The alphabet of Base64, in which ciphertext is written down. */
const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=";
/** The outermost cells are cut by the edges of the window. */
const CUT = 1 / 3;
/** In cells: nothing is closer to a text. */
const CLEAR = 1;
/** In cells: from here on the field is as dense as it gets. Nearer on a narrow window. */
const fullFrom = (columns: number) => Math.min(Math.max(columns / 8, 3), 7);

export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** A flat plate, in parts of the width and the height of the field. */
export type Plate = readonly [left: number, top: number, right: number, bottom: number];

export interface FieldLook {
  /** The part of the cells that hold a character far from any text. */
  density: number;
  plates: readonly Plate[];
}

export interface FieldSize {
  width: number;
  height: number;
  cell: number;
}

export interface Cell {
  x: number;
  y: number;
  /** An empty cell has none. */
  character: string;
  isPlate: boolean;
}

export const randomCharacter = () =>
  ALPHABET[Math.floor(Math.random() * ALPHABET.length)] as string;

/** From 0 to 1, always the same for a cell, so that a text that grows does not reshuffle the field. */
function chanceOf(seed: number, column: number, row: number) {
  let hash = seed ^ Math.imul(column + 1, 0x27d4eb2d) ^ Math.imul(row + 1, 0x165667b1);
  hash = Math.imul(hash ^ (hash >>> 15), 0x85ebca6b);
  hash = Math.imul(hash ^ (hash >>> 13), 0xc2b2ae35);
  return ((hash ^ (hash >>> 16)) >>> 0) / 2 ** 32;
}

/** From the edges of a cell to the nearest box; 0 when they touch. */
function distanceTo(boxes: Box[], x: number, y: number, cell: number) {
  let nearest = Number.POSITIVE_INFINITY;
  for (const { left, top, right, bottom } of boxes) {
    const aside = Math.max(left - x - cell, x - right, 0);
    const above = Math.max(top - y - cell, y - bottom, 0);
    nearest = Math.min(nearest, Math.hypot(aside, above));
  }
  return nearest;
}

const isWithin = (one: Box, other: Box, distance: number) =>
  one.left < other.right + distance &&
  one.right > other.left - distance &&
  one.top < other.bottom + distance &&
  one.bottom > other.top - distance;

/**
 * The cells of the field, column by column. Characters thin out near a box, and a plate that would
 * touch one is left out. A cell that was there before keeps its character.
 */
export function layOut(
  { width, height, cell }: FieldSize,
  { density, plates }: FieldLook,
  quiet: Box[],
  seed: number,
  before: Cell[] = [],
): Cell[] {
  const known = new Map(before.map(({ x, y, character }) => [`${x} ${y}`, character]));
  const cells: Cell[] = [];
  const columns = Math.ceil(width / cell + CUT);
  const rows = Math.ceil(height / cell + CUT);
  const full = fullFrom(columns);
  const at = (index: number) => (index - CUT) * cell;
  const areas = plates
    .map(([left, top, right, bottom]) => ({
      left: at(Math.round(left * columns)),
      top: at(Math.round(top * rows)),
      right: at(Math.round(right * columns)),
      bottom: at(Math.round(bottom * rows)),
    }))
    .filter((area) => quiet.every((box) => !isWithin(area, box, CLEAR * cell)));
  for (let column = 0; column < columns; column++) {
    for (let row = 0; row < rows; row++) {
      const x = at(column);
      const y = at(row);
      const distance = distanceTo(quiet, x, y, cell) / cell;
      const share = Math.min(Math.max((distance - CLEAR) / (full - CLEAR), 0), 1);
      const isPlate = areas.some(
        ({ left, top, right, bottom }) => x >= left && x < right && y >= top && y < bottom,
      );
      const isFilled = chanceOf(seed, column, row) < density * share;
      if (isFilled || isPlate) {
        const character = isFilled ? known.get(`${x} ${y}`) || randomCharacter() : "";
        cells.push({ x, y, character, isPlate });
      }
    }
  }
  return cells;
}
