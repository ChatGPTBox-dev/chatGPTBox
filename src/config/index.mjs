import { v4 as uuidv4 } from 'uuid'
import { defaults } from 'lodash-es'
import Browser from 'webextension-polyfill'
import { isMobile } from '../utils/is-mobile.mjs'
import {
  getApiModesFromConfig,
  isInApiModeGroup,
  modelNameToDesc,
  reconcileMaterializedApiModeDefaults,
} from '../utils/model-name-convert.mjs'
import { t } from 'i18next'
import {
  LEGACY_API_KEY_FIELD_BY_PROVIDER_ID,
  LEGACY_SECRET_KEY_TO_PROVIDER_ID,
  OPENAI_COMPATIBLE_GROUP_TO_PROVIDER_ID as API_MODE_GROUP_TO_PROVIDER_ID,
} from './openai-provider-mappings.mjs'
import {
  canonicalizeApiMode,
  canonicalizeModelKey,
  canonicalizeModelKeyArray,
} from './model-key-migrations.mjs'
import { getNavigatorLanguage, resolvePreferredLanguageKey } from './language-data.mjs'

export { getNavigatorLanguage }

export const TriggerMode = {
  always: 'Always',
  questionMark: 'When query ends with question mark (?)',
  manually: 'Manually',
}

export const ThemeMode = {
  light: 'Light',
  dark: 'Dark',
  auto: 'Auto',
}

export const ModelMode = {
  balanced: 'Balanced',
  creative: 'Creative',
  precise: 'Precise',
  fast: 'Fast',
}

// Provider IDs added after custom providers became configurable need one-time secret migration.
const NEWLY_RESERVED_BUILTIN_PROVIDER_IDS = new Set([
  'xai',
  'nvidia-nim',
  'mistral',
  'trustedrouter',
])

export const chatgptWebModelKeys = [
  'chatgptFree35',
  'chatgptFree4oMini',
  'chatgptPlus4',
  'chatgptFree35Mobile',
  'chatgptPlus4Browsing',
  'chatgptPlus4Mobile',
]
export const bingWebModelKeys = ['bingFree4', 'bingFreeSydney']
export const bardWebModelKeys = ['bardWebFree']
export const claudeWebModelKeys = ['claude2WebFree']
export const moonshotWebModelKeys = [
  'moonshotWebFree',
  'moonshotWebFreeK15',
  'moonshotWebFreeK15Think',
]
export const gptApiModelKeys = ['gptApiInstruct']
export const chatgptApiModelKeys = [
  'chatgptApi4o_128k',
  'chatgptApiChatLatest',
  'chatgptApi5Latest',
  'chatgptApi5',
  'chatgptApi5_1Latest',
  'chatgptApi5_1',
  'chatgptApi5_2Latest',
  'chatgptApi5_2',
  'chatgptApi5_3Latest',
  'chatgptApi5_4',
  'chatgptApi5_4Mini',
  'chatgptApi5_4Nano',
  'chatgptApi5_5',
  'chatgptApi5_6',
  'chatgptApi5_6Sol',
  'chatgptApi5_6Terra',
  'chatgptApi5_6Luna',
  'chatgptApi6Astra',
  'chatgptApi6Sol',
  'chatgptApi6Luna',
  'chatgptApi6_1Sol',
  'chatgptApi6_1Terra',
  'chatgptApi6_2Astra',
  'chatgptApi6_2Sol',
  'chatgptApi6_3Astra',
  'chatgptApi4oMini',
  'chatgptApi4_1',
  'chatgptApi4_1_mini',
  'chatgptApi4_1_nano',
]
export const customApiModelKeys = ['customModel']
export const ollamaApiModelKeys = ['ollamaModel']
export const azureOpenAiApiModelKeys = ['azureOpenAi']
export const claudeApiModelKeys = [
  'claudeFable5Api',
  'claudeFable51Api',
  'claudeFable52Api',
  'claudeOpus41Api',
  'claudeOpus45Api',
  'claudeOpus46Api',
  'claudeOpus47Api',
  'claudeOpus48Api',
  'claudeOpus5Api',
  'claudeOpus55Api',
  'claudeOpus56Api',
  'claudeSonnet45Api',
  'claudeSonnet46Api',
  'claudeSonnet5Api',
  'claudeSonnet55Api',
  'claudeSonnet56Api',
  'claudeHaiku45Api',
  'claudeHaiku55Api',
]
export const chatglmApiModelKeys = [
  'chatglm52',
  'chatglm51',
  'chatglm5',
  'chatglm5Turbo',
  'chatglm47',
  'chatglm46',
  'chatglm45Air',
  'chatglm4Long',
]
export const githubThirdPartyApiModelKeys = ['waylaidwandererApi']
export const moonshotApiModelKeys = [
  'moonshot_k2_5',
  'moonshot_kimi_latest',
  'moonshot_v1_8k',
  'moonshot_v1_32k',
  'moonshot_v1_128k',
]
export const mistralApiModelKeys = [
  'mistralMediumLatest',
  'mistralSmallLatest',
  'mistralLargeLatest',
]
export const deepSeekApiModelKeys = [
  'deepseek_chat',
  'deepseek_reasoner',
  'deepseek_v4_flash',
  'deepseek_v4_pro',
]
export const nvidiaNimApiModelKeys = [
  'nvidiaNim_nemotron_3_super',
  'nvidiaNim_nemotron_3_ultra',
  'nvidiaNim_deepseek_v4_flash',
  'nvidiaNim_deepseek_v4_pro',
  'nvidiaNim_glm_5_2',
  'nvidiaNim_inkling',
  'nvidiaNim_minimax_m3',
]
export const openRouterApiModelKeys = [
  'openRouter_auto',
  'openRouter_free',
  'openRouter_openai_gpt_6_3_astra',
  'openRouter_openai_gpt_6_2_astra',
  'openRouter_openai_gpt_6_2_astra_pro',
  'openRouter_openai_gpt_6_2_sol',
  'openRouter_openai_gpt_6_2_sol_pro',
  'openRouter_openai_gpt_6_1_sol',
  'openRouter_openai_gpt_6_1_sol_pro',
  'openRouter_openai_gpt_6_1_terra',
  'openRouter_openai_gpt_6_1_terra_pro',
  'openRouter_openai_gpt_6_astra',
  'openRouter_openai_gpt_6_astra_pro',
  'openRouter_openai_gpt_6_sol',
  'openRouter_openai_gpt_6_sol_pro',
  'openRouter_openai_gpt_6_luna',
  'openRouter_openai_gpt_6_luna_pro',
  'openRouter_anthropic_claude_fable5_2',
  'openRouter_anthropic_claude_fable5_1',
  'openRouter_anthropic_claude_fable5',
  'openRouter_anthropic_claude_opus5_6',
  'openRouter_anthropic_claude_opus5_5',
  'openRouter_anthropic_claude_opus5',
  'openRouter_anthropic_claude_sonnet5_6',
  'openRouter_anthropic_claude_sonnet5_5',
  'openRouter_anthropic_claude_sonnet5',
  'openRouter_anthropic_claude_haiku5_5',
  'openRouter_google_gemini_4_carbon',
  'openRouter_google_gemini_4_neon',
  'openRouter_google_gemini_helium',
  'openRouter_google_gemini_4_hydrogen',
  'openRouter_google_gemini_3_8_flash',
  'openRouter_google_gemini_3_5_flash_lite',
  'openRouter_google_gemini_3_flash',
  'openRouter_google_gemini_3_1_pro',
  'openRouter_anthropic_claude_opus4_8',
  'openRouter_anthropic_claude_haiku4_5',
  'openRouter_google_gemini_2_5_pro',
  'openRouter_google_gemini_2_5_flash',
  'openRouter_openai_o3',
  'openRouter_openai_gpt_4_1_mini',
  'openRouter_fusion',
  'openRouter_openai_gpt_chat_latest',
  'openRouter_openai_gpt_5_5',
  'openRouter_openai_gpt_5_5_pro',
  'openRouter_openai_gpt_5_4',
  'openRouter_openai_gpt_5_4_mini',
  'openRouter_openai_gpt_5_4_nano',
  'openRouter_openai_gpt_5_2',
  'openRouter_openai_gpt_5_1',
  'openRouter_openai_gpt_4_1',
  'openRouter_anthropic_claude_sonnet4_6',
  'openRouter_google_gemini_3_5_flash',
  'openRouter_google_gemini_2_5_flash_lite',
  'openRouter_moonshot_kimi_k2_5',
  'openRouter_zai_glm_5_2',
  'openRouter_zai_glm_5_1',
  'openRouter_zai_glm_5_turbo',
  'openRouter_zai_glm_4_7',
  'openRouter_deepseek_v4_pro',
  'openRouter_deepseek_v4_flash',
]
export const trustedRouterApiModelKeys = [
  'trustedRouter_auto',
  'trustedRouter_verified',
  'trustedRouter_openai_gpt_6_3_astra',
  'trustedRouter_openai_gpt_6_2_astra',
  'trustedRouter_openai_gpt_6_2_sol',
  'trustedRouter_openai_gpt_6_1_sol',
  'trustedRouter_openai_gpt_6_1_terra',
  'trustedRouter_openai_gpt_6_astra',
  'trustedRouter_openai_gpt_6_sol',
  'trustedRouter_openai_gpt_6_luna',
  'trustedRouter_anthropic_claude_fable5_2',
  'trustedRouter_anthropic_claude_fable5_1',
  'trustedRouter_anthropic_claude_opus5_6',
  'trustedRouter_anthropic_claude_opus5_5',
  'trustedRouter_anthropic_claude_sonnet5_6',
  'trustedRouter_anthropic_claude_sonnet5_5',
  'trustedRouter_anthropic_claude_haiku5_5',
  'trustedRouter_google_gemini_4_carbon',
  'trustedRouter_google_gemini_4_neon',
  'trustedRouter_google_gemini_4_hydrogen',
  'trustedRouter_google_gemini_helium',
  'trustedRouter_google_gemini_3_8_flash',
  'trustedRouter_google_gemini_3_5_flash_lite',
  'trustedRouter_xai_grok_4_7',
  'trustedRouter_xai_grok_4_6',
  'trustedRouter_deepseek_v4_1_flash',
  'trustedRouter_deepseek_v4_pro',
  'trustedRouter_deepseek_v4_flash',
  'trustedRouter_qwen4_max',
  'trustedRouter_qwen3_8_max',
  'trustedRouter_qwen3_8_flash',
  'trustedRouter_moonshot_kimi_k3_1_pro',
  'trustedRouter_moonshot_kimi_k3',
  'trustedRouter_zai_glm_5_4',
  'trustedRouter_zai_glm_5_3',
  'trustedRouter_zai_glm_5_3_flash',
  'trustedRouter_mistral_large_4',
  'trustedRouter_mistral_5_flash',
  'trustedRouter_minimax_m4',
  'trustedRouter_minimax_m3',
  'trustedRouter_meta_llama_4_maverick',
  'trustedRouter_meta_llama_3_3_70b',
]
export const aimlApiModelKeys = [
  'aiml_claude_sonnet_4_6_20260218',
  'aiml_openai_gpt_5_2',
  'aiml_google_gemini_3_flash_preview',
  'aiml_google_gemini_3_1_pro_preview',
  'aiml_moonshot_kimi_k2_5',
  'aiml_openai_gpt_5_5',
  'aiml_openai_gpt_5_4',
  'aiml_openai_gpt_5_1',
  'aiml_openai_gpt_5',
  'aiml_claude_opus_4_8',
  'aiml_claude_haiku_4_5',
  'aiml_google_gemini_3_5_flash',
  'aiml_google_gemini_2_5_pro',
  'aiml_google_gemini_2_5_flash',
  'aiml_deepseek_v4_pro',
  'aiml_deepseek_v4_flash',
  'aiml_openai_gpt_6_1_sol',
]
export const googleApiModelKeys = [
  'googleGemini3_1Pro',
  'googleGemini3_5Flash',
  'googleGemini3_5FlashLite',
  'googleGemini3_6Flash',
  'googleGemini3_7Flash',
  'googleGemini3_8Flash',
  'googleGemini4Hydrogen',
  'googleGemini4Neon',
  'googleGemini4Carbon',
  'googleGeminiHelium',
  'googleGemini3Flash',
  'googleGemini2_5Pro',
  'googleGemini2_5Flash',
  'googleGemini2_5FlashLite',
]
export const xaiApiModelKeys = ['xaiGrok4_6', 'xaiGrok4_5', 'xaiGrok4_3']

export const AlwaysCustomGroups = [
  'ollamaApiModelKeys',
  'customApiModelKeys',
  'azureOpenAiApiModelKeys',
]
export const CustomUrlGroups = ['customApiModelKeys']
export const CustomApiKeyGroups = ['customApiModelKeys']
export const ModelGroups = {
  chatgptWebModelKeys: {
    value: chatgptWebModelKeys,
    desc: 'ChatGPT (Web)',
  },
  claudeWebModelKeys: {
    value: claudeWebModelKeys,
    desc: 'Claude.ai (Web)',
  },
  moonshotWebModelKeys: {
    value: moonshotWebModelKeys,
    desc: 'Kimi.Moonshot (Web)',
  },
  bingWebModelKeys: {
    value: bingWebModelKeys,
    desc: 'Bing (Web)',
  },
  bardWebModelKeys: {
    value: bardWebModelKeys,
    desc: 'Gemini (Web)',
  },

  chatgptApiModelKeys: {
    value: chatgptApiModelKeys,
    desc: 'OpenAI (API)',
  },
  claudeApiModelKeys: {
    value: claudeApiModelKeys,
    desc: 'Anthropic (API)',
  },
  moonshotApiModelKeys: {
    value: moonshotApiModelKeys,
    desc: 'Kimi.Moonshot (API)',
  },
  mistralApiModelKeys: {
    value: mistralApiModelKeys,
    desc: 'Mistral AI (API)',
  },
  chatglmApiModelKeys: {
    value: chatglmApiModelKeys,
    desc: 'ChatGLM (API)',
  },
  ollamaApiModelKeys: {
    value: ollamaApiModelKeys,
    desc: 'Ollama (API)',
  },
  azureOpenAiApiModelKeys: {
    value: azureOpenAiApiModelKeys,
    desc: 'Azure OpenAI (API)',
  },
  gptApiModelKeys: {
    value: gptApiModelKeys,
    desc: 'GPT Completion (API)',
  },
  githubThirdPartyApiModelKeys: {
    value: githubThirdPartyApiModelKeys,
    desc: 'Github Third Party Waylaidwanderer (API)',
  },
  nvidiaNimApiModelKeys: {
    value: nvidiaNimApiModelKeys,
    desc: 'NVIDIA NIM (API)',
  },
  deepSeekApiModelKeys: {
    value: deepSeekApiModelKeys,
    desc: 'DeepSeek (API)',
  },
  openRouterApiModelKeys: {
    value: openRouterApiModelKeys,
    desc: 'OpenRouter (API)',
  },
  trustedRouterApiModelKeys: {
    value: trustedRouterApiModelKeys,
    desc: 'TrustedRouter (API)',
  },
  aimlModelKeys: {
    value: aimlApiModelKeys,
    desc: 'AI/ML (API)',
  },
  googleApiModelKeys: {
    value: googleApiModelKeys,
    desc: 'Google (API)',
  },
  xaiApiModelKeys: {
    value: xaiApiModelKeys,
    desc: 'xAI (API)',
  },
  customApiModelKeys: {
    value: customApiModelKeys,
    desc: 'Custom Model',
  },
}

