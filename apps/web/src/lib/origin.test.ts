import { describe, expect, it } from "vitest";
import { sameOrigin } from "./origin";

const request = (h: Record<string, string>) =>
  new Request("http://localhost:4100/api/deliveries/delete", { method: "POST", headers: h });

describe("ayniKoken", () => {
  it("Origin, isteğin Host'u ile aynıysa kabul eder", () => {
    expect(sameOrigin(request({ origin: "http://127.0.0.1:4100", host: "127.0.0.1:4100" }))).toBe(
      true,
    );
    expect(
      sameOrigin(
        request({
          origin: "https://pc.tail1234.ts.net",
          host: "127.0.0.1:4100",
          "x-forwarded-host": "pc.tail1234.ts.net",
        }),
      ),
    ).toBe(true);
    expect(sameOrigin(request({ host: "127.0.0.1:4100" }))).toBe(true);
  });

  it("başka siteden ya da bozuk Origin'le geleni reddeder", () => {
    expect(sameOrigin(request({ origin: "https://kotu.example", host: "127.0.0.1:4100" }))).toBe(
      false,
    );
    expect(sameOrigin(request({ origin: "http://127.0.0.1:4101", host: "127.0.0.1:4100" }))).toBe(
      false,
    );
    expect(sameOrigin(request({ origin: "null", host: "127.0.0.1:4100" }))).toBe(false);
  });
});
