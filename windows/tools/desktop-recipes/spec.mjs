// Changes to the official Windows, macOS, and Linux Grok Bot 1.7.0 app.asar, built into
// windows/patchers/desktop/recipes, mac/patchers/desktop/recipes, and
// linux/patchers/desktop/{x64,arm64}/recipes by build.mjs.
// Each anchor must occur exactly once in its source; a different official build is
// refused instead of being half patched. Code that the recipes append lives in
// extensions/ (it is the source, not dead code).
//
// Edits: { prepend | append | replaceAll: text }, { insertBefore | insertAfter: anchor, text },
// { replace: anchor, text }, { cutFrom: anchor, text } (drops the rest of the file),
// { removeThrough: [startAnchor, endAnchor], text }.
import { readFileSync } from 'node:fs';

const extension = name => readFileSync(new URL(`./extensions/${name}`, import.meta.url), 'utf8');
// The session list grouping shared with the Web client and the Android build (a plain script: the
// extension reads RokBotListGroups from the same module scope).
const listGroupsSource = readFileSync(new URL('../../../mac/clients/desktop/list-groups.cjs', import.meta.url), 'utf8');
// The admin page's count formatter and usage charts, shipped to the settings (Usage section).
const publicFile = name => readFileSync(new URL(`../../../host/server/public/${name}`, import.meta.url), 'utf8');
const usageFormat = () => publicFile('usage-format.js');
// rok-usage-charts.js: usage-charts.js importing the renderer's copy of the formatter, with
// usage-charts.css as a string (the admin page links it; the settings add it in a <style>).
export function usageCharts() {
  const source = publicFile('usage-charts.js'), from = "from './usage-format.js';";
  if (source.split(from).length !== 2) throw new Error('usage-charts.js must import usage-format.js once');
  return source.replace(from, "from './rok-usage-format.js';") + `\nexport const ROK_USAGE_CHART_CSS = ${JSON.stringify(publicFile('usage-charts.css'))};\n`;
}
// rok-usage-dashboard.js: usage-dashboard.js importing the renderer's copies of both, with
// usage-dashboard.css as a string.
export function usageDashboard() {
  let source = publicFile('usage-dashboard.js');
  for (const [from, to] of [["from './usage-format.js';", "from './rok-usage-format.js';"], ["from './usage-charts.js';", "from './rok-usage-charts.js';"]]) {
    if (source.split(from).length !== 2) throw new Error(`usage-dashboard.js must import ${from} once`);
    source = source.replace(from, to);
  }
  return source + `\nexport const ROK_USAGE_DASHBOARD_CSS = ${JSON.stringify(publicFile('usage-dashboard.css'))};\n`;
}
const USAGE_FORMAT = "import { formatCount as rokFormatCount, formatExactCount as rokFormatExactCount, withRequestUnit as rokWithRequestUnit } from './rok-usage-format.js';\n"
  + "import { usageView as rokUsageView, attachUsageTooltip as rokAttachUsageTooltip, ROK_USAGE_CHART_CSS } from './rok-usage-charts.js';\n"
  + "import { mountUsageDashboard as rokMountUsageDashboard, ROK_USAGE_DASHBOARD_CSS } from './rok-usage-dashboard.js';\n";
const asset = name => `dist/renderer/assets/${name}`;
const edit = (name, edits) => ({ path: asset(name), source: asset(name), edits });
const I18N = "import { grokText } from './grok-local-i18n.js';\n";

