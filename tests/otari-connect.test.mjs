// Regression: otari.ai does not serve the API (404 wrong_host), including the
// OAuth app sign-in. Authorize/token/issuer must use the API host named by
// https://api.otari.ai/.well-known/oauth-authorization-server, and an EU
// issuer reply must swap its code at the EU token endpoint.
import assert from "node:assert/strict";
import test from "node:test";
import { OtariConnect } from "../runtime/otari-connect.js";
import { OtariConnect as PeerOtariConnect } from "../demo-peer/runtime/otari-connect.js";

for (const Connect of [OtariConnect, PeerOtariConnect]) {
  test("OAuth endpoints use the API host, not otari.ai", () => {
    assert.equal(Connect.ISSUER, "https://api.otari.ai");
    assert.equal(Connect.EU_ISSUER, "https://eu.api.otari.ai");
    assert.equal(
      Connect.AUTHORIZE_URL,
      "https://api.otari.ai/api/v1/oauth/apps/authorize",
    );
    assert.equal(Connect.TOKEN_URL, "https://api.otari.ai/api/v1/oauth/apps/token");
    assert.equal(
      Connect.EU_TOKEN_URL,
      "https://eu.api.otari.ai/api/v1/oauth/apps/token",
    );
  });

  test("start() sends the visitor to the API-host authorize URL", async () => {
    const assigned = [];
    const store = new Map();
    const saved = {
      location: globalThis.location,
      sessionStorage: globalThis.sessionStorage,
    };
    globalThis.location = {
      origin: "https://getclaimcheck.tech",
      pathname: "/",
      search: "",
      hash: "",
      assign: (url) => assigned.push(url),
    };
    globalThis.sessionStorage = {
      setItem: (k, v) => store.set(k, v),
      getItem: (k) => store.get(k) ?? null,
      removeItem: (k) => store.delete(k),
    };
    try {
      await Connect.start();
    } finally {
      globalThis.location = saved.location;
      globalThis.sessionStorage = saved.sessionStorage;
    }
    assert.equal(assigned.length, 1);
    const url = new URL(assigned[0]);
    assert.equal(
      url.origin + url.pathname,
      "https://api.otari.ai/api/v1/oauth/apps/authorize",
    );
    assert.equal(url.searchParams.get("client_id"), "https://getclaimcheck.tech");
    assert.equal(url.searchParams.get("redirect_uri"), "https://getclaimcheck.tech/");
    assert.equal(url.searchParams.get("response_type"), "code");
    assert.equal(url.searchParams.get("code_challenge_method"), "S256");
    assert.ok(url.searchParams.get("code_challenge")?.length >= 43);
    assert.ok(url.searchParams.get("state"));
    assert.equal(url.searchParams.get("limit"), "5");
    assert.equal(url.searchParams.get("expiration"), "30-days");
    const pending = JSON.parse(store.get(Connect.PENDING_ITEM));
    assert.equal(pending.state, url.searchParams.get("state"));
    assert.ok(pending.verifier);
  });

  test("exchange() swaps the code at the issuer's token endpoint", async () => {
    const calls = [];
    const saved = { location: globalThis.location, fetch: globalThis.fetch };
    globalThis.location = { origin: "https://getclaimcheck.tech" };
    globalThis.fetch = async (url, init) => {
      calls.push({ url, init });
      return {
        ok: true,
        status: 200,
        json: async () => ({ access_token: "otk_test_key" }),
      };
    };
    try {
      const pending = { verifier: "verifier-123", path: "/" };
      assert.equal(
        await Connect.exchange("code-us", pending, Connect.ISSUER),
        "otk_test_key",
      );
      assert.equal(
        await Connect.exchange("code-eu", pending, Connect.EU_ISSUER),
        "otk_test_key",
      );
    } finally {
      globalThis.location = saved.location;
      globalThis.fetch = saved.fetch;
    }
    assert.deepEqual(
      calls.map((c) => c.url),
      [Connect.TOKEN_URL, Connect.EU_TOKEN_URL],
    );
    for (const call of calls) {
      assert.equal(call.init.method, "POST");
      const body = new URLSearchParams(call.init.body.toString());
      assert.equal(body.get("grant_type"), "authorization_code");
      assert.equal(body.get("client_id"), "https://getclaimcheck.tech");
      assert.equal(body.get("redirect_uri"), "https://getclaimcheck.tech/");
      assert.equal(body.get("code_verifier"), "verifier-123");
    }
  });
}
