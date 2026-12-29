import { expect, it } from "vitest";
import { UnconfirmedEmails } from "./failure";

const afterUnconfirmed = () => {
  const unconfirmed = new UnconfirmedEmails();
  expect(unconfirmed.failureToShow("alice@example.com", "registration-unconfirmed")).toBe(
    "registration-unconfirmed",
  );
  return unconfirmed;
};

it.each(["network", "server", "unexpected"] as const)(
  "does not deny an account that may exist when the retry ends in %s",
  (failure) => {
    const unconfirmed = afterUnconfirmed();
    // Twice: only a definite answer settles it.
    for (const email of ["alice@example.com", " Alice@Example.com "]) {
      expect(unconfirmed.failureToShow(email, failure)).toBe("registration-unconfirmed");
    }
  },
);

it.each(["too-many-attempts", "crypto-not-loaded"] as const)(
  "still tells of %s, which says nothing of the account",
  (failure) => {
    const unconfirmed = afterUnconfirmed();
    expect(unconfirmed.failureToShow("alice@example.com", failure)).toBe(failure);
    expect(unconfirmed.failureToShow("alice@example.com", "network")).toBe(
      "registration-unconfirmed",
    );
  },
);

it.each(["email-taken", "email-not-allowed"] as const)("takes %s for an answer", (failure) => {
  const unconfirmed = afterUnconfirmed();
  expect(unconfirmed.failureToShow("alice@example.com", failure)).toBe(failure);
  expect(unconfirmed.failureToShow("alice@example.com", "network")).toBe("network");
});

it("keeps to the email that is unconfirmed", () => {
  const unconfirmed = afterUnconfirmed();
  expect(unconfirmed.failureToShow("bob@example.com", "network")).toBe("network");
  expect(unconfirmed.failureToShow("alice@example.com", "network")).toBe(
    "registration-unconfirmed",
  );
});