export const TARGETS = Object.freeze({
  windows: Object.freeze({
    target: 'windows',
    version: '1.7.0',
    architecture: 'x64',
    label: 'Windows x64',
    recipesRelativeDir: 'windows/patchers/desktop/recipes',
    cacheRelativeDir: 'windows/.cache',
    archive: Object.freeze({
      url: 'https://downloads.cursor.com/grokbot/stable/win32-x64/1.7.0/Grok_Bot_1.7.0_Setup.exe',
      bytes: 129380208,
      sha256: '731ccbc68698c620ac89db8513d7b1a385a8fe3521978b03092050241e79f314',
    }),
    payload: Object.freeze({
      name: 'app-64.7z',
      bytes: 128455155,
      sha256: 'e63b1d6e1af4f004f87b613f90fb2182cb581160c4cd663661bc42068a88ee19',
    }),
    asarSha256: '9111147c28d47a1bb83672fc2dca22224d9d144f3ee763648aa57a5d240a9f5f',
    asarHeaderSha256: 'da1bc449a89c94951562bb585a12a2f9aedfaf7ea221f8a0d4eff0874cd60ed',
    chunks: Object.freeze({
      sentrySdk: 'chunk-sentry-sdk-BCaMIde5.js',
      eagerCommon: 'index.eager-common-Cl8fOArH.js',
      eagerPlatform: 'index.eager-platform-DsZQjJbR.js',
      connectedApps: 'chunk-view-Df5RaDC4.js',
      connectedAppsEmpty: 'chunk-view-CuUq72zW.js',
      library: 'chunk-bot-store-files-library-CWuL-ZPq.js',
      generalPane: 'chunk-general-pane-WEnSpiwZ.js',
      computerView: 'chunk-view-BK1Iwxgj.js',
      updateView: 'chunk-view-CA585xtH.js',
      marketplaceModel: 'chunk-marketplace-browse-model-CDmOB2L5.js',
      pluginDetail: 'chunk-plugin-detail-view-BrhrPQf7.js',
      eagerApp: 'index.eager-app-BDcuaw5P.js',
    }),
  }),
  mac: Object.freeze({
    target: 'mac',
    version: '1.7.0',
    bundleId: 'com.anysphere.sand',
    architecture: 'arm64',
    label: 'macOS arm64',
    recipesRelativeDir: 'mac/patchers/desktop/recipes',
    cacheRelativeDir: 'mac/.cache',
    archive: Object.freeze({
      url: 'https://downloads.cursor.com/grokbot/stable/darwin-arm64/1.7.0/Grok_Bot_1.7.0.dmg',
      bytes: 162718457,
      sha256: '97ad6b12e594c699dfdeb6135f338dac28f552586313fe0a7695aaf3476a9beb',
    }),
    asarSha256: '165c6db066b5ea19996887a8cd5ea3a5bf04c12ef07bfecedf82c21e8e4001be',
    asarHeaderSha256: '70c118c546b6148ff040bc21bf697959af05c29d387364185c0f2eb29407d54a',
    frameworkSha256: '62e2e0349138ba0f49d18eeefc9abba2239cc57671975f0b97dde40bbc0480e1',
    chunks: Object.freeze({
      sentrySdk: 'chunk-sentry-sdk-71REnhTZ.js',
      eagerCommon: 'index.eager-common-Cl8fOArH.js',
      eagerPlatform: 'index.eager-platform-BzgQlsSl.js',
      connectedApps: 'chunk-view-BvooWOY5.js',
      connectedAppsEmpty: 'chunk-view-BlO1IQoA.js',
      library: 'chunk-bot-store-files-library-CRUGsnMS.js',
      generalPane: 'chunk-general-pane-C7VtBstt.js',
      computerView: 'chunk-view-BxLgpU7p.js',
      updateView: 'chunk-view-Bx-Tfdwg.js',
      marketplaceModel: 'chunk-marketplace-browse-model-Cm0SDl0Z.js',
      pluginDetail: 'chunk-plugin-detail-view--YADDgyq.js',
      eagerApp: 'index.eager-app-B9trsgip.js',
    }),
  }),
  'linux-x64': Object.freeze({
    target: 'linux-x64',
    version: '1.7.0',
    architecture: 'x64',
    debArchitecture: 'amd64',
    label: 'Linux x64',
    recipesRelativeDir: 'linux/patchers/desktop/x64/recipes',
    cacheRelativeDir: 'linux/.cache',
    archive: Object.freeze({
      url: 'https://downloads.cursor.com/grokbot/stable/6a60430c0dc190e5160df6a7fc69e7d674205e1f/linux/x64/grok-bot_1.7.0_amd64.deb',
      bytes: 119179568,
      sha256: '4d5099f89b5d2a0c3a220869c6e85f6d0af093773a848229a1537b51f212b539',
    }),
    asarSha256: '0c624808c9c85a05dd175a52e700694fd178de151d6d7d0af54e36ce770f50d8',
    asarHeaderSha256: '99a2da77bd70e73e949a703546bf7d44cb2cec7fbdcaf1af762cbb4b04e41271',
    chunks: Object.freeze({
      sentrySdk: 'chunk-sentry-sdk-71REnhTZ.js',
      eagerCommon: 'index.eager-common-Cl8fOArH.js',
      eagerPlatform: 'index.eager-platform-BzgQlsSl.js',
      connectedApps: 'chunk-view-D8T1Bjw3.js',
      connectedAppsEmpty: 'chunk-view-B4_T_1fM.js',
      library: 'chunk-bot-store-files-library-BRGhC_cy.js',
      generalPane: 'chunk-general-pane-BoCikm40.js',
      computerView: 'chunk-view-GWu3KChQ.js',
      updateView: 'chunk-view-DCIXCL_X.js',
      marketplaceModel: 'chunk-marketplace-browse-model-Bm1D11ZU.js',
      pluginDetail: 'chunk-plugin-detail-view-W0QAlepd.js',
      eagerApp: 'index.eager-app-HPTOEUpe.js',
    }),
  }),
  'linux-arm64': Object.freeze({
    target: 'linux-arm64',
    version: '1.7.0',
    architecture: 'arm64',
    debArchitecture: 'arm64',
    label: 'Linux arm64',
    recipesRelativeDir: 'linux/patchers/desktop/arm64/recipes',
    cacheRelativeDir: 'linux/.cache',
    archive: Object.freeze({
      url: 'https://downloads.cursor.com/grokbot/stable/6a60430c0dc190e5160df6a7fc69e7d674205e1f/linux/arm64/grok-bot_1.7.0_arm64.deb',
      bytes: 115207376,
      sha256: '5728317649730dc2baa5176872b2742a5af61bdb3f4256fda1438c685be46095',
    }),
    asarSha256: 'aa926ac470a4631fe7605b642772bf7f6b768695ef4e3e730a732734f87500ae',
    asarHeaderSha256: '41fe4aeab01211a051d0558067cce0c142cdb734707a0701ff2e140de3e933f1',
    chunks: Object.freeze({
      sentrySdk: 'chunk-sentry-sdk-71REnhTZ.js',
      eagerCommon: 'index.eager-common-Cl8fOArH.js',
      eagerPlatform: 'index.eager-platform-BzgQlsSl.js',
      connectedApps: 'chunk-view-DZ_3nwFN.js',
      connectedAppsEmpty: 'chunk-view-jamZK91X.js',
      library: 'chunk-bot-store-files-library-DaqAOZqP.js',
      generalPane: 'chunk-general-pane-kzBqK-u1.js',
      computerView: 'chunk-view-CFgfXoJ9.js',
      updateView: 'chunk-view-CwGoxF7_.js',
      marketplaceModel: 'chunk-marketplace-browse-model-N8BWATwI.js',
      pluginDetail: 'chunk-plugin-detail-view-CvbhkGpL.js',
      eagerApp: 'index.eager-app-Qlmhck6w.js',
    }),
  }),
});

export function targetMeta(target = 'windows') {
  const meta = TARGETS[target];
  if (!meta) throw new Error(`Unsupported recipe target: ${target}`);
  return meta;
}

