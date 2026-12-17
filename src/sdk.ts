import { validateManifest, isEnvelope, isHostState, PROTOCOL_VERSION, type AudioState, type GameManifest, type HostState } from "./protocol.js";
import { normalizeLocale, localizedGame } from "./i18n.js";
import { createGameInput, type GameInput, type InputOptions } from "./input/index.js";
export interface SDKOptions { manifest: GameManifest; locale?: string }
export type Unsubscribe = () => void;
const defaultAudio = (): AudioState => ({volume:1,muted:false});
/** Game-side runtime. No platform service or engine is required. */
export class GameSDK extends EventTarget {
  private readonly abort = new AbortController();
  private readonly inputs = new Set<GameInput>();
  private host?: { origin: string; session: string };
  private state: HostState;
  private readySent = false;
  private disposed = false;
  private localHidden = document.hidden;
  private hostPaused = false;
  private readonly prefix: string;
  readonly audio = {
    getState: (): AudioState => ({...this.state.audio}),
    onChange: (listener: (state: AudioState) => void): Unsubscribe => {
      const callback = () => listener({...this.state.audio});
      this.addEventListener("audiochange",callback);
      callback();
      return () => this.removeEventListener("audiochange",callback);
    }
  };
  readonly storage = {
    get: <T = unknown>(key: string): T | null => {
      const raw = localStorage.getItem(this.prefix + key);
      return raw === null ? null : JSON.parse(raw) as T;
    },
    set: (key: string,value: unknown): void => {
      const json=JSON.stringify(value);
      if (json===undefined) throw new Error("Storage value must be JSON serializable");
      if (new TextEncoder().encode(json).length>262144) throw new Error("Storage value exceeds 256 KiB");
      localStorage.setItem(this.prefix+key,json);
    },
    remove: (key: string): void => localStorage.removeItem(this.prefix+key)
  };
  constructor(private readonly options: SDKOptions) {
    super();
    validateManifest(options.manifest);
    // Game data uses a distinct namespace from all player preferences.
    this.prefix="gamebudgie:storage:"+options.manifest.id+":";
    const query=new URLSearchParams(location.search);
    const origin=query.get("gbParent"),session=query.get("gbSession");
    if (window.parent!==window && origin && session) {
      try { const url=new URL(origin); if (url.origin===origin && ["http:","https:"].includes(url.protocol)) this.host={origin,session}; } catch { /* Standalone fallback. */ }
    }
    this.state={paused:this.localHidden||!!this.host,audio:defaultAudio(),locale:normalizeLocale(options.locale??navigator.language)};
    this.hostPaused=!!this.host;
    const signal=this.abort.signal;
    window.addEventListener("message",event=>{
      if (!this.host || event.source!==window.parent || event.origin!==this.host.origin || !isEnvelope(event.data,this.host.session)) return;
      if (event.data.type==="state" && isHostState(event.data.payload)) this.applyHost(event.data.payload);
      if (event.data.type==="dispose") this.dispose();
    },{signal});
    window.addEventListener("keydown",event=>{
      if (event.code==="Escape" && !event.repeat && this.host) { event.preventDefault();this.send("pause-request"); }
    },{signal});
    document.addEventListener("visibilitychange",()=>{
      this.localHidden=document.hidden;this.updatePause();
    },{signal});
    window.addEventListener("pagehide",()=>{this.localHidden=true;this.updatePause();},{signal});
    window.addEventListener("pageshow",()=>{this.localHidden=document.hidden;this.updatePause();},{signal});
    this.send("hello");
  }
  get locale(): string { return this.state.locale; }
  get paused(): boolean { return this.state.paused; }
  get standalone(): boolean { return !this.host; }
  /** Initialize input from the manifest, preserving stable action IDs across locales. */
  createInput(options: Omit<InputOptions,"config"|"locale">): GameInput {
    if (this.disposed) throw new Error("SDK is disposed");
    const input=createGameInput({...options,config:localizedGame(this.options.manifest,this.locale).input,locale:this.locale});
    this.inputs.add(input);
    input.setSuspended(this.paused);
    if (this.state.cameraJoystick!==undefined) input.setCameraJoystickVisible(this.state.cameraJoystick);
    return input;
  }
  /** Signal that assets and the game loop are ready. Idempotent. */
  ready(): void {
    if (!this.readySent && !this.disposed) { this.readySent=true;this.send("ready"); }
  }
  reportResult(result: {outcome:"win"|"loss"|"complete";score?:number;level?:number;durationMs?:number}): void {
    this.send("result",result);
  }
  private send(type: string,payload?:unknown): void {
    if (this.host) window.parent.postMessage({version:PROTOCOL_VERSION,session:this.host.session,type,payload},this.host.origin);
  }
  private applyHost(next: HostState): void {
    const old=this.state;
    this.hostPaused=next.paused;
    this.state={...next,paused:old.paused,locale:normalizeLocale(next.locale)};
    if (old.audio.volume!==next.audio.volume || old.audio.muted!==next.audio.muted) this.dispatchEvent(new Event("audiochange"));
    if (old.locale!==this.state.locale) {
      const labels=localizedGame(this.options.manifest,this.locale).input.actions;
      for (const input of this.inputs) input.setLocale(this.locale,labels);
      this.dispatchEvent(new Event("localechange"));
    }
    if (old.cameraJoystick!==next.cameraJoystick) for (const input of this.inputs) input.setCameraJoystickVisible(next.cameraJoystick??this.options.manifest.input?.camera?.showJoystick??false);
    this.updatePause();
  }
  private updatePause(): void {
    const paused=this.hostPaused||this.localHidden;
    if (paused===this.state.paused) return;
    this.state={...this.state,paused};
    for (const input of this.inputs) input.setSuspended(paused);
    this.dispatchEvent(new Event(paused?"pause":"resume"));
  }
  dispose(): void {
    if (this.disposed) return;
    this.disposed=true;
    this.abort.abort();
    for (const input of this.inputs) input.dispose();
    this.inputs.clear();
    this.dispatchEvent(new Event("dispose"));
  }
}
export function createGameSDK(options: SDKOptions): GameSDK { return new GameSDK(options); }
