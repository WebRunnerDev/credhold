import { durationOf, isStill, token } from "../lib/motion";
import { type Box, type Cell, type FieldLook, layOut, randomCharacter } from "./field";

/** How far the pointer reaches, in cells. */
const REACH = 2.5;
/** The part of the running characters that change in one frame. */
const CHANGING = 0.3;

const styleOf = () => {
  const colorOf = (name: string) => token(`colors-${name}`);
  const type = (name: string) => token(`typography-data-lg-${name}`);
  return {
    cell: Number.parseFloat(token("spacing-xl")),
    font: `${type("font-weight")} ${type("font-size")} ${type("font-family")}`,
    plate: colorOf("surface-muted"),
    character: colorOf("outline-variant"),
    touched: colorOf("outline"),
  };
};

/** Draws the field on a canvas. It asks for frames only while something in it moves. */
export class FieldPainter {
  #canvas: HTMLCanvasElement;
  #look: FieldLook;
  #seed = Math.floor(Math.random() * 2 ** 32);
  #style: ReturnType<typeof styleOf>;
  #size = { width: 0, height: 0 };
  /** The pixels of the screen in one of CSS, as the canvas was last sized for. */
  #ratio = 1;
  /** What the last layout was made from, to leave out the ones that would change nothing. */
  #laidOut = "";
  #cells: Cell[] = [];
  #touched = new Map<Cell, number>();
  #run: { from: number; for: number } | undefined;
  #frame = 0;

  constructor(canvas: HTMLCanvasElement, look: FieldLook) {
    this.#canvas = canvas;
    this.#look = look;
    this.#style = styleOf();
  }

  /** Fits the field to the page as it is now. The boxes are the texts and forms, in its coordinates. */
  fit(width: number, height: number, quiet: Box[]) {
    const { cell } = this.#style;
    const source = JSON.stringify([width, height, devicePixelRatio, quiet]);
    if (source === this.#laidOut) return;
    this.#laidOut = source;
    this.#size = { width, height };
    this.#cells = layOut({ width, height, cell }, this.#look, quiet, this.#seed, this.#cells);
    this.#touched.clear();
    this.#drawAll();
  }

  /** Takes the colors and the font anew: after a change of the mode, or when the font has loaded. */
  restyle() {
    this.#style = styleOf();
    this.#drawAll();
  }

  get font() {
    return this.#style.font;
  }

  /** The characters run and stop from left to right. */
  run() {
    if (isStill()) return;
    this.#run = { from: performance.now(), for: durationOf("max") };
    this.#move();
  }

  /** The running characters stay as they are now. */
  settle() {
    this.#run = undefined;
  }

  /** The characters around this place change and light up for a moment. */
  touch(x: number, y: number) {
    if (isStill()) return;
    const { cell } = this.#style;
    const until = performance.now() + durationOf("slow");
    for (const one of this.#cells) {
      if (!one.character) continue;
      if (Math.hypot(one.x + cell / 2 - x, one.y + cell / 2 - y) > REACH * cell) continue;
      if (!this.#touched.has(one)) one.character = randomCharacter();
      this.#touched.set(one, until);
    }
    if (this.#touched.size > 0) this.#move();
  }

  stop() {
    cancelAnimationFrame(this.#frame);
    this.#frame = 0;
  }

  #move() {
    this.#frame ||= requestAnimationFrame(() => {
      this.#frame = 0;
      this.#step(performance.now());
      if (this.#run || this.#touched.size > 0) this.#move();
    });
  }

  #step(now: number) {
    const context = this.#context();
    if (!context) return;
    if (this.#run) {
      const progress = (now - this.#run.from) / this.#run.for;
      const stopped = progress * this.#size.width;
      for (const one of this.#cells) {
        if (!one.character || one.x < stopped || Math.random() > CHANGING) continue;
        one.character = randomCharacter();
        this.#draw(context, one);
      }
      if (progress >= 1) this.#run = undefined;
    }
    for (const [one, until] of this.#touched) {
      if (until <= now) this.#touched.delete(one);
      this.#draw(context, one);
    }
  }

  #context() {
    const context = this.#canvas.getContext("2d");
    if (!context) return null;
    context.setTransform(this.#ratio, 0, 0, this.#ratio, 0, 0);
    context.font = this.#style.font;
    context.textAlign = "center";
    context.textBaseline = "middle";
    return context;
  }

  /** Sizes the canvas as well, which clears it: the zoom may have changed since the last time. */
  #drawAll() {
    this.#ratio = devicePixelRatio;
    this.#canvas.width = Math.round(this.#size.width * this.#ratio);
    this.#canvas.height = Math.round(this.#size.height * this.#ratio);
    const context = this.#context();
    if (!context) return;
    for (const one of this.#cells) this.#draw(context, one);
  }

  #draw(context: CanvasRenderingContext2D, one: Cell) {
    const { cell, plate, character, touched } = this.#style;
    const { x, y } = one;
    if (one.isPlate) {
      context.fillStyle = plate;
      context.fillRect(x, y, cell, cell);
    } else {
      context.clearRect(x, y, cell, cell);
    }
    if (!one.character) return;
    context.fillStyle = this.#touched.has(one) ? touched : character;
    context.fillText(one.character, x + cell / 2, y + cell / 2);
  }
}
