export const LOCAL_ONLY_TEAM_NAME = "SEM-EQUIPE";

export function isLocalOnlyTeam(name: string): boolean {
  return name.trim().toUpperCase() === LOCAL_ONLY_TEAM_NAME;
}
