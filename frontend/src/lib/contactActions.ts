import { ApiError, api, getApiUrl } from "./api";
import { choiceModal, confirmModal, setButtonLoading, toast } from "./ui";

export type ContactSummary = {
  id: string;
  displayName: string;
  email: string;
};

export async function handleContactWorkspaceDivergence(
  contact: ContactSummary,
  error: ApiError,
  context: "edit" | "delete",
  onResolved: () => Promise<void>
): Promise<boolean> {
  const code = error.details?.code;
  if (code !== "WORKSPACE_CONTACT_NOT_FOUND" && code !== "WORKSPACE_GROUP_MEMBERSHIP_MISMATCH") {
    return false;
  }

  if (context === "delete") {
    const confirmed = await confirmModal({
      title: "Divergência com o Google Workspace",
      message: `${error.message}. Deseja remover o registro local de "${contact.displayName}" do MAILBOX mesmo assim?`,
      confirmText: "Remover do MAILBOX",
      variant: "danger"
    });
    if (!confirmed) return true;

    await api(`/contacts/${contact.id}?forceLocal=true`, { method: "DELETE" });
    toast(`Contato ${contact.displayName} removido do MAILBOX.`, "success");
    await onResolved();
    return true;
  }

  const choice = await choiceModal({
    title: "Divergência detectada no Google Workspace",
    message: `${error.message}. Escolha como deseja resolver para "${contact.displayName}" (${contact.email}):`,
    actions: [
      { id: "delete", label: "Remover do MAILBOX", variant: "danger" },
      { id: "resync", label: "Recriar / Sincronizar no Workspace", variant: "primary" }
    ]
  });

  if (choice === "delete") {
    await api(`/contacts/${contact.id}?forceLocal=true`, { method: "DELETE" });
    toast(`Contato ${contact.displayName} removido do MAILBOX.`, "success");
    await onResolved();
  } else if (choice === "resync") {
    await api(`/sync/contact/${contact.id}`, { method: "POST" });
    toast(`Contato ${contact.displayName} sincronizado no Workspace. Agora você já pode editá-lo.`, "success");
    await onResolved();
  }
  return true;
}

export async function exportContactsCsv(button: HTMLButtonElement): Promise<void> {
  setButtonLoading(button, true, "Exportando...");
  try {
    const response = await fetch(`${getApiUrl()}/contacts/export/csv`, { credentials: "include" });
    if (!response.ok) {
      const error = (await response.json().catch(() => ({ message: "Não foi possível exportar CSV." }))) as {
        message?: string;
      };
      throw new Error(error.message ?? "Não foi possível exportar CSV.");
    }
    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "contacts.csv";
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    toast("CSV exportado com sucesso.", "success");
  } catch (error) {
    toast(error instanceof Error ? error.message : "Erro ao exportar CSV.", "error");
  } finally {
    setButtonLoading(button, false);
  }
}
