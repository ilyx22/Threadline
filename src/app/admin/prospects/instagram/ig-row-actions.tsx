"use client";

import { ActionForm, SubmitButton } from "@/components/forms/action-form";
import { NativeSelect } from "@/components/ui/input";
import { setIgStageAction } from "@/lib/actions/ig-batch";
import { IG_STAGES, IG_STAGE_LABEL, type IgStage } from "@/lib/owner/ig-batch";

/** One-click "Sent" for the opener, and a stage picker for later steps. */
export function IgRowActions({ id, stage }: { id: string; stage: IgStage }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      {stage === "to_dm" ? (
        <ActionForm action={setIgStageAction}>
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="stage" value="opener_sent" />
          <SubmitButton size="sm" variant="primary">
            Mark sent
          </SubmitButton>
        </ActionForm>
      ) : null}
      <ActionForm action={setIgStageAction} className="flex items-center gap-1.5">
        <input type="hidden" name="id" value={id} />
        <label className="sr-only" htmlFor={`stage-${id}`}>
          Stage
        </label>
        <NativeSelect id={`stage-${id}`} name="stage" defaultValue={stage} selectSize="sm" className="w-[140px]">
          {IG_STAGES.map((s) => (
            <option key={s} value={s}>
              {IG_STAGE_LABEL[s]}
            </option>
          ))}
        </NativeSelect>
        <SubmitButton size="sm" variant="ghost">
          Set
        </SubmitButton>
      </ActionForm>
    </div>
  );
}