/**
 * @typedef {object} Model
 * @property {string} value
 * @property {string} desc
 */
/**
 * @type {Object.<string,Model>}
 */
export const Models = {
  chatgptFree35: { value: 'auto', desc: 'ChatGPT (Web)' },

  chatgptFree4oMini: { value: 'gpt-4o-mini', desc: 'ChatGPT (Web, GPT-4o mini)' },

  chatgptPlus4: { value: 'gpt-4', desc: 'ChatGPT (Web, GPT-4)' },
  chatgptPlus4Browsing: { value: 'gpt-4', desc: 'ChatGPT (Web, GPT-4)' }, // for compatibility

  chatgptApi4o_128k: { value: 'gpt-4o', desc: 'OpenAI (GPT-4o, 128k)' },
  chatgptApi4oMini: { value: 'gpt-4o-mini', desc: 'OpenAI (GPT-4o mini)' },
  chatgptApiChatLatest: { value: 'chat-latest', desc: 'OpenAI (Chat latest)' },
  chatgptApi5Latest: { value: 'gpt-5-chat-latest', desc: 'OpenAI (GPT-5 latest)' },
  chatgptApi5: { value: 'gpt-5', desc: 'OpenAI (GPT-5)' },
  chatgptApi5_1Latest: { value: 'gpt-5.1-chat-latest', desc: 'OpenAI (GPT-5.1 latest)' },
  chatgptApi5_1: { value: 'gpt-5.1', desc: 'OpenAI (GPT-5.1)' },
  chatgptApi5_2Latest: { value: 'gpt-5.2-chat-latest', desc: 'OpenAI (GPT-5.2 latest)' },
  chatgptApi5_2: { value: 'gpt-5.2', desc: 'OpenAI (GPT-5.2)' },
  chatgptApi5_3Latest: { value: 'gpt-5.3-chat-latest', desc: 'OpenAI (GPT-5.3 latest)' },
  chatgptApi5_4: { value: 'gpt-5.4', desc: 'OpenAI (GPT-5.4)' },
  chatgptApi5_4Mini: { value: 'gpt-5.4-mini', desc: 'OpenAI (GPT-5.4 mini)' },
  chatgptApi5_4Nano: { value: 'gpt-5.4-nano', desc: 'OpenAI (GPT-5.4 nano)' },
  chatgptApi5_5: { value: 'gpt-5.5', desc: 'OpenAI (GPT-5.5)' },
  chatgptApi5_6: { value: 'gpt-5.6', desc: 'OpenAI (GPT-5.6)' },
  chatgptApi5_6Sol: { value: 'gpt-5.6-sol', desc: 'OpenAI (GPT-5.6 Sol)' },
  chatgptApi5_6Terra: { value: 'gpt-5.6-terra', desc: 'OpenAI (GPT-5.6 Terra)' },
  chatgptApi5_6Luna: { value: 'gpt-5.6-luna', desc: 'OpenAI (GPT-5.6 Luna)' },
  chatgptApi6Astra: { value: 'gpt-6-astra', desc: 'OpenAI (GPT-6 Astra)' },
  chatgptApi6Sol: { value: 'gpt-6-sol', desc: 'OpenAI (GPT-6 Sol)' },
  chatgptApi6Luna: { value: 'gpt-6-luna', desc: 'OpenAI (GPT-6 Luna)' },
  chatgptApi6_1Sol: { value: 'gpt-6.1-sol', desc: 'OpenAI (GPT-6.1 Sol)' },
  chatgptApi6_1Terra: { value: 'gpt-6.1-terra', desc: 'OpenAI (GPT-6.1 Terra)' },
  chatgptApi6_2Astra: { value: 'gpt-6.2-astra', desc: 'OpenAI (GPT-6.2 Astra)' },
  chatgptApi6_2Sol: { value: 'gpt-6.2-sol', desc: 'OpenAI (GPT-6.2 Sol)' },
  chatgptApi6_3Astra: { value: 'gpt-6.3-astra', desc: 'OpenAI (GPT-6.3 Astra)' },

  chatgptApi4_1: { value: 'gpt-4.1', desc: 'OpenAI (GPT-4.1)' },
  chatgptApi4_1_mini: { value: 'gpt-4.1-mini', desc: 'OpenAI (GPT-4.1 mini)' },
  chatgptApi4_1_nano: { value: 'gpt-4.1-nano', desc: 'OpenAI (GPT-4.1 nano)' },

  claude2WebFree: { value: '', desc: 'Claude.ai (Web)' },
  claudeFable5Api: {
    value: 'claude-fable-5',
    desc: 'Anthropic (Claude Fable 5)',
  },
  claudeFable51Api: {
    value: 'claude-fable-5-1',
    desc: 'Anthropic (Claude Fable 5.1)',
  },
  claudeFable52Api: {
    value: 'claude-fable-5-2',
    desc: 'Anthropic (Claude Fable 5.2)',
  },
  claudeOpus41Api: {
    value: 'claude-opus-4-1-20250805',
    desc: 'Anthropic (Claude Opus 4.1)',
  },
  claudeOpus45Api: {
    value: 'claude-opus-4-5',
    desc: 'Anthropic (Claude Opus 4.5)',
  },
  claudeOpus46Api: {
    value: 'claude-opus-4-6',
    desc: 'Anthropic (Claude Opus 4.6)',
  },
  claudeOpus47Api: {
    value: 'claude-opus-4-7',
    desc: 'Anthropic (Claude Opus 4.7)',
  },
  claudeOpus48Api: {
    value: 'claude-opus-4-8',
    desc: 'Anthropic (Claude Opus 4.8)',
  },
  claudeOpus5Api: {
    value: 'claude-opus-5',
    desc: 'Anthropic (Claude Opus 5)',
  },
  claudeOpus55Api: {
    value: 'claude-opus-5-5',
    desc: 'Anthropic (Claude Opus 5.5)',
  },
  claudeOpus56Api: {
    value: 'claude-opus-5-6',
    desc: 'Anthropic (Claude Opus 5.6)',
  },
  claudeSonnet45Api: {
    value: 'claude-sonnet-4-5-20250929',
    desc: 'Anthropic (Claude Sonnet 4.5)',
  },
  claudeSonnet46Api: {
    value: 'claude-sonnet-4-6',
    desc: 'Anthropic (Claude Sonnet 4.6)',
  },
  claudeSonnet5Api: {
    value: 'claude-sonnet-5',
    desc: 'Anthropic (Claude Sonnet 5)',
  },
  claudeSonnet55Api: {
    value: 'claude-sonnet-5-5',
    desc: 'Anthropic (Claude Sonnet 5.5)',
  },
  claudeSonnet56Api: {
    value: 'claude-sonnet-5-6',
    desc: 'Anthropic (Claude Sonnet 5.6)',
  },
  claudeHaiku45Api: {
    value: 'claude-haiku-4-5-20251001',
    desc: 'Anthropic (Claude Haiku 4.5)',
  },
  claudeHaiku55Api: {
    value: 'claude-haiku-5-5',
    desc: 'Anthropic (Claude Haiku 5.5)',
  },

  bingFree4: { value: '', desc: 'Bing (Web, GPT-4)' },
  bingFreeSydney: { value: '', desc: 'Bing (Web, GPT-4, Sydney)' },

  moonshotWebFree: { value: 'k2', desc: 'Kimi.Moonshot (Web k2, 128K)' },
  moonshotWebFreeK15: { value: 'k1.5', desc: 'Kimi.Moonshot (Web k1.5, 128k)' },
  moonshotWebFreeK15Think: {
    value: 'k1.5-thinking',
    desc: 'Kimi.Moonshot (Web k1.5 Thinking, 128k)',
  },

  bardWebFree: { value: '', desc: 'Gemini (Web)' },

  chatglm52: { value: 'glm-5.2', desc: 'ChatGLM (GLM-5.2)' },
  chatglm51: { value: 'glm-5.1', desc: 'ChatGLM (GLM-5.1)' },
  chatglm5: { value: 'glm-5', desc: 'ChatGLM (GLM-5)' },
  chatglm5Turbo: { value: 'glm-5-turbo', desc: 'ChatGLM (GLM-5-Turbo)' },
  chatglm47: { value: 'glm-4.7', desc: 'ChatGLM (GLM-4.7)' },
  chatglm46: { value: 'glm-4.6', desc: 'ChatGLM (GLM-4.6)' },
  chatglm45Air: { value: 'glm-4.5-air', desc: 'ChatGLM (GLM-4.5-Air)' },
  chatglm4Long: { value: 'glm-4-long', desc: 'ChatGLM (GLM-4-Long)' },

  chatgptFree35Mobile: { value: 'text-davinci-002-render-sha-mobile', desc: 'ChatGPT (Mobile)' },
  chatgptPlus4Mobile: { value: 'gpt-4-mobile', desc: 'ChatGPT (Mobile, GPT-4)' },

  gptApiInstruct: { value: 'gpt-3.5-turbo-instruct', desc: 'GPT-3.5-turbo Instruct' },

  customModel: { value: '', desc: 'Custom Model' },
  ollamaModel: { value: '', desc: 'Ollama API' },
  azureOpenAi: { value: '', desc: 'Azure OpenAI' },
  waylaidwandererApi: { value: '', desc: 'Waylaidwanderer API (Github)' },

  moonshot_k2_5: {
    value: 'kimi-k2.5',
    desc: 'Kimi.Moonshot (Kimi K2.5)',
  },

  moonshot_kimi_latest: {
    value: 'kimi-latest',
    desc: 'Kimi.Moonshot (kimi-latest)',
  },
  moonshot_v1_8k: {
    value: 'moonshot-v1-8k',
    desc: 'Kimi.Moonshot (8k)',
  },
  moonshot_v1_32k: {
    value: 'moonshot-v1-32k',
    desc: 'Kimi.Moonshot (32k)',
  },
  moonshot_v1_128k: {
    value: 'moonshot-v1-128k',
    desc: 'Kimi.Moonshot (128k)',
  },

  nvidiaNim_nemotron_3_super: {
    value: 'nvidia/nemotron-3-super-120b-a12b',
    desc: 'NVIDIA NIM (Nemotron-3-Super)',
  },
  nvidiaNim_nemotron_3_ultra: {
    value: 'nvidia/nemotron-3-ultra-550b-a55b',
    desc: 'NVIDIA NIM (Nemotron-3-Ultra)',
  },
  nvidiaNim_deepseek_v4_flash: {
    value: 'deepseek-ai/deepseek-v4-flash',
    desc: 'NVIDIA NIM (DeepSeek V4 Flash)',
  },
  nvidiaNim_deepseek_v4_pro: {
    value: 'deepseek-ai/deepseek-v4-pro',
    desc: 'NVIDIA NIM (DeepSeek V4 Pro)',
  },
  nvidiaNim_glm_5_2: {
    value: 'z-ai/glm-5.2',
    desc: 'NVIDIA NIM (GLM-5.2)',
  },
  nvidiaNim_inkling: {
    value: 'thinkingmachines/inkling',
    desc: 'NVIDIA NIM (Inkling)',
  },
  nvidiaNim_minimax_m3: {
    value: 'minimaxai/minimax-m3',
    desc: 'NVIDIA NIM (MiniMax M3)',
  },

  deepseek_chat: {
    value: 'deepseek-chat',
    desc: 'DeepSeek (Chat)',
  },
  deepseek_v4_flash: {
    value: 'deepseek-v4-flash',
    desc: 'DeepSeek (V4 Flash)',
  },
  deepseek_v4_pro: {
    value: 'deepseek-v4-pro',
    desc: 'DeepSeek (V4 Pro)',
  },

  deepseek_reasoner: {
    value: 'deepseek-reasoner',
    desc: 'DeepSeek (Reasoner)',
  },

  mistralMediumLatest: {
    value: 'mistral-medium-latest',
    desc: 'Mistral AI (Medium latest)',
  },
  mistralSmallLatest: {
    value: 'mistral-small-latest',
    desc: 'Mistral AI (Small latest)',
  },
  mistralLargeLatest: {
    value: 'mistral-large-latest',
    desc: 'Mistral AI (Large latest)',
  },

  openRouter_openai_gpt_6_3_astra: {
    value: 'openai/gpt-6.3-astra',
    desc: 'OpenRouter (GPT-6.3 Astra)',
  },
  openRouter_openai_gpt_6_2_astra: {
    value: 'openai/gpt-6.2-astra',
    desc: 'OpenRouter (GPT-6.2 Astra)',
  },
  openRouter_openai_gpt_6_2_astra_pro: {
    value: 'openai/gpt-6.2-astra-pro',
    desc: 'OpenRouter (GPT-6.2 Astra Pro)',
  },
  openRouter_openai_gpt_6_2_sol: {
    value: 'openai/gpt-6.2-sol',
    desc: 'OpenRouter (GPT-6.2 Sol)',
  },
  openRouter_openai_gpt_6_2_sol_pro: {
    value: 'openai/gpt-6.2-sol-pro',
    desc: 'OpenRouter (GPT-6.2 Sol Pro)',
  },
  openRouter_openai_gpt_6_1_sol: {
    value: 'openai/gpt-6.1-sol',
    desc: 'OpenRouter (GPT-6.1 Sol)',
  },
  openRouter_openai_gpt_6_1_sol_pro: {
    value: 'openai/gpt-6.1-sol-pro',
    desc: 'OpenRouter (GPT-6.1 Sol Pro)',
  },
  openRouter_openai_gpt_6_1_terra: {
    value: 'openai/gpt-6.1-terra',
    desc: 'OpenRouter (GPT-6.1 Terra)',
  },
  openRouter_openai_gpt_6_1_terra_pro: {
    value: 'openai/gpt-6.1-terra-pro',
    desc: 'OpenRouter (GPT-6.1 Terra Pro)',
  },
  openRouter_openai_gpt_6_astra: {
    value: 'openai/gpt-6-astra',
    desc: 'OpenRouter (GPT-6 Astra)',
  },
  openRouter_openai_gpt_6_astra_pro: {
    value: 'openai/gpt-6-astra-pro',
    desc: 'OpenRouter (GPT-6 Astra Pro)',
  },
  openRouter_openai_gpt_6_sol: {
    value: 'openai/gpt-6-sol',
    desc: 'OpenRouter (GPT-6 Sol)',
  },
  openRouter_openai_gpt_6_sol_pro: {
    value: 'openai/gpt-6-sol-pro',
    desc: 'OpenRouter (GPT-6 Sol Pro)',
  },
  openRouter_openai_gpt_6_luna: {
    value: 'openai/gpt-6-luna',
    desc: 'OpenRouter (GPT-6 Luna)',
  },
  openRouter_openai_gpt_6_luna_pro: {
    value: 'openai/gpt-6-luna-pro',
    desc: 'OpenRouter (GPT-6 Luna Pro)',
  },
  openRouter_anthropic_claude_fable5_2: {
    value: 'anthropic/claude-fable-5.2',
    desc: 'OpenRouter (Claude Fable 5.2)',
  },
  openRouter_anthropic_claude_fable5_1: {
    value: 'anthropic/claude-fable-5.1',
    desc: 'OpenRouter (Claude Fable 5.1)',
  },
  openRouter_anthropic_claude_fable5: {
    value: 'anthropic/claude-fable-5',
    desc: 'OpenRouter (Claude Fable 5)',
  },
  openRouter_anthropic_claude_opus5_6: {
    value: 'anthropic/claude-opus-5.6',
    desc: 'OpenRouter (Claude Opus 5.6)',
  },
  openRouter_anthropic_claude_opus5_5: {
    value: 'anthropic/claude-opus-5.5',
    desc: 'OpenRouter (Claude Opus 5.5)',
  },
  openRouter_anthropic_claude_opus5: {
    value: 'anthropic/claude-opus-5',
    desc: 'OpenRouter (Claude Opus 5)',
  },
  openRouter_anthropic_claude_sonnet5_6: {
    value: 'anthropic/claude-sonnet-5.6',
    desc: 'OpenRouter (Claude Sonnet 5.6)',
  },
  openRouter_anthropic_claude_sonnet5_5: {
    value: 'anthropic/claude-sonnet-5.5',
    desc: 'OpenRouter (Claude Sonnet 5.5)',
  },
  openRouter_anthropic_claude_sonnet5: {
    value: 'anthropic/claude-sonnet-5',
    desc: 'OpenRouter (Claude Sonnet 5)',
  },
  openRouter_anthropic_claude_haiku5_5: {
    value: 'anthropic/claude-haiku-5.5',
    desc: 'OpenRouter (Claude Haiku 5.5)',
  },
  openRouter_google_gemini_4_carbon: {
    value: 'google/gemini-4-carbon',
    desc: 'OpenRouter (Gemini 4 Carbon)',
  },
  openRouter_google_gemini_4_neon: {
    value: 'google/gemini-4-neon',
    desc: 'OpenRouter (Gemini 4 Neon)',
  },
  openRouter_google_gemini_helium: {
    value: 'google/gemini-helium',
    desc: 'OpenRouter (Gemini Helium)',
  },
  openRouter_google_gemini_4_hydrogen: {
    value: 'google/gemini-4-hydrogen',
    desc: 'OpenRouter (Gemini 4 Hydrogen)',
  },
  openRouter_google_gemini_3_8_flash: {
    value: 'google/gemini-3.8-flash',
    desc: 'OpenRouter (Gemini 3.8 Flash)',
  },
  openRouter_google_gemini_3_5_flash_lite: {
    value: 'google/gemini-3.5-flash-lite',
    desc: 'OpenRouter (Gemini 3.5 Flash Lite)',
  },
  openRouter_anthropic_claude_haiku4_5: {
    value: 'anthropic/claude-haiku-4.5',
    desc: 'OpenRouter (Claude Haiku 4.5)',
  },
  openRouter_anthropic_claude_opus4_8: {
    value: 'anthropic/claude-opus-4.8',
    desc: 'OpenRouter (Claude Opus 4.8)',
  },
  openRouter_anthropic_claude_sonnet4_6: {
    value: 'anthropic/claude-sonnet-4.6',
    desc: 'OpenRouter (Claude Sonnet 4.6)',
  },
  openRouter_auto: {
    value: 'openrouter/auto',
    desc: 'OpenRouter (Auto Router)',
  },
  openRouter_free: {
    value: 'openrouter/free',
    desc: 'OpenRouter (Free Models Router)',
  },
  openRouter_fusion: {
    value: 'openrouter/fusion',
    desc: 'OpenRouter (Fusion)',
  },
  openRouter_openai_gpt_chat_latest: {
    value: 'openai/gpt-chat-latest',
    desc: 'OpenRouter (GPT Chat Latest)',
  },
  openRouter_openai_gpt_5_5: {
    value: 'openai/gpt-5.5',
    desc: 'OpenRouter (GPT-5.5)',
  },
  openRouter_openai_gpt_5_5_pro: {
    value: 'openai/gpt-5.5-pro',
    desc: 'OpenRouter (GPT-5.5 Pro)',
  },
  openRouter_openai_gpt_5_4: {
    value: 'openai/gpt-5.4',
    desc: 'OpenRouter (GPT-5.4)',
  },
  openRouter_openai_gpt_5_4_mini: {
    value: 'openai/gpt-5.4-mini',
    desc: 'OpenRouter (GPT-5.4 Mini)',
  },
  openRouter_openai_gpt_5_4_nano: {
    value: 'openai/gpt-5.4-nano',
    desc: 'OpenRouter (GPT-5.4 Nano)',
  },
  openRouter_openai_gpt_5_2: {
    value: 'openai/gpt-5.2',
    desc: 'OpenRouter (GPT-5.2)',
  },
  openRouter_openai_gpt_5_1: {
    value: 'openai/gpt-5.1',
    desc: 'OpenRouter (GPT-5.1)',
  },
  openRouter_openai_gpt_4_1: {
    value: 'openai/gpt-4.1',
    desc: 'OpenRouter (GPT-4.1)',
  },
  openRouter_google_gemini_3_flash: {
    value: 'google/gemini-3-flash-preview',
    desc: 'OpenRouter (Gemini 3 Flash)',
  },
  openRouter_google_gemini_3_5_flash: {
    value: 'google/gemini-3.5-flash',
    desc: 'OpenRouter (Gemini 3.5 Flash)',
  },
  openRouter_google_gemini_3_1_pro: {
    value: 'google/gemini-3.1-pro-preview',
    desc: 'OpenRouter (Gemini 3.1 Pro)',
  },
  openRouter_google_gemini_2_5_pro: {
    value: 'google/gemini-2.5-pro',
    desc: 'OpenRouter (Gemini 2.5 Pro)',
  },
  openRouter_google_gemini_2_5_flash: {
    value: 'google/gemini-2.5-flash',
    desc: 'OpenRouter (Gemini 2.5 Flash)',
  },
  openRouter_google_gemini_2_5_flash_lite: {
    value: 'google/gemini-2.5-flash-lite',
    desc: 'OpenRouter (Gemini 2.5 Flash-Lite)',
  },
  openRouter_moonshot_kimi_k2_5: {
    value: 'moonshotai/kimi-k2.5',
    desc: 'OpenRouter (Kimi K2.5)',
  },
  openRouter_zai_glm_5_2: {
    value: 'z-ai/glm-5.2',
    desc: 'OpenRouter (GLM 5.2)',
  },
  openRouter_zai_glm_5_1: {
    value: 'z-ai/glm-5.1',
    desc: 'OpenRouter (GLM 5.1)',
  },
  openRouter_zai_glm_5_turbo: {
    value: 'z-ai/glm-5-turbo',
    desc: 'OpenRouter (GLM 5 Turbo)',
  },
  openRouter_zai_glm_4_7: {
    value: 'z-ai/glm-4.7',
    desc: 'OpenRouter (GLM 4.7)',
  },
  openRouter_deepseek_v4_pro: {
    value: 'deepseek/deepseek-v4-pro',
    desc: 'OpenRouter (DeepSeek V4 Pro)',
  },
  openRouter_deepseek_v4_flash: {
    value: 'deepseek/deepseek-v4-flash',
    desc: 'OpenRouter (DeepSeek V4 Flash)',
  },
  openRouter_openai_o3: {
    value: 'openai/o3',
    desc: 'OpenRouter (GPT-o3)',
  },
  openRouter_openai_gpt_4_1_mini: {
    value: 'openai/gpt-4.1-mini',
    desc: 'OpenRouter (GPT-4.1 Mini)',
  },
  trustedRouter_auto: {
    value: 'trustedrouter/auto',
    desc: 'TrustedRouter (Auto Router)',
  },
  trustedRouter_verified: {
    value: 'trustedrouter/verified',
    desc: 'TrustedRouter (Verified)',
  },
  trustedRouter_openai_gpt_6_3_astra: {
    value: 'openai/gpt-6.3-astra',
    desc: 'TrustedRouter (GPT-6.3 Astra)',
  },
  trustedRouter_openai_gpt_6_2_astra: {
    value: 'openai/gpt-6.2-astra',
    desc: 'TrustedRouter (GPT-6.2 Astra)',
  },
  trustedRouter_openai_gpt_6_2_sol: {
    value: 'openai/gpt-6.2-sol',
    desc: 'TrustedRouter (GPT-6.2 Sol)',
  },
  trustedRouter_openai_gpt_6_1_sol: {
    value: 'openai/gpt-6.1-sol',
    desc: 'TrustedRouter (GPT-6.1 Sol)',
  },
  trustedRouter_openai_gpt_6_1_terra: {
    value: 'openai/gpt-6.1-terra',
    desc: 'TrustedRouter (GPT-6.1 Terra)',
  },
  trustedRouter_openai_gpt_6_astra: {
    value: 'openai/gpt-6-astra',
    desc: 'TrustedRouter (GPT-6 Astra)',
  },
  trustedRouter_openai_gpt_6_sol: {
    value: 'openai/gpt-6-sol',
    desc: 'TrustedRouter (GPT-6 Sol)',
  },
  trustedRouter_openai_gpt_6_luna: {
    value: 'openai/gpt-6-luna',
    desc: 'TrustedRouter (GPT-6 Luna)',
  },
  trustedRouter_anthropic_claude_fable5_2: {
    value: 'anthropic/claude-fable-5.2',
    desc: 'TrustedRouter (Claude Fable 5.2)',
  },
  trustedRouter_anthropic_claude_fable5_1: {
    value: 'anthropic/claude-fable-5.1',
    desc: 'TrustedRouter (Claude Fable 5.1)',
  },
  trustedRouter_anthropic_claude_opus5_6: {
    value: 'anthropic/claude-opus-5.6',
    desc: 'TrustedRouter (Claude Opus 5.6)',
  },
  trustedRouter_anthropic_claude_opus5_5: {
    value: 'anthropic/claude-opus-5.5',
    desc: 'TrustedRouter (Claude Opus 5.5)',
  },
  trustedRouter_anthropic_claude_sonnet5_6: {
    value: 'anthropic/claude-sonnet-5.6',
    desc: 'TrustedRouter (Claude Sonnet 5.6)',
  },
  trustedRouter_anthropic_claude_sonnet5_5: {
    value: 'anthropic/claude-sonnet-5.5',
    desc: 'TrustedRouter (Claude Sonnet 5.5)',
  },
  trustedRouter_anthropic_claude_haiku5_5: {
    value: 'anthropic/claude-haiku-5.5',
    desc: 'TrustedRouter (Claude Haiku 5.5)',
  },
  trustedRouter_google_gemini_4_carbon: {
    value: 'google/gemini-4-carbon',
    desc: 'TrustedRouter (Gemini 4 Carbon)',
  },
  trustedRouter_google_gemini_4_neon: {
    value: 'google/gemini-4-neon',
    desc: 'TrustedRouter (Gemini 4 Neon)',
  },
  trustedRouter_google_gemini_4_hydrogen: {
    value: 'google/gemini-4-hydrogen',
    desc: 'TrustedRouter (Gemini 4 Hydrogen)',
  },
  trustedRouter_google_gemini_helium: {
    value: 'google/gemini-helium',
    desc: 'TrustedRouter (Gemini Helium)',
  },
  trustedRouter_google_gemini_3_8_flash: {
    value: 'google/gemini-3.8-flash',
    desc: 'TrustedRouter (Gemini 3.8 Flash)',
  },
  trustedRouter_google_gemini_3_5_flash_lite: {
    value: 'google/gemini-3.5-flash-lite',
    desc: 'TrustedRouter (Gemini 3.5 Flash Lite)',
  },
  trustedRouter_xai_grok_4_7: {
    value: 'x-ai/grok-4.7',
    desc: 'TrustedRouter (Grok 4.7)',
  },
  trustedRouter_xai_grok_4_6: {
    value: 'x-ai/grok-4.6',
    desc: 'TrustedRouter (Grok 4.6)',
  },
  trustedRouter_deepseek_v4_1_flash: {
    value: 'deepseek/deepseek-v4.1-flash',
    desc: 'TrustedRouter (DeepSeek V4.1 Flash)',
  },
  trustedRouter_deepseek_v4_pro: {
    value: 'deepseek/deepseek-v4-pro',
    desc: 'TrustedRouter (DeepSeek V4 Pro)',
  },
  trustedRouter_deepseek_v4_flash: {
    value: 'deepseek/deepseek-v4-flash',
    desc: 'TrustedRouter (DeepSeek V4 Flash)',
  },
  trustedRouter_qwen4_max: {
    value: 'qwen/qwen4-max',
    desc: 'TrustedRouter (Qwen4 Max)',
  },
  trustedRouter_qwen3_8_max: {
    value: 'qwen/qwen3.8-max',
    desc: 'TrustedRouter (Qwen3.8 Max)',
  },
  trustedRouter_qwen3_8_flash: {
    value: 'qwen/qwen3.8-flash',
    desc: 'TrustedRouter (Qwen3.8 Flash)',
  },
  trustedRouter_moonshot_kimi_k3_1_pro: {
    value: 'moonshotai/kimi-k3.1-pro',
    desc: 'TrustedRouter (Kimi K3.1 Pro)',
  },
  trustedRouter_moonshot_kimi_k3: {
    value: 'moonshotai/kimi-k3',
    desc: 'TrustedRouter (Kimi K3)',
  },
  trustedRouter_zai_glm_5_4: {
    value: 'z-ai/glm-5.4',
    desc: 'TrustedRouter (GLM 5.4)',
  },
  trustedRouter_zai_glm_5_3: {
    value: 'z-ai/glm-5.3',
    desc: 'TrustedRouter (GLM 5.3)',
  },
  trustedRouter_zai_glm_5_3_flash: {
    value: 'z-ai/glm-5.3-flash',
    desc: 'TrustedRouter (GLM 5.3 Flash)',
  },
  trustedRouter_mistral_large_4: {
    value: 'mistralai/mistral-large-4',
    desc: 'TrustedRouter (Mistral Large 4)',
  },
  trustedRouter_mistral_5_flash: {
    value: 'mistralai/mistral-5-flash',
    desc: 'TrustedRouter (Mistral 5 Flash)',
  },
  trustedRouter_minimax_m4: {
    value: 'minimax/minimax-m4',
    desc: 'TrustedRouter (MiniMax M4)',
  },
  trustedRouter_minimax_m3: {
    value: 'minimax/minimax-m3',
    desc: 'TrustedRouter (MiniMax M3)',
  },
  trustedRouter_meta_llama_4_maverick: {
    value: 'meta-llama/llama-4-maverick',
    desc: 'TrustedRouter (Llama 4 Maverick)',
  },
  trustedRouter_meta_llama_3_3_70b: {
    value: 'meta-llama/llama-3.3-70b-instruct',
    desc: 'TrustedRouter (Llama 3.3 70B)',
  },
  aiml_openai_gpt_6_1_sol: {
    value: 'openai/gpt-6.1-sol',
    desc: 'AI/ML (GPT-6.1 Sol)',
  },
  aiml_openai_gpt_5_5: {
    value: 'openai/gpt-5-5',
    desc: 'AIML (GPT-5.5)',
  },
  aiml_openai_gpt_5_4: {
    value: 'openai/gpt-5-4',
    desc: 'AIML (GPT-5.4)',
  },
  aiml_openai_gpt_5_1: {
    value: 'openai/gpt-5-1',
    desc: 'AIML (GPT-5.1)',
  },
  aiml_openai_gpt_5: {
    value: 'openai/gpt-5',
    desc: 'AIML (GPT-5)',
  },
  aiml_claude_opus_4_8: {
    value: 'anthropic/claude-opus-4-8',
    desc: 'AIML (Claude Opus 4.8)',
  },
  aiml_claude_haiku_4_5: {
    value: 'anthropic/claude-haiku-4.5',
    desc: 'AIML (Claude Haiku 4.5)',
  },
  aiml_claude_sonnet_4_6_20260218: {
    value: 'anthropic/claude-sonnet-4-6-20260218',
    desc: 'AIML (Claude Sonnet 4.6)',
  },
  aiml_openai_gpt_5_2: {
    value: 'openai/gpt-5-2',
    desc: 'AIML (GPT-5.2)',
  },
  aiml_google_gemini_3_5_flash: {
    value: 'google/gemini-3-5-flash',
    desc: 'AIML (Gemini 3.5 Flash)',
  },
  aiml_google_gemini_3_flash_preview: {
    value: 'google/gemini-3-flash-preview',
    desc: 'AIML (Gemini 3 Flash)',
  },
  aiml_google_gemini_3_1_pro_preview: {
    value: 'google/gemini-3-1-pro-preview',
    desc: 'AIML (Gemini 3.1 Pro)',
  },
  aiml_google_gemini_2_5_pro: {
    value: 'google/gemini-2.5-pro',
    desc: 'AIML (Gemini 2.5 Pro)',
  },
  aiml_google_gemini_2_5_flash: {
    value: 'google/gemini-2.5-flash',
    desc: 'AIML (Gemini 2.5 Flash)',
  },
  aiml_moonshot_kimi_k2_5: {
    value: 'moonshot/kimi-k2-5',
    desc: 'AIML (Kimi K2.5)',
  },
  aiml_deepseek_v4_pro: {
    value: 'deepseek/deepseek-v4-pro',
    desc: 'AIML (DeepSeek V4 Pro)',
  },
  aiml_deepseek_v4_flash: {
    value: 'deepseek/deepseek-v4-flash',
    desc: 'AIML (DeepSeek V4 Flash)',
  },
  googleGemini3_1Pro: {
    value: 'gemini-3.1-pro-preview',
    desc: 'Google (Gemini 3.1 Pro Preview)',
  },
  googleGemini3_5Flash: {
    value: 'gemini-3.5-flash',
    desc: 'Google (Gemini 3.5 Flash)',
  },
  googleGemini3_5FlashLite: {
    value: 'gemini-3.5-flash-lite',
    desc: 'Google (Gemini 3.5 Flash-Lite)',
  },
  googleGemini3_6Flash: {
    value: 'gemini-3.6-flash',
    desc: 'Google (Gemini 3.6 Flash)',
  },
  googleGemini3_7Flash: {
    value: 'gemini-3.7-flash',
    desc: 'Google (Gemini 3.7 Flash)',
  },
  googleGemini3_8Flash: {
    value: 'gemini-3.8-flash',
    desc: 'Google (Gemini 3.8 Flash)',
  },
  googleGemini4Hydrogen: {
    value: 'gemini-4-hydrogen',
    desc: 'Google (Gemini 4 Hydrogen)',
  },
  googleGemini4Neon: {
    value: 'gemini-4-neon',
    desc: 'Google (Gemini 4 Neon)',
  },
  googleGemini4Carbon: {
    value: 'gemini-4-carbon',
    desc: 'Google (Gemini 4 Carbon)',
  },
  googleGeminiHelium: {
    value: 'gemini-helium',
    desc: 'Google (Gemini Helium)',
  },
  googleGemini3Flash: {
    value: 'gemini-3-flash-preview',
    desc: 'Google (Gemini 3 Flash Preview)',
  },
  googleGemini2_5Pro: {
    value: 'gemini-2.5-pro',
    desc: 'Google (Gemini 2.5 Pro)',
  },
  googleGemini2_5Flash: {
    value: 'gemini-2.5-flash',
    desc: 'Google (Gemini 2.5 Flash)',
  },
  googleGemini2_5FlashLite: {
    value: 'gemini-2.5-flash-lite',
    desc: 'Google (Gemini 2.5 Flash-Lite)',
  },
  xaiGrok4_6: {
    value: 'grok-4.6',
    desc: 'xAI (Grok 4.6)',
  },
  xaiGrok4_5: {
    value: 'grok-4.5',
    desc: 'xAI (Grok 4.5)',
  },
  xaiGrok4_3: {
    value: 'grok-4.3',
    desc: 'xAI (Grok 4.3)',
  },
}

