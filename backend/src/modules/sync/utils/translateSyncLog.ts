const actionLabels: Record<string, string> = {
  syncContact: "Sincronizar contato",
  updateContact: "Atualizar contato",
  deleteContact: "Excluir contato",
  transferContact: "Transferir contato",
  syncTeamGroup: "Sincronizar grupo",
  deleteTeamGroup: "Excluir grupo",
  addContactToGroup: "Adicionar ao grupo",
  removeContactFromGroup: "Remover do grupo",
  importDirectoryContacts: "Importar diretório",
  // Compatibilidade com logs antigos
  syncTeamLabel: "Sincronizar grupo",
  deleteTeamLabel: "Excluir grupo",
  addContactToLabel: "Adicionar ao grupo",
  removeContactFromLabel: "Remover do grupo"
};

export function translateSyncAction(action: string): string {
  return actionLabels[action] ?? action;
}

export function translateSyncMessage(message: string): string {
  return message;
}
