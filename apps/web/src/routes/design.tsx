import { createFileRoute } from "@tanstack/react-router";
import Star from "lucide-react/icons/star";
import type { ReactNode } from "react";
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
import { Icon } from "../components/ui/icon";
import { IconButton } from "../components/ui/icon-button";
import { Input } from "../components/ui/input";
import { Page } from "../shell/page";

// The controls of DESIGN.md on one page, to compare them with it. No page links here.
export const Route = createFileRoute("/design")({
  head: () => ({ meta: [{ name: "robots", content: "noindex" }] }),
  component: DesignPage,
});

function DesignPage() {
  return (
    // It is for developers, so its texts are not in the dictionaries.
    <div lang="en">
      <Page title="Design">
        <Section title="Button">
          <div className="flex flex-wrap gap-zsd-sm">
            <Button>Create record</Button>
            <Button variant="secondary">Edit</Button>
            <Button variant="destructive">Delete</Button>
            <Button disabled>Save</Button>
            <IconButton label="Add to favorites">
              <Icon of={Star} />
            </IconButton>
          </div>
        </Section>

        <Section title="Input">
          <Field id="name" label="Name" help="Записи ищут по названию">
            <Input id="name" placeholder="GitHub" aria-describedby="name-note" />
          </Field>
          <Field id="address" label="Address" error="Enter the full address: https://example.com">
            <Input
              id="address"
              defaultValue="example"
              aria-invalid
              aria-describedby="address-note"
            />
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
      </Page>
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="grid w-full gap-zsd-lg">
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
