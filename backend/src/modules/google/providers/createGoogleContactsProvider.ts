import type { GoogleContactsProvider } from "./GoogleContactsProvider.js";
import { GooglePeopleContactsProvider } from "./GooglePeopleContactsProvider.js";
import { GoogleWorkspaceSharedContactsProvider } from "./GoogleWorkspaceSharedContactsProvider.js";

export function createGoogleContactsProvider(): GoogleContactsProvider {
  if (process.env.GOOGLE_CONTACTS_PROVIDER === "workspace") {
    return new GoogleWorkspaceSharedContactsProvider();
  }

  return new GooglePeopleContactsProvider();
}
