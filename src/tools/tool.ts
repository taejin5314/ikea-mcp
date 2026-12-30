import type { Tool } from "@modelcontextprotocol/server";
import { z } from "zod";

/** The JSON schema for a zod schema. A default is listed; `$schema` is left out, because MCP already names the dialect. */
function jsonSchema(schema: z.ZodType) {
  const { $schema, ...rest } = z.toJSONSchema(schema, { io: "input" });
  return rest;
}

/** A tool: the zod schemas of its arguments and its answer, and the code between them. */
export function defineTool<Input extends z.ZodType, Output extends z.ZodType>(tool: {
  name: string;
  title: string;
  description: string;
  input: Input;
  output: Output;
  answer(input: z.output<Input>): Promise<z.output<Output>>;
}) {
  return {
    name: tool.name,
    title: tool.title,
    description: tool.description,
    inputSchema: jsonSchema(tool.input) as Tool["inputSchema"],
    outputSchema: jsonSchema(tool.output),
    /** Throws a ZodError when the arguments do not fit. */
    handler: async (args: unknown): Promise<z.output<Output>> => tool.answer(tool.input.parse(args)),
  };
}
