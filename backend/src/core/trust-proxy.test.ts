import Fastify from "fastify";
import { describe, expect, it } from "vitest";
import { trustedProxySetting } from "./trust-proxy.js";

describe("proxy confiável", () => {
  it("ignora X-Forwarded-For quando o peer não é proxy privado", async () => {
    const app = Fastify({ trustProxy: trustedProxySetting({}) });
    app.get("/", (request) => ({ ip: request.ip }));
    const response = await app.inject({
      method: "GET",
      url: "/",
      remoteAddress: "203.0.113.7",
      headers: { "x-forwarded-for": "9.9.9.9, 8.8.8.8" },
    });
    expect(response.json()).toEqual({ ip: "203.0.113.7" });
    await app.close();
  });

  it("usa o cliente atrás de um proxy privado e ignora o prefixo forjado", async () => {
    const app = Fastify({ trustProxy: trustedProxySetting({}) });
    app.get("/", (request) => ({ ip: request.ip }));
    const response = await app.inject({
      method: "GET",
      url: "/",
      remoteAddress: "10.0.0.5",
      headers: { "x-forwarded-for": "9.9.9.9, 198.51.100.20" },
    });
    expect(response.json()).toEqual({ ip: "198.51.100.20" });
    await app.close();
  });
});
