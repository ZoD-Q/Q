import type { BankAccount } from "../banking/client";
import { PluginsPage } from "./plugins";
import { WalletPage } from "./wallet";
import { WealthWorkbenchPage } from "../wealth/page";
import { InsuranceDashboard, type InsuranceEntry } from "../insurance/page";
export function ServicePage({
  page,
  active = true,
  onOpenWorkbench,
  onBankTransfer,
  onAnalyze,
  insuranceEntry,
}: {
  active?: boolean;
  onOpenWorkbench: () => void;
  onBankTransfer: (account: BankAccount) => void;
  onAnalyze?: (draft: string, conversationId?: string, signal?: AbortSignal) => Promise<boolean>;
  insuranceEntry?: InsuranceEntry;
  page:
    | "plugins"
    | "wallet"
    | "finance"
    | "insurance";
}) {
  switch (page) {
    case "plugins":
      return <PluginsPage onOpenWorkbench={onOpenWorkbench} />;
    case "wallet":
      return <WalletPage onTransfer={onBankTransfer} />;
    case "finance":
      return <WealthWorkbenchPage active={active} onAnalyze={onAnalyze} />;
    case "insurance":
      return <InsuranceDashboard initialEntry={insuranceEntry} />;
  }
}
