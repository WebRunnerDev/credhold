import { describe, expect, it } from "vitest";
import { type Box, type Cell, layOut } from "./field";

const SIZE = { width: 1200, height: 800, cell: 20 };
const text: Box = { left: 40, top: 300, right: 500, bottom: 500 };

const distance = ({ x, y }: Cell, box: Box) =>
  Math.hypot(
    Math.max(box.left - x - SIZE.cell, x - box.right, 0),
    Math.max(box.top - y - SIZE.cell, y - box.bottom, 0),
  );

const characters = (cells: Cell[]) => cells.filter(({ character }) => character);

describe("the background field", () => {
  it("is cut by all four edges", () => {
    const cells = layOut(SIZE, { density: 1, plates: [] }, [], 1);

    expect(Math.min(...cells.map(({ x }) => x))).toBeLessThan(0);
    expect(Math.min(...cells.map(({ y }) => y))).toBeLessThan(0);
    expect(Math.max(...cells.map(({ x }) => x + SIZE.cell))).toBeGreaterThanOrEqual(SIZE.width);
    expect(Math.max(...cells.map(({ y }) => y + SIZE.cell))).toBeGreaterThanOrEqual(SIZE.height);
  });

  it("keeps a cell away from a text and thins out near it", () => {
    const cells = characters(layOut(SIZE, { density: 1, plates: [] }, [text], 1));

    expect(Math.min(...cells.map((cell) => distance(cell, text)))).toBeGreaterThan(SIZE.cell);
    const all = characters(layOut(SIZE, { density: 1, plates: [] }, [], 1));
    const shareAt = (from: number, to: number) => {
      const isThere = (cell: Cell) => {
        const cellsAway = distance(cell, text) / SIZE.cell;
        return cellsAway >= from && cellsAway < to;
      };
      return cells.filter(isThere).length / all.filter(isThere).length;
    };
    expect(shareAt(1, 4)).toBeLessThan(0.5);
    expect(shareAt(8, 100)).toBe(1);
  });

  it("leaves out a plate that would touch a text, and keeps the others whole", () => {
    const plates = [
      [0, 0.3, 0.3, 0.5],
      [0.5, 0, 0.75, 0.25],
    ] as const;
    const covered = layOut(SIZE, { density: 0, plates }, [text], 1);

    expect(covered.every(({ isPlate }) => isPlate)).toBe(true);
    expect(covered).toHaveLength(15 * 10);
    expect(Math.min(...covered.map(({ x }) => x))).toBeGreaterThan(text.right);
  });

  it("stays the same far away from a text that grows", () => {
    const look = { density: 0.5, plates: [] };
    const farAway = (cells: Cell[]) => characters(cells).filter(({ x }) => x > 900);
    const before = layOut(SIZE, look, [text], 7);
    const after = layOut(SIZE, look, [{ ...text, bottom: 520 }], 7, before);

    expect(farAway(before).length).toBeGreaterThan(0);
    expect(farAway(after)).toEqual(farAway(before));
  });
});
