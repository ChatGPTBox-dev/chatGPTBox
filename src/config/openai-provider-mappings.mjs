export const LEGACY_API_KEY_FIELD_BY_PROVIDER_ID = {
  openai: 'apiKey',
  deepseek: 'deepSeekApiKey',
  'nvidia-nim': 'nvidiaNimApiKey',
  moonshot: 'moonshotApiKey',
  mistral: 'mistralApiKey',
  openrouter: 'openRouterApiKey',
  trustedrouter: 'trustedRouterApiKey',
  aiml: 'aimlApiKey',
  chatglm: 'chatglmApiKey',
  ollama: 'ollamaApiKey',
  google: 'googleApiKey',
  xai: 'xaiApiKey',
  'legacy-custom-default': 'customApiKey',
}

export const LEGACY_SECRET_KEY_TO_PROVIDER_ID = Object.fromEntries(
  Object.entries(LEGACY_API_KEY_FIELD_BY_PROVIDER_ID).map(([providerId, legacyKey]) => [
    legacyKey,
    providerId,
  ]),
)

export const OPENAI_COMPATIBLE_GROUP_TO_PROVIDER_ID = {
  chatgptApiModelKeys: 'openai',
  gptApiModelKeys: 'openai',
  moonshotApiModelKeys: 'moonshot',
  mistralApiModelKeys: 'mistral',
  deepSeekApiModelKeys: 'deepseek',
  nvidiaNimApiModelKeys: 'nvidia-nim',
  openRouterApiModelKeys: 'openrouter',
  trustedRouterApiModelKeys: 'trustedrouter',
  aimlModelKeys: 'aiml',
  aimlApiModelKeys: 'aiml',
  chatglmApiModelKeys: 'chatglm',
  ollamaApiModelKeys: 'ollama',
  googleApiModelKeys: 'google',
  xaiApiModelKeys: 'xai',
  customApiModelKeys: 'legacy-custom-default',
}
