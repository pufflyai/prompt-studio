import { ResponseBodyLimitError, readBoundedBody } from "../extension-connection-transport";

export const bodyReadFailure = Symbol("OAuth response body read failed");

export const providerJson = async (response: Response) => {
  let bytes: Uint8Array;
  try {
    bytes = await readBoundedBody(response.body);
  } catch (error) {
    return error instanceof ResponseBodyLimitError ? null : bodyReadFailure;
  }
  try {
    return JSON.parse(new TextDecoder().decode(bytes)) as unknown;
  } catch {
    return null;
  }
};