// The local-exec daemon of each official build this repository patches: 1.7.0 (spec targets)
// and the retained 1.3.0, 1.2.3, and 0.71.2 recipes (build-retained-local-exec.mjs). `tail` is the
// daemon's own start-up, replaced by the extension and the exports the local client uses.
//
// The official path resolver (1.7.0 TS, 1.3.0 j4, 1.2.3 f4, 0.71.2 X8) refuses every path outside the
// local-exec workspace ("Path is outside the allowed local-exec root and was refused"). Read,
// ls and download (CopyToBox) use rokbotLocalReadPath instead: anywhere on the computer except
// a fixed deny list of credential stores (extensions/local-exec-transfer.js). Upload
// (CopyFromBox) keeps the original resolver, with a refusal that names the workspace. Shell is
// not affected: it only resolves a working directory. Every call site runs after
// isLocalUseBlocked (approval or auto-review).
const readSide = (resolver, anchors) => anchors.map(anchor => [anchor, anchor.replace(`await ${resolver}(`, 'await rokbotLocalReadPath(')]);
const refusals = (error, requested, root) => [
  [`throw new ${error}(\`Path is outside the allowed local-exec root and was refused: \${${requested}}\`)`, `throw new ${error}(rokbotLocalWriteRefusal(${requested},${root}))`],
  [`throw new ${error}(\`Path resolves through a symlink to outside the allowed local-exec root and was refused: \${${requested}}\`)`, `throw new ${error}(rokbotLocalWriteRefusal(${requested},${root},!0))`],
];
export const LOCAL_EXEC_DAEMON = Object.freeze({
  '1.7.0': Object.freeze({
    reads: readSide('TS', ['let g=await TS({root:r,path:h.path});h.path=g;', '(h.path=await TS({root:r,path:h.path}),await d.execute(p,h))',
      'async download(e,t){let n=await TS({root:this.root,path:t})']),
    refusals: refusals('lA', 't', 'e'),
    tail: ['Xrr().catch(r=>{let e=r instanceof Error?r:new Error(String(r));process.stderr.write(`[sand-local-exec-daemon] fatal:',
      'finally(()=>process.exit(1))});'],
    exports: 'module.exports={Provider:rokbotEnhanceLocalExecProvider(TA),ComputerUse:AA,findComputerHelper:Hc,decideLocalUse:IX,isLocalUseBlocked:ixe,retireApproval:sxe,parseApproval:Jmt};',
  }),
  '1.3.0': Object.freeze({
    reads: readSide('j4', ['let g=await j4({root:r,path:h.path});h.path=g;', '(h.path=await j4({root:r,path:h.path}),await d.execute(p,h))',
      'async download(e,t){let n=await j4({root:this.root,path:t})']),
    refusals: refusals('Bx', 't', 'e'),
    tail: ['pZt().catch(r=>{let e=r instanceof Error?r:new Error(String(r));process.stderr.write(`[sand-local-exec-daemon] fatal:',
      'finally(()=>process.exit(1))});'],
    exports: 'module.exports={Provider:rokbotEnhanceLocalExecProvider(Xx),ComputerUse:Zx,findComputerHelper:QUe,decideLocalUse:jK,isLocalUseBlocked:gEe,retireApproval:mEe,parseApproval:Uft};',
  }),
  '1.2.3': Object.freeze({
    reads: readSide('f4', ['let g=await f4({root:r,path:h.path});h.path=g;', '(h.path=await f4({root:r,path:h.path}),await d.execute(p,h))',
      'async download(e,t){let n=await f4({root:this.root,path:t})']),
    refusals: refusals('Mw', 't', 'e'),
    tail: ['$Ht().catch(r=>{let e=r instanceof Error?r:new Error(String(r));process.stderr.write(`[sand-local-exec-daemon] fatal:',
      'finally(()=>process.exit(1))});'],
    exports: 'module.exports={Provider:rokbotEnhanceLocalExecProvider(Xw),ComputerUse:Zw,findComputerHelper:tDe,decideLocalUse:jW,isLocalUseBlocked:p9e,retireApproval:d9e,parseApproval:Rct};',
  }),
  '0.71.2': Object.freeze({
    reads: readSide('X8', ['let h=await X8({root:t,path:m.path}),g=await ihe(h);', '(await X8({root:t,path:m.path}),await d.execute(p,m))',
      'async download(e,r){let n=await X8({root:this.root,path:r})']),
    refusals: refusals('eN', 'r', 'e'),
    tail: ['n7r().catch(t=>{let e=t instanceof Error?t:new Error(String(t));process.stderr.write(`[sand-local-exec-daemon] fatal:',
      'finally(()=>process.exit(1))})'],
    exports: 'module.exports={Provider:rokbotEnhanceLocalExecProvider(oN),ComputerUse:sN,findComputerHelper:p6,decideLocalUse:qQ,isLocalUseBlocked:yTe,retireApproval:_Te,parseApproval:Ybt}',
  }),
});

export function localExecDaemonEntry(version) {
  const daemon = LOCAL_EXEC_DAEMON[version];
  if (!daemon) throw new Error(`No local-exec daemon anchors for ${version}`);
  return {
    path: 'dist/local-exec-daemon/main.cjs', source: 'dist/local-exec-daemon/main.cjs',
    edits: [
      ...[...daemon.reads, ...daemon.refusals].map(([anchor, text]) => ({ replace: anchor, text })),
      { removeThrough: daemon.tail, text: `${extension('local-exec-transfer.js')}\n${daemon.exports}` },
    ],
  };
}

// The Bot office (extensions/office.js) ships in these clients only, for now.
export const OFFICE_TARGETS = Object.freeze(['windows', 'mac']);

