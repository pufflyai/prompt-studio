import type { Page } from "@playwright/test";

// Read retirement frames from the existing Chromium connection without opening another stream.
export const observeRuntimeRetirements = async (page: Page) => {
  const network = await page.context().newCDPSession(page);
  const readers = new Map<string, (chunk: string) => void>();
  const retired = new Set<string>();
  let captureError: unknown;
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
      for (const frame of frames) {
        const lines = frame.split("\n");
        if (!lines.includes("event: error")) continue;
        const data = lines.find((line) => line.startsWith("data: "))?.slice(6);
        if (!data) continue;
        const message = JSON.parse(data) as { subscription_id: string; data: { code: string; message: string } };
        if (
          message.data.code === "command_stream_failed" &&
          message.data.message.endsWith("was invalidated before it could publish")
        )
          retired.add(message.subscription_id);
      }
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
  return (id: string) => {
    if (captureError) throw captureError;
    return retired.has(id);
  };
};
