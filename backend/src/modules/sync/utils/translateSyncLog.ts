const actionLabels: Record<string, string> = {
  syncContact: "Sincronizar contato",
  syncTeamLabel: "Sincronizar marcador",
  deleteTeamLabel: "Excluir grupo",
  addContactToLabel: "Adicionar ao marcador",
  importDirectoryContacts: "Importar diretório"
};

const messageTranslations: Array<[RegExp, string]> = [
  [/^Created Google contact (.+)$/i, "Contato $1 criado no Google"],
  [/^Updated Google contact (.+)$/i, "Contato $1 atualizado no Google"],
  [/^Synced Google label (.+)$/i, "Marcador $1 sincronizado no Google"],
  [/^Synced team label (.+)$/i, "Marcador da equipe $1 sincronizado"],
  [/^Synced contact (.+)$/i, "Contato $1 sincronizado"],
  [/^Added (.+) to Google label (.+)$/i, "Contato $1 adicionado ao marcador $2 no Google"],
  [/^Added (.+) to (.+)$/i, "Contato $1 adicionado ao marcador $2"],
  [/^Contact (.+) is available in Google Contacts$/i, "Contato $1 disponivel no Google Workspace"]
];

export function translateSyncAction(action: string): string {
  return actionLabels[action] ?? action;
}

export function translateSyncMessage(message: string): string {
  for (const [pattern, replacement] of messageTranslations) {
    if (pattern.test(message)) {
      return message.replace(pattern, replacement);
    }
  }

  return message;
}
