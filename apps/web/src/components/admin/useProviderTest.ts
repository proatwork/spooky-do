/** The provider "Test" popup on the admin sign-in page (spec User Story 4 scenario 1, FR-017). */
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ApiError } from "../../lib/api";
import {
  adminProvidersQuery,
  type ProviderId,
  type ProviderTestResult,
  readProviderTestResult,
  startProviderTest,
} from "../../lib/providers";

const POPUP_NAME = "ppm-provider-test";
const POPUP_FEATURES = "popup,width=520,height=680";
/** How often to notice that the admin closed the test window without finishing. */
export const POPUP_CLOSED_POLL_MS = 1_000;

/**
 * Runs "Test" in a popup and listens for the result the callback page posts back. The popup is
 * opened before the request, inside the click, so browsers don't block it.
 */
export function useProviderTest() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [testing, setTesting] = useState<ProviderId | null>(null);
  const [results, setResults] = useState<Partial<Record<ProviderId, ProviderTestResult>>>({});
  const [error, setError] = useState<string | null>(null);
  const testingRef = useRef<ProviderId | null>(null);
  const popupRef = useRef<Window | null>(null);

  const finish = (provider: ProviderId | null, result: ProviderTestResult | null) => {
    testingRef.current = null;
    popupRef.current = null;
    setTesting(null);
    if (provider && result) setResults((r) => ({ ...r, [provider]: result }));
    void queryClient.invalidateQueries({ queryKey: adminProvidersQuery.queryKey });
  };

  useEffect(() => {
    function onMessage(event: MessageEvent) {
      const result = readProviderTestResult(event, window.location.origin);
      if (result) finish(testingRef.current, result);
    }
    window.addEventListener("message", onMessage);
    const poll = setInterval(() => {
      if (testingRef.current && popupRef.current?.closed) finish(null, null);
    }, POPUP_CLOSED_POLL_MS);
    return () => {
      window.removeEventListener("message", onMessage);
      clearInterval(poll);
    };
  });

  async function start(provider: ProviderId) {
    setError(null);
    const popup = window.open("about:blank", POPUP_NAME, POPUP_FEATURES);
    if (!popup) {
      setError(t("providers.popupBlocked"));
      return;
    }
    testingRef.current = provider;
    popupRef.current = popup;
    setTesting(provider);
    try {
      const { authorizeUrl } = await startProviderTest(provider);
      popup.location.href = authorizeUrl;
    } catch (e) {
      popup.close();
      finish(null, null);
      setError(e instanceof ApiError ? e.message : t("common.unexpectedError"));
    }
  }

  const forget = (provider: ProviderId) => setResults(({ [provider]: _, ...rest }) => rest);

  return { testing, results, error, start, forget };
}
