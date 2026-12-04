import {
  WORKSPACE_TOOL_SPECS,
  executeWorkspaceTool,
  type WorkspaceToolActor,
  type WorkspaceToolContext
} from './operator/tools-workspace.js';

export interface McpToolDefinition {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: {
      type: 'object';
      properties: Record<string, unknown>;
      required?: string[];
    };
  };
}

export const ASSISTANT_MCP_TOOLS: McpToolDefinition[] = WORKSPACE_TOOL_SPECS.map((spec) => ({
  type: 'function',
  function: {
    name: spec.name,
    description: spec.description,
    parameters: spec.parameters
  }
}));

export async function executeInternalMcpTool(
  actor: WorkspaceToolActor,
  name: string,
  args: Record<string, unknown>,
  options?: WorkspaceToolContext
): Promise<unknown> {
  try {
    return await executeWorkspaceTool(actor, name, args, options);
  } catch (error) {
    return { error: (error as Error).message };
  }
}
