import { z } from "zod";
import { checkWorkflow, type Checked } from "../flow/check.ts";
import type { Contract } from "../flow/contract.ts";
import { answer, MAX_CHARS, nearest, object, READ_ONLY, simple } from "../result.ts";
import type { Register } from "./index.ts";

const ORDER_NOTE =
  "This workflow has nodes that send, change or cancel orders. The assistant does not write or complete them. " +
  "Connecting a strategy to orders is your own step: try it first in OpenAlgo's sandbox (Analyzer) mode.";
const ORDER_NODE_NOTE =
  "This node sends, changes or cancels orders. The assistant explains it, but does not write a workflow with it. " +
  "Connecting a strategy to orders is the user's own step, tried first in OpenAlgo's sandbox (Analyzer) mode.";

const RECIPE_NOTE =
  "A complete workflow that passed the checker. Change symbol, levels and message node to the user's wish, call check_flow_workflow with the whole JSON, and give it to the user with these steps: " +
  "on the Flow page choose Import, paste the JSON and save; choose Run Now and read the execution log; then choose Activate. " +
  "Tell the user to connect the messenger in OpenAlgo first. A message node really sends, also in sandbox mode. " +
  "telegramAlert, slackAlert and discordAlert read only message; whatsappAlert also reads to.";

/** The largest workflow a tool call can carry; a real one has a few thousand characters. */
const MAX_WORKFLOW = 300_000;
const MAX_FINDINGS = 40;

interface NodeRow {
  type: string;
  title: string;
  what_it_does: string;
  kind: string;
  required: string[];
  sends_orders: boolean;
}

interface Recipe {
  [field: string]: unknown;
  recipe: string;
  title: string;
}

interface Index {
  recipes: Recipe[];
  groups: { group: string; nodes: NodeRow[] }[];
  rules: string[];
  example: Record<string, unknown>;
  url: string;
  format_url: string;
}

const anything = z.record(z.string(), z.unknown());

/** Recipes whose name has a word of the question: "watch the straddle" finds option-straddle. */
const aboutIt = (question: string, recipes: Recipe[]): Recipe[] => {
  const words: string[] = question.toLowerCase().match(/[a-z]{5,}/g) ?? [];
  return recipes.filter(({ recipe }) => recipe.split("-").some((part) => words.includes(part)));
};