for (const modelName in Models) {
  if (isUsingMultiModeModel({ modelName }))
    for (const mode in ModelMode) {
      const key = `${modelName}-${mode}`
      Models[key] = {
        value: mode,
        desc: modelNameToDesc(key, t),
      }
    }
}

/**
 * @typedef {typeof defaultConfig} UserConfig
 */
export const defaultApiModeIds = [
  'claude2WebFree',
  'moonshotWebFree',
  'ollamaModel',
  'customModel',
  'azureOpenAi',
  'chatgptApi6_1Sol',
  'chatgptApi6_1Terra',
  'chatgptApi6Luna',
  'chatgptApi6Astra',
  'xaiGrok4_6',
  'xaiGrok4_5',
  'claudeFable51Api',
  'claudeOpus55Api',
  'claudeSonnet55Api',
  'claudeHaiku55Api',
  'googleGemini3_1Pro',
  'googleGemini3_8Flash',
  'mistralMediumLatest',
  'openRouter_auto',
  'openRouter_free',
  'trustedRouter_auto',
  'aiml_openai_gpt_6_1_sol',
  'nvidiaNim_nemotron_3_super',
]

export const defaultConfig = {
  // general

  /** @type {keyof TriggerMode}*/
  triggerMode: 'manually',
  /** @type {keyof ThemeMode}*/
  themeMode: 'auto',
  /** @type {keyof Models}*/
  modelName: getNavigatorLanguage() === 'zh-Hans' ? 'moonshotWebFree' : 'claude2WebFree',
  apiMode: null,

  preferredLanguage: getNavigatorLanguage(),
  clickIconAction: 'popup',
  insertAtTop: isMobile(),
  alwaysFloatingSidebar: false,
  allowEscToCloseAll: false,
  lockWhenAnswer: true,
  answerScrollMargin: 200,
  autoRegenAfterSwitchModel: false,
  selectionToolsNextToInputBox: false,
  alwaysPinWindow: false,
  focusAfterAnswer: true,

  apiKey: '', // openai ApiKey

  azureApiKey: '',
  azureEndpoint: '',
  azureDeploymentName: '',

  anthropicApiKey: '',
  chatglmApiKey: '',
  moonshotApiKey: '',
  mistralApiKey: '',
  deepSeekApiKey: '',
  nvidiaNimApiKey: '',

  customApiKey: '',

  /** @type {keyof ModelMode}*/
  modelMode: 'balanced',

  customModelApiUrl: 'http://localhost:8000/v1/chat/completions',
  customModelName: 'gpt-4.1',
  githubThirdPartyUrl: 'http://127.0.0.1:3000/conversation',

  ollamaEndpoint: 'http://127.0.0.1:11434',
  ollamaModelName: 'llama4',
  ollamaApiKey: '',
  ollamaKeepAliveTime: '5m',

  openRouterApiKey: '',
  trustedRouterApiKey: '',
  aimlApiKey: '',
  googleApiKey: '',
  xaiApiKey: '',

  // advanced

  maxResponseTokenLength: 2000,
  maxConversationContextLength: 9,
  temperatureOverrideEnabled: false,
  temperature: 1,
  customChatGptWebApiUrl: 'https://chatgpt.com',
  customChatGptWebApiPath: '/backend-api/conversation',
  customOpenAiApiUrl: 'https://api.openai.com',
  customAnthropicApiUrl: 'https://api.anthropic.com',
  geminiWebModel: 'flash',
  geminiWebExtendedThinking: false,
  disableWebModeHistory: true,
  hideContextMenu: false,
  cropText: true,
  siteRegex: 'match nothing',
  useSiteRegexOnly: false,
  inputQuery: '',
  appendQuery: '',
  prependQuery: '',

  // others

  alwaysCreateNewConversationWindow: false,
  // Untouched profiles read this live default list. Customized profiles materialize the
  // visible rows in customApiModes and use knownApiModeDefaultIds to append future defaults.
  activeApiModes: [...defaultApiModeIds],
  customApiModes: [
    {
      groupName: '',
      itemName: '',
      isCustom: false,
      customName: '',
      customUrl: '',
      apiKey: '',
      providerId: '',
      active: false,
    },
  ],
  knownApiModeDefaultIds: [],
  customOpenAIProviders: [],
  providerSecrets: {},
  completedBuiltinProviderIdMigrations: [],
  configSchemaVersion: 2,
  activeSelectionTools: ['translate', 'translateToEn', 'summary', 'polish', 'code', 'ask'],
  customSelectionTools: [
    {
      name: '',
      iconKey: 'explain',
      prompt: 'sample prompt: {{selection}}',
      active: false,
    },
  ],
  activeSiteAdapters: [
    'bilibili',
    'github',
    'gitlab',
    'quora',
    'reddit',
    'youtube',
    'zhihu',
    'stackoverflow',
    'juejin',
    'mp.weixin.qq',
    'followin',
    'arxiv',
  ],
  accessToken: '',
  tokenSavedOn: 0,
  bingAccessToken: '',
  notificationJumpBackTabId: 0,
  chatgptTabId: 0,
  chatgptArkoseReqUrl: '',
  chatgptArkoseReqForm: '',
  kimiMoonShotRefreshToken: '',
  kimiMoonShotAccessToken: '',

  // unchangeable

  userLanguage: getNavigatorLanguage(),
  apiModes: Object.keys(Models),
  chatgptArkoseReqParams: 'cgb=vhwi',
  selectionTools: [
    'explain',
    'translate',
    'translateToEn',
    'summary',
    'polish',
    'sentiment',
    'divide',
    'code',
    'ask',
  ],
  selectionToolsDesc: [
    'Explain',
    'Translate',
    'Translate (To English)',
    'Summary',
    'Polish',
    'Sentiment Analysis',
    'Divide Paragraphs',
    'Code Explain',
    'Ask',
  ],
  // importing configuration will result in gpt-3-encoder being packaged into the output file
  siteAdapters: [
    'bilibili',
    'github',
    'gitlab',
    'quora',
    'reddit',
    'youtube',
    'zhihu',
    'stackoverflow',
    'juejin',
    'mp.weixin.qq',
    'followin',
    'arxiv',
  ],
}

