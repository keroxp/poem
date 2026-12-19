// 設定の「外部連携」タブの表示状態を作る。Poetic にも DOM にも依存しない。
import type { CliInstallStatus } from "./types.ts";

export interface IntegrationsViewState {
  busy: boolean;
  stateLabel: string;
  stateKind: "installed" | "warning" | "idle";
  targetPath: string;
  currentTarget: string;
  currentTargetHidden: boolean;
  installLabel: string;
  installHidden: boolean;
  installDisabled: boolean;
  uninstallHidden: boolean;
  uninstallDisabled: boolean;
  message: string;
  messageHidden: boolean;
  failed: boolean;
}

export function integrationsViewState(
  status: CliInstallStatus | null,
  busy: boolean,
  message = "",
  failed = false,
): IntegrationsViewState {
  if (!status) {
    return {
      busy,
      stateLabel: busy ? "状態を確認しています…" : "この環境では利用できません",
      stateKind: "idle",
      targetPath: "",
      currentTarget: "",
      currentTargetHidden: true,
      installLabel: "インストール",
      installHidden: true,
      installDisabled: true,
      uninstallHidden: true,
      uninstallDisabled: true,
      message,
      messageHidden: !message,
      failed,
    };
  }

  const stateLabels: Record<CliInstallStatus["state"], string> = {
    installed: "インストール済み",
    "other-poem": "別の Poem が登録済み",
    conflict: "別のファイルがあります",
    "not-installed": "未インストール",
    unavailable: "この版では利用できません",
  };

  const stateKind: IntegrationsViewState["stateKind"] = status.state === "installed"
    ? "installed"
    : status.state === "other-poem" || status.state === "conflict"
      ? "warning"
      : "idle";

  const showInstall = status.state === "not-installed" || status.state === "other-poem" || status.state === "unavailable" || status.state === "conflict";
  const canInstall = !busy && (status.state === "not-installed" || status.state === "other-poem");
  const showUninstall = status.state === "installed" || status.state === "other-poem";
  const canUninstall = !busy && showUninstall;
  const fallbackMessage = !message && status.reason ? status.reason : message;
  const isFailed = message ? failed : status.state === "conflict";

  return {
    busy,
    stateLabel: stateLabels[status.state],
    stateKind,
    targetPath: status.targetPath,
    currentTarget: status.currentTarget ?? "",
    currentTargetHidden: !status.currentTarget || status.state === "installed",
    installLabel: status.state === "other-poem" ? "この Poem に更新" : "インストール",
    installHidden: !showInstall,
    installDisabled: !canInstall,
    uninstallHidden: !showUninstall,
    uninstallDisabled: !canUninstall,
    message: fallbackMessage,
    messageHidden: !fallbackMessage,
    failed: isFailed,
  };
}
