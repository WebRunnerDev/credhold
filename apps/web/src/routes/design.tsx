import { createFileRoute } from "@tanstack/react-router";
import Star from "lucide-react/icons/star";
import type { ReactNode } from "react";
import { Alert } from "../components/ui/alert";
import { Button } from "../components/ui/button";
import { CheckboxField } from "../components/ui/checkbox-field";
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
import { SECRET_INPUT, TextField } from "../components/ui/text-field";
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
          <div className="grid max-w-(--zsd-x-zsd-layout-form-max) gap-zsd-lg">
            <TextField id="name" label="Name" help="Записи ищут по названию" placeholder="GitHub" />
            <TextField
              id="address"
              label="Address"
              error="Enter the full address: https://example.com"
              defaultValue="example"
            />
            <TextField
              id="secret"
              label="Password"
              className={SECRET_INPUT}
              defaultValue="correct horse battery staple"
            />
            <TextField
              id="owner"
              label="Owner"
              help="Only the owner can change it"
              defaultValue="alice@example.com"
              disabled
            />
            <CheckboxField id="chosen" label="Remember this device" defaultChecked />
            <CheckboxField
              id="missing"
              label="I have read it"
              error="Confirm that you have read it"
            />
          </div>
        </Section>

        <Section title="Alert">
          <Alert variant="error">The record was not saved.</Alert>
          <Alert variant="warning">The data is erased every night.</Alert>
          <Alert variant="success">The record is saved.</Alert>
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