export const register: Register = (server, data) => {
  server.registerTool(
    "get_flow_nodes",
    {
      title: "Flow editor nodes",
      description:
        "Use this when a question is about OpenAlgo's Flow editor, the no-code node editor: which node to use, its exact field names, " +
        "allowed values, defaults, result and branches. Call it before you write or change workflow JSON, because Flow silently ignores " +
        "a field name that it does not know. With recipe it returns a complete checked workflow: start from it when one is close to the wish. " +
        "Without node and recipe it lists all nodes by group, with the rules for the JSON and an example. " +
        "It does not check a finished workflow; use check_flow_workflow for that.",
      inputSchema: {
        node: z.string().max(80).optional().describe('A node type or title, such as "indicator", "varCondition" or "Price Alert". Leave it out to list all nodes.'),
        recipe: z.string().max(60).optional().describe("Instead of node: supertrend-adx, breakout-retest, crypto-supertrend, price-level, tradingview-message, month-start, evening-summary or option-straddle"),
      },
      outputSchema: {
        found: z.boolean(),
        message: z.string(),
        suggestions: z.array(z.string()).optional(),
        node: anything.optional(),
        recipe: object("title, about, workflow: the JSON for the user, notes: what to change and what can surprise").optional(),
        groups: z.array(anything).optional(),
        recipes: z.array(anything).optional(),
        rules: z.array(z.string()).optional(),
        example: anything.optional(),
        url: z.string().nullable(),
      },
      annotations: READ_ONLY,
    },
    async ({ node, recipe }) => {
      const index = await data.need<Index>("flow/index.json");
      if (recipe?.trim()) {
        const want = simple(recipe);
        const near = index.recipes.filter((one) => simple(one.recipe) === want || simple(one.title) === want || (want.length > 3 && simple(one.recipe).includes(want)));
        if (near.length === 1) return answer({ found: true, message: RECIPE_NOTE, recipe: await data.need<Recipe>(`flow/recipes/${near[0]!.recipe}.json`), url: index.format_url });
        return answer({
          found: false,
          message: near.length ? "More than one recipe fits. Ask again with one of these names." : "There is no recipe with this name. Take one of these, or build the workflow from the nodes: call this tool without recipe.",
          suggestions: (near.length ? near : aboutIt(recipe, index.recipes)).map((one) => one.recipe),
          recipes: index.recipes,
          url: index.format_url,
        });
      }
      if (!node?.trim()) {
        const count = index.groups.reduce((sum, { nodes }) => sum + nodes.length, 0);
        return answer({
          found: true,
          message: `${count} node types. Ask again with a node name for its fields, values, defaults and result. Nodes with sends_orders true are the user's own step, tried first in sandbox (Analyzer) mode. The recipes are complete checked workflows: when one is close to the wish, ask for it with recipe and start from it.`,
          recipes: index.recipes,
          groups: index.groups.map(({ group, nodes }) => ({
            group,
            nodes: nodes.map(({ type, title, what_it_does, required, sends_orders }) => ({
              type,
              what_it_does: `${title}: ${what_it_does}`,
              ...(required.length ? { required } : {}),
              ...(sends_orders ? { sends_orders } : {}),
            })),
          })),
          rules: index.rules,
          example: index.example,
          url: index.format_url,
        });
      }

      const rows = index.groups.flatMap(({ nodes }) => nodes);
      const want = simple(node.replace(/\bnode\b/i, ""));
      const row = rows.find(({ type }) => simple(type) === want) ?? rows.find(({ title }) => simple(title) === want);
      if (row) {
        const { url, ...found } = await data.need<Record<string, unknown>>(`flow/nodes/${row.type.toLowerCase()}.json`);
        return answer({ found: true, message: row.sends_orders ? ORDER_NODE_NOTE : `The ${row.type} node.`, node: found, url: url as string });
      }
      const { indicators } = await data.need<Contract>("flow/contract.json");
      const indicator = Object.keys(indicators).find((name) => simple(name) === want);
      const names = new Map(rows.flatMap(({ type, title }) => [[type, type], [title, type]] as const));
      const words = node.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase().match(/[a-z]{4,}/g) ?? [];
      const about = rows.filter((one) => words.some((word) => `${one.type} ${one.title} ${one.what_it_does}`.toLowerCase().includes(word)));
      const ready = indicator ? [] : aboutIt(node, index.recipes);
      return answer({
        found: false,
        message: indicator
          ? `Flow has no ${indicator} node of its own. Use the node "indicator" with indicatorName "${indicator}"${indicators[indicator]!.params.length ? ` and params for ${indicators[indicator]!.params.join(", ")}` : ""}.`
          : `Flow has no node with this name. Node types are fixed; do not invent one.${ready.length ? ` A checked workflow may fit: ask with recipe ${ready.map((one) => `"${one.recipe}"`).join(" or ")}.` : ""}`,
        suggestions: indicator ? ["indicator"] : [...new Set([...nearest(node, names.keys()).map((name) => names.get(name)!), ...about.map(({ type }) => type)])].slice(0, 8),
        url: index.url,
      });
    },
  );

  server.registerTool(
    "check_flow_workflow",
    {
      title: "Check a Flow workflow",
      description:
        "Use this when the user pastes or asks for a workflow of OpenAlgo's Flow editor, and always before you hand over workflow JSON. " +
        "It says whether OpenAlgo's importer accepts it, and finds what the importer lets through: field names that nothing reads, " +
        "missing branches, gates that wait for ever, {{variables}} that nothing sets, wrong trading hours. " +
        "It does not import, activate or run anything, and it cannot see symbols, prices or the user's OpenAlgo.",
      inputSchema: {
        workflow: z.string().describe("The complete workflow as JSON text, with name, nodes and edges. Take out API keys, passwords and tokens first."),
      },
      outputSchema: {
        imports: z.boolean().describe("Whether the Import page of OpenAlgo accepts it."),
        message: z.string(),
        counts: z.object({ errors: z.number(), warnings: z.number(), notes: z.number(), nodes: z.number(), edges: z.number() }),
        findings: z.array(z.object({ severity: z.enum(["error", "warning", "note"]), node: z.string().nullable(), place: z.string(), message: z.string(), fix: z.string() })),
        trigger: z.string().nullable(),
        exchanges: z.array(z.string()),
        contains_order_nodes: z.boolean(),
        order_nodes: z.array(z.object({ node: z.string(), type: z.string() })),
        order_note: z.string().optional(),
        secret_note: z.string().optional(),
        url: z.string(),
      },
      annotations: READ_ONLY,
    },
    async ({ workflow }) => {
      const index = await data.need<Index>("flow/index.json");
      const nothing = { counts: { errors: 0, warnings: 0, notes: 0, nodes: 0, edges: 0 }, findings: [], trigger: null, exchanges: [], contains_order_nodes: false, order_nodes: [], url: index.format_url };
      if (!workflow.trim()) return answer({ imports: false, message: "There is no workflow to check. Paste the JSON of the workflow.", ...nothing });
      if (workflow.length > MAX_WORKFLOW) return answer({ imports: false, message: `This text is too long to check here: ${workflow.length} characters, and at most ${MAX_WORKFLOW} are possible. Nothing was checked.`, ...nothing });

      const contract = await data.need<Contract>("flow/contract.json");
      let checked: Checked;
      try {
        checked = checkWorkflow(workflow, contract);
      } catch (error) {
        if (!(error instanceof RangeError)) throw error;
        return answer({ imports: false, message: "Objects and lists stand inside each other so deeply that this text cannot be checked here. No workflow of the Flow editor looks like that. Nothing was checked.", ...nothing });
      }
      const { findings } = checked;
      const count = (severity: string) => findings.filter((one) => one.severity === severity).length;
      const [errors, warnings, notes] = [count("error"), count("warning"), count("note")];
      let room = MAX_CHARS - 5_000;
      const shown = findings.slice(0, MAX_FINDINGS).filter((one) => (room -= JSON.stringify(one).length) > 0);
      const verdict = !checked.imports
        ? `OpenAlgo would refuse this workflow: ${errors} error${errors === 1 ? "" : "s"}.`
        : warnings
          ? `OpenAlgo would import this workflow, but ${warnings === 1 ? "one thing needs" : `${warnings} things need`} a change or a second look.`
          : "OpenAlgo would import this workflow, and no problem was found.";
      return answer({
        imports: checked.imports,
        message: `${verdict}${shown.length < findings.length ? ` Only the first ${shown.length} of ${findings.length} findings are listed; correct these and check again.` : ""} Symbols, prices, the strategy itself and the broker were not checked.`,
        counts: { errors, warnings, notes, nodes: checked.nodes, edges: checked.edges },
        findings: shown,
        trigger: checked.trigger,
        exchanges: checked.exchanges,
        contains_order_nodes: checked.order_nodes.length > 0,
        order_nodes: checked.order_nodes.slice(0, 30),
        ...(checked.order_nodes.length ? { order_note: ORDER_NOTE } : {}),
        ...(checked.secret_note ? { secret_note: checked.secret_note } : {}),
        url: index.format_url,
      });
    },
  );
};
