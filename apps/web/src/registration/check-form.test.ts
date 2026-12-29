import { expect, it } from "vitest";
import { checkForm } from "./check-form";

const password = "correct horse battery staple";
const filled = {
  email: "alice@example.com",
  name: "Alice",
  masterPassword: password,
  repeatedPassword: password,
  isWarningConfirmed: true,
};

it.each([
  ["everything filled in", {}],
  ["no name", { name: "" }],
  ["spaces around the email", { email: " alice@example.com " }],
  ["an address inside a company", { email: "alice@intranet" }],
  ["the longest email", { email: `${"a".repeat(244)}@example.com` }],
])("takes %s", (_, values) => {
  expect(checkForm({ ...filled, ...values })).toEqual({});
});

it.each([
  ["half an email", { email: "alice@" }, { email: "incomplete" }],
  ["two emails", { email: "a@example.com b@example.com" }, { email: "incomplete" }],
  ["a long email", { email: `${"a".repeat(245)}@example.com` }, { email: "too-long" }],
  ["a long name", { name: "a".repeat(51) }, { name: "too-long" }],
  ["a slip in the repeat", { repeatedPassword: `${password} ` }, { repeatedPassword: "different" }],
  ["no confirmation", { isWarningConfirmed: false }, { isWarningConfirmed: "missing" }],
])("refuses %s", (_, values, faults) => {
  expect(checkForm({ ...filled, ...values })).toEqual(faults);
});

it("names every fault of an empty form at once", () => {
  const empty = {
    email: "",
    name: "",
    masterPassword: "",
    repeatedPassword: "",
    isWarningConfirmed: false,
  };
  expect(checkForm(empty)).toEqual({
    email: "incomplete",
    masterPassword: "too-short",
    isWarningConfirmed: "missing",
  });
});
