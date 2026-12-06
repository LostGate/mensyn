// Sohbet mesajlarının arayüz biçimi (istemci bileşenleri de kullanır; veritabanı içe aktarmaz).
import type {
  ApprovalKind,
  ApprovalStatus,
  ChatPermissionState,
  ChatRole,
  ChatStatus,
  TaskCommandKind,
  TaskStatus,
} from "@workspace/shared";
import type { TaskFile } from "./files";

interface ProjectRef {
  projectName: string;
  projectColor: string;
}

export type ChatCard =
  | ({ tur: "gorev"; taskId: string; title: string; status: TaskStatus } & ProjectRef)
  | ({
      tur: "onay";
      approvalId: string;
      kind: ApprovalKind;
      status: ApprovalStatus;
      taskId: string;
      title: string;
      line: string;
      files: TaskFile[];
      /** Onay beklemeden (KG geçti) otomatik teslim edildi. */
      auto: boolean;
      taskStatus: TaskStatus;
      reverted: boolean;
    } & ProjectRef)
  | ({
      tur: "soru";
      questionId: string;
      question: string;
      options: string[];
      urgent: boolean;
      answered: boolean;
      answer: string | null;
      taskId: string;
      title: string;
    } & ProjectRef)
  | ({ tur: "komut"; taskId: string; komut: TaskCommandKind; title: string } & ProjectRef)
  | ({ tur: "iptal_onayi"; taskId: string; title: string; status: TaskStatus } & ProjectRef)
  | ({ tur: "dosyalar"; taskId: string; title: string; files: TaskFile[] } & ProjectRef)
  | { tur: "toplanti"; meetingId: string; kind: string; at: string; rapor: string }
  | {
      tur: "izin";
      id: string;
      eylem: string;
      ayrinti: string;
      durum: ChatPermissionState;
    };

export interface ChatItem {
  id: number;
  at: string;
  updatedAt: string;
  role: ChatRole;
  status: ChatStatus;
  content: string;
  cards: ChatCard[];
  traces: string[];
  /** Direktör mesajının ekleri. */
  attachments?: ChatAttachment[];
}

export interface ChatAttachment {
  name: string;
  path: string;
  size: number;
  mime: string;
}
