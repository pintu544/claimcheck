export function verificationMessage(text) {
  return JSON.stringify({ claim_id: crypto.randomUUID(), text });
}

async function start() {
  const status = document.querySelector("#assistant-status");
  try {
    const { boot } = await import("./runtime/index.js");
    const { engine } = await boot("#agent-app", {
      originUrl: new URL("./", import.meta.url).href,
      sandboxWorkerUrl: new URL("./runtime/sandbox-worker.js", import.meta.url).href,
    });
    const streamTurn = engine.streamTurn.bind(engine);
    engine.streamTurn = (text, options) => streamTurn(verificationMessage(text), options);
    const greeting = document.querySelector("#ns-msgs .ns-msg.bot");
    if (greeting) greeting.textContent = "I can ask ClaimCheck to check a claim. Consensus means its checkers agree, not that a claim is proven true.";
    status.textContent = "Save your key in AI model settings on this page before running a check.";
  } catch (error) {
    status.textContent = "The assistant could not load.";
    console.error(error);
  }
}

if (typeof window !== "undefined") await start();
