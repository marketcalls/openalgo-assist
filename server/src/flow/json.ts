/** Reads JSON and says in plain words where it breaks, without repeating the text: it may hold a secret. */

export interface BadJson {
  line: number;
  column: number;
  message: string;
  fix: string;
}

export function readJson(text: string): { value: unknown } | { error: BadJson } {
  try {
    return { value: JSON.parse(text) };
  } catch {
    const { at, message, fix } = firstFault(text);
    const before = text.slice(0, at).split("\n");
    return { error: { line: before.length, column: before.at(-1)!.length + 1, message, fix } };
  }
}

interface Fault {
  at: number;
  message: string;
  fix: string;
}

/** Follows the JSON grammar up to the first place that breaks it. Only called when `JSON.parse` failed. */
function firstFault(text: string): Fault {
  let at = 0;
  const open: string[] = [];
  const fault = (message: string, fix: string, where = at): Fault => ({ at: where, message, fix });
  const blank = () => {
    while (at < text.length && " \t\r\n".includes(text[at]!)) at++;
  };
  const wrongCharacter = (): Fault => {
    const next = text[at];
    if (next === undefined) return fault("The text ends too early.", open.length ? `Close it with ${[...open].reverse().join("")}, or paste the whole file.` : "Paste the whole file.");
    if (next === "'") return fault("Text must be in double quotes.", "Replace the single quotes with double quotes.");
    if ("\u201c\u201d\u201e\u2018\u2019".includes(next)) return fault("There are curly quotes.", 'Replace them with the plain quote ".');
    if (next === "/" || next === "#") return fault("JSON has no comments.", "Remove the comment.");
    if (/^(?:NaN|-?Infinity|undefined|None)\b/.test(text.slice(at, at + 12))) return fault("This word is not a JSON value.", "Write a number, a text in quotes, or null.");
    if (/^(?:True|False)\b/.test(text.slice(at, at + 6))) return fault("true and false are written in small letters.", "Write true or false.");
    return fault("This is not valid JSON.", "Check the quotes, commas and brackets around this place.");
  };
  const string = (): Fault | null => {
    const start = at;
    for (at++; at < text.length; at++) {
      const one = text[at]!;
      if (one === '"') {
        at++;
        return null;
      }
      if (one === "\n") return fault("A text is not closed, or it has a line break inside.", 'Close it with ", and write a line break inside a text as \\n.', start);
      if (one < " ") return fault("A text holds a control character, such as a tab.", "Write a tab as \\t.");
      if (one === "\\" && !/^\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4})/.test(text.slice(at, at + 6))) return fault("There is a wrong backslash in a text.", "Write one backslash as \\\\.");
      if (one === "\\") at++;
    }
    return fault("A text is not closed.", 'Close it with ".', start);
  };
  /** After a value: "," goes on, a closing bracket goes up. */
  for (let expect: "value" | "key" | "after" = "value"; ; ) {
    blank();
    const next = text[at];
    if (expect === "after") {
      if (!open.length) {
        if (next === undefined) return fault("This is not valid JSON.", "Check the quotes, commas and brackets.");
        return fault("There is more text after the end of the workflow.", "Paste only the JSON, from the first { to the last }.");
      }
      if (next === open.at(-1)) {
        open.pop();
        at++;
      } else if (next === ",") {
        const comma = at++;
        blank();
        if (text[at] === "}" || text[at] === "]") return fault("There is a comma after the last item.", "Remove this comma.", comma);
        expect = open.at(-1) === "}" ? "key" : "value";
      } else if (next === '"' || next === "{" || next === "[") return fault("A comma is missing.", "Put a comma between the two items.");
      else return wrongCharacter();
    } else if (expect === "key") {
      if (next !== '"') return next !== undefined && /[\w$]/.test(next) ? fault("A name must be in double quotes.", 'Write "name": value.') : wrongCharacter();
      const bad = string();
      if (bad) return bad;
      blank();
      if (text[at] !== ":") return text[at] === undefined ? wrongCharacter() : fault("A colon is missing after a name.", 'Write "name": value.');
      at++;
      expect = "value";
    } else {
      expect = "after";
      if (next === "{" || next === "[") {
        at++;
        blank();
        const close = next === "{" ? "}" : "]";
        if (text[at] === close) at++;
        else {
          open.push(close);
          expect = next === "{" ? "key" : "value";
        }
      } else if (next === '"') {
        const bad = string();
        if (bad) return bad;
      } else {
        const word = /^(?:-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null)(?![\w.])/.exec(text.slice(at, at + 400));
        if (!word) return /^[-+.\d]/.test(next ?? "") ? fault("This number is not written the way JSON needs it.", "Write it like 0.5 or 100, without a leading + or 0, and text in quotes.") : wrongCharacter();
        at += word[0].length;
      }
    }
  }
}
