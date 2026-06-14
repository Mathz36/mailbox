import type { GoogleContactsProvider } from "./GoogleContactsProvider.js";
import { GoogleWorkspaceSharedContactsProvider } from "./GoogleWorkspaceSharedContactsProvider.js";

export function createGoogleContactsProvider(): GoogleContactsProvider {
  return new GoogleWorkspaceSharedContactsProvider();
}
