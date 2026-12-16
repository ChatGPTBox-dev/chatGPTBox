import { t } from 'i18next'

export const ModelMode = {
  balanced: 'Balanced',
  creative: 'Creative',
  precise: 'Precise',
  fast: 'Fast',
}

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
  'claudeOpus41Api',
  'claudeOpus45Api',
  'claudeOpus46Api',
  'claudeOpus47Api',
  'claudeOpus48Api',
  'claudeOpus5Api',
  'claudeOpus55Api',
  'claudeSonnet45Api',
  'claudeSonnet46Api',
  'claudeSonnet5Api',
  'claudeSonnet55Api',
  'claudeHaiku45Api',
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
]
export const googleApiModelKeys = [
  'googleGemini3_1Pro',
  'googleGemini3_5Flash',
  'googleGemini3_5FlashLite',
  'googleGemini3_6Flash',
  'googleGemini3_7Flash',
  'googleGemini3_8Flash',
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
  claudeHaiku45Api: {
    value: 'claude-haiku-4-5-20251001',
    desc: 'Anthropic (Claude Haiku 4.5)',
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

for (const modelName of bingWebModelKeys) {
  for (const [mode, label] of Object.entries(ModelMode)) {
    Models[`${modelName}-${mode}`] = {
      value: mode,
      desc: `${t(Models[modelName].desc)} (${t(label)})`,
    }
  }
}

export const defaultApiModeIds = [
  'claude2WebFree',
  'moonshotWebFree',
  'ollamaModel',
  'customModel',
  'azureOpenAi',
  'chatgptApi6_1Sol',
  'chatgptApi5_6Terra',
  'chatgptApi6Luna',
  'chatgptApi6Astra',
  'xaiGrok4_6',
  'xaiGrok4_5',
  'claudeFable51Api',
  'claudeOpus55Api',
  'claudeSonnet55Api',
  'claudeHaiku45Api',
  'googleGemini3_1Pro',
  'googleGemini3_8Flash',
  'mistralMediumLatest',
  'openRouter_auto',
  'openRouter_free',
  'nvidiaNim_nemotron_3_super',
]
