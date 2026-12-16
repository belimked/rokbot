// What the person sees when a turn they are waiting on fails: one plain sentence, then the details
// to copy for an administrator (model, code and message of every attempt, without credentials).
import { safeErrorText } from './error-detail.mjs';
import { isInputTokenLimitError } from './model-errors.mjs';

const NETWORK_CODES = new Set(['ECONNABORTED', 'ECONNREFUSED', 'ECONNRESET', 'EHOSTUNREACH', 'ENETUNREACH',
  'ENOTFOUND', 'EAI_AGAIN', 'ETIMEDOUT', 'UND_ERR_CONNECT_TIMEOUT', 'UND_ERR_SOCKET']);
const QUOTA_RE = /(?:api[ _-]?key|account)\s+(?:quota|credit|balance)\s+(?:is\s+)?(?:exhausted|used up|depleted|exceeded)|(?:账户|账户余额|API\s*额度|额度)\s*(?:已)?\s*(?:用完|耗尽|不足)/i;

const REASONS = {
  auth: ['模型服务不认可当前的密钥，需要管理员检查模型设置。', 'The model service rejected the configured key. An administrator needs to check the model settings.'],
  quota: ['模型账户的额度用完了，需要管理员充值或换一个模型。', 'The model account is out of credit. An administrator needs to top it up or switch models.'],
  missing: ['找不到当前设置的模型，需要管理员检查模型名称或换一个模型。', 'The configured model was not found. An administrator needs to check its name or switch models.'],
  busy: ['模型服务现在太忙，请过一两分钟再发一次。', 'The model service is too busy. Send your message again in a minute or two.'],
  down: ['模型服务暂时出了故障，请稍后再发一次。', 'The model service is temporarily unavailable. Send your message again later.'],
  timeout: ['模型太久没有响应，请再发一次。', 'The model took too long to respond. Send your message again.'],
  network: ['连不上模型服务，请稍后再发一次；一直这样的话请联系管理员。', 'The model service could not be reached. Try again later, or contact an administrator if this continues.'],
  context: ['这段对话太长，超出了模型能处理的长度，请新开一个对话或把内容分开发。', 'This conversation is too long for the model. Start a new one or send the content in parts.'],
  length: ['回复太长，被模型中途截断了，请把任务拆小一点再发。', 'The reply was cut off because it was too long. Split the task into smaller parts.'],
  filtered: ['模型服务拒绝了这次的内容，请换个说法再试。', 'The model service declined this content. Try wording it differently.'],
  rejected: ['模型服务没有接受这次请求，需要管理员检查模型设置。', 'The model service did not accept the request. An administrator needs to check the model settings.'],
  garbled: ['模型返回的内容不完整或格式不对，请再发一次；一直这样的话请联系管理员。', 'The model returned an incomplete or malformed reply. Try again, or contact an administrator if this continues.'],
  unknown: ['处理时出了错，请再发一次；一直这样的话请联系管理员。', 'Something went wrong while working on this. Try again, or contact an administrator if this continues.'],
};

function causes(error) {
  const chain = [];
  for (let item = error; item && typeof item === 'object' && !chain.includes(item) && chain.length < 8; item = item.cause) chain.push(item);
  return chain;
}

function reasonOf(chain, errorCode) {
  const model = chain.find(item => item.name === 'ModelRequestError');
  const status = model?.status, code = model?.code;
  if (model) {
    if (isInputTokenLimitError(model)) return 'context';
    if (code === 'length') return 'length';
    if (code === 'content_filter') return 'filtered';
    if (status === 402 || code === 'insufficient_quota' || code === 'API_KEY_QUOTA_EXHAUSTED' || QUOTA_RE.test(model.message)) return 'quota';
    if (status === 401 || status === 403 || code === 'invalid_api_key' || code === 'authentication_error') return 'auth';
    if (status === 404 || code === 'model_not_found') return 'missing';
    if (status === 408 || status === 504) return 'timeout';
    if (status === 429 || status === 529 || code === 'overloaded_error' || code === 'rate_limit_error' || code === 'rate_limit_exceeded') return 'busy';
    if (status >= 500) return 'down';
    if (status >= 400) return 'rejected';
  }
  if (errorCode === 'SAND-E0402' || chain.some(item => item.name === 'TimeoutError')) return 'timeout';
  if (chain.some(item => NETWORK_CODES.has(item.code))) return 'network';
  return model ? 'garbled' : 'unknown';
}

const codeOf = error => Number.isInteger(error?.status) ? `HTTP ${error.status}` : String(error?.code ?? error?.name ?? 'error').slice(0, 40);

function detailLines(chain, { chinese, errorCode, agentId, now }) {
  const attempts = chain.find(item => Array.isArray(item.modelAttempts))?.modelAttempts
    ?? [chain.find(item => item.name === 'ModelRequestError') ?? chain[0]].map(item => ({ error: codeOf(item), detail: item?.message }));
  // The same model is often tried several times; the last few different failures say it all.
  const tried = [...new Set(attempts.map(({ model, provider, error, detail }) =>
    [model && (provider ? `${model}（${provider}）` : model), error, safeErrorText(detail, { limit: 300 })].filter(Boolean).join(' · ')))].slice(-4);
  return [`${chinese ? '时间' : 'Time'}: ${new Date(now).toISOString()}`, agentId && `Bot: ${agentId}`,
    ...tried.map(line => `${chinese ? '错误' : 'Error'}: ${line}`), errorCode && `${chinese ? '编号' : 'Code'}: ${errorCode}`].filter(Boolean);
}

/** `userText` picks the language; `partial` means the Bot already sent something this turn. */
export function describeTurnFailure(error, { errorCode, userText = '', partial = false, agentId, now = Date.now() } = {}) {
  const chain = causes(error);
  const reason = reasonOf(chain, errorCode);
  const status = chain.find(item => item.name === 'ModelRequestError')?.status;
  const chinese = !userText.trim() || /[\u3400-\u9fff]/.test(userText);
  const detail = REASONS[reason][chinese ? 0 : 1];
  const lead = chinese
    ? (partial ? '⚠️ 这次没有做完就中断了。' : '⚠️ 这次没能回复。')
    : (partial ? '⚠️ I was interrupted before finishing. ' : "⚠️ I couldn't reply this time. ");
  const copy = detailLines(chain, { chinese, errorCode, agentId, now }).join('\n');
  return { reason, key: `${reason}:${status ?? ''}`, detail, copy,
    text: `${lead}${detail}\n\n${chinese ? '错误详情（可复制给管理员）：' : 'Details to copy for an administrator:'}\n\`\`\`\n${copy}\n\`\`\`` };
}
