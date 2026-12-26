/** Reads the generated files of `server/data/`. In the Worker they are static assets, in tests files on disk. */

export type FileReader = (path: string) => Promise<string | null>;

const SAFE_PATH = /^[a-z0-9][a-z0-9/_.-]*\.json$/;

/** How many parsed files one Worker instance keeps. They never change while it runs. */
const KEEP = 60;

/** A data file that is missing or could not be read. Its message goes to the log, so it holds nothing of a question. */
export class DataError extends Error {}

export class Data {
  #read: FileReader;
  #cache = new Map<string, unknown>();

  constructor(read: FileReader) {
    this.#read = read;
  }

  /** The parsed file, or null when there is none. */
  async json<T>(path: string): Promise<T | null> {
    if (!SAFE_PATH.test(path) || path.includes("..")) return null;
    let value = this.#cache.get(path);
    if (value === undefined) {
      const text = await this.#read(path);
      // A name without a file is not kept: it can come from a user's question.
      if (text === null) return null;
      value = JSON.parse(text);
    }
    // Only finished values are kept. A read that has not ended when its request ends would never end for anybody else.
    this.#cache.delete(path);
    this.#cache.set(path, value);
    if (this.#cache.size > KEEP) this.#cache.delete(this.#cache.keys().next().value!);
    return value as T;
  }

  /** The parsed file. Fails when it is missing, which is a fault of the build and not of the question. */
  async need<T>(path: string): Promise<T> {
    const value = await this.json<T>(path);
    if (value === null) throw new DataError(`missing data file ${path}`);
    return value;
  }
}

/** Reads through the Worker's asset binding. */
export function assetReader(assets: { fetch(input: string): Promise<Response> }): FileReader {
  return async (path) => {
    const answer = await assets.fetch(`https://assets.local/${path}`);
    if (answer.status === 404) return null;
    if (!answer.ok) throw new DataError(`a data file: HTTP ${answer.status}`);
    return answer.text();
  };
}
