/** The server to test, from text that anyone may have typed. Throws on anything but a plain address. */
export function parseServerAddress(text: string | undefined): string {
  const url = URL.parse(text?.trim() ?? "");
  if (!url || !/^https?:$/.test(url.protocol)) {
    throw new Error("SERVER_URL must be the http(s) address of the server");
  }
  if (url.username || url.password || url.search || url.hash) {
    throw new Error("SERVER_URL must have no credentials, query or fragment");
  }
  return url.href.replace(/\/+$/, "");
}
