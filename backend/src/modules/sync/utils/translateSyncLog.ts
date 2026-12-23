const actionLabels: Record<string, string> = {
  syncContact: "Sincronizar contato",
  updateContact: "Atualizar contato",
  deleteContact: "Excluir contato",
  syncTeamGroup: "Sincronizar grupo",
  deleteTeamGroup: "Excluir grupo",
  addContactToGroup: "Adicionar ao grupo",
  removeContactFromGroup: "Remover do grupo",
  importDirectoryContacts: "Importar diretório",
  // Compatibilidade com logs antigos ja gravados em sync-logs.json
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
