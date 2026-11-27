/** Shown when the deployment has no setup secret (spec User Story 1 scenario 6, FR-003). */
import { useTranslation } from "react-i18next";

/** Sets the secret on the deployed Worker; run from apps/server (research R5). */
export const SET_SETUP_CODE_COMMAND = "wrangler secret put SETUP_CODE";

export function NoCodeNotice() {
  const { t } = useTranslation();
  return (
    <div className="flex flex-col gap-3">
      <p>{t("setup.noCode")}</p>
      <section className="flex flex-col gap-2">
        <h2 className="font-semibold">{t("setup.noCodeLink")}</h2>
        <ol className="flex list-decimal flex-col gap-2 pl-5 text-sm">
          <li>{t("setup.noCodeStep1")}</li>
          <li className="flex flex-col gap-1">
            <span>{t("setup.noCodeStep2")}</span>
            <code className="self-start rounded bg-gray-100 px-2 py-1 font-mono">
              {SET_SETUP_CODE_COMMAND}
            </code>
          </li>
          <li>{t("setup.noCodeStep3")}</li>
        </ol>
      </section>
    </div>
  );
}
