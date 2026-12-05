/** Messages between the Setup panel (webview) and the extension. Type-only: imported by both sides. */
import type { OsKey, ToolKey, ToolSource } from '@rasterkick/core/types';

export type Scope = 'user' | 'workspace';

export interface ToolStatus {
  readonly path: string;
  readonly source: ToolSource;
  readonly version?: string;
  readonly problem?: string;
  readonly quarantined?: boolean;
  /** e.g. 'mcp-fork' for the VICE build with an MCP server. */
  readonly flavour?: string;
  /** true while the version probe is still running. */
  readonly probing?: boolean;
}

export interface ToolRow {
  readonly key: ToolKey;
  readonly label: string;
  readonly whatFor: string;
  /** Setting key without the `rasterkick.` prefix, e.g. `vice.path`. */
  readonly setting: string;
  readonly required: boolean;
  /** Configured value per OS (a plain string setting appears under every OS). */
  readonly values: Partial<Record<OsKey, string>>;
  /** True when the setting is a plain string rather than a per-OS object. */
  readonly plain: boolean;
  readonly current: ToolStatus | undefined;
  readonly alternatives: readonly { path: string; source: ToolSource }[];
}

export interface SetupState {
  readonly os: OsKey;
  readonly scope: Scope;
  readonly hasWorkspace: boolean;
  readonly tools: readonly ToolRow[];
  /** Effective values of the non-path settings shown in the panel, keyed without prefix. */
  readonly values: Readonly<Record<string, unknown>>;
  /** Keys (without prefix) that have a workspace-level value. */
  readonly workspaceOverrides: readonly string[];
  readonly sharedConfigPath: string;
}

export type FromWebview =
  | { type: 'ready' }
  | { type: 'set'; key: string; value: unknown }
  | { type: 'setPath'; tool: ToolKey; os: OsKey; value: string }
  | { type: 'browse'; tool: ToolKey }
  | { type: 'useCandidate'; tool: ToolKey; path: string }
  | { type: 'resetTool'; tool: ToolKey }
  | { type: 'detect' }
  | { type: 'scope'; scope: Scope }
  | { type: 'command'; id: string; args?: unknown[] };

export type ToWebview = { type: 'state'; state: SetupState };
