/**
 * The team manual: plain data, one file per language (en.ts, cs.ts), shown by HelpPanel. Text may hold `**bold**`;
 * images are files in img/ beside this file (see README.md beside this file for retaking them).
 */
export type Block =
  | { p: string }
  /** Things to do, in this order. */
  | { steps: string[] }
  | { list: string[] }
  | { img: string; alt: string; caption?: string; phone?: boolean }
  /** A short aside: a tip or a warning. */
  | { note: string };

export interface Section {
  id: string;
  title: string;
  /** Shown only to Publishers. */
  publisher?: boolean;
  blocks: Block[];
}

export interface Manual {
  title: string;
  intro: string;
  contents: string;
  forPublishers: string;
  sections: Section[];
}
