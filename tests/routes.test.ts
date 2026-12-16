import { describe, expect, it } from "vitest";
import { POST as read } from "../app/api/read/route";
import { POST as screen } from "../app/api/screen/route";
import { POST as criteria } from "../app/api/criteria/route";
import { POST as extract } from "../app/api/extract/route";
import { POST as websites } from "../app/api/websites/route";
import { POST as plan } from "../app/api/plan/route";
import { POST as gather } from "../app/api/gather/route";
import { POST as recall } from "../app/api/recall/route";

// Bug check, 16 Dec: null where an object belongs gave a 500 carrying the server's internal error text.
// Malformed input must get a 4xx (or an empty result) and never internal error text, and must not reach a model.
let n = 0;
const post = (body: string) => new Request("http://localhost/api/x", {
  method: "POST", body, headers: { "content-type": "application/json", "x-forwarded-for": `203.0.113.${(n++ % 250) + 1}` },
});
const internal = /Cannot read|undefined|is not a function|is not iterable|TypeError|reading '/;

const routes = { read, screen, criteria, extract, websites, plan, gather, recall };

describe("malformed bodies", () => {
  for (const [name, route] of Object.entries(routes)) {
    for (const body of ["null", "[]", "42", '"text"']) {
      it(`${name}: body ${body} gets a 400 with a plain message`, async () => {
        const res = await route(post(body));
        expect(res.status).toBe(400);
        const j = await res.json();
        expect(String(j.error)).not.toMatch(internal);
      });
    }
  }
});

describe("null inside arrays", () => {
  const cases: [string, (r: Request) => Promise<Response>, unknown][] = [
    ["read items", read, { items: [null, 7, "x"] }],
    ["screen criteria and candidates", screen, { which: "A", product: "an uptime monitor", criteria: [null], candidates: [null] }],
    ["screen candidates only", screen, { which: "B", product: "an uptime monitor", criteria: [{ id: "c1", text: "monitors uptime" }], candidates: [null, { page: null }] }],
    ["criteria product", criteria, { product: null }],
    ["extract hits", extract, { hits: [null], product: "an uptime monitor" }],
    ["websites candidates", websites, { candidates: [null] }],
    ["plan known", plan, { product: null, known: [null] }],
  ];
  for (const [label, route, body] of cases) {
    it(`${label}: no 500 and no internal text`, async () => {
      const res = await route(post(JSON.stringify(body)));
      expect(res.status).toBeLessThan(500);
      const j = await res.json();
      expect(JSON.stringify(j)).not.toMatch(internal);
      expect(j.calls ?? []).toHaveLength(0); // nothing reached a model
    });
  }
});
