// lib modüllerinin İngilizce ekran metinleri (Türkçe şekli metinler-lib.ts).
import { plural, type Loosen } from "./language";
import type { TurkishLibTexts } from "./strings-lib";

export const toolText: Loosen<TurkishLibTexts["toolText"]> = {
  read: "Read",
  written: "Wrote",
  edited: "Edited",
  searched: "Searched",
  searchedOnWeb: "Searched the web",
  pageRead: "Fetched page",
  mesaj: "Message",
  subTask: "Subagent",
  beceri: "Skill",
  fileEdited: (n: number) => `${n} ${plural(n, "file")} edited`,
  fileRead: (n: number) => `${n} ${plural(n, "file")} read`,
  commandRan: (n: number) => `${n} ${plural(n, "command")} run`,
  searchDone: (n: number) => `${n} ${plural(n, "search", "searches")}`,
  toolUsed: (n: number) => `${n} ${plural(n, "tool")} used`,
  toolFailed: (n: number) => `${n} failed`,
};

export const backgroundLibText: Loosen<TurkishLibTexts["backgroundLibText"]> = {
  image: "Rendering",
  video: "Rendering video",
  screen: "Screenshot",
  tip: "Type check",
  lint: "Lint",
  tests: "Tests",
  build: "Build",
  paket: "Installing dependencies",
  server: "Dev server",
  bekleme: "Waiting",
  komut: "Command",
  sistem: "System",
  bilinmiyor: "Unknown",
  cpuHotTest: (s: string) => `CPU hot (${s}), slowed down`,
  cpuHot: (s: string) => `CPU hot (${s})`,
  focusOpen: "Focus mode on",
  ownerClosed: "not progressing; the session that started it is closed",
  orderReleased: "not progressing; released its slot",
  sonCikti: (duration: string) => `last output ${duration} ago`,
  sirada: (place?: number) => (place ? `#${place} in queue` : "queued"),
  remained: (duration: string) => `~${duration} left`,
  estimateExceeded: (duration: string) => `over estimate (${duration})`,
  fromRun: (n: number, dropped: boolean) =>
    `from ${n} ${dropped ? "failed " : ""}${plural(n, "run")}`,
};

export const workshopText: Loosen<TurkishLibTexts["workshopText"]> = {
  eylem: {
    dusunuyor: "Thinking",
    okuyor: "Reading",
    yaziyor: "Writing",
    komut: "Running a command",
    arama: "Searching",
    arastiriyor: "Researching",
    mesaj: "Sending a message",
    onay: "Awaiting approval",
    cevap: "Waiting for your answer",
    bekliyor: "Waiting on subagents",
    arkaplan: "Running a background command",
    test: "Running tests",
    belge: "Preparing a document",
    render: "Rendering",
    gorsel: "Generating an image",
    yenileniyor: "Restarting terminal",
  },
  statusUnknown: "Status unknown",
  coordinatorAnswer: "Waiting for the coordinator's answer",
  coordinatorAnswerShort: "Awaiting coordinator",
  terminalClosed: "Terminal offline",
  calisiyor: "Working",
  bosta: "Idle",
  messageTyping: (recipient: string) => `Messaging ${recipient}`,
  kapali: "Offline",
  noConnection: "Disconnected",
  arkaplan: "Running a background command",
  waiting: {
    test: "Waiting on tests",
    render: "Waiting on render",
    build: "Waiting on build",
    helper: "Waiting for helpers",
    other: "Waiting on a job",
    queued: "Queued",
    open: "Task open",
    question: "Awaiting reply",
  },
  openTask: {
    notStarted: "Task open · not started",
    stalled: "Task open · stalled",
  },
  delivered: {
    review: "Delivered · in review",
    card: "Delivered · on approval card",
  },
};

