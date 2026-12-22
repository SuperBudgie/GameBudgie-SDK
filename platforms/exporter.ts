import type { GameManifest } from "../src/protocol.js";
/** Context for a validated game export. */
export interface ExportContext {
  /** Validation phase. */
  stage: "source" | "artifact";
  /** Validated source metadata. */
  manifest: GameManifest;
  /** Canonical game source directory. */
  root: string;
  /** Project-relative files selected during source validation. */
  files: readonly string[];
  /** Fresh output directory. */
  destination: string;
  /** SDK installation directory. */
  sdkRoot: string;
}

/** Build-time platform packaging boundary. */
export interface PlatformExporter {
  /** Manifest capabilities supported by this destination. */
  readonly capabilities: readonly string[];
  /** Browser entry relative to dist. */
  readonly adapterEntry: string;
  /** Check this stage and return machine-readable issues. */
  validate(context: ExportContext): Promise<Diagnostic[]>;
  /** Stable platform identifier. */
  readonly id: string;
  /** Write the platform-specific layout. */
  export(context: ExportContext): Promise<void>;
}
/** Machine-readable export issue. */
export type Diagnostic = {
  code: string;
  severity: "error" | "warning";
  message: string;
  file?: string;
  field?: string;
};
