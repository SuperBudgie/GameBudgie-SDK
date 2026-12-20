/** Context for a validated game export. */
export interface ExportContext {
  /** Canonical game source directory. */
  root: string;
  /** Fresh output directory. */
  destination: string;
  /** SDK installation directory. */
  sdkRoot: string;
}

/** Build-time platform packaging boundary. */
export interface PlatformExporter {
  /** Stable platform identifier. */
  readonly id: string;
  /** Write the platform-specific layout. */
  export(context: ExportContext): Promise<void>;
}
