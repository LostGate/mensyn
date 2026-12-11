// English Mensyn install strings: the same shape as strings-install.ts.
import type { Loosen } from "./language";
import type { TurkishInstallTexts } from "./strings-install";

export const installText: Loosen<TurkishInstallTexts["installText"]> = {
  kind: "Install",
  kindUser: "User install",
  kindUserHint:
    "The core is locked and updates come from signed releases. Your own rules and plugins are yours to change.",
  kindDeveloper: "Developer install",
  kindDeveloperHint: "You have the source code. You can propose your changes to Mensyn.",
  kindMaintainer: "Developer install · main repository",
  kindMaintainerHint:
    "The Mensyn main repository lives on this computer. Releases are cut from here.",
  core: "Core",
  coreClean: "Clean",
  coreCleanHint: "The running files match the signed release exactly.",
  coreModified: "Modified",
  coreModifiedHint: (n: number) =>
    `${n} ${n === 1 ? "file differs" : "files differ"} from the signed release. Restoring removes these changes; your projects and settings stay.`,
  coreUnsigned: "Signature not verified",
  coreUnsignedHint:
    "The running release's signature could not be verified with a trusted key. Update when a signed release arrives.",
  coreChecking: "Checking…",
  restore: "Restore clean version",
  restoreConfirm: "Press again to restore",
  restoring: "Restoring the clean version…",
  changedMore: (n: number) => `and ${n} more`,
  sidebarModified: "Core modified",
  sidebarRestore: "Restore clean version",
  sidebarHint:
    "Mensyn's running files differ from the signed release. Press to restore the clean version; your projects and settings stay.",
  sidebarRestoring: "Restoring the clean version…",
  reports: "Bug reports",
  reportsNote:
    "When the team finds a bug in the core it writes no code; it drafts a report for Mensyn. Personal details are removed, and nothing leaves until you send it.",
  reportsEmpty: "No report drafts.",
  reportDraft: "Draft",
  reportSent: "Sent",
  reportShow: "Show",
  reportHide: "Hide",
  reportSend: "Send",
  reportSendConfirm: "Press again to send",
  reportSending: "Sending…",
  reportOpen: "Open",
  contrib: "Contribute to Mensyn",
  propose: "Propose to Mensyn",
  proposeHint:
    "The changes on the branch you pick go to your copy on GitHub and a proposal opens on Mensyn. The Mensyn owner decides whether to accept it.",
  proposeNone: "You have no changes ahead of Mensyn.",
  proposeTitle: "Proposal title",
  proposeBranch: "Branch",
  commits: (n: number) => `${n} ${n === 1 ? "change" : "changes"}`,
  proposeSend: "Propose",
  proposeConfirm: "Press again to send",
  proposing: "Sending…",
  proposed: "Proposal opened",
  sync: "Update from Mensyn",
  syncHint:
    "What's new in Mensyn is merged with your changes; if they conflict, the team resolves it.",
  syncBehind: (n: number) => `${n} new ${n === 1 ? "change" : "changes"}`,
  syncUnknown: "Not checked yet",
  syncNow: "Update",
  syncing: "Merging…",
  syncUpToDate: "Up to date with Mensyn",
  syncMerged: (n: number) =>
    `${n} ${n === 1 ? "change" : "changes"} merged; the new version is going live.`,
  syncConflict: "There is a conflict; it went to the team as a task.",
  release: "Cut a release",
  releaseHint:
    "The latest main is exported to the open repository, scanned for personal traces and becomes a signed release in the publish repository. User installs only install releases carrying this signature.",
  releaseLast: (v: string) => `Last release ${v}`,
  releaseNone: "No release yet",
  releaseCommits: (n: number, notes: number) =>
    `${n} ${n === 1 ? "change" : "changes"}, ${notes} release ${notes === 1 ? "note" : "notes"}`,
  releaseBeta: "Beta",
  releasePatch: "Fix",
  releaseMinor: "Feature",
  releaseMajor: "Major",
  releaseCut: (v: string) => `Cut ${v}`,
  releaseConfirm: "Press again to sign",
  releasing: "Exporting, scanning, signing…",
  releaseDone: (v: string) =>
    `${v} is signed and ready in the publish repository. Not pushed to GitHub.`,
  releasePush: "To publish (with your approval, in PowerShell):",
  releaseNoRepo: (p: string) => `No publish repository: ${p}`,
  releaseNoKey: "No signing key on this computer.",
  releaseNothing: "No changes since the last release.",
  failed: "Didn't work",
  syncConflictTask: (commits: number, list: string) =>
    `Updating from the Mensyn repository (${commits} commits) conflicts with local main: ${list}. Have an agent open work in the system repo, resolve it with \`git merge origin/main\` and land it; then the live update.`,
};