export function isUsingChatgptWebModel(configOrSession) {
  return isInApiModeGroup(chatgptWebModelKeys, configOrSession)
}

export function isUsingClaudeWebModel(configOrSession) {
  return isInApiModeGroup(claudeWebModelKeys, configOrSession)
}

export function isUsingMoonshotWebModel(configOrSession) {
  return isInApiModeGroup(moonshotWebModelKeys, configOrSession)
}

export function isUsingBingWebModel(configOrSession) {
  return isInApiModeGroup(bingWebModelKeys, configOrSession)
}

export function isUsingMultiModeModel(configOrSession) {
  return isInApiModeGroup(bingWebModelKeys, configOrSession)
}

export function isUsingGeminiWebModel(configOrSession) {
  return isInApiModeGroup(bardWebModelKeys, configOrSession)
}

export function isUsingChatgptApiModel(configOrSession) {
  return isInApiModeGroup(chatgptApiModelKeys, configOrSession)
}

export function isUsingGptCompletionApiModel(configOrSession) {
  return isInApiModeGroup(gptApiModelKeys, configOrSession)
}

export function isUsingOpenAiApiModel(configOrSession) {
  return isUsingChatgptApiModel(configOrSession) || isUsingGptCompletionApiModel(configOrSession)
}

export function isUsingClaudeApiModel(configOrSession) {
  return isInApiModeGroup(claudeApiModelKeys, configOrSession)
}

