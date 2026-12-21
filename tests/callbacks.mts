import type { GameOptions } from "../dist/sdk.js";

function play(): void {}

const hooks = {
  async onLoad() {},
  onPlay: play,
  onPause: play,
  onDispose: play,
  onVolumeChange: play,
  onLocaleChange: play,
} satisfies Omit<GameOptions, "manifest">;

type SyncHook = Exclude<keyof typeof hooks, "onLoad">;
type AcceptsPromise<K extends SyncHook> = K extends SyncHook
  ? (() => Promise<void>) extends NonNullable<GameOptions[K]>
    ? K
    : never
  : never;
type AssertNever<T extends never> = T;
export type Checked = AssertNever<AcceptsPromise<SyncHook>>;