export function specForTarget(target = 'windows') {
  const { chunks } = targetMeta(target);
  const office = OFFICE_TARGETS.includes(target);
  const coordinatorEntry = target === 'mac'
    ? {
        path: 'dist/node-agent-coordinator/local-browser.cjs', source: 'dist/node-agent-coordinator/main.cjs',
        edits: [
          { cutFrom: 'fDe().catch(n=>{process.stderr.write(`node-agent-coordinator: composition failure:',
            text: '\nmodule.exports={passkeyProvider:f8,signer:_6,findSigner:E6,relyingParty:g8,interval:di,reconnect:mDe,deadline:mt,watchdog:xo,delivery:tn,expiry:_a};\n' },
        ],
      }
    : {
        path: 'dist/node-agent-coordinator/local-browser.cjs', source: 'dist/node-agent-coordinator/main.cjs',
        edits: [
          { cutFrom: 'mDe().catch(n=>{process.stderr.write(`node-agent-coordinator: composition failure:',
            text: '\nmodule.exports={passkeyProvider:m5,signer:_6,findSigner:E6,relyingParty:g5,interval:di,reconnect:fDe,deadline:ft,watchdog:xo,delivery:tn,expiry:_a};\n' },
        ],
      };

  return [
    // The local client (mac/clients/desktop) reuses a few original main-process modules. Each
    // copy stops before the original entry point runs and exports what the client needs.
    {
      path: 'dist/electron-main/local-browser.cjs', source: 'dist/electron-main/main-app.cjs',
      edits: [
        { prepend: 'require("./local-shared.cjs");\n' },
        { cutFrom: 'var jKt=_(Cf()),qKt=_(uKt()),Re=(0,HKt.readMainCoreHandoff)();',
          text: '\nmodule.exports={requestPasskey:SQe,requestPin:_Qe,updatePasskey:$wn,finishPasskey:Vwn};\n' },
      ],
    },
    {
      path: 'dist/electron-main/local-shared.cjs', source: 'dist/electron-main/main-core.cjs',
      edits: [
        { cutFrom: 'K3({killSwitch:process.env.CURSOR_DISABLE_HALF_OPEN_ASYNC_ITERATOR_FIX});var dz=rhe(),IUe=Y3({scope:"sand-desktop"});',
          text: '\nmodule.exports={activateLocale:Xu};\n' },
      ],
    },
    localExecDaemonEntry(targetMeta(target).version),
    coordinatorEntry,

    { path: asset('grok-local-i18n.js'), source: null, edits: [{ append: extension('grok-local-i18n.js') }] },
    { path: asset('rok-usage-format.js'), source: null, edits: [{ append: usageFormat() }] },
    { path: asset('rok-usage-charts.js'), source: null, edits: [{ append: usageCharts() }] },
    { path: asset('rok-usage-dashboard.js'), source: null, edits: [{ append: usageDashboard() }] },
    ...(office ? [{ path: asset('rok-office-engine.js'), source: null, edits: [{ append: extension('office-engine.js') }] }] : []),

    // No crash reports leave the local client; realtime voice calls go to the Host relay
    // (host/server/voice-session.mjs) and play through a native-rate AudioContext.
    edit(chunks.sentrySdk, [
      { replaceAll: 'const noop=()=>{};export function initSandSentrySdk(){return{captureException:noop,captureMessage:noop,setTag:noop,withScope:noop}}' },
    ]),
    edit(chunks.eagerCommon, [
      { insertBefore: 'if(km(e[0])){if(wm.size===0)Dm({kind:`exception`,args:e})', text: 'return;' },
      { insertBefore: 'if(wm.size===0)Dm({kind:`message`,args:e})', text: 'return;' },
      { replace: '_e=async(t,n)=>{t.runBy!==`xai`&&await e.source.setVoiceCallPresence({id:t.agentId,callId:t.callId,isOnTheLine:n,acceptsOverheard:t.acceptsOverheard})}',
        text: '_e=async(t,n)=>Promise.resolve()' },
      { insertAfter: 'Me=async(t,n,r,i,a)=>{if(!Q.canHangUp(t.phase))return;', text: 'n===`hung-up`&&t.session?.localVoiceEndCall?.();' },
      { replace: 'w=e=>!e.didConnect||e.runBy===`xai`?null:(e.journalLine??=', text: 'w=e=>!0?null:(e.journalLine??=' },
      { insertBefore: 'let n=y();if(n===null||n.phase===`ending`||n.runBy===`xai`||n.agentId!==t.agentId||n.callId!==t.callId', text: 'return;' },
      { insertBefore: 'let i=y();if(i===null||!Q.isCallerOnTheLine(i.phase)||i.runBy===`xai`||i.agentId!==t||n!==i.thread.sessionId)return;Pe(i,r);', text: 'return;' },
      // Turning realtime voice off in Settings ends the current call.
      { insertAfter: 'Re=e.transcript.observeEntriesFeed({onAppended:Ie,onBaseline:Le,onFetched:({agentId:e,sessionId:t,read:n})=>Le({agentId:e,sessionId:t,entries:n})})',
        text: ',grokVoicePreferenceRelease=window.localBot.onVoicePreferenceChanged(enabled=>{enabled||void de()})' },
      { replace: 'dispose(){Re();', text: 'dispose(){grokVoicePreferenceRelease(),Re();' },
      // The local client mints a short-lived ticket for this Host; only that address is dialable.
      { replace: 'let i=await t.desktop.mintVoiceCallCredential(e);',
        text: 'let i=await window.localBot.mintVoiceCredential(this.dial.agentId);grokVoiceEndpoint=i.ok?i.credential.websocketUrl:null;' },
      { replace: 'function LZ(e){return FZ(e.desktop,PZ(e))}',
        text: 'function LZ(e){return{session:async()=>({instructions:``,tools:[],hasOverheard:!1,greeting:{direction:``,withLandedWork:``}}),callTool:async()=>{throw Error(`Voice tools are managed by the Host`)}}}' },
      { replace: ',j$=class e{static DIALABLE_ORIGIN=`wss://api.x.ai/`;static isDialableURL(t){return t.startsWith(e.DIALABLE_ORIGIN)}',
        text: ';let grokVoiceEndpoint=null;var j$=class e{static isDialableURL(t){return typeof t==`string`&&t===grokVoiceEndpoint}' },
      // Play speech directly to native hardware-rate AudioContext.destination (Chromium wide AEC
      // handles echo cancellation without a 24 kHz MediaStreamAudioDestination -> AudioElement hop),
      // and notify the Host on playback.done & session.close.
      { replace: 'let s=r.createMediaStreamDestination(),c=new e(r,a,o,s,t);return c.hold(n,i),',
        text: 'let p=new AudioContext,s=p.createMediaStreamDestination(),c=new e(r,a,o,s,t);return c.playContext=p,c.hold(n,i),' },
      { replace: 'schedule(e,t){if(e.length===0)return null;let n=this.context.createBuffer(1,e.length,F$);n.copyToChannel(e,0);let r=this.context.createBufferSource();r.buffer=n,r.connect(this.context.destination),r.connect(this.speakerTap);let i=Math.max(this.context.currentTime,this.playbackCursor);return r.start(i),this.scheduledSpeech.add(r),this.playbackCursor=i+n.duration,t!==void 0&&t.itemId!==null&&this.items.schedule(r,{itemId:t.itemId,startsAt:i,endsAt:this.playbackCursor}),r.onended=()=>{this.scheduledSpeech.delete(r),this.items.rendered(r),t?.onRendered?.(),this.scheduledSpeech.size>0||(this.speakingSpans.clear(),this.speechEnded())},{startsAt:i,endsAt:this.playbackCursor}}',
        text: 'schedule(e,t){if(e.length===0)return null;let p=this.playContext??this.context;p.state===`suspended`&&void p.resume().catch(()=>{});let n=p.createBuffer(1,e.length,F$);n.copyToChannel(e,0);let r=p.createBufferSource();r.buffer=n,r.connect(p.destination),r.connect(this.speakerTap);let c=p.currentTime,i=this.playbackCursor>c?this.playbackCursor:c+.05;return r.start(i),this.scheduledSpeech.add(r),this.playbackCursor=i+n.duration,t!==void 0&&t.itemId!==null&&this.items.schedule(r,{itemId:t.itemId,startsAt:i,endsAt:this.playbackCursor}),r.onended=()=>{r.disconnect(),this.scheduledSpeech.delete(r),this.items.rendered(r),t?.onRendered?.(),this.scheduledSpeech.size>0||(this.speakingSpans.clear(),this.speechEnded())},{startsAt:i,endsAt:this.playbackCursor}}' },
      { replace: 'unheardSpeech(){let e=this.context.currentTime,t=[];',
        text: 'unheardSpeech(){let e=(this.playContext??this.context).currentTime,t=[];' },
      { replace: 'this.captureSink.disconnect(),this.speakerTap.disconnect(),',
        text: 'this.captureSink.disconnect(),this.speakerTap.disconnect(),this.playContext?.close(),' },
      { replace: 'responseHeard=[];socket;router;responses;', text: 'responseHeard=[];localVoiceHeard=new Set;localVoiceGeneration=0;socket;router;responses;' },
      { replace: 'onCallerInterrupted:()=>{this.cancelUserFirstOpen(),', text: 'onCallerInterrupted:()=>{this.localVoiceGeneration++,this.localVoiceHeard.clear(),this.cancelUserFirstOpen(),' },
      { replace: 'onAssistantResponseEnded:e=>{this.sendTruncations(', text: 'onAssistantResponseEnded:e=>{e||void this.localVoicePlaybackDone(),this.sendTruncations(' },
      { replace: 't.speak(e,this.responses.speaksForNudgeId,n),this.args.handlers.onAudioReceived?.()',
        text: 't.speak(e,this.responses.speaksForNudgeId,n),e.itemId!==null&&this.localVoiceHeard.add(e.itemId),this.args.handlers.onAudioReceived?.()' },
      { insertAfter: 'thisResponseHasBeenHeard(){for(let e of this.responseHeard.splice(0))e()}',
        text: 'async localVoicePlaybackDone(){let items=[...this.localVoiceHeard],generation=this.localVoiceGeneration,audio=this.audio;if(audio===null||items.length===0)return;try{await audio.whenScheduledSpeechEnds()}catch{return}if(this.phase.kind!==`live`||generation!==this.localVoiceGeneration||this.router.callerIsSpeaking||this.socketSilentlyDiscardsFrames())return;for(let item_id of items)this.socket.send(JSON.stringify({type:`response.playback.done`,item_id}));this.localVoiceHeard.clear()}localVoiceEndCall(){this.socketSilentlyDiscardsFrames()||this.socket.send(JSON.stringify({type:`session.close`}))}' },
      { replace: 't.kind===`event`&&this.router.route(t.event)',
        text: 't.kind===`event`&&((t.event.type===`response.created`||t.event.type===`response.cancelled`)&&(this.localVoiceGeneration++,this.localVoiceHeard.clear()),this.router.route(t.event))' },
      { replace: 'openAfterUserFirstGrace(){let e=this.pendingConnectGreeting;e!==null&&(this.pendingConnectGreeting=null,this.responses.greet(e))}',
        text: 'openAfterUserFirstGrace(){this.cancelUserFirstOpen()}' },
      { replace: 'resumption:{enabled:!0}', text: 'resumption:{enabled:!1}' },
    ]),
    edit(chunks.eagerPlatform, [
      // No Sentry boot loader.
      { insertAfter: 'function Wgt(e,t,n=Ugt){', text: 'return{load:async()=>{},setTag:()=>{}};' },
      // Multi-select batch image download hooks (store registered by eagerApp's batch-image-download.js).
      { replace: 'resolveMedia:(t,n)=>e.desktop.resolveAttachmentMedia({...t,viewSlot:e.accountSlot},n)',
        text: 'resolveMedia:(t,n)=>(globalThis.__rokTrackResolvedMedia??((_,p)=>p))(t,e.desktop.resolveAttachmentMedia({...t,viewSlot:e.accountSlot},n))' },
      { replace: 'await e.desktop.setViewingAgent({agentId:r,',
        text: 'globalThis.__rokSetActiveAgentId?.(r),await e.desktop.setViewingAgent({agentId:r,' },
      // Generated list-arrangement groups are synthetic sidebar sections.
      { replace: 'isSynthetic:e.id===hO,', text: 'isSynthetic:e.id===hO||String(e.id||``).startsWith(`rokbot:`),' },
      // Bot avatar style: RokBot dynamic styles by default, with user-selectable style including official.
      { replace: 'function XW(e){XW.d=2307;',
        text: 'function XW(e){return RokUseAvatarStyle()===`official`?(0,G.jsx)(XW_orig,e):(0,G.jsx)(RokGrokBotMark,e)}function XW_orig(e){XW_orig.d=2307;' },
      { replace: 'function ZW(e){ZW.d=2308;',
        text: 'function ZW(e){return RokUseAvatarStyle()===`official`?(0,G.jsx)(ZW_orig,e):(0,G.jsx)(RokGrokBotMarkMirror,e)}function ZW_orig(e){ZW_orig.d=2308;' },
      // Canonical RokBot settings deep-link anchors & usage tab remapping.
      { replace: '[`usage`,`usage`],', text: '[`usage`,`general`],' },
      { replace: '[`usage-and-billing`,`usage`],', text: '[`usage-and-billing`,`general`],' },
      { replace: '...Eb.map(e=>[e,`usage`]),[`manage-plan`,`usage`],[`personal-usage`,`usage`],[`usage-breakdown`,`usage`],',
        text: '...Eb.map(e=>[e,`general`]),[`manage-plan`,`usage`],[`personal-usage`,`general`],[`usage-breakdown`,`general`],' },
      { replace: '[`import-memory`,`general`],[`selfie`,`general`]]',
        text: '[`import-memory`,`general`],[`selfie`,`general`],[`input-suggestions`,`general`],[`proactive-interaction`,`general`],[`migrate`,`general`],[`about`,`updates`],[`avatar-style`,`general`],[`list-arrangement`,`general`],[`voice`,`general`],[`connection`,`general`],[`remote-desktop`,`computer`],[`rokbot-updates`,`updates`],[`rokbot-about`,`updates`]' + (office ? ',[`features`,`general`]' : '') + ']' },
      { append: extension('avatar-style.js') },
    ]),

    // Connected apps: only apps the Host can serve, a local empty state and the Host's share link.
    edit(chunks.connectedApps, [
      { replace: 'l=i?n.filter(sl):n;', text: 'l=n.filter(sl);' },
      { replace: 'onSelect:()=>b(Ln(O)),children:P', text: 'onSelect:()=>b(i.shareUrl),children:P' },
    ]),
    edit(chunks.connectedAppsEmpty, [
      { prepend: I18N },
      { replace: 'a=i({id:`kxskKD`})', text: 'a=grokText(`暂无连接应用`,`No connected apps`)' },
    ]),

    // Bot library: the Host accepts 20 MiB per file, 100 files and 100 MiB per Bot. Host Bots
    // keep one shared library and no per-user store; files can be picked as well as dropped.
    edit(chunks.library, [
      { prepend: `${I18N}import { Uh as GrokButton } from './${chunks.eagerPlatform}';\n` },
      { replace: 'ae=26214400,A=1073741824', text: 'ae=20971520,A=104857600' },
      { replace: 'e.sizeBytes>26214400?{kind:`too-large`}:t.fileCount>=200?{kind:`too-many-files`}:t.totalBytes+e.sizeBytes>1073741824?',
        text: 'e.sizeBytes>20971520?{kind:`too-large`}:t.fileCount>=100?{kind:`too-many-files`}:t.totalBytes+e.sizeBytes>104857600?' },
      { replace: 'values:{limit:200,names:t}', text: 'values:{limit:100,names:t}' },
      { replace: 'let he;return t[57]!==J||t[58]!==$?(he=(0,V.jsxs)(V.Fragment,{children:[J,$]}),t[57]=J,t[58]=$,t[59]=he):he=t[59],he}',
        text: 'return(0,V.jsxs)(V.Fragment,{children:[A?(0,V.jsx)(GrokLibraryUpload,{upload:N,disabled:P}):null,$]})}' },
      { append: extension('library.js') },
    ]),

    // Settings > General: the account card shows this Host and opens the connection dialog;
    // model configuration & realtime voice are local settings; the Host's token usage per model;
    // no security key proxy (drop E=ba, keep D=bo).
    edit(chunks.generalPane, [
      { prepend: I18N },
      { prepend: USAGE_FORMAT },
      { replace: '(W=(0,$.jsx)(`span`,{className:U,children:F}),',
        text: '(W=typeof F==`string`?(0,$.jsx)(GrokAccountName,{className:U,name:F,onCommit:name=>i.updateName(name)}):(0,$.jsx)(`span`,{className:U,children:F}),' },
      { replace: '(ie=(0,$.jsx)(`span`,{className:G,children:A}),', text: '(ie=(0,$.jsx)(`span`,{className:G,children:(0,$.jsx)(GrokAccountHost,{})}),' },
      { replace: '(se=M?(0,$.jsx)(J,{disabled:R,onClick:a?()=>void i.cancelLoginFlight():()=>void u(),size:`md`,style:vr.actionWeakBorder,variant:`secondary`,children:a?(0,$.jsx)(n,{id:`dEgA5A`}):(0,$.jsx)(n,{id:`MPPZ54`})}):null,',
        text: '(se=(0,$.jsx)(GrokHostConnection,{}),' },
      // Notification sounds are a development-only section upstream; show it without DEV markers.
      { replace: ':(n=t?(0,$.jsx)($i,{}):null,', text: ':(n=(0,$.jsx)($i,{}),' },
      { replace: '(p=(0,$.jsx)(Oe,{children:f}),', text: '(p=f,' },
      { replace: 'label:Pe(n({id:`EJ5f2m`}))', text: 'label:n({id:`EJ5f2m`})' },
      { replace: '"aria-label":Pe(n({id:`FK/hQQ`}))', text: '"aria-label":n({id:`FK/hQQ`})' },
      // Auto-review: a short description, and no team-rule hints.
      { replace: '(y=s(d==null?{id:`De8ppO`}:{id:`QqKsGg`}),', text: '(y=d==null?grokText(`运行操作前检查，需要时询问。`,`Review actions and ask when needed.`):s({id:`QqKsGg`}),' },
      { replace: '(0,$.jsx)(Kn,{children:(0,$.jsx)(n,{id:`NFRGrQ`})})', text: 'null' },
      { replace: '(0,$.jsx)(yt,{as:`span`,color:`tertiary`,level:`sm`,children:v})]}):null', text: 'null]}):null' },
      { replace: 'children:[f,h,g,_,C,v,y,b,x,S,n,w,T,E,D,O,k]',
        text: 'children:[f,h,(0,$.jsx)(RokAvatarStyleSettings,{}),(0,$.jsx)(RokListArrangementSettings,{}),' + (office ? '(0,$.jsx)(RokFeatureSettings,{}),' : '') + '(0,$.jsx)(RokModelSettings,{}),(0,$.jsx)(RokUsageSettings,{}),(0,$.jsx)(GrokRealtimeVoiceSettings,{}),g,_,C,v,y,b,x,S,n,w,T,D,O,k]' },
      { append: extension('general-pane.js') },
      ...(office ? [{ append: extension('feature-settings.js') }] : []),
    ]),

    // Settings > Computer: the Host manages the Bot's computer; this computer's access stays.
    edit(chunks.computerView, [
      { prepend: I18N },
      { replace: '(0,Q.jsxs)(`div`,{...n,children:[i,a,o,s]})', text: '(0,Q.jsxs)(`div`,{...n,children:[(0,Q.jsx)(GrokRemoteDesktop,{}),i,a,o]})' },
      { append: extension('computer-view.js') },
    ]),

    // Settings > Updates: RokBot 1.7.0 local version card (hooked by update-config.mjs & renderer-patches.mjs).
    edit(chunks.updateView, [
      { prepend: I18N },
      { replace: '(t=(0,E.jsx)(a,{children:(0,E.jsx)(P,{})}),', text: '(t=(0,E.jsx)(a,{children:(0,E.jsx)(GrokLocalVersion,{})}),' },
      { append: extension('update-view.js') },
    ]),

    // Marketplace: apps the Host provides form their own category without public links.
    edit(chunks.marketplaceModel, [
      { replace: 'var d=[`credentials`,', text: 'var d=[`host`,`credentials`,' },
      { replace: 'f={LOGIN_AND_CREDENTIAL_MANAGEMENT:`credentials`,', text: 'f={HOST:`host`,LOGIN_AND_CREDENTIAL_MANAGEMENT:`credentials`,' },
      { replace: 'var w={credentials:{id:`D1dENt`},', text: 'var w={host:{id:`Host`,message:`Host`},credentials:{id:`D1dENt`},' },
    ]),
    edit(chunks.pluginDetail, [
      { replace: 'function Wt(e,t){if(e.marketplace?.ownership===`user`)return null;',
        text: 'function Wt(e,t){if(e.category===`Host`)return null;if(e.marketplace?.ownership===`user`)return null;' },
    ]),

    edit(chunks.eagerApp, [
      { prepend: I18N },
      { replace: 'let f;e[5]===Symbol.for(`react.memo_cache_sentinel`)?(f=(0,Q.jsx)(bFn,{}),e[5]=f):f=e[5];',
        text: 'let f=(0,Q.jsxs)(Q.Fragment,{children:[(0,Q.jsx)(bFn,{}),(0,Q.jsx)(RokNeedsModelBanner,{}),(0,Q.jsx)(RokModelConfigHost,{}),(0,Q.jsx)(RokBatchImageHost,{}),(0,Q.jsx)(RokCanvasStageHost,{})' + (office ? ',(0,Q.jsx)(RokOfficeHost,{}),(0,Q.jsx)(RokFeatureHost,{})' : '') + ']});' },
      // Canvases (extensions/canvas.js): a RokBot canvas link (`/canvas/app/<id>`) is an ordinary
      // link to the link classifier, and the link component draws it as a canvas card that opens
      // the canvas inside the app; Bot details list the Bot's canvases after its routines.
      { insertAfter: 'function CJt(e,t){', text: 'if(rokCanvasLinkId(e)!=null)return{kind:`external`};' },
      { replace: 'function NJ(e){NJ.d=4159024983;', text: 'function NJ(e){return rokCanvasLinkId(e.href)!=null?(0,Q.jsx)(RokCanvasLinkCard,e):(0,Q.jsx)(NJ_orig,e)}function NJ_orig(e){NJ_orig.d=4159024983;' },
      { replace: 'isFeedHeld:H,upcoming:M?.upcoming}),', text: 'isFeedHeld:H,upcoming:M?.upcoming}),(0,Q.jsx)(RokBotCanvasSection,{agentId:n.id,headingId:`${yn}-canvases`}),' },
      // Multi-select batch image download: the entry sits in the chat header (only while the
      // conversation has images) and in the Media Viewer.
      { replace: '(0,fg.createPortal)((0,Q.jsxs)(Em,{appearance:g.headerAppearance,children:[Jt,Kt]}),g.actionsSlot)',
        text: '(0,fg.createPortal)((0,Q.jsxs)(Em,{appearance:g.headerAppearance,children:[Jt,(0,Q.jsx)(RokMediaViewerBatchButton,{sources:n,captions:r,embedded:!0}),Kt]}),g.actionsSlot)' },
      { replace: 'children:[Kt,(0,Q.jsx)(Wl,{"aria-label":p({id:`bpMYYF`}),className:`sand-media-viewer__close`',
        text: 'children:[(0,Q.jsx)(RokMediaViewerBatchButton,{sources:n,captions:r,embedded:!1}),Kt,(0,Q.jsx)(Wl,{"aria-label":p({id:`bpMYYF`}),className:`sand-media-viewer__close`' },
      { replace: '(Et=(0,Q.jsxs)(`div`,{...dt,children:[St,Ct,wt,Tt]}),',
        text: '(Et=(0,Q.jsxs)(`div`,{...dt,children:[(0,Q.jsx)(RokChatHeaderBatchButton,{agentId:n}),St,Ct,wt,Tt]}),' },
      { replace: 'LN={FEATURED:{id:`FkMol5`},', text: 'LN={HOST:{id:`Host`,message:`Host`},FEATURED:{id:`FkMol5`},' },
      // Account menu: connection settings instead of adding a cloud account; no mobile app offer.
      { replace: '($e=(0,Q.jsxs)(Dp.Section,{children:[Je,Ye,Qe]}),', text: '($e=(0,Q.jsxs)(Dp.Section,{children:[Ye,Qe]}),' },
      { replace: 'onSelect:Re,children:(0,Q.jsx)(Y,{id:`MPPZ54`})}):null,',
        text: 'onSelect:()=>{window.__grokLocalConnectionRequested=true;c(`general`);window.dispatchEvent(new Event(`grokbot-local:connect-request`))},children:grokText(`账户与连接`,`Account & connection`)}):null,' },
      // Signing out disconnects from the Host; nothing stays on a cloud computer.
      { replace: 'description:gi(e)===null?dr._({id:`5qRD8O`}):dr._({id:`W51kAS`})', text: 'description:``' },
      // Bot settings: title, instructions and library files are kept on the Host; the Host
      // chooses the voice, so neither the Bot nor a call offers voice settings.
      { replace: 'return t[28]!==S||t[29]!==g?(C=(0,Q.jsxs)(`div`,{...h,children:[g,S]}),t[28]=S,t[29]=g,t[30]=C):C=t[30],C}',
        text: 'return t[28]!==S||t[29]!==g?(C=(0,Q.jsxs)(`div`,{...h,children:[g,S,(0,Q.jsx)(GrokLocalSettings,{agent:n})]}),t[28]=S,t[29]=g,t[30]=C):C=t[30],C}' },
      { insertAfter: 'function L0(e){', text: 'return null;' },
      // No heap samples or idle sampling.
      { insertAfter: 'function FRn(e,t,n={}){', text: 'return()=>{};' },
      { insertAfter: 'function HRn(e,t=document){', text: 'return{sampleIdleMinutes:()=>void 0,stop:()=>{}};' },
      { append: `\nconst ROK_LIBRARY_CHUNK = './${chunks.library}';\nconst ROK_GENERAL_PANE_CHUNK = './${chunks.generalPane}';\n` },
      // Session list arrangement: "activity" ranks Bots on their last message in the four groups
      // of the Android client, Needs attention / In progress / Unread / Read
      // (extensions/list-arrangement.js). The membership rule is the Android one and lives in
      // mac/clients/desktop/list-groups.cjs, which is appended right before the extension so the
      // two lists cannot drift apart. The generated groups are sections the user cannot rename or
      // delete, and open cards also mark a row.
      { replace: 'let{visibleAgents:re,hiddenAgents:ie}=ne,ae;',
        text: 'let{visibleAgents:re,hiddenAgents:ie}=ne,ae;({visibleAgents:re,sidebarSections:A,setSectionCollapsed:P,editSections:j}=RokUseArrangedSidebar({visibleAgents:re,sidebarSections:A,setSectionCollapsed:P,editSections:j}));' + (office ? 'RokUseOfficeFeed(n,i);' : '') },
      { replace: 'function XDe(e,t){let n=null;return e.awaitingUserResponse==null?',
        text: 'function XDe(e,t){let n=null;return e.awaitingUserResponse==null&&e.pendingAction==null?' },
      // The list order button in the list header (Linux only; the other clients keep the setting in
      // Settings > General > Chat list).
      ...(office ? [] : [{ replace: ':null,m,p,f==null?(0,Q.jsx)(Ym,{content:_({id:`2hjDEV`})',
        text: ':null,(0,Q.jsx)(RokListModeButton,{}),m,p,f==null?(0,Q.jsx)(Ym,{content:_({id:`2hjDEV`})' }]),
      // A generated group has no section menu: it cannot be renamed, moved or deleted.
      { replace: 'Ae=(0,Q.jsxs)(Nm,{children:[de,ke]})', text: 'Ae=(0,Q.jsxs)(Nm,{children:[de,rokListIsGroupId(n.id)?null:ke]})' },
      // It is neither dragged (only the drag listeners are left off, so the header stays an
      // enabled fold button) nor a drop target for Bots: the order comes from the messages.
      { replace: 'let ue=o?void 0:N,de;', text: 'let ue=o||rokListIsGroupId(n.id)?void 0:N,de;' },
      { replace: 'I={id:A.dndId,data:A.payload}', text: 'I={id:A.dndId,data:A.payload,disabled:rokListIsGroupId(n.id)}' },
      // Static Bot avatars (Bv with isStatic, its default): unless the style is "official", a Bot
      // without its own picture now takes the styled mark path like the sidebar does; a
      // custom picture (dataUrl) still renders as that picture. The style hook is
      // read unconditionally at the top so the hook order never changes.
      { replace: 'function Bv(e){Bv.d=1375299093;',
        text: 'function Bv(e){let rokStyledStill=globalThis.__rokUseAvatarStyle?.()!==`official`;Bv.d=1375299093;' },
      { replace: 'if(N!=null||v&&!b){', text: 'if(N!=null||v&&!b&&!rokStyledStill){' },
      // Settings deep-link pill previews, safe descriptor fallbacks, and RokBot target opening.
      { replace: 'function rS(e){return nS(e)?tS[e]:$x[e].label}',
        text: 'function rS(e){return nS(e)?tS[e]:($x[e]?.label??rokSettingsLabelDescriptor(e))}' },
      { replace: 'function oNe(e){return nS(e)?null:$x[e].description}',
        text: 'function oNe(e){return nS(e)?null:($x[e]?.description??null)}' },
      { replace: 'function jZ(e,t,n,r){switch(e.route){case`messages`:return BCt(r);case`settings`:{',
        text: 'function jZ(e,t,n,r){switch(e.route){case`messages`:return BCt(r);case`settings`:{let rokP=rokSettingsLinkPreview(e.id,e.id,r);if(rokP!=null)return rokP;' },
      { replace: 'function _S({id:e},t,n){let r=rhe(e);return gS(hS(r,n),{focusSetting:{anchor:r,arrival:t}})}',
        text: 'function _S({id:e},t,n){let rokO=rokPrepareSettingsOpen(e,n);if(rokO!=null)return gS(rokO.tab,{focusSetting:{anchor:rokO.anchor,arrival:t}});let r=rhe(e);return gS(hS(r,n),{focusSetting:{anchor:r,arrival:t}})}' },
      { append: extension('eager-app.js') },
      { append: `\n${listGroupsSource}\n${extension('list-arrangement.js')}${office ? '' : `\n${extension('list-mode-button.js')}`}` },
      { append: extension('batch-image-download.js') },
      { append: extension('canvas.js') },
      // The Bot office (extensions/office.js, office-create.js; macOS and Windows): the header button after "+", and
      // closing the office whenever the app itself opens a conversation or the new chat composer.
      ...(office ? [
        { insertAfter: 'icon:`plus`,style:B5.newButton})})', text: ',(0,Q.jsx)(RokOfficeButton,{})' },
        // "+" and "New Bot" in its menu open the office's dialog while the office is on.
        { replace: 'icon:`plus`,onClick:()=>h(`sidebar`),style:B5.newButton', text: 'icon:`plus`,onClick:()=>rokCreateBot(()=>h(`sidebar`)),style:B5.newButton' },
        { replace: '(m=()=>n.onCreateBot(i),', text: '(m=()=>rokCreateBot(()=>n.onCreateBot(i)),' },
        { replace: '(ut=()=>{y(`workspace`),g(),lt(),fe()}', text: '(ut=()=>{rokOfficeStore().close(),y(`workspace`),g(),lt(),fe()}' },
        { insertAfter: 'closeNewChat:fe,isLauncherOpen:pe}=ce,me=f.desktopWindow,he;', text: 'RokUseOfficeYield(le);' },
        { append: extension('client-features.js') },
        { append: extension('office.js') },
        { append: extension('office-create.js') },
        { append: extension('office-closet.js') },
      ] : []),
      { append: extension('settings-links.js') },
    ]),

    // The render-trace hook installs a React DevTools stub for the vendor's render sampling.
    { path: 'dist/renderer/index.html', source: 'dist/renderer/index.html', edits: [
      { replace: '    <script src="./assets/dune-render-trace-hook-265eb7be.js"></script>\n', text: '' },
    ] },
  ];
}

export const SPEC = specForTarget('windows');
