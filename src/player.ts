import { isEnvelope, isAudioState, validateManifest, PROTOCOL_VERSION, type AudioState, type GameManifest, type HostState } from "./protocol.js";
import { localizedGame, messagesFor, normalizeLocale, textDirection } from "./i18n.js";
export interface PlayerOptions {
  root: HTMLElement;
  manifest: GameManifest;
  /** Directory URL containing the game entry. Must end in a slash. */
  gameBase: string | URL;
  locale?: string;
  /** Same-origin games are permitted only for trusted developer builds. */
  trustedLocal?: boolean;
  audio?: AudioState;
}
const PREF="gamebudgie:player:audio";
function loadAudio(): AudioState {
  try { const value=JSON.parse(localStorage.getItem(PREF)??"null"); if (isAudioState(value)) return value; } catch { /* Storage may be unavailable. */ }
  return {volume:1,muted:false};
}
const CSS=`
:host{display:block;font:14px system-ui,sans-serif;color:#eef4fb;background:#111827;box-sizing:border-box}
.shell{display:flex;flex-direction:column;height:100%;min-height:280px;overflow:hidden}
.stage{position:relative;flex:1;min-height:200px;background:#111827}
iframe{display:block;border:0;width:100%;height:100%;position:absolute;inset:0}
.status{position:absolute;inset:0;display:grid;place-items:center;background:#111827;color:white;text-align:center;padding:12px}
.status[hidden]{display:none}
.bar{display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:8px;background:#202c3c}
button,select{font:inherit;color:inherit;background:#344458;border:1px solid #64748b;border-radius:6px;padding:8px;min-height:40px;cursor:pointer}
input[type=range]{width:clamp(72px,16vw,144px);accent-color:#8ab4f8}
.title{font-weight:600;margin-inline-end:auto}
button:focus-visible,input:focus-visible,select:focus-visible{outline:2px solid #8ab4f8;outline-offset:2px}
`;
/** Reusable host player. All game communication is versioned and origin checked. */
export class GamePlayer extends EventTarget {
  private readonly abort=new AbortController();
  private readonly host=document.createElement("div");
  private readonly shell=document.createElement("div");
  private readonly iframe=document.createElement("iframe");
  private readonly status=document.createElement("div");
  private readonly bar=document.createElement("div");
  private readonly title=document.createElement("span");
  private readonly pauseButton=document.createElement("button");
  private readonly muteButton=document.createElement("button");
  private readonly restartButton=document.createElement("button");
  private readonly shareButton=document.createElement("button");
  private readonly fullscreenButton=document.createElement("button");
  private readonly cameraButton=document.createElement("button");
  private readonly volume=document.createElement("input");
  private readonly entry: URL;
  private session="";
  private state: HostState;
  private userPaused=false;
  private hidden=document.hidden;
  private ready=false;
  private failed=false;
  private timer?: ReturnType<typeof setTimeout>;
  constructor(private readonly options: PlayerOptions) {
    super();
    validateManifest(options.manifest);
    const base=new URL(options.gameBase,location.href);
    if (!base.pathname.endsWith("/") || base.search || base.hash || !["http:","https:"].includes(base.protocol)) throw new Error("Invalid game base URL");
    this.entry=new URL(options.manifest.entry,base);
    if (this.entry.origin===location.origin && !options.trustedLocal) throw new Error("Same-origin games require explicit trustedLocal opt-in");
    this.state={paused:this.hidden,audio:options.audio&&isAudioState(options.audio)?{...options.audio}:loadAudio(),locale:normalizeLocale(options.locale??navigator.language)};
    const shadow=this.host.attachShadow({mode:"open"});
    const style=document.createElement("style");style.textContent=CSS;
    this.host.style.height="100%";
    this.shell.className="shell";this.bar.className="bar";this.title.className="title";
    const stage=document.createElement("div");stage.className="stage";
    this.status.className="status";this.status.setAttribute("role","status");
    this.iframe.setAttribute("sandbox","allow-scripts allow-same-origin");
    this.iframe.setAttribute("allow","autoplay; fullscreen");
    this.iframe.allowFullscreen=true;
    stage.append(this.iframe,this.status);
    this.volume.type="range";this.volume.min="0";this.volume.max="100";this.volume.step="1";
    this.bar.append(this.title,this.pauseButton,this.restartButton,this.muteButton,this.volume,this.cameraButton,this.fullscreenButton,this.shareButton);
    this.cameraButton.hidden=!options.manifest.input?.camera;
    this.shell.append(stage,this.bar);shadow.append(style,this.shell);options.root.append(this.host);
    const signal=this.abort.signal;
    window.addEventListener("message",e=>{
      if (e.source!==this.iframe.contentWindow || e.origin!==this.entry.origin || !isEnvelope(e.data,this.session)) return;
      if (e.data.type==="hello") this.sendState();
      if (e.data.type==="ready") {
        this.ready=true;this.failed=false;clearTimeout(this.timer);this.render();this.sendState();this.dispatchEvent(new Event("ready"));
      }
      if (e.data.type==="result") this.dispatchEvent(new CustomEvent("result",{detail:e.data.payload}));
      if (e.data.type==="pause-request") this.setPaused(!this.userPaused);
    },{signal});
    this.pauseButton.addEventListener("click",()=>this.setPaused(!this.userPaused),{signal});
    this.restartButton.addEventListener("click",()=>this.restart(),{signal});
    this.muteButton.addEventListener("click",()=>this.setAudio({...this.state.audio,muted:!this.state.audio.muted}),{signal});
    this.volume.addEventListener("input",()=>this.setAudio({volume:Number(this.volume.value)/100,muted:false}),{signal});
    this.cameraButton.addEventListener("click",()=>this.setCameraJoystickVisible(!(this.state.cameraJoystick??this.options.manifest.input?.camera?.showJoystick??false)),{signal});
    this.fullscreenButton.addEventListener("click",async()=>{
      try { if (document.fullscreenElement) await document.exitFullscreen(); else await this.host.requestFullscreen(); } catch(error) { this.dispatchEvent(new CustomEvent("error",{detail:error})); }
    },{signal});
    this.shareButton.addEventListener("click",async()=>{
      try {
        if (navigator.share) await navigator.share({title:localizedGame(this.options.manifest,this.state.locale).title,url:location.href});
        else { await navigator.clipboard.writeText(location.href);this.shareButton.textContent=messagesFor(this.state.locale).copied; }
      } catch(error) { if (!(error instanceof DOMException && error.name==="AbortError")) this.dispatchEvent(new CustomEvent("error",{detail:error})); }
    },{signal});
    document.addEventListener("visibilitychange",()=>{this.hidden=document.hidden;this.syncPause();},{signal});
    window.addEventListener("keydown",e=>{
      if (e.code!=="Escape" || e.repeat || !this.host.matches(":focus-within")) return;
      e.preventDefault();
      this.setPaused(!this.userPaused);
    },{signal});
    this.restart();
  }
  private send(type:string,payload?:unknown):void {
    this.iframe.contentWindow?.postMessage({version:PROTOCOL_VERSION,session:this.session,type,payload},this.entry.origin);
  }
  private sendState():void { this.send("state",this.state); }
  private syncPause():void {
    this.state={...this.state,paused:this.userPaused||this.hidden};this.render();this.sendState();
  }
  setPaused(paused:boolean):void { this.userPaused=paused;this.syncPause(); }
  setAudio(audio:AudioState):void {
    if (!isAudioState(audio)) throw new Error("Invalid audio state");
    this.state={...this.state,audio:{...audio}};
    try {localStorage.setItem(PREF,JSON.stringify(audio));} catch { /* Optional persistence. */ }
    this.render();this.sendState();
  }
  setLocale(locale:string):void {
    this.state={...this.state,locale:normalizeLocale(locale)};this.render();this.sendState();
  }
  setCameraJoystickVisible(visible:boolean):void {
    this.state={...this.state,cameraJoystick:visible};this.render();this.sendState();
  }
  restart():void {
    if (this.session) this.send("dispose");
    clearTimeout(this.timer);
    this.session=Array.from(crypto.getRandomValues(new Uint8Array(16)),byte=>byte.toString(16).padStart(2,"0")).join("");
    this.ready=false;this.failed=false;this.userPaused=false;this.state={...this.state,paused:this.hidden};
    const url=new URL(this.entry);url.searchParams.set("gbParent",location.origin);url.searchParams.set("gbSession",this.session);
    this.iframe.src=url.href;this.render();
    this.timer=setTimeout(()=>{if(!this.ready){this.failed=true;this.render();this.dispatchEvent(new Event("error"));}},20000);
  }
  private render():void {
    const m=messagesFor(this.state.locale);
    this.shell.lang=this.state.locale;this.shell.dir=textDirection(this.state.locale);
    this.title.textContent=localizedGame(this.options.manifest,this.state.locale).title;
    this.iframe.title=this.title.textContent;
    this.pauseButton.textContent=this.userPaused?m.resume:m.pause;
    this.restartButton.textContent=m.restart;
    this.muteButton.textContent=this.state.audio.muted?m.unmute:m.mute;
    this.muteButton.setAttribute("aria-pressed",String(this.state.audio.muted));
    this.volume.value=String(Math.round(this.state.audio.volume*100));this.volume.setAttribute("aria-label",m.volume);
    this.fullscreenButton.textContent=m.fullscreen;this.shareButton.textContent=m.share;
    this.cameraButton.textContent=m.cameraJoystick;this.cameraButton.setAttribute("aria-pressed",String(this.state.cameraJoystick??this.options.manifest.input?.camera?.showJoystick??false));
    this.status.hidden=this.ready&&!this.userPaused;
    this.status.textContent=this.failed?m.error:this.userPaused?m.pause:m.loading;
    this.pauseButton.disabled=!this.ready;
  }
  dispose():void { this.send("dispose");clearTimeout(this.timer);this.abort.abort();this.host.remove(); }
}
export function createGamePlayer(options:PlayerOptions):GamePlayer { return new GamePlayer(options); }
