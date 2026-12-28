import { type Node, parseSync, Visitor } from "oxc-parser";
import type { ClassChecker } from "./classes";
import type { Finding } from "./css-code";
import {
  checkDeclaration,
  checkMedia,
  isPermittedEasing,
  isPermittedTime,
  type Problem,
} from "./declarations";
import type { Permitted } from "./permitted";

const CLASS_PROP = /^class$|^className$|ClassName$/;
const CLASS_FUNCTIONS = new Set(["cn", "clsx", "cx", "twMerge", "twJoin"]);
const COLOR_PROPS: Record<string, string> = {
  color: "color",
  fill: "fill",
  stroke: "stroke",
  stopColor: "stop-color",
};
/** React adds px to the numbers of all other properties. */
const WITHOUT_UNIT =
  /^(?:--.*|opacity|z-index|order|zoom|scale|font-weight|line-height|flex(?:-grow|-shrink)?|(?:grid-)?(?:row|column|area).*|column-count|columns|aspect-ratio|animation-iteration-count|tab-size|line-clamp|(?:fill|stroke|stop|flood)-opacity|stroke-(?:miterlimit|dash.*))$/;

const kebab = (name: string) =>
  name.startsWith("--") ? name : name.replaceAll(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);

interface Text {
  text: string;
  start: number;
}

