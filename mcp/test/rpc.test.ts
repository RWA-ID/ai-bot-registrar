import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer, type RequestListener } from "node:http";
import type { AddressInfo } from "node:net";
import { lookupName, mainnetClient, rpcFetch } from "../src/chain.ts";
import type { Env } from "../src/config.ts";

async function serve(handler: RequestListener) {
  const server = createServer(handler);
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, close: () => server.close() };
}

test("rpcFetch drops a long Retry-After and keeps a short one", async () => {
  for (const [sent, kept] of [["1061", null], ["1", "1"]] as const) {
    const s = await serve((_, res) => res.writeHead(429, { "retry-after": sent }).end("slow down"));
    const res = await rpcFetch(s.url);
    s.close();
    assert.equal(res.status, 429);
    assert.equal(res.headers.get("retry-after"), kept);
    assert.equal(await res.text(), "slow down");
  }
});

test("a full name lookup is a handful of requests, not a burst", async () => {
  let requests = 0;
  const s = await serve((req, res) => {
    requests++;
    let body = "";
    req.on("data", (c) => (body += c)).on("end", () =>
      // A JSON-RPC revert: the RPC answered, so there is nothing to retry elsewhere.
      res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ jsonrpc: "2.0", id: JSON.parse(body).id, error: { code: 3, message: "execution reverted" } })),
    );
  });
  await lookupName(mainnetClient({ MAINNET_RPC_URL: s.url } as Env), "firstbot.ai-bot.eth");
  s.close();
  assert.ok(requests <= 4, `${requests} requests`);
});