export function isUsingMoonshotApiModel(configOrSession) {
  return isInApiModeGroup(moonshotApiModelKeys, configOrSession)
}

export function isUsingMistralApiModel(configOrSession) {
  return isInApiModeGroup(mistralApiModelKeys, configOrSession)
}

export function isUsingDeepSeekApiModel(configOrSession) {
  return isInApiModeGroup(deepSeekApiModelKeys, configOrSession)
}

export function isUsingNvidiaNimApiModel(configOrSession) {
  return isInApiModeGroup(nvidiaNimApiModelKeys, configOrSession)
}

export function isUsingOpenRouterApiModel(configOrSession) {
  return isInApiModeGroup(openRouterApiModelKeys, configOrSession)
}

export function isUsingTrustedRouterApiModel(configOrSession) {
  return isInApiModeGroup(trustedRouterApiModelKeys, configOrSession)
}

export function isUsingAimlApiModel(configOrSession) {
  return isInApiModeGroup(aimlApiModelKeys, configOrSession)
}

export function isUsingGoogleApiModel(configOrSession) {
  return isInApiModeGroup(googleApiModelKeys, configOrSession)
}

export function isUsingXaiApiModel(configOrSession) {
  return isInApiModeGroup(xaiApiModelKeys, configOrSession)
}

export function isUsingChatGLMApiModel(configOrSession) {
  return isInApiModeGroup(chatglmApiModelKeys, configOrSession)
}

export function isUsingOllamaApiModel(configOrSession) {
  return isInApiModeGroup(ollamaApiModelKeys, configOrSession)
}

export function isUsingAzureOpenAiApiModel(configOrSession) {
  return isInApiModeGroup(azureOpenAiApiModelKeys, configOrSession)
}

export function isUsingGithubThirdPartyApiModel(configOrSession) {
  return isInApiModeGroup(githubThirdPartyApiModelKeys, configOrSession)
}

export function isUsingCustomModel(configOrSession) {
  return isInApiModeGroup(customApiModelKeys, configOrSession)
}

export async function getPreferredLanguageKey() {
  const config = await getUserConfig()
  if (config.preferredLanguage === 'auto') return config.userLanguage
  return config.preferredLanguage
}

const CONFIG_SCHEMA_VERSION = 2

function normalizeText(value) {
  return typeof value === 'string' ? value.trim() : ''
}

