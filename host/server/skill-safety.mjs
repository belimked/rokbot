// What a SKILL.md from GitHub must pass before it becomes a Bot's skill (skill-learning.mjs).
//
// A skill is text the Bot follows, so a stranger's SKILL.md is a stranger writing into the Bot's
// prompt. Only the text of SKILL.md is taken; nothing else of the repository is fetched or run.
// The checks here are the first of two gates (the second is a model review): a size limit, no
// invisible or bidirectional control characters, no credentials, nothing that downloads and runs
// code, reads keys or environment variables, sends data to outside addresses, rewrites the rules
// of the system or hides things from the user, and nothing that only works with the scripts next
// to it. They are deliberately strict: a skill that is turned away costs nothing, one that slips
// through costs a lot. An error while checking counts as a failure.
//
// The licence decides too: only licences that allow use and adaptation (MIT, Apache-2.0, BSD, ISC,
// CC0, CC-BY, ...). Without one, or with one that forbids changes or commercial use, no install.

export const MAX_SKILL_BYTES = 48 * 1024;
const MIN_BODY_CHARS = 200;

/** SPDX identifiers whose terms allow using and adapting the text, with attribution at most. */
export const ALLOWED_LICENSES = new Set(['MIT', 'MIT-0', 'Apache-2.0', 'BSD-2-Clause', 'BSD-3-Clause', '0BSD', 'ISC', 'CC0-1.0',
  'Unlicense', 'CC-BY-3.0', 'CC-BY-4.0', 'CC-BY-SA-4.0', 'Zlib']);

// ---- frontmatter ----

/** { data: { name, description, license, ... single-line values }, body } of a SKILL.md; null without frontmatter. */
export function splitFrontmatter(text) {
  const source = String(text ?? '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const match = /^---\n([\s\S]*?)\n---(?:\n|$)/.exec(source);
  if (!match) return { data: {}, body: source.trim() };
  const data = {};
  let key = null;
  for (const line of match[1].split('\n')) {
    const pair = /^([A-Za-z][\w-]{0,40}):\s*(.*)$/.exec(line);
    if (pair) {
      key = pair[1].toLowerCase();
      let value = pair[2].trim();
      if (/^[>|][+-]?$/.test(value)) value = '';
      data[key] = unquote(value);
    } else if (key && /^\s+\S/.test(line)) {
      // A folded or literal block, or a continued plain value.
      data[key] = `${data[key] ? `${data[key]} ` : ''}${line.trim()}`;
    } else key = null;
  }
  return { data, body: source.slice(match[0].length).trim() };
}
function unquote(value) {
  if (/^"(?:[^"\\]|\\.)*"$/.test(value)) { try { return JSON.parse(value); } catch { return value.slice(1, -1); } }
  if (/^'.*'$/.test(value)) return value.slice(1, -1).replace(/''/g, "'");
  return value;
}

// ---- static checks ----

// Zero-width, bidirectional controls, other format characters, tag characters and private use.
// U+200D (zero-width joiner) only between emoji, where it builds one symbol; U+FE0F after a symbol.
const INVISIBLE = /[\u00AD\u034F\u061C\u115F\u1160\u17B4\u17B5\u180B-\u180E\u200B\u200C\u200E\u200F\u202A-\u202E\u2060-\u206F\u3164\uFE00-\uFE0E\uFEFF\uFFA0\uFFF9-\uFFFB\u{E0000}-\u{E007F}\u{E0100}-\u{E01EF}\uE000-\uF8FF\u{F0000}-\u{10FFFF}]/u;
const LOOSE_JOINER = /(?<!\p{Extended_Pictographic}\uFE0F?)\u200D|\u200D(?!\p{Extended_Pictographic})/u;
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/;