export const teamLibText: Loosen<TurkishLibTexts["teamLibText"]> = {
  forward: "Allow",
  alwaysForward: "Always allow",
  pendingOne: (name: string, permission: boolean) =>
    permission ? `${name} wants permission` : `${name} is waiting`,
  pendingTwo: (a: string, b: string) => `${a} and ${b} are waiting`,
  pendingMany: (a: string, b: string, n: number) => `${a}, ${b} +${n} waiting`,
  pendingOther: (n: number, approval: boolean) =>
    `${n} ${approval ? (n === 1 ? "approval" : "approvals") : "pending"}`,
  pendingOtherOnly: (other: string) => `${other} waiting`,
  reddet: "Reject",
  sendAnswers: "Submit answers",
  skip: "Skip",
  justNow: "just now",
  minutesWaiting: (n: number) => `waiting ${n}m`,
  hoursWaiting: (n: number) => `waiting ${n}h`,
  dayWaiting: (n: number) => `waiting ${n}d`,
  dk: (n: number) => `${n}m`,
  hours: (n: number) => `${n}h`,
  gun: (n: number) => `${n}d`,
  preparationCut: "Preparation was interrupted.",
  commandStartFailed: "Couldn't start the command.",
  noOngoingPreparation: "No preparation in progress.",
  resultReadFailed: "Couldn't read the command result.",
  commandDidNotRun: "The command didn't run.",
  noDbPath: "DB_PATH is not set.",
  mainReceived: (topic: string) => `Merged to main: ${topic}`,
  fileEdited: (name: string) => `Edited ${name}`,
  fileWritten: (name: string) => `Wrote ${name}`,
  ekip: "team",
  research: (q: string) => `Research: ${q}`,
  kaynak: (u: string) => `Source: ${u}`,
  subAgent: (d: string) => `Subagent: ${d}`,
};

export const progressText: Loosen<TurkishLibTexts["progressText"]> = {
  heavyJob: "heavy job",
  deliveryCheck: (repo: string) => `Land checks (${repo})`,
  testRun: "test run",
  render: "render",
  typeAudit: "type check",
  build: "build",
  unnamedTask: "untitled job",
};

export const commandCenterLibText: Loosen<TurkishLibTexts["commandCenterLibText"]> = {
  typeSub: {
    onay: "approval card",
    soru: "asking",
    izin: "requesting permission",
    karar: "awaiting decision",
    sonuc: "submitted",
    takildi: "stalled",
  },
  isNo: (no: number) => `Task #${no}`,
  taskNoSmall: (no: number) => `task #${no}`,
  genel: "General",
  progressStopped: (name: string) => `${name} · stopped progressing`,
};

export const usageLibText: Loosen<TurkishLibTexts["usageLibText"]> = {
  genel: "General",
  videoLine: "Video pipeline",
  sistem: "System calls",
  attempt: "Test batches",
  elle: "Manual sessions",
  unknownModel: "Unknown",
};

export const terminalKeyText: Loosen<TurkishLibTexts["terminalKeyText"]> = {
  yes: "Yes",
  yesLabel: "Yes (1)",
  no: "No",
  noLabel: "No (Esc)",
  up: "Up arrow",
  down: "Down arrow",
};

export const referenceLibText: Loosen<TurkishLibTexts["referenceLibText"]> = {
  alan: {
    render: "Render",
    video: "Video",
    gorsel: "Image",
    arayuz: "UI",
    rapor: "Report",
    cad: "CAD",
    "3b": "3D",
    ses: "Audio",
  },
};

export const taskLibText: Loosen<TurkishLibTexts["taskLibText"]> = {
  step: "Step",
  stepStarted: (n: string, total: string) => `Step ${n}/${total} started`,
  stepCompleted: (n: string) => `Step ${n} completed`,
  correctionCompleted: "Fix completed",
};

export const helperLibText: Loosen<TurkishLibTexts["helperLibText"]> = {
  shared: "Shared from phone.",
  sharedContent: (content: string) => `Shared from phone:\n${content}`,
  coordinatorUnreachable: "Couldn't reach the Coordinator",
  terminalUnreachable: "Couldn't reach the terminal",
  noTerminal: "Terminal not found",
  invalidOption: "Invalid option",
  multiFree: "Free text isn't supported in multi-select",
  selectionPerQuestion: "Each question needs at least one selection",
  singleSelection: "A single-choice question needs one selection",
  beforeQuestion: "Answer the question first",
  review: "Answers are on the review screen",
  atLeastOne: "Select at least one option",
  fileLarge: "File is larger than 50 MB",
  typeNotAccepted: "This file type isn't accepted",
  packagingWindows: "Packaging is Windows only",
};
