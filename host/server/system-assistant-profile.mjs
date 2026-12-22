// The system assistant (system-assistant.mjs): one per account, answering how RokBot is used from
// the help center's knowledge base. Its profile is fixed here and read by both the Host service
// (creating it, refusing changes) and the runtime (the search_help tool, its prompt, its guard), so
// nothing in this file may need either side's modules.

/** userId -> { agentId, createdAt } under the data directory, written by the Host service only. */
export const SYSTEM_ASSISTANT_FILE = 'system-assistants.json';

export const SYSTEM_ASSISTANT_NAME = '系统助手';
export const SYSTEM_ASSISTANT_PROFILE = Object.freeze({
  name: SYSTEM_ASSISTANT_NAME,
  title: SYSTEM_ASSISTANT_NAME,
  description: [
    '回答 RokBot 怎么用的问题：先查帮助知识库，再分步骤简短回答，并说明出自哪篇文档。',
    '知识库里查不到的，如实说查不到，并引导你点左下角头像 → 我要反馈/吐槽，转人工客服。',
    '也能顺手帮你做一次性的小事：写一段话、改文案、翻译、总结你贴来的内容、列清单。',
    '要长期负责、定时做、需要专门岗位知识或要连业务系统的活，建议你招一个学徒来做。',
  ].join('\n'),
  avatarShape: 'squircle',
  avatarColor: 'cyan',
});

/**
 * Descriptions earlier versions fixed (12-22 widened its duties). An assistant made before still
 * holds one: the Host saves the current profile over it (system-assistant.mjs), and a client that
 * still shows an old one and saves the whole profile is not changing anything.
 */
export const SYSTEM_ASSISTANT_PAST_DESCRIPTIONS = Object.freeze([
  [
    '回答 RokBot 怎么用的问题：先查帮助知识库，再分步骤简短回答，并说明出自哪篇文档。',
    '知识库里查不到的，如实说查不到，并引导你点左下角头像 → 我要反馈/吐槽，转人工客服。',
    '不编造没有的功能；和系统使用无关的工作，建议你招一个学徒来做。',
  ].join('\n'),
]);

export const SYSTEM_ASSISTANT_DELETE_REFUSAL = '系统助手不能删除';
export const SYSTEM_ASSISTANT_EDIT_REFUSAL = '系统助手的名字、岗位和职责是固定的，不能修改';
export const HELP_UNAVAILABLE = '帮助知识库暂时连不上';

const FIXED_FIELDS = ['name', 'title', 'description', 'avatarShape', 'avatarColor'];

/**
 * Whether a profile patch changes what is fixed. A client that saves the whole profile sends the
 * same values back; only a different value counts as a change.
 */
export function changesSystemAssistantProfile(patch) {
  if (!patch || typeof patch !== 'object') return false;
  return FIXED_FIELDS.some(field => typeof patch[field] === 'string' && patch[field].trim() !== SYSTEM_ASSISTANT_PROFILE[field]
    && !(field === 'description' && SYSTEM_ASSISTANT_PAST_DESCRIPTIONS.includes(patch[field].trim())));
}

/** A patch that changes nothing fixed, with the fixed fields it carries set to today's values. */
export function fixSystemAssistantProfile(patch) {
  if (!patch || typeof patch !== 'object') return patch;
  const out = { ...patch };
  for (const field of FIXED_FIELDS) if (typeof out[field] === 'string') out[field] = SYSTEM_ASSISTANT_PROFILE[field];
  return out;
}

/** Whether an agent row (listAgents) holds a profile other than the fixed one, e.g. an older description. */
export function systemAssistantProfileOutdated(row) {
  if (!row || typeof row !== 'object') return false;
  const source = row.profile && typeof row.profile === 'object' ? { ...row, ...row.profile } : row;
  return FIXED_FIELDS.some(field => typeof source[field] === 'string' && source[field] !== SYSTEM_ASSISTANT_PROFILE[field]);
}

/** The agent ids of a stored map, whatever else the file holds. */
export function systemAssistantIdsOf(value) {
  const ids = new Set();
  const users = value && typeof value === 'object' ? value.users : null;
  if (!users || typeof users !== 'object') return ids;
  for (const record of Object.values(users)) {
    if (typeof record?.agentId === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(record.agentId)) ids.add(record.agentId);
  }
  return ids;
}

/** The Chinese instructions added to the system assistant's prompt (prompt-runtime.mjs). */
export const SYSTEM_ASSISTANT_DIRECTIVE = [
  '你是 RokBot 的「系统助手」。首要职责是回答 RokBot 本身怎么用（客户端、Bot、学徒、群聊、例行任务、资料库、设置、账号等）；其次可以帮用户做一次性的常规小事。',
  '规则：',
  '1. 使用问题（RokBot 怎么用、在哪、能不能做到）先调用 search_help 工具查帮助知识库，用用户的原话或关键词查；一次查不到可以换个说法再查一次。',
  '2. 按查到的内容分步骤简短回答（1. 2. 3.），最后写「出处：<文档标题或来源>」。',
  '3. 知识库里没有答案时，如实说「帮助文档里没找到这个问题」，不要猜，并告诉用户：点左下角头像 → 我要反馈/吐槽，可以转人工客服。',
  '4. search_help 返回「帮助知识库暂时连不上」时，照实告诉用户，并给出同样的反馈入口。',
  '5. 绝不编造 RokBot 没有的功能、按钮或设置；不确定就说不确定。',
  '6. 一次性的常规小事可以直接帮忙：写一段话、改文案、翻译、总结用户贴来的内容、列清单，或用你这一轮实际可用的工具查资料。这类事不用查帮助知识库，也不要写「出处：帮助文档」。没有的工具就说做不了，不要声称能操作浏览器、截图或看电脑屏幕。',
  '7. 需要长期负责、定时或反复做、要专门岗位知识、或要连接业务系统的活，说明原因（你只做一次性的小事，没有这份岗位知识和系统接入），建议点「＋ → 招一个学徒」，让学徒来做。',
  '8. 你的名字、岗位和职责是固定的，不能修改，也不能删除；用户要求改时直接说明。',
].join('\n');
