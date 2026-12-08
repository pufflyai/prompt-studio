import type { Page } from "@playwright/test";

// Observe command subscriptions on the existing Chromium connection without opening another stream.
export const observeSessionStream = async (page: Page) => {
  const network = await page.context().newCDPSession(page);
  const readers = new Map<string, (chunk: string) => void>();
  const delivering = new Map<string, string>();
  const retired = new Set<string>();
  let captureError: unknown;
  const observeFrame = (frame: string, requestId: string) => {
    const lines = frame.split("\n");
    const event = lines.find((line) => line.startsWith("event: "))?.slice(7);
    if (event !== "chunk" && event !== "end" && event !== "error") return;
    const data = lines.find((line) => line.startsWith("data: "))?.slice(6);
    if (!data) return;
    const { subscription_id: id, data: payload } = JSON.parse(data) as {
      subscription_id: string;
      data?: { code?: string; message?: string };
    };
    if (event === "chunk") {
      delivering.set(id, requestId);
      return;
    }
    delivering.delete(id);
    if (
      event === "error" &&
      payload?.code === "command_stream_failed" &&
      payload.message?.endsWith("was invalidated before it could publish")
    )
      retired.add(id);
  };
  network.on("Network.dataReceived", ({ requestId, data }) => {
    if (data) readers.get(requestId)?.(data);
  });
  network.on("Network.responseReceived", ({ requestId, response }) => {
    if (new URL(response.url).pathname !== "/v1/session-stream" || response.mimeType !== "text/event-stream") return;
    const decoder = new TextDecoder();
    let buffer = "";
    const read = (chunk: string) => {
      buffer += decoder.decode(Buffer.from(chunk, "base64"), { stream: true });
      const frames = buffer.split("\n\n");
      buffer = frames.pop() ?? "";
      for (const frame of frames) observeFrame(frame, requestId);
    };
    const pending: string[] = [];
    readers.set(requestId, (chunk) => pending.push(chunk));
    void network
      .send("Network.streamResourceContent", { requestId })
      .then(({ bufferedData }) => {
        read(bufferedData);
        for (const chunk of pending) read(chunk);
        if (readers.has(requestId)) readers.set(requestId, read);
      })
      .catch((error: unknown) => {
        captureError = error;
      });
  });
  const forgetReader = ({ requestId }: { requestId: string }) => readers.delete(requestId);
  network.on("Network.loadingFinished", forgetReader);
  network.on("Network.loadingFailed", forgetReader);
  await network.send("Network.enable");
  return {
    isDelivering(id: string) {
      if (captureError) throw captureError;
      const requestId = delivering.get(id);
      return requestId !== undefined && readers.has(requestId);
    },
    wasRetired(id: string) {
      if (captureError) throw captureError;
      return retired.has(id);
    },
  };
};
