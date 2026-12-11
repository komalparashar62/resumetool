/** Runs once when the Next.js server starts (Node runtime only). */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { recoverInterruptedTasks } = await import("./lib/ai/run");
  try {
    recoverInterruptedTasks();
  } catch (e) {
    console.error("[careeros] startup recovery failed:", e);
  }
  const { startScheduler } = await import("./lib/services/scheduler");
  startScheduler();
}
