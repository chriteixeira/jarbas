/**
 * What a provider declares so that a restore can put one project's sessions back: where its projects live in its store, how a
 * working folder names its project folder, which files are sessions, and which other stores hold one entry per session.
 */
export interface RestoreRules {
  /** The top-level folder of the store that holds one folder per project. */
  projects: string;
  /** The name of the project folder for an absolute working folder. */
  keyOf: (folder: string) => string;
  /** The session id of a file directly inside a project folder, or undefined when it is not a session. */
  sessionOf: (name: string) => string | undefined;
  /** Top-level folders that hold one entry per session id, restored with the project's sessions. */
  sessionStores: readonly string[];
  /** The JSON key whose string value is the working folder in a transcript. */
  folderField: string;
  /** Files below a project folder that carry the folder field: read to find the folder, and rewritten when it changes. */
  transcriptSuffix: string;
}

/** A store a restore can write to: the source id its files carry in the archive, its root under the injected home, and its rules. */
export interface RestoreSource {
  id: string;
  root: string;
  rules: RestoreRules;
}
