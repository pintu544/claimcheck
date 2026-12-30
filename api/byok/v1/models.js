// Model catalog for the funded route: only the three checker models.
import { FUNDED_MODELS, corsHeaders, originAllowed, sendJson, sendText } from "../../_funded.js";

export default async function handler(req, res) {
  if (req.method === "OPTIONS") { res.writeHead(204, corsHeaders(req)); return res.end(); }
  if (!originAllowed(req)) return sendText(req, res, 403, "Funded route is available only from getclaimcheck.tech.");
  return sendJson(req, res, 200, {
    object: "list",
    data: FUNDED_MODELS.map((id) => ({ id, object: "model", owned_by: "claimcheck-funded-nebius" })),
  });
}
