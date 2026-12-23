"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { ActionForm, SubmitButton } from "@/components/forms/action-form";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input, NativeSelect, Textarea } from "@/components/ui/input";
import { markWonAction } from "@/lib/actions/won";
import { PAYMENTS, TIME_ZONES } from "@/lib/won/plan";

type Lead = { applicationId: string | null; prospectId: string | null; name: string; company: string; email: string };

const box = "space-y-4 rounded-lg border border-line bg-elevated p-5 sm:p-6";

export function WonForm({ lead }: { lead: Lead }) {
  const router = useRouter();
  const [asking, setAsking] = React.useState(false);
  return (
    <ActionForm action={markWonAction} onSuccess={(d) => router.push(`/admin/clients/${d.orgId}/week-one`)}>
      {({ fieldErrors }) => (
        <div className="space-y-5" onChange={() => setAsking(false)}>
          <input type="hidden" name="applicationId" value={lead.applicationId ?? ""} />
          <input type="hidden" name="prospectId" value={lead.prospectId ?? ""} />
          <section className={box}>
            <h2 className="text-[19px] font-semibold text-ink">Who they are</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Their name" htmlFor="name" error={fieldErrors.name}>
                <Input id="name" name="name" defaultValue={lead.name} />
              </Field>
              <Field label="Business" htmlFor="company" error={fieldErrors.company}>
                <Input id="company" name="company" defaultValue={lead.company} />
              </Field>
              <Field label="Email" htmlFor="email" error={fieldErrors.email}>
                <Input id="email" name="email" type="email" defaultValue={lead.email} />
              </Field>
              <Field label="How they paid" htmlFor="payment" error={fieldErrors.payment}>
                <NativeSelect id="payment" name="payment" defaultValue="">
                  <option value="" disabled>
                    Choose one
                  </option>
                  {Object.entries(PAYMENTS).map(([k, p]) => (
                    <option key={k} value={k}>
                      {p.label}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
            </div>
          </section>
          <section className={box}>
            <div>
              <h2 className="text-[19px] font-semibold text-ink">The two dates</h2>
              <p className="text-[14px] text-muted">In their time, not yours. Setup call within 3 days, filming about 4 days after that.</p>
            </div>
            <div className="grid gap-4 sm:grid-cols-3">
              <Field label="Their time zone" htmlFor="timeZone" error={fieldErrors.timeZone}>
                <NativeSelect id="timeZone" name="timeZone" defaultValue="America/New_York">
                  {TIME_ZONES.map(([z, l]) => (
                    <option key={z} value={z}>
                      {l}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
              <Field label="Setup call" htmlFor="setupCall" error={fieldErrors.setupCall}>
                <Input id="setupCall" name="setupCall" type="datetime-local" />
              </Field>
              <Field label="First filming session" htmlFor="session" error={fieldErrors.session}>
                <Input id="session" name="session" type="datetime-local" />
              </Field>
            </div>
          </section>
          <section className={box}>
            <div>
              <h2 className="text-[19px] font-semibold text-ink">Five questions to ask now</h2>
              <p className="text-[14px] text-muted">You can leave any of these empty.</p>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Where should the kit go?" htmlFor="kitAddress">
                <Textarea id="kitAddress" name="kitAddress" rows={2} />
              </Field>
              <Field label="What would make month one a win, in their words?" htmlFor="firstWin">
                <Textarea id="firstWin" name="firstWin" rows={2} />
              </Field>
              <Field label="What phone do they have?" htmlFor="phoneModel">
                <Input id="phoneModel" name="phoneModel" />
              </Field>
              <Field label="Which of the 5 accounts do they have?" htmlFor="accounts">
                <Input id="accounts" name="accounts" />
              </Field>
              <Field label="Does anyone else need to be in Slack?" htmlFor="slackPeople">
                <Input id="slackPeople" name="slackPeople" />
              </Field>
            </div>
          </section>
          {asking ? (
            <div role="group" aria-label="Confirm" className="space-y-3 rounded-lg border-2 border-accent bg-elevated p-5 sm:p-6">
              <p className="text-[16px] font-semibold text-ink">Make them a client?</p>
              <p className="text-[14.5px] text-muted">This creates their account and every dated task for the first week. Messages wait for you to copy. Nothing is sent.</p>
              <div className="flex flex-wrap gap-2.5">
                <SubmitButton size="lg" variant="accent" pendingLabel="Setting up…">
                  Yes, set them up
                </SubmitButton>
                <Button type="button" size="lg" variant="outline" onClick={() => setAsking(false)}>
                  Go back
                </Button>
              </div>
            </div>
          ) : (
            <Button type="button" size="lg" variant="accent" onClick={() => setAsking(true)}>
              Won
            </Button>
          )}
        </div>
      )}
    </ActionForm>
  );
}
