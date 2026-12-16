import {
  CardHeading,
  CardList,
  EmojiSmile,
  Palette,
  QuestionCircle,
  Translate,
  Braces,
  Globe,
  ChatText,
} from 'react-bootstrap-icons'
import { selectionToolPrompts } from './prompts.mjs'

export const config = {
  explain: {
    icon: <ChatText />,
    label: 'Explain',
    genPrompt: selectionToolPrompts.explain,
  },
  translate: {
    icon: <Translate />,
    label: 'Translate',
    genPrompt: selectionToolPrompts.translate,
  },
  translateToEn: {
    icon: <Globe />,
    label: 'Translate (To English)',
    genPrompt: selectionToolPrompts.translateToEn,
  },
  translateToZh: {
    icon: <Globe />,
    label: 'Translate (To Chinese)',
    genPrompt: selectionToolPrompts.translateToZh,
  },
  translateBidi: {
    icon: <Globe />,
    label: 'Translate (Bidirectional)',
    genPrompt: selectionToolPrompts.translateBidi,
  },
  summary: {
    icon: <CardHeading />,
    label: 'Summary',
    genPrompt: selectionToolPrompts.summary,
  },
  polish: {
    icon: <Palette />,
    label: 'Polish',
    genPrompt: selectionToolPrompts.polish,
  },
  sentiment: {
    icon: <EmojiSmile />,
    label: 'Sentiment Analysis',
    genPrompt: selectionToolPrompts.sentiment,
  },
  divide: {
    icon: <CardList />,
    label: 'Divide Paragraphs',
    genPrompt: selectionToolPrompts.divide,
  },
  code: {
    icon: <Braces />,
    label: 'Code Explain',
    genPrompt: selectionToolPrompts.code,
  },
  ask: {
    icon: <QuestionCircle />,
    label: 'Ask',
    genPrompt: selectionToolPrompts.ask,
  },
}
