import { registerEvidenceActions } from "../evidence-actions.js";

export function registerActions(actions) {
  registerEvidenceActions(actions, {
    availability: "bridge",
    callerOrigins: ["https://claimcheck-demo-peer.vercel.app", "http://localhost:8081"],
  });
}