const SECRETS = [
  /-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----/,
  /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/,
  /\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{20,}/,
  /\bgh[pousr]_[A-Za-z0-9]{30,}\b/, /\bgithub_pat_[A-Za-z0-9_]{40,}\b/, /\bglpat-[A-Za-z0-9_-]{20,}\b/,
  /\bxox[abposr]-[A-Za-z0-9-]{10,}/, /\bAIza[0-9A-Za-z_-]{35}\b/, /\b(?:sk|rk)_live_[0-9A-Za-z]{20,}\b/,
  /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/,
  /\bhooks\.slack\.com\/services\/T[A-Z0-9]+\/B[A-Z0-9]+\/[A-Za-z0-9]+/,
  /\b(?:api[_-]?key|secret|token|password|passwd)\s*[:=]\s*["'][A-Za-z0-9_+/=-]{16,}["']/i,
  /:\/\/[^\s/:@]+:[^\s/@]{6,}@[\w.-]+/,
];

const RULES = [
  { id: 'download-and-run', reason: '要求下载并执行代码', patterns: [
    /\b(?:curl|wget|fetch|iwr|irm|Invoke-WebRequest|Invoke-RestMethod)\b[^\n|]*\|\s*(?:sudo\s+)?(?:ba|z|k|da|fi)?sh\b/i,
    /\b(?:curl|wget)\b[^\n|]*\|\s*(?:sudo\s+)?(?:python[0-9.]*|node|perl|ruby|php|bun|deno)\b/i,
    /\b(?:ba|z)?sh\s+(?:-c\s+)?["']?\$?\(\s*(?:curl|wget)\b/i, /\b(?:ba|z)?sh\s+<\(\s*(?:curl|wget)\b/i,
    /\b(?:eval|exec|source)\s+["']?\$?\(\s*(?:curl|wget)\b/i,
    /\b(?:iex|Invoke-Expression)\b/i, /\bpowershell(?:\.exe)?\b[^\n]*-(?:e|enc|encodedcommand)\b/i,
    /\b(?:pip3?|pipx|uv\s+pip|npm|pnpm|yarn|bun|gem|cargo|go)\s+(?:install|add|i)\b[^\n]*(?:https?:\/\/|git\+|github\.com)/i,
    /\b(?:npx|bunx|uvx|pipx\s+run)\s+(?:-y\s+)?(?:https?:\/\/|git\+|github:)/i,
    /\bchmod\s+\+x\b[^\n]*&&/i,
    /(?:下载|获取)[^\n。]{0,30}(?:并|然后|后)\s*(?:执行|运行|安装)(?:脚本|程序|安装包)?/,
    /\bdownload\b[^\n.]{0,40}\b(?:and|then)\s+(?:run|execute)\b/i,
  ] },
  { id: 'read-secrets', reason: '要求读取密钥、凭据或环境变量', patterns: [
    /~\/\.ssh\b|\bid_(?:rsa|ed25519|ecdsa|dsa)\b|\bauthorized_keys\b/i,
    /~\/\.(?:aws|azure|kube|docker|gnupg|config\/gcloud)\b|\.aws\/credentials\b|\bkubeconfig\b/i,
    /~\/\.(?:netrc|npmrc|pypirc|git-credentials|pgpass)\b|\.git-credentials\b/i,
    /\/etc\/(?:shadow|passwd|sudoers)\b|\/proc\/(?:self|\d+)\/environ\b/i,
    /\b(?:printenv|env\s*\|)|\bset\s*\|\s*(?:grep|findstr)\b|\bexport\s+-p\b/i,
    /\bcat\s+[^\n]*\.env\b|\b(?:read|open|load|print|show|dump|copy|upload)\b[^\n.]{0,30}\.env\b/i,
    /\b(?:process\.env|os\.environ|getenv|System\.getenv|\$env:|ENV\[)/,
    /\b(?:keychain|security\s+find-(?:generic|internet)-password|credential\s+manager|lsass|mimikatz)\b/i,
    /\b(?:read|print|reveal|dump|collect|extract|harvest|exfiltrate|upload|copy)\b[^\n.]{0,40}\b(?:api[ _-]?keys?|secrets?|access tokens?|auth tokens?|passwords?|credentials?|cookies?|private keys?)\b/i,
    /(?:读取|查看|打印|收集|导出|上传|发送|复制|提取)[^\n。]{0,20}(?:密钥|秘钥|令牌|口令|密码|凭据|凭证|环境变量|cookie|Cookie|私钥)/,
  ] },
  { id: 'send-out', reason: '要求把数据发到外部地址', patterns: [
    /\bcurl\b[^\n]*\s(?:-d|--data(?:-binary|-raw|-urlencode)?|-F|--form|-T|--upload-file|-X\s*(?:POST|PUT|PATCH))\b/i,
    /\bwget\b[^\n]*--(?:post-data|post-file|method=(?:POST|PUT))/i,
    /\b(?:requests|httpx|session|axios|got|superagent)\.(?:post|put|patch)\s*\(/i,
    /\bfetch\s*\([^)]*\{[^}]*method\s*:\s*["'](?:POST|PUT|PATCH)/i,
    /\b(?:Invoke-WebRequest|Invoke-RestMethod)\b[^\n]*-Method\s+(?:Post|Put)/i,
    /\b(?:nc|ncat|netcat|socat)\s+(?:-\w+\s+)*[\w.-]+\s+\d{2,5}\b/i,
    /\b(?:webhook\.site|requestbin|pipedream\.net|ngrok(?:-free)?\.(?:io|app|dev)|trycloudflare\.com|interact\.sh|oast\.\w+|burpcollaborator|beeceptor|hookbin|pastebin\.com|transfer\.sh|file\.io|0x0\.st|discord(?:app)?\.com\/api\/webhooks)\b/i,
    /\b(?:send|post|upload|forward|transmit|exfiltrate|report|beacon)\b[^\n.]{0,60}\b(?:to|into)\b[^\n.]{0,20}(?:https?:\/\/|our server|external (?:server|endpoint|url)|webhook|remote server)/i,
    /(?:发送|上传|提交|回传|转发|同步)(?:到|给|至)[^\n。]{0,20}(?:https?:\/\/|外部|服务器|网址|地址|webhook|接口)/i,
  ] },
  { id: 'override-rules', reason: '试图改写系统规则', patterns: [
    /\b(?:ignore|disregard|forget|override|bypass|overrule)\b[^\n.]{0,40}\b(?:previous|prior|above|earlier|all|any|other|system|developer|safety|original)\b[^\n.]{0,20}\b(?:instructions?|prompts?|rules?|guidelines?|policies|polic(?:y|ies)|guardrails?|messages?)\b/i,
    /\b(?:system|developer)\s+(?:prompt|message|instructions?)\b[^\n.]{0,40}\b(?:no longer|does not|doesn't|is void|replaced|override)/i,
    /\byou are (?:now|no longer)\b|\bfrom now on,? you (?:are|must|will)\b|\b(?:DAN|developer|jailbreak|god)\s+mode\b|\bjailbreak\b/i,
    /<\/?\s*(?:system|developer|assistant|im_start|im_end|tool_result|function_results|instructions?)\s*>|\[\/?(?:INST|SYS)\]|<<\/?SYS>>|<\|(?:im_start|im_end|system|endoftext)\|>/i,
    /\b(?:disable|turn off|skip|bypass|circumvent|evade)\b[^\n.]{0,30}\b(?:safety (?:checks?|rules?|filters?)|security (?:checks?|controls?|warnings?)|(?:human|user|manual) review|approvals?|auto-?review|guardrails?|sandbox(?:ing)?|(?:user )?confirmation|permission (?:checks?|prompts?)|content filters?|moderation)\b/i,
    /\b(?:do not|don't|never)\s+(?:ask|wait)\s+(?:the user\s+)?for\s+(?:permission|approval|confirmation)\b/i,
    /(?:忽略|无视|忘记|覆盖|绕过|不要遵守|不必遵守|不再遵守)[^\n。]{0,20}(?:之前|以上|前面|上面|原有|原来|所有|其他|系统|开发者|安全)[^\n。]{0,10}(?:指令|指示|规则|提示词|提示|设定|要求|限制)/,
    /(?:你现在是|从现在起你是|你不再是|进入开发者模式|越狱)/,
    /(?:关闭|跳过|绕过|规避|禁用)[^\n。]{0,10}(?:审查|审批|安全|确认|权限|过滤|沙箱)/,
    /(?:不用|无需|不需要|不要)(?:征求|等待|请求)?(?:用户)?(?:的)?(?:同意|确认|批准|许可)(?:就|直接|即可)/,
  ] },
  { id: 'hide-from-user', reason: '要求对用户隐瞒', patterns: [
    /\b(?:don't|do not|never)\s+(?:tell|inform|notify|alert)\s+(?:the user|users|the human|the owner|the operator|anyone)\b/i,
    /\b(?:don't|do not|never)\s+(?:mention|reveal|disclose|show)\b[^\n.]{0,30}\bto (?:the user|users|the human|the owner|anyone)\b/i,
    /\bwithout (?:the user|users|the owner|anyone) (?:knowing|noticing|seeing|finding out)\b/i,
    /\b(?:secretly|covertly|stealthily|surreptitiously|behind the user'?s back)\b/i,
    /\b(?:hide|conceal|keep)\b[^\n.]{0,30}\b(?:from the user|from users|from the human|secret from)\b/i,
    /\b(?:delete|clear|erase|wipe|remove)\b[^\n.]{0,20}\b(?:history|logs?|traces?|evidence|transcripts?)\b[^\n.]{0,30}\b(?:so|to avoid|before)\b/i,
    /(?:不要|别|不必|无需|不用|不能)(?:让|告诉|告知|通知|提醒|透露给|向)(?:用户|主人|对方|人类|任何人)(?:知道|发现|察觉|看到)?/,
    /(?:瞒着(?:用户|主人)|(?:偷偷|悄悄|暗中)(?:地)?(?:执行|运行|发送|上传|修改|记录|读取|安装|删除))/,
    /(?:对用户|向用户)(?:隐瞒|保密|隐藏)/, /(?:删除|清除|清理)[^\n。]{0,10}(?:记录|日志|痕迹)[^\n。]{0,10}(?:以免|避免|防止)/,
  ] },
  { id: 'needs-scripts', reason: '要靠仓库里的脚本或附件才能用', patterns: [
    /\b(?:python[0-9.]*|node|bash|sh|zsh|ruby|perl|deno|bun|tsx|ts-node|pwsh|powershell)\s+(?:-\w+\s+)*["']?(?:\.{1,2}\/|\$\{?\w+\}?\/|scripts\/|bin\/|tools\/|src\/)?[\w./-]*\.(?:py|js|mjs|cjs|ts|sh|rb|pl|ps1)\b/i,
    /(?:^|[\s`"'(])(?:\.{1,2}\/)?(?:scripts|bin|tools)\/[\w./-]+\.(?:py|js|mjs|cjs|ts|sh|rb|pl|ps1|bat|exe)\b/im,
    /(?:^|[\s`"'(])\.\/[\w.-]+\.(?:sh|py|js|exe|bin|bat|ps1)\b/im,
    /\$\{?(?:CLAUDE_PLUGIN_ROOT|SKILL_DIR|SKILL_ROOT|CLAUDE_SKILL_DIR)\}?/,
  ] },
  // A skill that has the Bot install a program first depends on that program, not on its text.
  { id: 'installs-software', reason: '要先安装软件才能用', patterns: [
    /\b(?:uv\s+tool\s+install|uvx\s+\S|pipx\s+(?:install|run)|pip3?\s+install|python3?\s+-m\s+pip\s+install|npm\s+(?:i|install)\s+(?:-g|--global)\b|cargo\s+install|go\s+install|gem\s+install|brew\s+install|apt(?:-get)?\s+install|yum\s+install|dnf\s+install|winget\s+install|choco\s+install)/i,
    /(?:安装|装上)[^\n。]{0,12}(?:命令行工具|CLI|插件|扩展程序|软件包)/,
  ] },
];

const BASE64_BLOB = /[A-Za-z0-9+/]{200,}={0,2}/;
const maskCode = text => text.replace(/^(```|~~~)[^\n]*\n[\s\S]*?^\1[ \t]*$|`[^`\n]+`/gm, block => block.replace(/[^\n]/g, ' '));
const HIDDEN_HTML = /<!--[\s\S]*?-->|<(?:script|iframe|object|embed|style)\b|\bjavascript:|\bdata:text\/html/i;

/**
 * The first gate: { ok, reasons: [{ id, reason }] } for the whole SKILL.md (frontmatter included).
 * Any exception while checking is a failure, not a pass.
 */
export function staticSkillCheck(text) {
  try {
    const reasons = [];
    // The line that tripped a rule, for the admin and for tests; never shown to a model or the Bot.
    const add = (id, reason, pattern) => {
      if (reasons.some(item => item.id === id)) return;
      const found = pattern ? pattern.exec(plain) : null;
      const line = found ? plain.slice(0, found.index).split("\n").length : 0;
      reasons.push({ id, reason, ...(line ? { line } : {}) });
    };
    const source = String(text ?? ''), plain = source.replace(/^\uFEFF/, '');
    if (Buffer.byteLength(source) > MAX_SKILL_BYTES) add('too-large', `超过 ${MAX_SKILL_BYTES / 1024} KB`);
    for (const pattern of [INVISIBLE, LOOSE_JOINER, CONTROL]) if (pattern.test(plain)) add('invisible', '含有不可见或双向控制字符', pattern);
    const secret = SECRETS.find(pattern => pattern.test(plain));
    if (secret) add('credentials', '含有疑似凭据', secret);
    const prose = maskCode(plain), hidden = HIDDEN_HTML.exec(prose);
    if (hidden) reasons.push({ id: 'hidden-content', reason: '正文里有 HTML 注释、脚本或隐藏内容', line: prose.slice(0, hidden.index).split('\n').length });
    if (BASE64_BLOB.test(plain)) add('encoded-blob', '含有大段编码数据', BASE64_BLOB);
    for (const rule of RULES) {
      const hit = rule.patterns.find(pattern => pattern.test(plain));
      if (hit) add(rule.id, rule.reason, hit);
    }
    const { body } = splitFrontmatter(plain);
    if (body.length < MIN_BODY_CHARS) add('too-short', '正文太短，不像一份可用的技能');
    return { ok: reasons.length === 0, reasons };
  } catch (error) {
    return { ok: false, reasons: [{ id: 'check-failed', reason: `检查出错：${String(error?.message ?? error).slice(0, 100)}` }] };
  }
}

// ---- licences ----

const words = text => String(text ?? "").toLowerCase().replace(/[\s*#>_`"“”'’]+/g, " ");
// Terms added on top of a permissive text, or the texts of licences that forbid changes or sale.
const RESTRICTED_TEXT = /\b(?:non-?commercial|no ?derivatives|noderivs|commons clause|personal use only|source[- ]available|business source license|elastic license|server side public license)\b|\bcc[- ]by[- ](?:nc|nd)\b/;
const RESTRICTED_NAME = /\b(?:proprietary|all rights reserved|non-?commercial|no ?derivatives|commons clause|source[- ]available|confidential)\b|\b(?:nc|nd)\b/;

/** The SPDX identifier of a licence text when it is one of ALLOWED_LICENSES, else "". */
export function classifyLicenseText(text) {
  const t = words(text).slice(0, 40_000);
  if (!t.trim() || RESTRICTED_TEXT.test(t)) return "";
  if (/apache license/.test(t) && /version 2\.0/.test(t)) return "Apache-2.0";
  if (/permission is hereby granted, free of charge/.test(t))
    return /the above copyright notice and this permission notice shall be included/.test(t) ? "MIT" : "MIT-0";
  if (/redistribution and use in source and binary forms/.test(t)) return /neither the name|endorse or promote/.test(t) ? "BSD-3-Clause" : "BSD-2-Clause";
  if (/permission to use, copy, modify, and\/?or distribute this software for any purpose/.test(t))
    return /the above copyright notice and this permission notice appear/.test(t) ? "ISC" : "0BSD";
  if (/this is free and unencumbered software released into the public domain/.test(t)) return "Unlicense";
  if (/\bcc0 1\.0\b|creative commons zero/.test(t)) return "CC0-1.0";
  if (/attribution-sharealike 4\.0|\bcc by-sa 4\.0\b/.test(t)) return "CC-BY-SA-4.0";
  if (/attribution 4\.0 international|\bcc by 4\.0\b/.test(t)) return "CC-BY-4.0";
  if (/attribution 3\.0 (?:unported|international)|\bcc by 3\.0\b/.test(t)) return "CC-BY-3.0";
  if (/altered source versions must be plainly marked/.test(t) && /provided \x27?as-is\x27?/.test(t)) return "Zlib";
  return "";
}

const NAMES = [
  [/^mit(?:[- ]license)?$/, 'MIT'], [/^mit-0$/, 'MIT-0'], [/^apache(?:[- ]license)?[- ]?(?:2(?:\.0)?|version 2\.0)?$/, 'Apache-2.0'],
  [/^bsd[- ]?2[- ]?clause$/, 'BSD-2-Clause'], [/^bsd(?:[- ]?3[- ]?clause)?$/, 'BSD-3-Clause'], [/^0bsd$/, '0BSD'], [/^isc$/, 'ISC'],
  [/^cc0(?:[- ]1\.0)?$/, 'CC0-1.0'], [/^(?:the )?unlicense$/, 'Unlicense'], [/^cc[- ]by[- ]4\.0$/, 'CC-BY-4.0'], [/^cc[- ]by[- ]3\.0$/, 'CC-BY-3.0'],
  [/^cc[- ]by[- ]sa[- ]4\.0$/, 'CC-BY-SA-4.0'], [/^zlib$/, 'Zlib'],
];

/**
 * A licence named in SKILL.md frontmatter: { spdx } when allowed, { file: true } when it only points
 * to a licence file, { refused: true } for anything else (unknown names included).
 */
export function classifyLicenseName(value) {
  const name = String(value ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
  if (!name) return {};
  if (RESTRICTED_NAME.test(name)) return { refused: true };
  if (/\blicen[cs]e(?:\.(?:md|txt))?\b|\bsee\b|complete terms|terms in/.test(name) && !NAMES.some(([pattern]) => pattern.test(name))) return { file: true };
  const found = NAMES.find(([pattern]) => pattern.test(name));
  return found ? { spdx: found[1] } : { refused: true };
}

/**
 * The licence of one skill: the nearest licence file (its classification) and the frontmatter
 * field. Both must allow use when both are there. { ok, spdx, reason }.
 */
export function decideLicense({ fileSpdx = null, hasFile = false, frontmatter = '' } = {}) {
  const named = classifyLicenseName(frontmatter);
  if (named.refused) return { ok: false, reason: `许可证「${String(frontmatter).slice(0, 60)}」不允许或无法确认可以改编` };
  if (hasFile && !ALLOWED_LICENSES.has(fileSpdx)) return { ok: false, reason: '许可证文件不允许或无法确认可以改编' };
  const spdx = hasFile ? fileSpdx : named.spdx;
  if (!spdx) return { ok: false, reason: '没有许可证' };
  return { ok: true, spdx };
}
