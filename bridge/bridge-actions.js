import { registerEvidenceActions } from "../evidence-actions.js";

export function registerActions(actions) {
  registerEvidenceActions(actions, {
    availability: "bridge",
    callerOrigins: ["http://localhost:8081"],
  });
}
