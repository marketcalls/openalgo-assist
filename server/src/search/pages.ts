/** The shape of the files in `data/corpus/`, shared by the build and the server. */

export interface Section {
  /** The part after `#` in an id. Empty for the start of the page. */
  id: string;
  title: string;
  /** Depth of the heading. A section holds the deeper ones that follow it. */
  level: number;
  /** The heading's address on the live page, when it is certain. */
  anchor?: string;
  text: string;
}

export interface PageFile {
  id: string;
  title: string;
  url: string;
  source: string;
  /** Set when a page is only about crypto. */
  market?: "crypto";
  sections: Section[];
}

/** Id, title and address of a section, as `search` returns them. */
export type Name = [id: string, title: string, url: string];

/** The data file of a page. Only the signs that a file name allows, and no part that starts with a dot. */
export const fileOf = (pageId: string): string => `pages/${pageId.toLowerCase().replace(/[^a-z0-9/_.-]+/g, "").replace(/(^|\/)\.+/g, "$1")}.json`;

/** A section's number is its page's number times this, plus its place in the page. */
export const PER_PAGE = 1000;

/** The file with the names of a page's sections. */
export const namesFile = (page: number): string => `names/${page}.json`;

export const sectionId = (page: { id: string }, section: { id: string }): string => (section.id ? `${page.id}#${section.id}` : page.id);
export const sectionUrl = (page: { url: string }, section: { anchor?: string }): string => (section.anchor ? `${page.url}#${section.anchor}` : page.url);
export const sectionTitle = (page: { title: string }, section: { title: string }): string => (section.title ? `${page.title}: ${section.title}` : page.title);