function normalizeProviderId(value) {
  return normalizeText(value)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

function normalizeEndpointUrlForCompare(value) {
  return normalizeText(value).replace(/\/+$/, '')
}

function ensureLeadingSlash(value, fallback = '') {
  const normalized = normalizeText(value)
  if (!normalized) return fallback
  return normalized.startsWith('/') ? normalized : `/${normalized}`
}

function getProviderChatCompletionsUrlForCompare(provider) {
  const directUrl = normalizeEndpointUrlForCompare(provider?.chatCompletionsUrl)
  if (directUrl) return directUrl

  let baseUrl = normalizeEndpointUrlForCompare(provider?.baseUrl)
  const path = ensureLeadingSlash(provider?.chatCompletionsPath)
  if (!baseUrl || !path) return ''
  const usesDefaultV1Paths =
    path === '/v1/chat/completions' &&
    ensureLeadingSlash(provider?.completionsPath) === '/v1/completions'
  if (!normalizeText(provider?.completionsUrl) && usesDefaultV1Paths) {
    baseUrl = baseUrl.replace(/\/v1$/i, '')
  }
  return normalizeEndpointUrlForCompare(`${baseUrl}/${path.replace(/^\/+/, '')}`)
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function areStringRecordValuesEqual(leftRecord, rightRecord) {
  const leftIsRecord = isPlainObject(leftRecord)
  const rightIsRecord = isPlainObject(rightRecord)
  if (!leftIsRecord || !rightIsRecord) {
    return !leftIsRecord && !rightIsRecord && leftRecord === rightRecord
  }
  const left = leftRecord
  const right = rightRecord
  const leftKeys = Object.keys(left)
  const rightKeys = Object.keys(right)
  if (leftKeys.length !== rightKeys.length) return false
  for (const key of leftKeys) {
    if (!Object.hasOwn(right, key)) return false
    if (normalizeText(left[key]) !== normalizeText(right[key])) return false
  }
  return true
}

function ensureUniqueProviderId(providerIdSet, preferredId, reservedProviderIds = new Set()) {
  let id = preferredId || 'custom-provider'
  let suffix = 2
  while (providerIdSet.has(id) || (id !== preferredId && reservedProviderIds.has(id))) {
    id = `${preferredId || 'custom-provider'}-${suffix}`
    suffix += 1
  }
  return id
}

function getLegacyProviderIds(value, currentProviderId = '') {
  const normalizedCurrentProviderId = normalizeProviderId(currentProviderId)
  return Array.from(
    new Set(
      (Array.isArray(value) ? value : [])
        .map(normalizeProviderId)
        .filter((providerId) => providerId && providerId !== normalizedCurrentProviderId),
    ),
  )
}

function addLegacyProviderId(target, providerId) {
  const normalizedProviderId = normalizeProviderId(providerId)
  if (!target || !normalizedProviderId) return false
  const legacyProviderIds = getLegacyProviderIds(target.legacyProviderIds, target.providerId)
  if (
    normalizedProviderId === normalizeProviderId(target.providerId) ||
    legacyProviderIds.includes(normalizedProviderId)
  ) {
    return false
  }
  target.legacyProviderIds = [...legacyProviderIds, normalizedProviderId]
  return true
}

function normalizeCustomProviderForStorage(provider, index, providerIdSet, reservedProviderIds) {
  if (!provider || typeof provider !== 'object') return null
  const originalRawId = normalizeText(provider.id)
  const originalId = normalizeProviderId(provider.id)
  const sourceProviderOriginalRawId = normalizeText(provider.sourceProviderId)
  const sourceProviderId = normalizeProviderId(provider.sourceProviderId)
  const preferredId = originalId || `custom-provider-${index + 1}`
  // A replacement ID must not take an ID or a legacy alias of another stored provider.
  const id = ensureUniqueProviderId(providerIdSet, preferredId, reservedProviderIds)
  providerIdSet.add(id)
  const legacyProviderIds = getLegacyProviderIds(
    [...(Array.isArray(provider.legacyProviderIds) ? provider.legacyProviderIds : []), originalId],
    id,
  )
  const chatCompletionsPath = ensureLeadingSlash(
    provider.chatCompletionsPath,
    '/v1/chat/completions',
  )
  const completionsPath = ensureLeadingSlash(provider.completionsPath, '/v1/completions')
  const normalizedLegacyProviderIds = legacyProviderIds.length > 0 ? legacyProviderIds : undefined
  const storageShapeChanged =
    (normalizeText(provider.chatCompletionsPath) || '/v1/chat/completions') !==
      chatCompletionsPath ||
    (normalizeText(provider.completionsPath) || '/v1/completions') !== completionsPath ||
    JSON.stringify(provider.legacyProviderIds) !== JSON.stringify(normalizedLegacyProviderIds)
  return {
    originalId,
    originalRawId,
    sourceProviderOriginalId: sourceProviderId,
    sourceProviderOriginalRawId,
    storageShapeChanged,
    provider: {
      id,
      name: normalizeText(provider.name) || `Custom Provider ${index + 1}`,
      baseUrl: normalizeText(provider.baseUrl),
      chatCompletionsPath,
      completionsPath,
      chatCompletionsUrl: normalizeText(provider.chatCompletionsUrl),
      completionsUrl: normalizeText(provider.completionsUrl),
      enabled: provider.enabled !== false,
      allowLegacyResponseField: provider.allowLegacyResponseField !== false,
      ...(sourceProviderId ? { sourceProviderId } : {}),
      ...(normalizedLegacyProviderIds ? { legacyProviderIds: normalizedLegacyProviderIds } : {}),
    },
  }
}

function migrateUserConfig(options) {
  const migrated = { ...options }
  let dirty = false
  const storageKeysToRemove = []

  if (migrated.customChatGptWebApiUrl === 'https://chat.openai.com') {
    migrated.customChatGptWebApiUrl = 'https://chatgpt.com'
    dirty = true
  }

  const canonicalModelName = canonicalizeModelKey(migrated.modelName)
  if (canonicalModelName !== migrated.modelName) {
    migrated.modelName = canonicalModelName
    dirty = true
  }

  const activeApiModesForCanonicalization =
    Array.isArray(migrated.activeApiModes) &&
    migrated.activeApiModes.some(
      (modelName) =>
        typeof modelName !== 'string' || !modelName.trim() || modelName !== modelName.trim(),
    )
      ? migrated.activeApiModes
          .filter((modelName) => typeof modelName === 'string')
          .map((modelName) => modelName.trim())
          .filter(Boolean)
      : migrated.activeApiModes
  const canonicalActiveApiModes = canonicalizeModelKeyArray(activeApiModesForCanonicalization)
  if (canonicalActiveApiModes !== migrated.activeApiModes) {
    migrated.activeApiModes = canonicalActiveApiModes
    dirty = true
  }

  const hasProviderSecretsRecord = isPlainObject(migrated.providerSecrets)
  const providerSecrets = hasProviderSecretsRecord ? { ...migrated.providerSecrets } : {}
  if (!hasProviderSecretsRecord) {
    dirty = true
  }
  const providerSecretSnapshot = { ...providerSecrets }
  for (const [legacyKey, providerId] of Object.entries(LEGACY_SECRET_KEY_TO_PROVIDER_ID)) {
    const legacyKeyValue = normalizeText(migrated[legacyKey])
    const hasProviderSecret = Object.hasOwn(providerSecrets, providerId)
    if (legacyKeyValue && !hasProviderSecret) {
      providerSecrets[providerId] = legacyKeyValue
      dirty = true
    }
  }
  const completedBuiltinProviderIdMigrations = new Set(
    Array.isArray(migrated.completedBuiltinProviderIdMigrations)
      ? migrated.completedBuiltinProviderIdMigrations.map(normalizeProviderId).filter(Boolean)
      : [],
  )
  const currentBuiltinProviderIdCollisions = new Set(
    (Array.isArray(migrated.customOpenAIProviders) ? migrated.customOpenAIProviders : [])
      .map((provider) => normalizeProviderId(provider?.id))
      .filter((providerId) => NEWLY_RESERVED_BUILTIN_PROVIDER_IDS.has(providerId)),
  )
  const pendingBuiltinProviderIdMigrations = new Set(
    [...NEWLY_RESERVED_BUILTIN_PROVIDER_IDS].filter(
      (providerId) =>
        !completedBuiltinProviderIdMigrations.has(providerId) ||
        currentBuiltinProviderIdCollisions.has(providerId),
    ),
  )

  const builtinProviderIds = new Set(
    Object.values(API_MODE_GROUP_TO_PROVIDER_ID)
      .map((providerId) => normalizeText(providerId))
      .filter((providerId) => providerId),
  )
  const providerIdSet = new Set(builtinProviderIds)
  const providerIdRenameLookup = new Map()
  const providerIdRenames = []
  const rawCustomOpenAIProviders = Array.isArray(migrated.customOpenAIProviders)
    ? migrated.customOpenAIProviders
    : []
  const legacyCustomProviderIds = new Set(
    rawCustomOpenAIProviders
      .map((provider) => normalizeProviderId(provider?.id))
      .filter((providerId) => providerId),
  )
  const reservedProviderIds = new Set([
    ...legacyCustomProviderIds,
    ...rawCustomOpenAIProviders.flatMap((provider) =>
      getLegacyProviderIds(provider?.legacyProviderIds),
    ),
  ])
  const normalizedProviderResults = rawCustomOpenAIProviders
    .map((provider, index) =>
      normalizeCustomProviderForStorage(provider, index, providerIdSet, reservedProviderIds),
    )
    .filter((result) => result && result.provider)
  const unchangedProviderIds = new Set(
    normalizedProviderResults
      .filter(
        ({ originalId, provider }) => originalId && originalId === normalizeProviderId(provider.id),
      )
      .map(({ provider }) => normalizeProviderId(provider.id))
      .filter((id) => id),
  )
  const customOpenAIProviders = normalizedProviderResults.map(
    ({ originalId, originalRawId, sourceProviderOriginalRawId, storageShapeChanged, provider }) => {
      if (storageShapeChanged) {
        dirty = true
      }
      if (normalizeText(originalRawId) !== normalizeText(provider.id)) {
        dirty = true
      }
      if (originalId && originalId !== provider.id) {
        providerIdRenames.push({ oldId: originalId, oldRawId: originalRawId, newId: provider.id })
        if (!providerIdRenameLookup.has(originalId) && !unchangedProviderIds.has(originalId)) {
          providerIdRenameLookup.set(originalId, provider.id)
        }
        dirty = true
      }
      if (
        normalizeText(sourceProviderOriginalRawId) &&
        normalizeText(sourceProviderOriginalRawId) !== normalizeText(provider.sourceProviderId)
      ) {
        dirty = true
      }
      return provider
    },
  )
  for (const provider of customOpenAIProviders) {
    for (const legacyProviderId of getLegacyProviderIds(provider.legacyProviderIds)) {
      providerIdSet.add(legacyProviderId)
    }
  }
  if (!Array.isArray(migrated.customOpenAIProviders)) dirty = true
  const hasCanonicalProviderIdCollision = (providerId) =>
    normalizedProviderResults.filter(({ originalId }) => originalId === providerId).length > 1
  const resolveRenamedProviderId = (providerId, providerIdRaw, customUrl) => {
    const providerIdCandidates = normalizedProviderResults.filter(
      ({ originalId }) => originalId === providerId,
    )
    if (providerIdCandidates.length > 1) {
      const normalizedProviderIdRaw = normalizeText(providerIdRaw)
      const rawIdMatches = providerIdCandidates.filter(
        ({ originalRawId }) => normalizeText(originalRawId) === normalizedProviderIdRaw,
      )
      if (rawIdMatches.length === 1) {
        return rawIdMatches[0].provider.id
      }
      const normalizedCustomUrl = normalizeEndpointUrlForCompare(customUrl)
      if (normalizedCustomUrl) {
        const matchingProviderIds = providerIdCandidates
          .filter(
            ({ provider }) =>
              getProviderChatCompletionsUrlForCompare(provider) === normalizedCustomUrl,
          )
          .map(({ provider }) => provider.id)
        if (matchingProviderIds.length === 1) {
          return matchingProviderIds[0]
        }
      }
      return undefined
    }
    const renamedProviderId = providerIdRenameLookup.get(providerId)
    if (renamedProviderId) return renamedProviderId
    if (!NEWLY_RESERVED_BUILTIN_PROVIDER_IDS.has(providerId)) return undefined

    const legacyProviderIdMatches = customOpenAIProviders.filter((provider) =>
      getLegacyProviderIds(provider.legacyProviderIds).includes(providerId),
    )
    if (legacyProviderIdMatches.length !== 1 || legacyProviderIdMatches[0].enabled === false) {
      return undefined
    }
    return legacyProviderIdMatches[0].id
  }

  for (const {
    sourceProviderOriginalId,
    sourceProviderOriginalRawId,
    provider,
  } of normalizedProviderResults) {
    const currentSourceProviderId = normalizeProviderId(provider?.sourceProviderId)
    if (!currentSourceProviderId) {
      continue
    }
    const renamedSourceProviderByRawId = providerIdRenames.find(
      ({ oldRawId }) =>
        normalizeText(oldRawId) &&
        normalizeText(oldRawId) === normalizeText(sourceProviderOriginalRawId),
    )
    const renamedSourceProviderId =
      (renamedSourceProviderByRawId && !unchangedProviderIds.has(sourceProviderOriginalId)
        ? renamedSourceProviderByRawId.newId
        : '') ||
      (!builtinProviderIds.has(sourceProviderOriginalId)
        ? providerIdRenameLookup.get(sourceProviderOriginalId)
        : '')
    if (renamedSourceProviderId && currentSourceProviderId !== renamedSourceProviderId) {
      provider.sourceProviderId = renamedSourceProviderId
      dirty = true
    }
  }

  const rawProviderSecretIdsToDelete = new Set()
  const builtinProviderSecretIdsToDelete = new Map()
  for (const {
    oldId: oldProviderId,
    oldRawId: oldRawProviderId,
    newId: newProviderId,
  } of providerIdRenames) {
    if (oldProviderId === newProviderId) continue
    if (!legacyCustomProviderIds.has(oldProviderId)) continue
    const hasRawIdSecret = Object.hasOwn(providerSecretSnapshot, oldRawProviderId)
    const hasNormalizedIdSecret = Object.hasOwn(providerSecretSnapshot, oldProviderId)
    const hasDistinctRawId = oldRawProviderId !== oldProviderId
    const usesBuiltinSecretSlot = builtinProviderIds.has(oldProviderId)
    const isPendingBuiltinProviderIdMigration =
      usesBuiltinSecretSlot && pendingBuiltinProviderIdMigrations.has(oldProviderId)
    const hasMultipleProviderIdRenames =
      normalizedProviderResults.filter(({ originalId }) => originalId === oldProviderId).length > 1
    const hasUniqueCanonicalRawIdOwner =
      normalizedProviderResults.filter(
        ({ originalId, originalRawId }) =>
          originalId === oldProviderId && originalRawId === oldProviderId,
      ).length === 1
    const rawIdSecret = hasRawIdSecret ? providerSecretSnapshot[oldRawProviderId] : undefined
    const normalizedIdSecret = hasNormalizedIdSecret
      ? providerSecretSnapshot[oldProviderId]
      : undefined
    const rawSecretValue = normalizeText(rawIdSecret)
    const normalizedSecretValue = normalizeText(normalizedIdSecret)
    const builtinLegacyKey = LEGACY_API_KEY_FIELD_BY_PROVIDER_ID[oldProviderId]
    const builtinLegacySecret = builtinLegacyKey ? normalizeText(migrated[builtinLegacyKey]) : ''
    const normalizedSecretBelongsToBuiltin =
      isPendingBuiltinProviderIdMigration &&
      builtinLegacySecret &&
      builtinLegacySecret === normalizeText(normalizedIdSecret)
    if (hasDistinctRawId && hasRawIdSecret && !unchangedProviderIds.has(oldProviderId)) {
      rawProviderSecretIdsToDelete.add(oldRawProviderId)
    }
    if (
      !usesBuiltinSecretSlot &&
      hasMultipleProviderIdRenames &&
      hasUniqueCanonicalRawIdOwner &&
      !hasDistinctRawId &&
      hasRawIdSecret
    ) {
      rawProviderSecretIdsToDelete.add(oldProviderId)
    }
    let hasOldSecret = false
    let oldSecret
    let usesNormalizedBuiltinSecretSlot = false
    if (
      hasDistinctRawId &&
      hasRawIdSecret &&
      (hasMultipleProviderIdRenames ||
        !isPendingBuiltinProviderIdMigration ||
        !hasNormalizedIdSecret ||
        normalizedSecretBelongsToBuiltin ||
        rawSecretValue)
    ) {
      hasOldSecret = true
      oldSecret =
        !usesBuiltinSecretSlot && rawIdSecret === '' && hasNormalizedIdSecret
          ? normalizedIdSecret
          : rawIdSecret
    } else if (
      isPendingBuiltinProviderIdMigration &&
      hasNormalizedIdSecret &&
      !normalizedSecretBelongsToBuiltin &&
      (!hasMultipleProviderIdRenames || !hasUniqueCanonicalRawIdOwner || !hasDistinctRawId) &&
      (normalizedSecretValue || !rawSecretValue)
    ) {
      hasOldSecret = true
      oldSecret = normalizedIdSecret
      usesNormalizedBuiltinSecretSlot = true
    } else if (
      !usesBuiltinSecretSlot &&
      (!hasMultipleProviderIdRenames || !hasDistinctRawId) &&
      (hasRawIdSecret || hasNormalizedIdSecret)
    ) {
      hasOldSecret = true
      oldSecret =
        hasRawIdSecret && rawIdSecret !== ''
          ? rawIdSecret
          : hasNormalizedIdSecret
          ? normalizedIdSecret
          : rawIdSecret
    }
    if (
      hasOldSecret &&
      (!Object.hasOwn(providerSecrets, newProviderId) ||
        providerSecrets[newProviderId] !== oldSecret)
    ) {
      providerSecrets[newProviderId] = oldSecret
      dirty = true
    }
    if (
      usesNormalizedBuiltinSecretSlot ||
      (isPendingBuiltinProviderIdMigration &&
        hasNormalizedIdSecret &&
        !normalizedSecretBelongsToBuiltin &&
        !normalizedSecretValue &&
        rawSecretValue)
    ) {
      builtinProviderSecretIdsToDelete.set(oldProviderId, normalizedIdSecret)
    }
  }
  for (const providerId of rawProviderSecretIdsToDelete) {
    if (Object.hasOwn(providerSecrets, providerId)) {
      delete providerSecrets[providerId]
      dirty = true
    }
  }
  for (const [providerId, migratedCustomSecret] of builtinProviderSecretIdsToDelete) {
    const legacyKey = LEGACY_API_KEY_FIELD_BY_PROVIDER_ID[providerId]
    const builtinLegacySecret = legacyKey ? normalizeText(migrated[legacyKey]) : ''
    if (builtinLegacySecret && builtinLegacySecret !== normalizeText(migratedCustomSecret)) {
      if (providerSecrets[providerId] !== builtinLegacySecret) {
        providerSecrets[providerId] = builtinLegacySecret
        dirty = true
      }
      continue
    }
    if (Object.hasOwn(providerSecrets, providerId)) {
      delete providerSecrets[providerId]
      dirty = true
    }
    if (legacyKey && normalizeText(migrated[legacyKey])) {
      migrated[legacyKey] = ''
      dirty = true
    }
  }
  for (const providerId of NEWLY_RESERVED_BUILTIN_PROVIDER_IDS) {
    completedBuiltinProviderIdMigrations.add(providerId)
  }
  const completedBuiltinProviderIdMigrationList = [...completedBuiltinProviderIdMigrations]
  if (
    JSON.stringify(migrated.completedBuiltinProviderIdMigrations) !==
    JSON.stringify(completedBuiltinProviderIdMigrationList)
  ) {
    migrated.completedBuiltinProviderIdMigrations = completedBuiltinProviderIdMigrationList
    dirty = true
  }

  const activeCustomProviderIds = new Set(
    customOpenAIProviders.map((provider) => normalizeText(provider?.id)).filter(Boolean),
  )

  for (const { originalRawId, provider } of normalizedProviderResults) {
    const rawProviderId = normalizeText(originalRawId)
    const normalizedProviderId = normalizeText(provider?.id)
    if (!rawProviderId || !normalizedProviderId || rawProviderId === normalizedProviderId) continue
    if (builtinProviderIds.has(normalizeProviderId(rawProviderId))) continue
    if (!Object.hasOwn(providerSecrets, rawProviderId)) continue
    const snapshotHasRawSecret = Object.hasOwn(providerSecretSnapshot, rawProviderId)
    const snapshotRawSecret = snapshotHasRawSecret
      ? providerSecretSnapshot[rawProviderId]
      : undefined
    const hasCanonicalProviderIdCollision =
      normalizedProviderResults.filter(
        ({ originalId }) => originalId === normalizeProviderId(rawProviderId),
      ).length > 1
    if (hasCanonicalProviderIdCollision && !snapshotHasRawSecret) continue
    const shouldPreferDistinctRawSecret =
      snapshotHasRawSecret && snapshotRawSecret !== '' && hasCanonicalProviderIdCollision
    const rawSecret = shouldPreferDistinctRawSecret
      ? snapshotRawSecret
      : providerSecrets[rawProviderId]
    const shouldPreserveRawSecretSlot =
      builtinProviderIds.has(rawProviderId) || activeCustomProviderIds.has(rawProviderId)
    if (shouldPreferDistinctRawSecret || !Object.hasOwn(providerSecrets, normalizedProviderId)) {
      providerSecrets[normalizedProviderId] = rawSecret
      dirty = true
    }
    if (!shouldPreserveRawSecretSlot) {
      delete providerSecrets[rawProviderId]
      dirty = true
    }
  }

  let customApiModes = Array.isArray(migrated.customApiModes)
    ? migrated.customApiModes.map((apiMode) => canonicalizeApiMode({ ...apiMode }))
    : []
  if (!Array.isArray(migrated.customApiModes)) dirty = true

  let customProviderCounter = customOpenAIProviders.length
  let customApiModesDirty =
    Array.isArray(migrated.customApiModes) &&
    JSON.stringify(customApiModes) !== JSON.stringify(migrated.customApiModes)
  let customProvidersDirty = false
  const migratedCustomModeProviderIds = new Map()
  const migratedCustomModeProviderIdsByCanonicalSignature = new Map()
  const pendingLegacyCustomUrlProviderSecretBackfillIds = new Set()
  const getLegacyCustomProviderSecret = () =>
    normalizeText(providerSecrets['legacy-custom-default'])
  const hasOwnProviderSecret = (providerId) =>
    Object.prototype.hasOwnProperty.call(providerSecrets, providerId)
  const backfillLegacyCustomUrlProviderSecret = (providerId) => {
    const normalizedProviderId = normalizeText(providerId)
    const legacyCustomProviderSecret = getLegacyCustomProviderSecret()
    if (
      !normalizedProviderId ||
      !legacyCustomProviderSecret ||
      hasOwnProviderSecret(normalizedProviderId)
    ) {
      return false
    }
    providerSecrets[normalizedProviderId] = legacyCustomProviderSecret
    dirty = true
    return true
  }
  const queueLegacyCustomUrlProviderSecretBackfill = (providerId) => {
    const normalizedProviderId = normalizeText(providerId)
    if (!normalizedProviderId || hasOwnProviderSecret(normalizedProviderId)) return
    if (!backfillLegacyCustomUrlProviderSecret(normalizedProviderId)) {
      pendingLegacyCustomUrlProviderSecretBackfillIds.add(normalizedProviderId)
    }
  }
  const backfillPendingLegacyCustomUrlProviderSecrets = () => {
    for (const providerId of pendingLegacyCustomUrlProviderSecretBackfillIds) {
      if (backfillLegacyCustomUrlProviderSecret(providerId) || hasOwnProviderSecret(providerId)) {
        pendingLegacyCustomUrlProviderSecretBackfillIds.delete(providerId)
      }
    }
  }
  const getCustomModeMigrationSignature = (apiMode, includeRawProviderId = true) =>
    JSON.stringify({
      groupName: normalizeText(apiMode?.groupName),
      itemName: normalizeText(apiMode?.itemName),
      isCustom: Boolean(apiMode?.isCustom),
      customName: normalizeText(apiMode?.customName),
      customUrl: normalizeEndpointUrlForCompare(normalizeText(apiMode?.customUrl)),
      ...(includeRawProviderId
        ? {
            providerIdRaw: normalizeText(
              typeof apiMode?.providerId === 'string' ? apiMode.providerId : '',
            ),
          }
        : {}),
      providerId: normalizeProviderId(
        typeof apiMode?.providerId === 'string' ? apiMode.providerId : '',
      ),
      apiKey: normalizeText(apiMode?.apiKey),
    })
  const isProviderSecretCompatibleForCustomMode = (modeApiKey, providerSecret) => {
    const effectiveModeKey = normalizeText(modeApiKey) || getLegacyCustomProviderSecret()
    if (effectiveModeKey) {
      return !providerSecret || providerSecret === effectiveModeKey
    }
    return !providerSecret
  }
  const materializeCustomProviderForMode = (targetProviderId, preferredName) => {
    customProviderCounter += 1
    const sourceProvider = customOpenAIProviders.find((item) => item.id === targetProviderId)
    const providerName =
      normalizeText(preferredName) ||
      normalizeText(sourceProvider?.name) ||
      `Custom Provider ${customProviderCounter}`
    const preferredId =
      normalizeProviderId(preferredName) ||
      normalizeProviderId(sourceProvider?.name) ||
      `custom-provider-${customProviderCounter}`
    const providerId = ensureUniqueProviderId(providerIdSet, preferredId)
    providerIdSet.add(providerId)
    const legacyProviderIds = getLegacyProviderIds(
      [
        ...(Array.isArray(sourceProvider?.legacyProviderIds)
          ? sourceProvider.legacyProviderIds
          : []),
        ...(targetProviderId === 'legacy-custom-default' ? [] : [targetProviderId]),
      ],
      providerId,
    )
    const provider = sourceProvider
      ? {
          ...sourceProvider,
          id: providerId,
          name: providerName,
          ...(legacyProviderIds.length > 0 ? { legacyProviderIds } : {}),
        }
      : {
          id: providerId,
          name: providerName,
          baseUrl: '',
          chatCompletionsPath: '/v1/chat/completions',
          completionsPath: '/v1/completions',
          chatCompletionsUrl:
            normalizeText(migrated.customModelApiUrl) || defaultConfig.customModelApiUrl,
          completionsUrl: '',
          enabled: true,
          allowLegacyResponseField: true,
          ...(legacyProviderIds.length > 0 ? { legacyProviderIds } : {}),
        }
    customOpenAIProviders.push(provider)
    customProvidersDirty = true
    dirty = true
    return providerId
  }
  const promoteCustomModeApiKeyToProvider = (apiMode, apiModeKey) => {
    const targetProviderId = normalizeProviderId(apiMode.providerId) || 'legacy-custom-default'
    const targetsUnresolvedReservedBuiltin =
      NEWLY_RESERVED_BUILTIN_PROVIDER_IDS.has(targetProviderId) &&
      !customOpenAIProviders.some((provider) => provider.id === targetProviderId)
    if (targetsUnresolvedReservedBuiltin) return ''

    const existingProviderSecret = normalizeText(providerSecrets[targetProviderId])
    if (!hasOwnProviderSecret(targetProviderId)) {
      providerSecrets[targetProviderId] = apiModeKey
      dirty = true
      return targetProviderId
    }
    if (existingProviderSecret === apiModeKey) {
      return targetProviderId
    }
    const reassignedProviderId = materializeCustomProviderForMode(
      targetProviderId,
      apiMode.customName,
    )
    providerSecrets[reassignedProviderId] = apiModeKey
    dirty = true
    return reassignedProviderId
  }
  for (const apiMode of customApiModes) {
    if (!apiMode || typeof apiMode !== 'object') continue
    if (apiMode.groupName !== 'customApiModelKeys') {
      const nonCustomApiModeKey = normalizeText(apiMode.apiKey)
      if (nonCustomApiModeKey) {
        const targetProviderId =
          API_MODE_GROUP_TO_PROVIDER_ID[normalizeText(apiMode.groupName)] ||
          normalizeText(apiMode.providerId)
        if (targetProviderId) {
          if (!hasOwnProviderSecret(targetProviderId)) {
            providerSecrets[targetProviderId] = nonCustomApiModeKey
            dirty = true
          }
          apiMode.apiKey = ''
          customApiModesDirty = true
        }
      }
      if (normalizeText(apiMode.providerId)) {
        apiMode.providerId = ''
        customApiModesDirty = true
      }
      continue
    }

    const originalCustomModeSignature = getCustomModeMigrationSignature(apiMode)
    const originalCanonicalCustomModeSignature = getCustomModeMigrationSignature(apiMode, false)
    const existingProviderIdRaw = typeof apiMode.providerId === 'string' ? apiMode.providerId : ''
    const existingProviderId = normalizeProviderId(existingProviderIdRaw)
    if (existingProviderId && existingProviderIdRaw !== existingProviderId) {
      apiMode.providerId = existingProviderId
      customApiModesDirty = true
    }
    let providerIdAssignedFromLegacyCustomUrl = false
    const renamedProviderId = resolveRenamedProviderId(
      existingProviderId,
      existingProviderIdRaw,
      apiMode.customUrl,
    )
    if (renamedProviderId && normalizeText(apiMode.providerId) !== renamedProviderId) {
      apiMode.providerId = renamedProviderId
      addLegacyProviderId(apiMode, existingProviderId)
      customApiModesDirty = true
    }

    if (!normalizeText(apiMode.providerId)) {
      const customUrl = normalizeText(apiMode.customUrl)
      const normalizedCustomUrl = normalizeEndpointUrlForCompare(customUrl)
      if (customUrl) {
        const apiModeKeyForMatch = normalizeText(apiMode.apiKey)
        let provider = customOpenAIProviders.find((item) => {
          if (normalizeEndpointUrlForCompare(item.chatCompletionsUrl) !== normalizedCustomUrl)
            return false
          const existingSecret = normalizeText(providerSecrets[item.id])
          return isProviderSecretCompatibleForCustomMode(apiModeKeyForMatch, existingSecret)
        })
        if (!provider) {
          customProviderCounter += 1
          const preferredId =
            normalizeProviderId(apiMode.customName) || `custom-provider-${customProviderCounter}`
          const providerId = ensureUniqueProviderId(providerIdSet, preferredId)
          providerIdSet.add(providerId)
          provider = {
            id: providerId,
            name: normalizeText(apiMode.customName) || `Custom Provider ${customProviderCounter}`,
            baseUrl: '',
            chatCompletionsPath: '/v1/chat/completions',
            completionsPath: '/v1/completions',
            chatCompletionsUrl: customUrl,
            completionsUrl: '',
            enabled: true,
            allowLegacyResponseField: true,
          }
          customOpenAIProviders.push(provider)
          customProvidersDirty = true
        }
        apiMode.providerId = provider.id
        if (normalizeText(apiMode.customUrl)) {
          apiMode.customUrl = ''
        }
        providerIdAssignedFromLegacyCustomUrl = true
      } else {
        apiMode.providerId = 'legacy-custom-default'
      }
      customApiModesDirty = true
    }

    const apiModeKey = normalizeText(apiMode.apiKey)
    if (apiModeKey) {
      const promotedProviderId = promoteCustomModeApiKeyToProvider(apiMode, apiModeKey)
      if (promotedProviderId) {
        if (normalizeText(apiMode.providerId) !== promotedProviderId) {
          const previousProviderId = apiMode.providerId
          apiMode.providerId = promotedProviderId
          addLegacyProviderId(apiMode, previousProviderId)
          customApiModesDirty = true
        }
        if (normalizeText(apiMode.apiKey)) {
          // Mode-level custom keys are treated as legacy data; after migration,
          // providerSecrets is the single source of truth.
          apiMode.apiKey = ''
          customApiModesDirty = true
        }
      }
    } else if (providerIdAssignedFromLegacyCustomUrl) {
      queueLegacyCustomUrlProviderSecretBackfill(apiMode.providerId)
    }

    migratedCustomModeProviderIds.set(
      originalCustomModeSignature,
      normalizeText(apiMode.providerId),
    )
    const migratedProviderId = normalizeText(apiMode.providerId)
    if (
      !migratedCustomModeProviderIdsByCanonicalSignature.has(originalCanonicalCustomModeSignature)
    ) {
      migratedCustomModeProviderIdsByCanonicalSignature.set(
        originalCanonicalCustomModeSignature,
        migratedProviderId,
      )
    } else if (
      migratedCustomModeProviderIdsByCanonicalSignature.get(
        originalCanonicalCustomModeSignature,
      ) !== migratedProviderId
    ) {
      migratedCustomModeProviderIdsByCanonicalSignature.set(
        originalCanonicalCustomModeSignature,
        '',
      )
    }
  }
  backfillPendingLegacyCustomUrlProviderSecrets()

  if (migrated.apiMode && typeof migrated.apiMode === 'object') {
    const selectedApiMode = canonicalizeApiMode({ ...migrated.apiMode })
    let selectedApiModeDirty = JSON.stringify(selectedApiMode) !== JSON.stringify(migrated.apiMode)
    const selectedIsCustom = selectedApiMode.groupName === 'customApiModelKeys'
    let selectedProviderIdAssignedFromLegacyCustomUrl = false
    const originalSelectedCustomModeSignature = selectedIsCustom
      ? getCustomModeMigrationSignature(selectedApiMode)
      : ''
    const originalSelectedCanonicalCustomModeSignature = selectedIsCustom
      ? getCustomModeMigrationSignature(selectedApiMode, false)
      : ''
    const originalSelectedCanonicalProviderId = selectedIsCustom
      ? normalizeProviderId(selectedApiMode.providerId)
      : ''
    const selectedCanonicalProviderIdHasCollision =
      selectedIsCustom && hasCanonicalProviderIdCollision(originalSelectedCanonicalProviderId)

    if (selectedIsCustom) {
      const existingSelectedProviderIdRaw =
        typeof selectedApiMode.providerId === 'string' ? selectedApiMode.providerId : ''
      const existingSelectedProviderId = normalizeProviderId(existingSelectedProviderIdRaw)
      if (
        existingSelectedProviderId &&
        existingSelectedProviderIdRaw !== existingSelectedProviderId
      ) {
        selectedApiMode.providerId = existingSelectedProviderId
        selectedApiModeDirty = true
      }
      const renamedSelectedProviderId = resolveRenamedProviderId(
        existingSelectedProviderId,
        existingSelectedProviderIdRaw,
        selectedApiMode.customUrl,
      )
      if (
        renamedSelectedProviderId &&
        normalizeText(selectedApiMode.providerId) !== renamedSelectedProviderId
      ) {
        selectedApiMode.providerId = renamedSelectedProviderId
        addLegacyProviderId(selectedApiMode, existingSelectedProviderId)
        selectedApiModeDirty = true
      }
    }

    if (selectedIsCustom) {
      const exactMigratedProviderId = migratedCustomModeProviderIds.get(
        originalSelectedCustomModeSignature,
      )
      const migratedProviderId =
        exactMigratedProviderId ||
        (!selectedCanonicalProviderIdHasCollision &&
        normalizeText(selectedApiMode.providerId) === originalSelectedCanonicalProviderId
          ? migratedCustomModeProviderIdsByCanonicalSignature.get(
              originalSelectedCanonicalCustomModeSignature,
            )
          : '')
      if (migratedProviderId && normalizeText(selectedApiMode.providerId) !== migratedProviderId) {
        const previousSelectedProviderId = selectedApiMode.providerId
        selectedApiMode.providerId = migratedProviderId
        addLegacyProviderId(selectedApiMode, previousSelectedProviderId)
        selectedApiModeDirty = true
      }
    }

    if (selectedIsCustom && !normalizeText(selectedApiMode.providerId)) {
      const customUrl = normalizeText(selectedApiMode.customUrl)
      const normalizedCustomUrl = normalizeEndpointUrlForCompare(customUrl)
      if (customUrl) {
        const selectedApiModeKeyForMatch = normalizeText(selectedApiMode.apiKey)
        let provider = customOpenAIProviders.find((item) => {
          if (normalizeEndpointUrlForCompare(item.chatCompletionsUrl) !== normalizedCustomUrl)
            return false
          const existingSecret = normalizeText(providerSecrets[item.id])
          return isProviderSecretCompatibleForCustomMode(selectedApiModeKeyForMatch, existingSecret)
        })
        if (!provider) {
          customProviderCounter += 1
          const preferredId =
            normalizeProviderId(selectedApiMode.customName) ||
            `custom-provider-${customProviderCounter}`
          const providerId = ensureUniqueProviderId(providerIdSet, preferredId)
          providerIdSet.add(providerId)
          provider = {
            id: providerId,
            name:
              normalizeText(selectedApiMode.customName) ||
              `Custom Provider ${customProviderCounter}`,
            baseUrl: '',
            chatCompletionsPath: '/v1/chat/completions',
            completionsPath: '/v1/completions',
            chatCompletionsUrl: customUrl,
            completionsUrl: '',
            enabled: true,
            allowLegacyResponseField: true,
          }
          customOpenAIProviders.push(provider)
          customProvidersDirty = true
        }
        selectedApiMode.providerId = provider.id
        if (normalizeText(selectedApiMode.customUrl)) {
          selectedApiMode.customUrl = ''
          selectedApiModeDirty = true
        }
        selectedProviderIdAssignedFromLegacyCustomUrl = true
      } else {
        selectedApiMode.providerId = 'legacy-custom-default'
      }
      selectedApiModeDirty = true
    }

    const selectedApiModeKey = normalizeText(selectedApiMode.apiKey)
    const selectedTargetProviderId = selectedIsCustom
      ? normalizeText(selectedApiMode.providerId) || 'legacy-custom-default'
      : API_MODE_GROUP_TO_PROVIDER_ID[normalizeText(selectedApiMode.groupName)] ||
        normalizeText(selectedApiMode.providerId)
    if (
      selectedIsCustom &&
      selectedProviderIdAssignedFromLegacyCustomUrl &&
      !selectedApiModeKey &&
      selectedTargetProviderId
    ) {
      queueLegacyCustomUrlProviderSecretBackfill(selectedTargetProviderId)
    }
    if (selectedApiModeKey) {
      const migratedProviderId = selectedIsCustom
        ? migratedCustomModeProviderIds.get(originalSelectedCustomModeSignature)
        : ''
      if (migratedProviderId && normalizeText(selectedApiMode.providerId) !== migratedProviderId) {
        const previousSelectedProviderId = selectedApiMode.providerId
        selectedApiMode.providerId = migratedProviderId
        addLegacyProviderId(selectedApiMode, previousSelectedProviderId)
        selectedApiModeDirty = true
      }
      const targetProviderId = selectedIsCustom
        ? promoteCustomModeApiKeyToProvider(selectedApiMode, selectedApiModeKey)
        : API_MODE_GROUP_TO_PROVIDER_ID[normalizeText(selectedApiMode.groupName)] ||
          normalizeText(selectedApiMode.providerId)
      if (targetProviderId && normalizeText(selectedApiMode.providerId) !== targetProviderId) {
        const previousSelectedProviderId = selectedApiMode.providerId
        selectedApiMode.providerId = targetProviderId
        if (selectedIsCustom) {
          addLegacyProviderId(selectedApiMode, previousSelectedProviderId)
        }
        selectedApiModeDirty = true
      }
      if (targetProviderId && !selectedIsCustom && !hasOwnProviderSecret(targetProviderId)) {
        providerSecrets[targetProviderId] = selectedApiModeKey
        dirty = true
      }
      if (targetProviderId) {
        selectedApiMode.apiKey = ''
        selectedApiModeDirty = true
      }
    }
    backfillPendingLegacyCustomUrlProviderSecrets()

    if (!selectedIsCustom && normalizeText(selectedApiMode.providerId)) {
      selectedApiMode.providerId = ''
      selectedApiModeDirty = true
    }

    if (selectedApiModeDirty) {
      migrated.apiMode = selectedApiMode
      dirty = true
    }
  }

  const currentDefaultIds = canonicalizeModelKeyArray([...defaultApiModeIds])
  const migrationConfig = {
    ...defaultConfig,
    ...migrated,
    customApiModes,
    customOpenAIProviders,
    providerSecrets,
  }
  const configuredCustomApiModes = getApiModesFromConfig(
    {
      ...migrationConfig,
      activeApiModes: [],
    },
    false,
  )
  const hasStoredActiveApiModes = Array.isArray(migrated.activeApiModes)
  const rawKnownApiModeDefaultIds = migrated.knownApiModeDefaultIds
  const hasCurrentBaseline =
    Number(migrated.configSchemaVersion) >= 2 &&
    Array.isArray(rawKnownApiModeDefaultIds) &&
    (currentDefaultIds.length === 0 || rawKnownApiModeDefaultIds.length > 0) &&
    rawKnownApiModeDefaultIds.every(
      (modelName) => typeof modelName === 'string' && Boolean(modelName.trim()),
    )
  const isLiveDefaultProfile =
    !hasStoredActiveApiModes && !hasCurrentBaseline && configuredCustomApiModes.length === 0

  if (isLiveDefaultProfile) {
    if (Object.hasOwn(options, 'activeApiModes')) {
      delete migrated.activeApiModes
      storageKeysToRemove.push('activeApiModes')
      dirty = true
    }
    if (Object.hasOwn(options, 'knownApiModeDefaultIds')) {
      delete migrated.knownApiModeDefaultIds
      storageKeysToRemove.push('knownApiModeDefaultIds')
      dirty = true
    }
  } else {
    const activeApiModesForMaterialization = hasStoredActiveApiModes
      ? migrated.activeApiModes
      : hasCurrentBaseline
      ? []
      : [...currentDefaultIds]

    if (!hasStoredActiveApiModes && hasCurrentBaseline) {
      migrated.activeApiModes = []
      dirty = true
    }

    if (!hasCurrentBaseline || activeApiModesForMaterialization.length > 0) {
      customApiModes = getApiModesFromConfig(
        {
          ...migrationConfig,
          activeApiModes: activeApiModesForMaterialization,
          customApiModes,
        },
        false,
      )
      migrated.activeApiModes = []
      dirty = true
    }

    let knownApiModeDefaultIds = hasCurrentBaseline
      ? canonicalizeModelKeyArray(
          migrated.knownApiModeDefaultIds
            .filter((modelName) => typeof modelName === 'string')
            .map((modelName) => modelName.trim())
            .filter(Boolean),
        )
      : currentDefaultIds

    if (hasCurrentBaseline) {
      const reconciled = reconcileMaterializedApiModeDefaults(
        {
          ...migrationConfig,
          activeApiModes: [],
          customApiModes,
        },
        currentDefaultIds,
        knownApiModeDefaultIds,
      )
      customApiModes = reconciled.customApiModes
      knownApiModeDefaultIds = reconciled.knownApiModeDefaultIds
      if (reconciled.changed) dirty = true
    }

    if (
      JSON.stringify(migrated.knownApiModeDefaultIds) !== JSON.stringify(knownApiModeDefaultIds)
    ) {
      dirty = true
    }
    migrated.knownApiModeDefaultIds = knownApiModeDefaultIds
  }

  if (customProvidersDirty) dirty = true
  if (customApiModesDirty) dirty = true

  if (migrated.configSchemaVersion !== CONFIG_SCHEMA_VERSION) {
    migrated.configSchemaVersion = CONFIG_SCHEMA_VERSION
    dirty = true
  }

  migrated.providerSecrets = providerSecrets
  migrated.customOpenAIProviders = customOpenAIProviders
  migrated.customApiModes = customApiModes

  // Reverse-sync providerSecrets to legacy fields for backward compatibility
  // so that older extension versions can still read the keys.
  for (const [legacyKey, providerId] of Object.entries(LEGACY_SECRET_KEY_TO_PROVIDER_ID)) {
    const hasProviderSecret = Object.hasOwn(providerSecrets, providerId)
    const providerSecret = normalizeText(providerSecrets[providerId])
    if (providerSecret && normalizeText(migrated[legacyKey]) !== providerSecret) {
      migrated[legacyKey] = providerSecret
      dirty = true
    } else if (hasProviderSecret && !providerSecret && normalizeText(migrated[legacyKey])) {
      migrated[legacyKey] = ''
      dirty = true
    }
  }

  return { migrated, dirty, storageKeysToRemove }
}

/**
 * get user config from local storage
 * @returns {Promise<UserConfig>}
 */
export async function getUserConfig() {
  // Also fetch old keys for migration
  const options = await Browser.storage.local.get([
    ...Object.keys(defaultConfig),
    'claudeApiKey',
    'customClaudeApiUrl',
  ])

  // Migrate legacy Claude-named keys to Anthropic-named keys.
  // If both old/new keys coexist (for example after a partial migration),
  // keep the Anthropic-named keys and clean up the legacy Claude-named keys.
  if (options.claudeApiKey !== undefined) {
    if (options.anthropicApiKey === undefined) {
      options.anthropicApiKey = options.claudeApiKey
      try {
        await Browser.storage.local.set({ anthropicApiKey: options.claudeApiKey })
        await Browser.storage.local.remove('claudeApiKey')
      } catch {
        // Retry the legacy-key cleanup on the next config read.
      }
    } else {
      await Browser.storage.local.remove('claudeApiKey').catch(() => {})
    }
  }
  if (options.customClaudeApiUrl !== undefined) {
    if (options.customAnthropicApiUrl === undefined) {
      options.customAnthropicApiUrl = options.customClaudeApiUrl
      try {
        await Browser.storage.local.set({ customAnthropicApiUrl: options.customClaudeApiUrl })
        await Browser.storage.local.remove('customClaudeApiUrl')
      } catch {
        // Retry the legacy-key cleanup on the next config read.
      }
    } else {
      await Browser.storage.local.remove('customClaudeApiUrl').catch(() => {})
    }
  }

  const { migrated, dirty, storageKeysToRemove } = migrateUserConfig(options)
  const hasStoredPreferredLanguage = Object.hasOwn(options, 'preferredLanguage')
  const hasStoredUserLanguage = Object.hasOwn(options, 'userLanguage')
  const userLanguage = getNavigatorLanguage()
  const preferredLanguage = resolvePreferredLanguageKey(migrated.preferredLanguage, userLanguage)
  const languageConfigDirty =
    (hasStoredPreferredLanguage && options.preferredLanguage !== preferredLanguage) ||
    (hasStoredUserLanguage && options.userLanguage !== userLanguage)
  migrated.preferredLanguage = preferredLanguage
  migrated.userLanguage = userLanguage

  if (dirty || languageConfigDirty) {
    const payload = {}
    if (hasStoredPreferredLanguage && options.preferredLanguage !== migrated.preferredLanguage) {
      payload.preferredLanguage = migrated.preferredLanguage
    }
    if (hasStoredUserLanguage && options.userLanguage !== migrated.userLanguage) {
      payload.userLanguage = migrated.userLanguage
    }
    if (JSON.stringify(options.customApiModes) !== JSON.stringify(migrated.customApiModes)) {
      payload.customApiModes = migrated.customApiModes
    }
    if (options.modelName !== migrated.modelName) {
      payload.modelName = migrated.modelName
    }
    if (
      Object.hasOwn(migrated, 'activeApiModes') &&
      JSON.stringify(options.activeApiModes) !== JSON.stringify(migrated.activeApiModes)
    ) {
      payload.activeApiModes = migrated.activeApiModes
    }
    if (
      Object.hasOwn(migrated, 'knownApiModeDefaultIds') &&
      JSON.stringify(options.knownApiModeDefaultIds) !==
        JSON.stringify(migrated.knownApiModeDefaultIds)
    ) {
      payload.knownApiModeDefaultIds = migrated.knownApiModeDefaultIds
    }
    if (
      JSON.stringify(options.customOpenAIProviders) !==
      JSON.stringify(migrated.customOpenAIProviders)
    ) {
      payload.customOpenAIProviders = migrated.customOpenAIProviders
    }
    if (!areStringRecordValuesEqual(options.providerSecrets, migrated.providerSecrets)) {
      payload.providerSecrets = migrated.providerSecrets
    }
    if (options.configSchemaVersion !== migrated.configSchemaVersion) {
      payload.configSchemaVersion = migrated.configSchemaVersion
    }
    if (
      JSON.stringify(options.completedBuiltinProviderIdMigrations) !==
      JSON.stringify(migrated.completedBuiltinProviderIdMigrations)
    ) {
      payload.completedBuiltinProviderIdMigrations = migrated.completedBuiltinProviderIdMigrations
    }
    if (migrated.customChatGptWebApiUrl !== undefined) {
      if (options.customChatGptWebApiUrl !== migrated.customChatGptWebApiUrl) {
        payload.customChatGptWebApiUrl = migrated.customChatGptWebApiUrl
      }
    }
    if (migrated.apiMode !== undefined) {
      if (JSON.stringify(options.apiMode ?? null) !== JSON.stringify(migrated.apiMode ?? null)) {
        payload.apiMode = migrated.apiMode
      }
    }
    for (const legacyKey of Object.keys(LEGACY_SECRET_KEY_TO_PROVIDER_ID)) {
      if (migrated[legacyKey] !== undefined) {
        if (options[legacyKey] !== migrated[legacyKey]) {
          payload[legacyKey] = migrated[legacyKey]
        }
      }
    }
    let payloadPersisted = true
    if (Object.keys(payload).length > 0) {
      payloadPersisted = await Browser.storage.local
        .set(payload)
        .then(() => true)
        .catch(() => false)
    }
    if (payloadPersisted && storageKeysToRemove.length > 0) {
      try {
        await Browser.storage.local.remove(storageKeysToRemove)
      } catch {
        // Invalid live-default sentinels remain non-authoritative and are retried on the next read.
      }
    }
  }
  return defaults(migrated, defaultConfig)
}

/**
 * set user config to local storage
 * @param {Partial<UserConfig>} value
 */
export async function setUserConfig(value) {
  await Browser.storage.local.set(value)
}

// ChatGPT Web session recovery stores its token here instead of in `accessToken`, so it never
// overwrites a token the chatgpt.com content script saves:
// { entryId, rejected, rejectedSavedOn, token, savedOn }.
export const RECOVERED_TOKEN_KEY = 'chatgptRecoveredAccessToken'

// Imports can preserve both a token and its timestamp, as can two saves in one millisecond.
export const TOKEN_ENTRY_ID_KEY = 'chatgptTokenEntryId'

// The background serializes only storage mutations, never network requests.
let tokenWrites = Promise.resolve()
export function queueTokenWrite(write) {
  const result = tokenWrites.then(write)
  tokenWrites = result.catch(() => {})
  return result
}

export async function setAccessToken(accessToken) {
  const tokenSavedOn = Date.now()
  // A new cache entry makes any recovery record stale: drop its token in the same write.
  await setUserConfig({
    accessToken,
    tokenSavedOn,
    [TOKEN_ENTRY_ID_KEY]: uuidv4(),
    [RECOVERED_TOKEN_KEY]: null,
    [CLEARED_TOKEN_SAVED_ON_KEY]: null,
  })
  return tokenSavedOn
}

export const TOKEN_DURATION = 30 * 24 * 3600 * 1000

// The save time of the entry that clearOldAccessToken emptied, which a recovery record may still
// refer to. Only meaningful while `accessToken` is empty.
export const CLEARED_TOKEN_SAVED_ON_KEY = 'chatgptClearedTokenSavedOn'

export async function clearOldAccessToken() {
  const {
    accessToken,
    tokenSavedOn = 0,
    [CLEARED_TOKEN_SAVED_ON_KEY]: clearedSavedOn,
  } = await Browser.storage.local.get(['accessToken', 'tokenSavedOn', CLEARED_TOKEN_SAVED_ON_KEY])
  const duration = Date.now() - tokenSavedOn
  if (duration > TOKEN_DURATION) {
    // Leaves the recovery record alone: recovery may store a replacement at any moment.
    await setUserConfig({
      accessToken: '',
      tokenSavedOn: Date.now(),
      [CLEARED_TOKEN_SAVED_ON_KEY]: accessToken ? tokenSavedOn : clearedSavedOn ?? tokenSavedOn,
    })
  }
}
