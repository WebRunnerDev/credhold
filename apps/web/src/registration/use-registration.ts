import { useEffect, useRef, useState } from "react";
import { VaultClientError } from "../vault-client/errors";
import type { PasswordVerdict } from "../vault-client/new-password";
import type { VaultClient } from "../vault-client/vault-client";
import { checkForm, type Faults, type FormValues } from "./check-form";
import { loadRegistrationClient } from "./registration-client";

const FAILURES = [
  "email-not-allowed",
  "email-taken",
  "network",
  "registration-unconfirmed",
  "crypto-not-loaded",
  "too-many-attempts",
  "server",
] as const;
export type Failure = (typeof FAILURES)[number] | "unexpected";

export interface Outcome {
  faults: Faults;
  failure?: Failure;
}

const failureOf = (error: unknown): Failure =>
  (error instanceof VaultClientError && FAILURES.find((code) => code === error.code)) ||
  "unexpected";

/** These two stand for a fault of the email: another one is needed, not another attempt. */
export const isAboutEmail = (failure?: Failure) =>
  failure === "email-not-allowed" || failure === "email-taken";

const accountOf = ({ email, name, masterPassword }: FormValues) => ({
  email,
  name: name.trim() || undefined,
  masterPassword,
});

/** The work behind the form: loads the encryption, checks what the user typed, and registers. */
export function useRegistration() {
  const client = useRef<VaultClient>(undefined);
  const registering = useRef<AbortController>(undefined);
  const judgements = useRef(0);
  const [progress, setProgress] = useState<"loading" | "creating">();
  /** Of the last attempt, less what the user has corrected since. A new object for every attempt. */
  const [outcome, setOutcome] = useState<Outcome>({ faults: {} });
  const [attempts, setAttempts] = useState(0);
  const [verdict, setVerdict] = useState<PasswordVerdict>();
  const [createdEmail, setCreatedEmail] = useState<string>();

  useEffect(() => {
    // If it fails, the user learns of it on submitting, when it is tried once more.
    loadRegistrationClient().then(
      (loaded) => {
        client.current = loaded;
      },
      () => {},
    );
    return () => registering.current?.abort();
  }, []);

  const attempt = async (values: FormValues, signal: AbortSignal): Promise<Outcome | "created"> => {
    const faults = checkForm(values);
    // The user need not wait for the encryption to learn of the other faults.
    if (!client.current && Object.keys(faults).length > 0) return { faults };
    setProgress(client.current ? "creating" : "loading");
    try {
      client.current ??= await loadRegistrationClient();
      if (!faults.masterPassword) {
        const judged = await client.current.judgeNewPassword(accountOf(values));
        if (judged !== "good") faults.masterPassword = judged;
      }
      if (Object.keys(faults).length > 0) return { faults };
      signal.throwIfAborted();
      setProgress("creating");
      await client.current.register(accountOf(values), signal);
      return "created";
    } catch (error) {
      return { faults: {}, failure: failureOf(error) };
    }
  };

  const submit = async (values: FormValues) => {
    if (registering.current) return;
    const controller = new AbortController();
    registering.current = controller;
    setOutcome({ faults: {} });
    const result = await attempt(values, controller.signal);
    registering.current = undefined;
    if (controller.signal.aborted) return;
    setProgress(undefined);
    if (result === "created") {
      setCreatedEmail(values.email.trim().toLowerCase());
    } else {
      setOutcome(result);
      setAttempts((count) => count + 1);
    }
  };

  /** Judges the password while the user types, once the encryption is there. */
  const judge = async (values: FormValues) => {
    judgements.current += 1;
    const turn = judgements.current;
    const judged = await client.current?.judgeNewPassword(accountOf(values)).catch(() => undefined);
    if (judgements.current === turn) setVerdict(judged);
  };

  /** Takes back what was said of a field that the user is correcting. */
  const forget = (field: keyof Faults) =>
    setOutcome(({ faults, failure }) => {
      const left = { ...faults, [field]: undefined };
      if (field === "masterPassword") left.repeatedPassword = undefined;
      return {
        faults: left,
        failure: field === "email" && isAboutEmail(failure) ? undefined : failure,
      };
    });

  return { submit, judge, forget, progress, outcome, attempts, verdict, createdEmail };
}
