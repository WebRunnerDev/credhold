import { createFileRoute } from "@tanstack/react-router";
import { type ReactNode, useEffect, useState } from "react";
import { Button } from "../components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  DialogTrigger,
} from "../components/ui/dialog";
import { Input } from "../components/ui/input";

// The controls of DESIGN.md on one page, to compare them with it. No page links here.
export const Route = createFileRoute("/design")({
  head: () => ({
    meta: [{ title: "Design · Credhold" }, { name: "robots", content: "noindex" }],
  }),
  component: DesignPage,
});

const MODES = ["system", "dark", "light"] as const;

function DesignPage() {
  const [mode, setMode] = useState<(typeof MODES)[number]>("system");
  useEffect(() => {
    const { dataset } = document.documentElement;
    if (mode === "system") delete dataset.mode;
    else dataset.mode = mode;
    return () => {
      delete dataset.mode;
    };
  }, [mode]);

  return (
    <main className="mx-auto grid max-w-(--zsd-x-zsd-layout-prose-max) gap-zsd-section p-zsd-lg">
      <h1 className="font-zsd-headline-lg text-zsd-headline-lg">Design</h1>

      <Section title="Mode">
        <fieldset className="flex flex-wrap gap-zsd-sm">
          <legend className="sr-only">Mode</legend>
          {MODES.map((name) => (
            <Button
              key={name}
              variant="secondary"
              aria-pressed={mode === name}
              className="aria-pressed:bg-zsd-surface-raised"
              onClick={() => setMode(name)}
            >
              {name}
            </Button>
          ))}
        </fieldset>
      </Section>

      <Section title="Button">
        <div className="flex flex-wrap gap-zsd-sm">
          <Button>Create record</Button>
          <Button variant="secondary">Edit</Button>
          <Button variant="destructive">Delete</Button>
          <Button disabled>Save</Button>
        </div>
      </Section>

      <Section title="Input">
        <Field id="name" label="Name" help="Записи ищут по названию">
          <Input id="name" placeholder="GitHub" aria-describedby="name-note" />
        </Field>
        <Field id="address" label="Address" error="Enter the full address: https://example.com">
          <Input id="address" defaultValue="example" aria-invalid aria-describedby="address-note" />
        </Field>
        <Field id="secret" label="Password">
          <Input
            id="secret"
            className="font-zsd-data-lg text-zsd-data-lg zsd-md:font-zsd-data-md zsd-md:text-zsd-data-md"
            defaultValue="correct horse battery staple"
          />
        </Field>
        <Field id="owner" label="Owner" help="Only the owner can change it">
          <Input
            id="owner"
            defaultValue="alice@example.com"
            disabled
            aria-describedby="owner-note"
          />
        </Field>
      </Section>

      <Section title="Dialog">
        <Dialog>
          <DialogTrigger asChild>
            <Button variant="secondary" className="justify-self-start">
              Open the dialog
            </Button>
          </DialogTrigger>
          <DialogContent>
            <DialogTitle>Delete “GitHub” forever?</DialogTitle>
            <DialogDescription>The record cannot be restored after that.</DialogDescription>
            <DialogFooter>
              <DialogClose asChild>
                <Button variant="secondary">Keep it</Button>
              </DialogClose>
              <DialogClose asChild>
                <Button variant="destructive">Delete forever</Button>
              </DialogClose>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </Section>
    </main>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="grid gap-zsd-lg">
      <h2 className="font-zsd-headline-md text-zsd-headline-md">{title}</h2>
      {children}
    </section>
  );
}

interface FieldProps {
  id: string;
  label: string;
  help?: string;
  error?: string;
  children: ReactNode;
}

function Field({ id, label, help, error, children }: FieldProps) {
  return (
    <div className="grid max-w-(--zsd-x-zsd-layout-form-max) gap-zsd-xs">
      <label htmlFor={id} className="font-zsd-label-md text-zsd-label-md">
        {label}
      </label>
      {children}
      {(error || help) && (
        <p id={`${id}-note`} className={error ? "text-destructive" : "text-muted-foreground"}>
          {error ?? help}
        </p>
      )}
    </div>
  );
}
