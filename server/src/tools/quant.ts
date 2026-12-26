import { z } from "zod";
import { answer, READ_ONLY } from "../result.ts";
import type { Register } from "./index.ts";

const GOALS = ["strategy", "indicator", "scanner", "alert", "review"] as const;

export const register: Register = (server, data) => {
  server.registerTool(
    "get_quant_guide",
    {
      title: "Interview and plan like a quant",
      description:
        "Use this when a user has a trading idea or a vague wish, asks to be interviewed or for a quant, or wants a strategy test, an indicator, a scanner or an alert built, " +
        "or wants code or a backtest result explained in simple words. It returns how to work: which questions to ask, one at a time, how to sum up the plan in simple words, " +
        "which tools to build with, and how to explain the result. Call it once before the first question. It holds no market data and gives no advice.",
      inputSchema: {
        goal: z.enum(GOALS).describe(
          "strategy: rules to get in and out, to be tested. indicator: something to see on a chart. scanner: a list of symbols that match. alert: a message when something happens. review: explain or check code or a result that the user already has",
        ),
      },
      outputSchema: {
        goal: z.enum(GOALS),
        guide: z.string().describe("How to work: ask, agree on a plan, build, explain (Markdown)"),
        interview: z.string().describe("The questions for this goal, and what to decide yourself (Markdown)"),
      },
      annotations: READ_ONLY,
    },
    async ({ goal }) => {
      const [{ guide }, { interview }] = await Promise.all([
        data.need<{ guide: string }>("quant/guide.json"),
        data.need<{ interview: string }>(`quant/${goal}.json`),
      ]);
      return answer({ goal, guide, interview });
    },
  );

  // Some programs show prompts as commands, for example /mcp__openalgo-assist__quant in Claude Code.
  server.registerPrompt(
    "quant",
    {
      title: "Be my quant",
      description: "Interviews you about a trading idea, builds it with OpenAlgo, and explains it in simple words",
      argsSchema: { idea: z.string().max(2_000).optional().describe("Your idea in your own words. You can leave it out") },
    },
    ({ idea }) => ({
      messages: [{
        role: "user" as const,
        content: {
          type: "text" as const,
          text:
            "Use OpenAlgo Assist. Be my quant: call get_quant_guide, interview me one question at a time, sum up the plan in simple words, build it when I agree, and explain it without jargon." +
            described(idea?.trim()),
        },
      }],
    }),
  );
};

/** Claude Code splits what is typed after the command at the spaces, so that a prompt gets only the first word. */
function described(idea: string | undefined): string {
  if (!idea) return "";
  return `\n\nMy idea${/\s/.test(idea) ? "" : " (my app may have passed on only its first word)"}: ${idea}`;
}