/** Checks the classes, styles and animations in TypeScript code, and nothing else in it. */
export function checkTsx(
  file: string,
  content: string,
  permitted: Permitted,
  classes: ClassChecker,
): Finding[] {
  const { program, errors } = parseSync(file, content);
  if (errors[0]) throw new Error(`${file}: ${errors[0].message}`);

  const findings = new Map<string, Finding>();
  const add = (start: number, problems: Problem[]) => {
    const line = content.slice(0, start).split("\n").length;
    for (const problem of problems) {
      findings.set(`${start} ${problem.rule} ${problem.text}`, { line, ...problem });
    }
  };

  const constants = new Map<string, Node>();
  new Visitor({
    VariableDeclarator({ id, init }) {
      if (id.type === "Identifier" && init) constants.set(id.name, init);
    },
  }).visit(program);

  /** The nodes that the value of an expression can come from. */
  function sourcesOf(node: Node | null | undefined, seen = new Set<Node>()): Node[] {
    if (!node || seen.has(node)) return [];
    seen.add(node);
    const all = (...nodes: (Node | null | undefined)[]) =>
      nodes.flatMap((next) => sourcesOf(next, seen));
    switch (node.type) {
      case "JSXExpressionContainer":
      case "ParenthesizedExpression":
      case "TSAsExpression":
      case "TSSatisfiesExpression":
      case "TSNonNullExpression":
        return all(node.expression as Node);
      case "ConditionalExpression":
        return all(node.consequent, node.alternate);
      case "LogicalExpression":
        return node.operator === "&&" ? all(node.right) : all(node.left, node.right);
      case "Identifier":
        return all(constants.get(node.name));
      case "MemberExpression":
        // One of the values of an object, whichever it is.
        return all(node.object).flatMap((object) =>
          object.type === "ObjectExpression"
            ? propertiesOf(object).flatMap(({ value }) => sourcesOf(value, seen))
            : [],
        );
      default:
        return [node];
    }
  }

  function propertiesOf(node: Node) {
    const found: { name: string; key: Node; value: Node }[] = [];
    if (node.type !== "ObjectExpression") return found;
    for (const property of node.properties) {
      if (property.type !== "Property") continue;
      const { key, value, computed } = property;
      if (key.type === "Identifier" && !computed) found.push({ name: key.name, key, value });
      if (key.type === "Literal") found.push({ name: String(key.value), key, value });
    }
    return found;
  }

  /** The text of a string. What a template puts into it is a space with a mark on both sides. */
  function textOf(node: Node): Text | undefined {
    if (node.type === "Literal" && typeof node.value === "string") {
      return { text: node.value, start: node.start + 1 };
    }
    if (node.type === "TemplateLiteral") {
      const text = node.quasis.map(({ value }) => value.cooked ?? value.raw).join("\0 \0");
      return { text, start: node.start + 1 };
    }
    return undefined;
  }

  const checked = new Set<Node>();

  function checkClassText(node: Node) {
    const found = textOf(node);
    if (!found || checked.has(node)) return;
    checked.add(node);
    for (const match of found.text.matchAll(/\S+/g)) {
      // A class put together from parts has no name here.
      if (!match[0].includes("\0")) add(found.start + match.index, classes.check(match[0]));
    }
  }

  /** `keys` says whether the names in an object are classes, as in cn({ flex: isOpen }). */
  function checkClasses(node: Node | null | undefined, keys = true) {
    for (const source of sourcesOf(node)) {
      checkClassText(source);
      if (source.type === "TemplateLiteral") {
        for (const part of source.expressions) checkClasses(part, keys);
      } else if (source.type === "ArrayExpression") {
        for (const element of source.elements) checkClasses(element, keys);
      } else if (source.type === "ObjectExpression") {
        for (const { name, key, value } of propertiesOf(source)) {
          if (!keys) checkClasses(value, keys);
          else for (const text of name.split(/\s+/)) add(key.start, classes.check(text));
        }
      }
    }
  }

  function checkVariants([base, config]: Node[]) {
    checkClasses(base);
    for (const source of sourcesOf(config)) {
      for (const { name, value } of propertiesOf(source)) {
        if (name === "variants") checkClasses(value, false);
        if (name !== "compoundVariants") continue;
        for (const list of sourcesOf(value)) {
          for (const item of list.type === "ArrayExpression" ? list.elements : []) {
            for (const part of item ? propertiesOf(item) : []) {
              if (CLASS_PROP.test(part.name)) checkClasses(part.value);
            }
          }
        }
      }
    }
  }

  function checkStyleValue(property: string, node: Node | null | undefined) {
    for (const source of sourcesOf(node)) {
      if (source.type === "ArrayExpression") {
        for (const element of source.elements) checkStyleValue(property, element);
        continue;
      }
      const number = numberOf(source);
      const unit = WITHOUT_UNIT.test(property) ? "" : "px";
      const value =
        number === undefined
          ? textOf(source)?.text.replaceAll("\0 \0", "var(--part)")
          : `${number}${unit}`;
      if (value !== undefined) add(source.start, checkDeclaration(property, value, permitted));
    }
  }

  function numberOf(node: Node): number | undefined {
    if (node.type === "Literal" && typeof node.value === "number") return node.value;
    if (node.type !== "UnaryExpression" || node.operator !== "-") return undefined;
    const number = numberOf(node.argument);
    return number === undefined ? undefined : -number;
  }

  function checkStyles(node: Node | null | undefined) {
    for (const source of sourcesOf(node)) {
      if (source.type === "ArrayExpression") source.elements.forEach(checkStyles);
      for (const { name, value } of propertiesOf(source)) {
        if (name === "easing") checkEasing(value);
        else checkStyleValue(kebab(name), value);
      }
    }
  }

  function checkEasing(node: Node) {
    for (const source of sourcesOf(node)) {
      const found = textOf(source);
      if (found && !isPermittedEasing(found.text, permitted)) {
        add(source.start, [{ rule: "motion-easing", text: found.text }]);
      }
    }
  }

  function checkTime(node: Node, isDelay: boolean) {
    for (const source of sourcesOf(node)) {
      const time = numberOf(source);
      if (time !== undefined && !isPermittedTime(Math.abs(time), isDelay, permitted)) {
        add(source.start, [{ rule: "motion-time", text: String(time) }]);
      }
    }
  }

  function checkAnimation([frames, options]: Node[]) {
    checkStyles(frames);
    if (options) checkTime(options, false);
    for (const { name, value } of sourcesOf(options).flatMap(propertiesOf)) {
      if (name === "duration") checkTime(value, false);
      if (name === "delay" || name === "endDelay") checkTime(value, true);
      if (name === "easing") checkEasing(value);
      if (name === "iterations" && content.slice(value.start, value.end) === "Infinity") {
        add(value.start, [{ rule: "effect", text: "iterations: Infinity" }]);
      }
    }
  }

  const isStyle = (node: Node) =>
    node.type === "MemberExpression" &&
    node.property.type === "Identifier" &&
    node.property.name === "style";
  const isStyleType = (type: Node | null | undefined) =>
    Boolean(type && /\bCSSProperties\b/.test(content.slice(type.start, type.end)));

  new Visitor({
    JSXAttribute({ name, value }) {
      const prop = String(name.name);
      if (CLASS_PROP.test(prop)) checkClasses(value);
      if (prop === "style") checkStyles(value);
      const colorProperty = COLOR_PROPS[prop];
      if (colorProperty) checkStyleValue(colorProperty, value);
    },
    Property({ key, value }) {
      if (key.type === "Identifier" && key.name === "className") checkClasses(value);
    },
    VariableDeclarator({ id, init }) {
      if (isStyleType(id.typeAnnotation)) checkStyles(init);
    },
    TSSatisfiesExpression({ expression, typeAnnotation }) {
      if (isStyleType(typeAnnotation)) checkStyles(expression);
    },
    TSAsExpression({ expression, typeAnnotation }) {
      if (isStyleType(typeAnnotation)) checkStyles(expression);
    },
    AssignmentExpression({ left, right }) {
      if (left.type !== "MemberExpression" || left.property.type !== "Identifier") return;
      if (isStyle(left.object)) checkStyleValue(kebab(left.property.name), right);
      if (left.property.name === "className") checkClasses(right);
    },
    CallExpression({ callee, arguments: args }) {
      const isMember = callee.type === "MemberExpression";
      const target = isMember ? callee.property : callee;
      const name = target.type === "Identifier" ? target.name : "";
      if (!isMember && CLASS_FUNCTIONS.has(name)) for (const arg of args) checkClasses(arg);
      if (!isMember && name === "cva") checkVariants(args);
      if (isMember && name === "animate") checkAnimation(args);
      if (isMember && name === "setProperty" && isStyle(callee.object) && args[0]) {
        checkStyleValue(textOf(args[0])?.text ?? "", args[1]);
      }
      const query = name === "matchMedia" && args[0] && textOf(args[0]);
      if (query) add(query.start, checkMedia(query.text, permitted));
    },
    // Classes can wait in a constant that another file uses.
    Literal(node) {
      const found = textOf(node);
      if (found && classes.isClassList(found.text)) checkClassText(node);
    },
  }).visit(program);

  return [...findings.values()].sort((a, b) => a.line - b.line);
}
