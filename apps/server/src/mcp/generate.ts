/**
 * Builds the MCP tools from the API's own OpenAPI document (feature 013 research R7, constitution
 * IX: "generated from the API schemas"). One tool per route `MCP_ROUTES` opens: its name from the
 * map, its description from the route's own `description`, and its arguments from the route's
 * path, query and JSON body schemas merged into one object. `test/mcp/tools.test.ts` writes the
 * result to `tools.gen.ts` (`pnpm mcp:generate`) and fails when it is stale (`pnpm mcp:check`).
 */

type Json = Record<string, unknown>;
export type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

/** One generated tool: what the model sees, and how the call maps onto the API route. */
export interface McpToolSpec {
  name: string;
  description: string;
  method: HttpMethod;
  /** The OpenAPI path, e.g. `/api/workspaces/{id}/tasks/{ref}`. */
  path: string;
  /** Tool argument → path parameter. */
  pathParams: Record<string, string>;
  queryParams: string[];
  /** Arguments sent as the JSON body; null when the route takes none. */
  bodyParams: string[] | null;
  inputSchema: Json;
  annotations: { readOnlyHint: boolean; destructiveHint: boolean; idempotentHint: boolean };
}

/** How deep `$ref`s are inlined before giving up (our schemas nest three levels at most). */
const MAX_REF_DEPTH = 8;

function deref(schema: unknown, components: Json, depth = 0): unknown {
  if (depth > MAX_REF_DEPTH) throw new Error("A schema nests $refs too deeply");
  if (Array.isArray(schema)) return schema.map((s) => deref(s, components, depth));
  if (!schema || typeof schema !== "object") return schema;
  const ref = (schema as Json).$ref;
  if (typeof ref === "string") {
    const name = ref.replace("#/components/schemas/", "");
    const target = components[name];
    if (!target) throw new Error(`Unknown schema ${ref}`);
    return deref(target, components, depth + 1);
  }
  return Object.fromEntries(
    Object.entries(schema as Json).map(([k, v]) => [k, deref(v, components, depth)]),
  );
}

/**
 * A path parameter's argument name. `{id}` names a different thing on each route, so it takes
 * the name of the collection before it: `/api/workspaces/{id}` → `workspaceId`.
 */
export function argumentName(path: string, param: string): string {
  if (param !== "id") return param;
  const segments = path.split("/");
  const collection = segments[segments.indexOf("{id}") - 1] ?? "";
  const singular = collection.endsWith("s") ? collection.slice(0, -1) : collection;
  return `${singular}Id`;
}

interface Parameter {
  name: string;
  in: string;
  required?: boolean;
  description?: string;
  schema?: Json;
}

function toolFor(
  name: string,
  method: HttpMethod,
  path: string,
  op: Json,
  components: Json,
): McpToolSpec {
  const description = typeof op.description === "string" ? op.description.trim() : "";
  if (!description) throw new Error(`${method} ${path} needs a description for its MCP tool`);
  const properties: Json = {};
  const required: string[] = [];
  const pathParams: Record<string, string> = {};
  const queryParams: string[] = [];
  for (const p of (op.parameters ?? []) as Parameter[]) {
    const schema = { ...(deref(p.schema ?? {}, components) as Json) };
    if (p.description) schema.description = p.description;
    if (p.in === "path") {
      const arg = argumentName(path, p.name);
      pathParams[arg] = p.name;
      properties[arg] = schema;
      required.push(arg);
    } else if (p.in === "query") {
      queryParams.push(p.name);
      properties[p.name] = schema;
      if (p.required) required.push(p.name);
    }
  }
  let bodyParams: string[] | null = null;
  const body = (op.requestBody as Json | undefined)?.content as Json | undefined;
  const bodySchema = (body?.["application/json"] as Json | undefined)?.schema;
  if (bodySchema) {
    const resolved = deref(bodySchema, components) as Json;
    const props = (resolved.properties ?? {}) as Json;
    bodyParams = Object.keys(props);
    for (const [key, value] of Object.entries(props)) {
      if (key in properties) throw new Error(`${method} ${path}: "${key}" is both path and body`);
      properties[key] = value;
    }
    required.push(...((resolved.required ?? []) as string[]));
  }
  return {
    name,
    description,
    method,
    path,
    pathParams,
    queryParams,
    bodyParams,
    inputSchema: { type: "object", properties, required, additionalProperties: false },
    annotations: {
      readOnlyHint: method === "GET",
      // No open route archives, deletes or removes (FR-011), and a DELETE here only undoes a
      // mark. A PATCH, or a PUT with a body, overwrites what was there (a title, assignees), so
      // clients may ask the person first.
      destructiveHint: method === "PATCH" || (method === "PUT" && bodyParams !== null),
      idempotentHint: method === "GET" || method === "PUT" || method === "DELETE",
    },
  };
}

/** Every open route's tool, in the map's order. */
export function generateTools(doc: Json, routes: Record<string, string | null>): McpToolSpec[] {
  const paths = doc.paths as Record<string, Record<string, Json>>;
  const components = ((doc.components as Json | undefined)?.schemas ?? {}) as Json;
  const tools: McpToolSpec[] = [];
  for (const [route, name] of Object.entries(routes)) {
    if (name === null) continue;
    const [method, path] = route.split(" ") as [HttpMethod, string];
    const op = paths[path]?.[method.toLowerCase()];
    if (!op) throw new Error(`${route} is open to MCP but not in the OpenAPI document`);
    tools.push(toolFor(name, method, path, op, components));
  }
  return tools;
}

/** The generated module's source. */
export function toolsSource(tools: McpToolSpec[]): string {
  return [
    "// Generated by `pnpm --filter @ppm/server mcp:generate` from openapi.json and",
    "// src/mcp/access.ts (feature 013 research R7). Don't edit by hand.",
    'import type { McpToolSpec } from "./generate";',
    "",
    `export const MCP_TOOLS: readonly McpToolSpec[] = ${JSON.stringify(tools, null, 2)};`,
    "",
  ].join("\n");
}
