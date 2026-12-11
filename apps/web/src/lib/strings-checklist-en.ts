// English strings of the first-run checklist (components/setup-checklist.tsx). The Turkish
// dictionary (strings-checklist.ts) has the same shape.
import type { Loosen } from "./language";
import type { ChecklistStrings } from "./strings-checklist";

export const checklistEn: Loosen<ChecklistStrings> = {
  title: "Getting Mensyn ready",
  doneTitle: "Mensyn is ready",
  progress: (ready: number, total: number) => `${ready} of ${total} ready`,
  hide: "Hide",
  hideHint: "Hide the checklist. You can show it again in Settings.",
  items: {
    claude: "Claude sign-in",
    trust: "Mensyn folder trusted",
    coordinator: "Coordinator",
    workers: "Agent terminals",
  },
  state: {
    ready: "Ready",
    waiting: "Waiting",
    stuck: "Stuck",
  },
  wait: {
    afterSignin: "After sign-in",
    granting: "Trusting…",
    starting: "Starting…",
    afterCoordinator: "After coordinator",
    opening: "Opening…",
  },
  count: (ready: number, total: number) => `${ready}/${total}`,
  fix: {
    signin: "Sign in with your Claude account in the window that opens, then type /exit.",
    trust: "Answer Yes to “Do you trust the files in this folder?” in the window that opens.",
    trustBroken:
      "Claude's settings file can't be read. Open Claude once to repair it, then answer Yes to the trust question.",
    coordinatorDown: "The coordinator isn't running. Restart it and it connects on its own.",
    coordinatorSlow: "The coordinator is taking too long to start. Restart it.",
    workersSlow: "Some agent terminals haven't opened. Restart them.",
  },
  action: {
    signin: "Open sign-in",
    start: "Restart",
    retry: "Retry",
    busy: "Working…",
    opened: "Window opened",
    failed: "That didn't work. Try again in a moment.",
  },
  window: {
    title: "Mensyn - Claude sign-in",
    steps: [
      "1. Sign in with your own Claude account in the browser that opens.",
      "2. Answer Yes to “Do you trust the files in this folder?”.",
      "3. When Claude is ready, type /exit. Mensyn updates on its own.",
    ],
  },
  settings: {
    label: "Setup checklist",
    hint: "Shows on the home screen until Claude and the team are ready.",
    show: "Show again",
    shown: "On the home screen",
  },
};
