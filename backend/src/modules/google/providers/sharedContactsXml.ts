import type { Contact } from "../../contacts/entities/Contact.js";
import type { GoogleDirectoryContact } from "./GoogleContactsProvider.js";

export type SharedContactEntry = {
  id?: string;
  editUrl?: string;
  xml: string;
};

export function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

export function decodeXml(value?: string): string {
  return (value ?? "")
    .replace(/&#x([0-9a-fA-F]+);/g, (_match, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_match, dec: string) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&quot;/g, "\"")
    .replace(/&apos;/g, "'")
    .replace(/&gt;/g, ">")
    .replace(/&lt;/g, "<")
    .replace(/&amp;/g, "&");
}

export function extractLinkHref(xml: string, rel: string): string | undefined {
  for (const match of xml.matchAll(/<link\b([^>]*)\/?\s*>/g)) {
    const attrs = match[1];
    const relMatch = attrs.match(/\brel=["']([^"']+)["']/);
    if (relMatch && decodeXml(relMatch[1]) === rel) {
      const hrefMatch = attrs.match(/\bhref=["']([^"']+)["']/);
      if (hrefMatch) {
        return decodeXml(hrefMatch[1]);
      }
    }
  }

  return undefined;
}

export function parseSharedContactEntry(xml: string): SharedContactEntry {
  const idMatch = xml.match(/<id>([\s\S]*?)<\/id>/);
  return {
    id: idMatch ? decodeXml(idMatch[1]) : undefined,
    editUrl: extractLinkHref(xml, "edit"),
    xml
  };
}

export function parseSharedContactEntries(xml: string): SharedContactEntry[] {
  return xml.match(/<entry[\s\S]*?<\/entry>/g)?.map((entryXml) => parseSharedContactEntry(entryXml)) ?? [];
}

export function entryHasEmail(xml: string, email: string): boolean {
  const addresses = [...xml.matchAll(/<gd:email[^>]+address=["']([^"']+)["']/g)].map((match) =>
    decodeXml(match[1]).toLowerCase()
  );

  return addresses.includes(email.toLowerCase());
}

export function toDirectoryContact(entry: SharedContactEntry): GoogleDirectoryContact | undefined {
  const emailTags = [...entry.xml.matchAll(/<gd:email\b([^>]*)\/?\s*>/g)].map((match) => ({
    email: decodeXml(match[1].match(/\baddress=["']([^"']+)["']/)?.[1]),
    primary: /\bprimary=["']true["']/i.test(match[1])
  }));
  const selectedEmail = emailTags.find((item) => item.primary)?.email ?? emailTags[0]?.email;

  if (!selectedEmail) return undefined;

  const fullName = decodeXml(entry.xml.match(/<gd:fullName>([\s\S]*?)<\/gd:fullName>/)?.[1]);
  const title = decodeXml(entry.xml.match(/<title[^>]*>([\s\S]*?)<\/title>/)?.[1]);

  return {
    resourceName: entry.id,
    displayName: (fullName || title || selectedEmail.split("@")[0]).trim(),
    email: selectedEmail.trim().toLowerCase()
  };
}

export function buildContactXml(contact: Contact, id?: string): string {
  const fullName = escapeXml(contact.displayName);
  const email = escapeXml(contact.email);
  const idXml = id ? `<atom:id>${escapeXml(id)}</atom:id>` : "";

  return `<?xml version="1.0" encoding="UTF-8"?>
<atom:entry xmlns:atom="http://www.w3.org/2005/Atom" xmlns:gd="http://schemas.google.com/g/2005">
  <atom:category scheme="http://schemas.google.com/g/2005#kind" term="http://schemas.google.com/contact/2008#contact" />
  ${idXml}
  <gd:name>
    <gd:givenName>${fullName}</gd:givenName>
    <gd:fullName>${fullName}</gd:fullName>
  </gd:name>
  <atom:content type="text">Sincronizado pelo MAILBOX</atom:content>
  <gd:email rel="http://schemas.google.com/g/2005#work" primary="true" address="${email}" displayName="${fullName}" />
</atom:entry>`;
}
