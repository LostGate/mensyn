import type { Db } from "@workspace/db";
import type { Env } from "@workspace/shared";
import type { Logger } from "../logger";

export interface Context {
  db: Db;
  env: Env;
  log: Logger;
  /** Workspace'in kendi deposu (varsayılan: koordinatörün çalıştığı depo). Testlerde değiştirilir. */
  selfRoot?: string;
  /** Kendi güncellemesini başlatan işlev (varsayılan: scripts/update.ps1). Testlerde boş işlev. */
  selfUpdate?: (previousHead: string) => void;
  /** KG'den geçen teslimler onay beklemeden birleşsin mi (varsayılan: evet; kritik hariç). */
  autoDelivery?: boolean;
  /** Teslimde Direktör özetini yazan model çağrısı kapalı (testler): adım özetinden türetilir. */
  directorSummary?: false;
}
