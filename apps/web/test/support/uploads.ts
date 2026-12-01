/** A stand-in for XMLHttpRequest, so a test answers each upload itself (feature 008). */
import { vi } from "vitest";

export interface SentUpload {
  url: string;
  body: File;
  respond: (status: number, body: unknown) => void;
  progress: (loaded: number, total: number) => void;
  fail: () => void;
  respondRaw: (status: number, text: string) => void;
}

/** A stand-in for XMLHttpRequest, so each upload can be answered by the test. */
export function fakeXhr(): SentUpload[] {
  const sent: SentUpload[] = [];
  class FakeXhr {
    status = 0;
    responseText = "";
    withCredentials = false;
    upload: { onprogress: ((e: ProgressEvent) => void) | null } = { onprogress: null };
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    onabort: (() => void) | null = null;
    private url = "";
    open(_method: string, url: string) {
      this.url = url;
    }
    setRequestHeader() {}
    abort() {
      this.onabort?.();
    }
    send(body: File) {
      sent.push({
        url: this.url,
        body,
        respond: (status, response) => {
          this.status = status;
          this.responseText = JSON.stringify(response);
          this.onload?.();
        },
        fail: () => this.onerror?.(),
        respondRaw: (status, text) => {
          this.status = status;
          this.responseText = text;
          this.onload?.();
        },
        progress: (loaded, total) =>
          this.upload.onprogress?.({ lengthComputable: true, loaded, total } as ProgressEvent),
      });
    }
  }
  vi.stubGlobal("XMLHttpRequest", FakeXhr);
  return sent;
}
